package api

import (
	"context"
	"database/sql"
	"net/http"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// What an instance admin does to somebody else's account - taking their
// second step off, writing them a reset link, suspending them, deleting
// them, giving or taking the admin flag - is every account on the server
// to whoever holds an admin's cookie. Before 0.9 the cookie was enough
// (attack round A7). Now:
//
//   - the admin shows again that they are who the browser says: their
//     password and their second step, at POST /api/admin/confirm. It holds
//     for ten minutes on this browser alone. A browser signed in within the
//     last ten minutes - the password and the step just shown at the door,
//     or the provider's word - counts as shown;
//   - another instance admin, or an account INSTANCE_ADMINS names, is out of
//     reach of the page, but for an admin .env names: the admins the
//     operator wrote down are the ones who answer for the others;
//   - the account is told by mail what was done to it, and by whom.

const adminConfirmLife = 10 * time.Minute

const confirmFirst = "confirm it is you first: your password, and your code where you have a second step"

type AdminConfirm struct {
	Password string `json:"password"`
	// the six digits of the app, or a recovery code; asked of an account
	// whose second step is the app's code
	Code string `json:"code"`
}

type AdminConfirmed struct {
	Until time.Time `json:"until"`
}

//borgo:route POST /api/admin/confirm
func adminConfirm(w http.ResponseWriter, r *http.Request) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "password", 10, time.Hour, "too many attempts") {
		return
	}
	in, err := borgo.Bind[AdminConfirm](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	_, hash, err := loadProfile(r, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your account")
		return
	}
	probe, err := twoStepOf(r.Context(), me.Username)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your account")
		return
	}
	if !hasPassword(hash) {
		// the provider's people have no password here: their sign-in is
		// what they show, and it is shown by signing in again
		if !freshSession(r.Context(), me) {
			fail(w, http.StatusForbidden, "sign out and in again, then do this within ten minutes")
			return
		}
	} else {
		var matches bool
		if !borgo.WithHashSlot(w, r, func() { matches = borgo.DefaultHasher().Verify(in.Password, hash) }) {
			return
		}
		if !matches {
			audit(r, Event{Kind: "admin.confirmed", Failed: true, Reason: "wrong password"})
			failField(w, http.StatusForbidden, "password", "that is not your password")
			return
		}
		switch {
		case probe.wanted && probe.secret != "":
			// the app's code, counted against the account as at the door
			if codesHeldBack(w, r, me.UserID, "admin") {
				return
			}
			probe.code = in.Code
			if in.Code == "" || !secondStep(r.Context(), probe) {
				audit(r, Event{Kind: "admin.confirmed", Failed: true, Reason: "wrong code"})
				if in.Code != "" {
					codeMissed(r, me.UserID)
				}
				failField(w, http.StatusForbidden, "code", "that code is not right, or was already used")
				return
			}
			codeRight(r.Context(), me.UserID)
		case probe.wanted:
			// a passkey is the step, and it is shown at the door
			if !freshSession(r.Context(), me) {
				fail(w, http.StatusForbidden, "sign out and in again with your passkey, then do this within ten minutes")
				return
			}
		}
	}
	var until time.Time
	if err := db.DB.QueryRowContext(r.Context(),
		`update sessions set confirmed_at = now() where id = $1 and user_id = $2 and revoked_at is null returning confirmed_at + $3::interval`,
		me.SID, me.UserID, adminConfirmLife.String()).Scan(&until); err != nil {
		fail(w, http.StatusForbidden, "sign out and in again, then do this within ten minutes")
		return
	}
	audit(r, Event{Kind: "admin.confirmed"})
	borgo.JSON(w, http.StatusOK, AdminConfirmed{Until: until})
}

// a browser signed in within the last ten minutes
func freshSession(ctx context.Context, me Me) bool {
	var fresh bool
	err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from sessions where id = $1 and user_id = $2 and revoked_at is null and created_at > now() - $3::interval)`,
		me.SID, me.UserID, adminConfirmLife.String()).Scan(&fresh)
	return err == nil && fresh && me.SID != ""
}

// adminConfirmedUntil is when what this browser showed stops counting: the
// zero time where it showed nothing, or long ago
func adminConfirmedUntil(ctx context.Context, me Me) time.Time {
	var until sql.NullTime
	db.DB.QueryRowContext(ctx,
		`select greatest(confirmed_at, created_at) + $3::interval from sessions
		  where id = $1 and user_id = $2 and revoked_at is null`, me.SID, me.UserID, adminConfirmLife.String()).Scan(&until)
	if !until.Valid || until.Time.Before(time.Now()) {
		return time.Time{}
	}
	return until.Time
}

// adminActing is what an action on somebody else's account opens with,
// after adminTarget: the admin showed who they are within ten minutes, and
// the account is one the page may reach. Returns false having answered.
func adminActing(w http.ResponseWriter, r *http.Request, target int64) bool {
	me, _ := borgo.GetSession[Me](r)
	if adminConfirmedUntil(r.Context(), me).IsZero() {
		fail(w, http.StatusForbidden, confirmFirst)
		return false
	}
	var flagged bool
	var username string
	if err := db.DB.QueryRowContext(r.Context(), `select instance_admin, username from users where id = $1`, target).Scan(&flagged, &username); err != nil {
		fail(w, http.StatusNotFound, "no such account")
		return false
	}
	switch {
	case breakGlass(username):
		fail(w, http.StatusForbidden, "that account is an admin because INSTANCE_ADMINS names it: whoever runs the server changes it there")
		return false
	case flagged && !breakGlass(me.Username):
		fail(w, http.StatusForbidden, "that is another instance admin: only an admin INSTANCE_ADMINS names may do this to them")
		return false
	}
	return true
}

// tellAccount writes to the account what an instance admin did to it. A
// letter that cannot be written is said in the log: what was done stands
func tellAccount(r *http.Request, target int64, what string) {
	if !mailEnabled() {
		return
	}
	me, _ := borgo.GetSession[Me](r)
	ctx := context.WithoutCancel(r.Context())
	var email, name string
	if err := db.DB.QueryRowContext(ctx, `select email, display_name from users where id = $1`, target).Scan(&email, &name); err != nil {
		return
	}
	code := tongueOfUser(ctx, target)
	l := adminDidLetter(code, name, "@"+me.Username, lang.T(code, what))
	if err := sendMail(ctx, db.DB, "admin-did:"+itoa(target)+":"+randomHex(8), email, l.Subject, l.Body); err != nil {
		borgo.LogContext(ctx).Error("admin: the letter to the account was not written", "err", err)
		return
	}
	wakeWork()
}
