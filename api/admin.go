package api

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
	"piazza/policy"
)

// What whoever runs the instance needs and nobody else may have: who is
// here, what it weighs, and the three things to do about an account or a
// workspace that should not be. An instance admin reads no message: the
// numbers are counted, the words are never selected.

type AdminOverview struct {
	Version      string `json:"version"`
	People       int    `json:"people"`
	Suspended    int    `json:"suspended"`
	Workspaces   int    `json:"workspaces"`
	Messages     int    `json:"messages"`
	Files        int    `json:"files"`
	StorageBytes int64  `json:"storageBytes"`
	Signups      string `json:"signups"`
	Mail         bool   `json:"mail"`
	RateLimits   bool   `json:"rateLimits"`
	// whether the files are sealed where they are kept, with which key, and
	// how far the pass that seals what was kept before is (atrest.go)
	FilesAtRest RestReport `json:"filesAtRest"`
	// REQUIRE_TWO_STEP and SSO_SECOND_STEP as this server read them, and the
	// providers' names (OIDC, SAML, LDAP), "" where nobody signs in through one
	RequireTwoStep string `json:"requireTwoStep"`
	SSOSecondStep  string `json:"ssoSecondStep"`
	SSO            string `json:"sso"`
	// accounts of people, not suspended, that have no second step
	WithoutTwoStep int `json:"withoutTwoStep"`
	// PASSKEYS as this server read it, "sign-in" or "second-step", or "off"
	// where it makes none: PUBLIC_URL names no host
	Passkeys string `json:"passkeys"`
	// SECURITY_LOG_DAYS: how long a line of the security log is kept, 0 for good
	SecurityLogDays int `json:"securityLogDays"`
	// SIGNIN as this server read it, and how many accounts INSTANCE_ADMINS
	// names: under "provider", the only ones a password still signs in
	Signin     string `json:"signin"`
	BreakGlass int    `json:"breakGlass"`
	// SESSION_LIFETIME and SESSION_IDLE, in minutes (0: no idle limit), and
	// how many workspaces ask for less
	SessionLifetimeMinutes int `json:"sessionLifetimeMinutes"`
	SessionIdleMinutes     int `json:"sessionIdleMinutes"`
	StricterWorkspaces     int `json:"stricterWorkspaces"`
	// PASSWORD_MIN_LENGTH, and how many common passwords are refused
	PasswordMin   int `json:"passwordMin"`
	CommonRefused int `json:"commonRefused"`
	// until when what this browser showed lets it act on other accounts
	// (api/adminconfirm.go), null where it has to show it again; and what
	// showing it asks of this admin: the password, and the app's code
	ConfirmedUntil  *time.Time `json:"confirmedUntil"`
	ConfirmPassword bool       `json:"confirmPassword"`
	ConfirmCode     bool       `json:"confirmCode"`
}

type AdminUser struct {
	ID            int64     `json:"id"`
	Username      string    `json:"username"`
	DisplayName   string    `json:"displayName"`
	Email         string    `json:"email"`
	EmailVerified bool      `json:"emailVerified"`
	Admin         bool      `json:"admin"`
	Suspended     bool      `json:"suspended"`
	CreatedAt     time.Time `json:"createdAt"`
	Workspaces    int       `json:"workspaces"`
	Messages      int       `json:"messages"`
	// a second step is asked at sign-in: an admin can take it off for whoever lost the phone
	TwoStep bool `json:"twoStep"`
	// an integration's account, of one workspace
	Bot bool `json:"bot"`
}

type AdminUsers struct {
	Users []AdminUser `json:"users"`
	Total int         `json:"total"`
}

type AdminWorkspace struct {
	ID           int64      `json:"id"`
	Slug         string     `json:"slug"`
	Name         string     `json:"name"`
	CreatedAt    time.Time  `json:"createdAt"`
	Owners       string     `json:"owners"`
	Members      int        `json:"members"`
	Messages     int        `json:"messages"`
	StorageBytes int64      `json:"storageBytes"`
	LastMessage  *time.Time `json:"lastMessage"`
}

type AdminWorkspaces struct {
	Workspaces []AdminWorkspace `json:"workspaces"`
	Total      int              `json:"total"`
}

const adminPage = 100

//borgo:route GET /api/admin/overview
func adminOverview(w http.ResponseWriter, r *http.Request) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return
	}
	o := AdminOverview{
		Version: Version, Signups: live().signups, Mail: mailEnabled(), RateLimits: instance.rateLimits,
		RequireTwoStep: string(instance.requireTwoStep), SSOSecondStep: string(instance.ssoSecondStep), SSO: providerNames(),
		SecurityLogDays: live().securityLogDays,
		Signin:          string(instance.signin), BreakGlass: len(instance.admins),
		SessionLifetimeMinutes: minutes(instance.sessions.Lifetime), SessionIdleMinutes: minutes(instance.sessions.Idle),
		PasswordMin: instance.passwordMin, CommonRefused: policy.CommonCount(),
		Passkeys: string(instance.passkeys),
	}
	if !passkeysOn() {
		o.Passkeys = "off"
	}
	err := db.DB.QueryRowContext(r.Context(),
		// the demo is no part of the instance's numbers (api/demo.go)
		`select (select count(*) from users where demo = ''), (select count(*) from users where suspended_at is not null and demo = ''),
		        (select count(*) from workspaces where not demo),
		        (select count(*) from messages m join channels c on c.id = m.channel_id where m.deleted_at is null and `+outsideDemo("c")+`),
		        (select count(*) from attachments a join channels c on c.id = a.channel_id where `+outsideDemo("c")+`),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id where `+outsideDemo("c")+`),
		        (select count(*) from users u where u.totp_enabled_at is null and u.bot_of is null and u.suspended_at is null and u.demo = ''
		           and not exists (select 1 from passkeys p where p.user_id = u.id)),
		        (select count(*) from workspaces where session_lifetime_minutes is not null or session_idle_minutes is not null)`,
	).Scan(&o.People, &o.Suspended, &o.Workspaces, &o.Messages, &o.Files, &o.StorageBytes, &o.WithoutTwoStep, &o.StricterWorkspaces)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the instance")
		return
	}
	if o.FilesAtRest, err = restReport(r.Context()); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the instance")
		return
	}
	if until := adminConfirmedUntil(r.Context(), me); !until.IsZero() {
		o.ConfirmedUntil = &until
	}
	if err := db.DB.QueryRowContext(r.Context(),
		`select hash <> '!' and hash <> '', totp_enabled_at is not null from users where id = $1`, me.UserID).Scan(&o.ConfirmPassword, &o.ConfirmCode); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the instance")
		return
	}
	borgo.JSON(w, http.StatusOK, o)
}

func likeQuery(r *http.Request) string {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	if len(q) > 100 {
		q = q[:100]
	}
	return "%" + likeEscaper.Replace(q) + "%"
}

//borgo:route GET /api/admin/users
func adminUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	q := likeQuery(r)
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be an id")
		return
	}
	out := AdminUsers{Users: []AdminUser{}}
	const where = ` where (lower(u.username) like $1 escape '!' or lower(u.email) like $1 escape '!' or lower(u.display_name) like $1 escape '!') and u.demo = ''`
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from users u`+where, q).Scan(&out.Total); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the accounts")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select u.id, u.username, u.display_name, u.email, u.email_verified_at is not null, u.instance_admin,
		        u.suspended_at is not null, u.created_at,
		        (select count(*) from memberships m where m.user_id = u.id),
		        (select count(*) from messages msg where msg.user_id = u.id and msg.deleted_at is null),
		        u.totp_enabled_at is not null or exists (select 1 from passkeys p where p.user_id = u.id), u.bot_of is not null
		   from users u`+where+` and ($3 = 0 or u.id < $3) order by u.id desc limit $2`, q, adminPage, before)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the accounts")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var u AdminUser
		if err := rows.Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.EmailVerified, &u.Admin, &u.Suspended,
			&u.CreatedAt, &u.Workspaces, &u.Messages, &u.TwoStep, &u.Bot); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the accounts")
			return
		}
		u.Admin = u.Admin || instance.admins[u.Username]
		out.Users = append(out.Users, u)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route GET /api/admin/workspaces
func adminWorkspaces(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	q := likeQuery(r)
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be an id")
		return
	}
	out := AdminWorkspaces{Workspaces: []AdminWorkspace{}}
	const where = ` where (lower(w.slug) like $1 escape '!' or lower(w.name) like $1 escape '!') and not w.demo`
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from workspaces w`+where, q).Scan(&out.Total); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspaces")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select w.id, w.slug, w.name, w.created_at,
		        coalesce((select string_agg(u.username, ', ' order by u.username) from memberships m
		                    join users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner'), ''),
		        (select count(*) from memberships m where m.workspace_id = w.id),
		        (select count(*) from messages msg join channels c on c.id = msg.channel_id
		          where c.workspace_id = w.id and msg.deleted_at is null),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = w.id),
		        (select max(msg.created_at) from messages msg join channels c on c.id = msg.channel_id where c.workspace_id = w.id)
		   from workspaces w`+where+` and ($3 = 0 or w.id < $3) order by w.id desc limit $2`, q, adminPage, before)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspaces")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var ws AdminWorkspace
		if err := rows.Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.CreatedAt, &ws.Owners, &ws.Members, &ws.Messages,
			&ws.StorageBytes, &ws.LastMessage); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the workspaces")
			return
		}
		out.Workspaces = append(out.Workspaces, ws)
	}
	borgo.JSON(w, http.StatusOK, out)
}

type AdminAction struct {
	ID        int64     `json:"id"`
	Admin     string    `json:"admin"`
	Action    string    `json:"action"`
	Target    string    `json:"target"`
	CreatedAt time.Time `json:"createdAt"`
}

type AdminActions struct {
	Actions []AdminAction `json:"actions"`
	// older ones exist: ask again with before=<the last id>
	HasMore bool `json:"hasMore"`
}

// What was done from this page, newest first. It records what an admin did
// to somebody else, not what anybody said: the page counts messages and
// never shows one, and neither does its log.
//
//borgo:route GET /api/admin/actions
func adminActions(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be an id")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select id, admin_name, action, target, created_at from admin_actions
		  where $1 = 0 or id < $1 order by id desc limit $2`, before, adminPage+1)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the log")
		return
	}
	defer rows.Close()
	out := AdminActions{Actions: []AdminAction{}}
	for rows.Next() {
		var a AdminAction
		if err := rows.Scan(&a.ID, &a.Admin, &a.Action, &a.Target, &a.CreatedAt); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the log")
			return
		}
		out.Actions = append(out.Actions, a)
	}
	if len(out.Actions) > adminPage {
		out.Actions, out.HasMore = out.Actions[:adminPage], true
	}
	borgo.JSON(w, http.StatusOK, out)
}

// nameOf is how the log names an account: read before the action, since the
// action may be its deletion
func nameOf(ctx context.Context, userID int64) string {
	var username string
	if err := db.DB.QueryRowContext(ctx, `select username from users where id = $1`, userID).Scan(&username); err != nil {
		return "account " + strconv.FormatInt(userID, 10)
	}
	return "@" + username
}

// record writes one line of the log. A line that cannot be written is said
// in the server's own log and does not undo what was done: the action
// happened, and failing the request would only hide that.
func record(r *http.Request, action, target string) {
	me, _ := borgo.GetSession[Me](r)
	if _, err := db.DB.ExecContext(context.WithoutCancel(r.Context()),
		`insert into admin_actions (admin_id, admin_name, action, target) values ($1, $2, $3, $4)`,
		me.UserID, "@"+me.Username, action, target); err != nil {
		borgo.Log(r).Error(fmt.Sprintf("admin log: %s %s by @%s was not recorded", action, target, me.Username), "err", err)
	}
}

// the account an admin route names, which is never the admin's own: nobody
// suspends, demotes or deletes themselves from this page by a slip
func adminTarget(w http.ResponseWriter, r *http.Request) (int64, bool) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return 0, false
	}
	if id == me.UserID {
		fail(w, http.StatusConflict, "that is you: this page does it to other people")
		return 0, false
	}
	var exists bool
	if err := db.DB.QueryRowContext(r.Context(), `select exists (select 1 from users where id = $1)`, id).Scan(&exists); err != nil || !exists {
		fail(w, http.StatusNotFound, "no such account")
		return 0, false
	}
	return id, true
}

type Suspension struct {
	Suspended bool `json:"suspended"`
}

// a suspended account signs in nowhere: its next request, in any browser,
// is nobody's. Its words stay where they were said
//
//borgo:route POST /api/admin/users/{user}/suspend
func adminSuspend(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok || !adminActing(w, r, id) {
		return
	}
	in, err := borgo.Bind[Suspension](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set suspended_at = case when $1 then coalesce(suspended_at, now()) end where id = $2`, in.Suspended, id); err != nil {
		fail(w, http.StatusInternalServerError, "could not change the account")
		return
	}
	if in.Suspended {
		recheckSockets(id)
		record(r, "suspended", nameOf(r.Context(), id))
		audit(r, Event{Kind: "admin.suspended", Subject: id})
		tellAccount(r, id, "suspended your account: it signs in nowhere until it is let back in")
	} else {
		record(r, "let back in", nameOf(r.Context(), id))
		audit(r, Event{Kind: "admin.let-back-in", Subject: id})
		tellAccount(r, id, "let your account back in")
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type AdminGrant struct {
	Admin bool `json:"admin"`
}

//borgo:route POST /api/admin/users/{user}/admin
func adminGrant(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok || !adminActing(w, r, id) {
		return
	}
	in, err := borgo.Bind[AdminGrant](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	me, _ := borgo.GetSession[Me](r)
	const broke = "could not change the account"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// both rows, in one order: two admins taking the flag from each other at
	// once would each read the other as still an admin, and leave nobody.
	// The second to get here finds they no longer are
	locked, err := tx.QueryContext(r.Context(),
		`select id from users where id in ($1, $2) order by id for update`, me.UserID, id)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	for locked.Next() {
	}
	locked.Close()
	var flagged bool
	var username string
	if err := tx.QueryRowContext(r.Context(),
		`select instance_admin, username from users where id = $1 and suspended_at is null`, me.UserID,
	).Scan(&flagged, &username); err != nil || !(flagged || instance.admins[username]) {
		fail(w, http.StatusNotFound, "not found")
		return
	}
	if _, err := tx.ExecContext(r.Context(), `update users set instance_admin = $1 where id = $2`, in.Admin, id); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if in.Admin {
		record(r, "made an instance admin of", nameOf(r.Context(), id))
		audit(r, Event{Kind: "admin.granted", Subject: id})
		tellAccount(r, id, "made your account an instance admin")
	} else {
		record(r, "took the admin flag from", nameOf(r.Context(), id))
		audit(r, Event{Kind: "admin.revoked", Subject: id})
		tellAccount(r, id, "took the instance admin flag from your account")
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type ResetLink struct {
	// the path of the link: the page puts its own address in front
	Path      string    `json:"path"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// How somebody gets back in on a server that sends no mail: the admin
// writes the link and hands it over however they like. A day, not an hour,
// because it travels by hand
//
//borgo:route POST /api/admin/users/{user}/reset-link
func adminResetLink(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok || !adminActing(w, r, id) {
		return
	}
	var email, username string
	if err := db.DB.QueryRowContext(r.Context(), `select email, username from users where id = $1`, id).Scan(&email, &username); err != nil {
		fail(w, http.StatusNotFound, "no such account")
		return
	}
	// SIGNIN=provider: a password would open nothing for this account
	if providerOnly() && !breakGlass(username) {
		fail(w, http.StatusConflict, "this server signs people in through its identity provider only: a password would open nothing for this account")
		return
	}
	// the token is tied to no address: opening it proves nothing about the inbox
	token, err := newEmailToken(r.Context(), id, "reset", "", 24*time.Hour, nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not write the link")
		return
	}
	record(r, "wrote a password reset link for", nameOf(r.Context(), id))
	audit(r, Event{Kind: "admin.reset-link", Subject: id})
	tellAccount(r, id, "wrote a link that sets a new password for your account, to hand to you")
	borgo.JSON(w, http.StatusCreated, ResetLink{Path: "/reset/" + token, ExpiresAt: time.Now().Add(24 * time.Hour)})
}

//borgo:route DELETE /api/admin/users/{user}
func adminDeleteUser(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok || !adminActing(w, r, id) {
		return
	}
	who := nameOf(r.Context(), id)
	// the letter is written while there is an account to write it to: it
	// goes out whether or not the deletion is refused below
	var email, name, code string
	db.DB.QueryRowContext(r.Context(), `select email, display_name, `+tongueOf("users")+` from users where id = $1`, id).Scan(&email, &name, &code)
	held, err := deleteAccount(r.Context(), id)
	if errors.Is(err, errHoldsWorkspaces) {
		fail(w, http.StatusConflict, lang.Say("they are the only owner of {workspaces}: delete those workspaces first, or have them hand those workspaces to another owner", "workspaces", strings.Join(held, ", ")))
		return
	}
	if err != nil {
		borgo.Log(r).Error("admin delete account", "err", err)
		fail(w, http.StatusInternalServerError, "could not delete the account")
		return
	}
	recheckSockets(id)
	if me, _ := borgo.GetSession[Me](r); mailEnabled() && email != "" {
		l := adminDidLetter(code, name, "@"+me.Username, lang.T(code, "deleted your account, and what was only yours"))
		if err := sendMail(context.WithoutCancel(r.Context()), db.DB, "admin-did:"+itoa(id)+":deleted", email, l.Subject, l.Body); err != nil {
			borgo.Log(r).Error("admin delete account: the letter was not written", "err", err)
		} else {
			wakeWork()
		}
	}
	record(r, "deleted the account of", who)
	audit(r, Event{Kind: "admin.account-deleted", Subject: id, SubjectName: who})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route DELETE /api/admin/workspaces/{id}
func adminDeleteWorkspace(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "workspace id must be a number")
		return
	}
	var slug string
	if err := db.DB.QueryRowContext(r.Context(), `select slug from workspaces where id = $1`, id).Scan(&slug); err != nil {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if n, err := holdsStanding(r.Context(), id, 0); err != nil || n > 0 {
		fail(w, http.StatusConflict, "this workspace has a legal hold standing: its owners release it before it is closed")
		return
	}
	if err := deleteWorkspace(r.Context(), id); err != nil {
		borgo.Log(r).Error("admin delete workspace", "err", err)
		fail(w, http.StatusInternalServerError, "could not delete the workspace")
		return
	}
	record(r, "deleted the workspace", "/w/"+slug)
	audit(r, Event{Kind: "workspace.closed", Workspace: id, Target: "/w/" + slug})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
