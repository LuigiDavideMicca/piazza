package api

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"net/http"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/oidc"

	"piazza/db"
)

// Back-channel logout (OpenID Connect Back-Channel Logout 1.0): the
// provider calls POST /api/sso/backchannel the moment somebody signs out
// there, or is disabled, with a logout token. borgo's oidc.Flow believes
// it - signature, issuer, audience, times, the event, no nonce, a jti seen
// once - and hands it to ssoSignedOutThere, which signs out here what it
// names: the browsers signed in with that session of the provider's when
// it names one (sid), every browser of the person when it names only them
// (sub). docs/directory.md says how a provider is told the address.

// ssoBackChannel is the provider's server calling: no cookie, no browser.
// Its answers are the specification's - 200 when it was done, 400 for a
// token not believed - and the reason is in the log, not in the answer.
//
//borgo:route POST /api/sso/backchannel
func ssoBackChannel(w http.ResponseWriter, r *http.Request) {
	if ssoFlow == nil {
		fail(w, http.StatusNotFound, "this server signs nobody in that way")
		return
	}
	// a provider sends a burst when it disables a group of people: generous,
	// and still a bound on what a stranger may make the server verify
	if !throttleIP(w, r, "sso-backchannel", 600, time.Minute, "too many sign-outs") {
		return
	}
	ssoFlow.BackChannel(w, r)
}

// ssoSignedOutThere is the flow's SignOut. Nobody of piazza's is nothing to
// do, and done: the provider is answered 200.
func ssoSignedOutThere(ctx context.Context, l oidc.Logout) error {
	var person int64
	if l.Subject != "" {
		err := db.DB.QueryRowContext(ctx,
			`select user_id from user_identities where issuer = $1 and subject = $2`, sso.Issuer, l.Subject).Scan(&person)
		if errors.Is(err, sql.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
	}
	if l.SessionID == "" {
		// the person, everywhere: what signing out at the provider, or being
		// disabled there, means when it names no session
		forgetWaiting(func(w ssoWaiter) bool { return w.me.UserID == person })
		if err := signOutEverywhere(ctx, person); err != nil {
			return err
		}
		auditFrom(ctx, Event{Kind: "directory.signed-out", Subject: person, Nobody: true})
		return nil
	}
	// the browsers signed in with that session of the provider's: of that
	// person, where the token names them too
	forgetWaiting(func(w ssoWaiter) bool {
		return w.providerSession == l.SessionID && (person == 0 || w.me.UserID == person)
	})
	rows, err := db.DB.QueryContext(ctx,
		`update sessions set revoked_at = now()
		  where provider_session = $1 and revoked_at is null and ($2 = 0 or user_id = $2)
		 returning id, user_id`, l.SessionID, person)
	if err != nil {
		return err
	}
	ended := map[string]bool{}
	people := map[int64]bool{}
	for rows.Next() {
		var id string
		var user int64
		if err := rows.Scan(&id, &user); err != nil {
			rows.Close()
			return err
		}
		ended[id], people[user] = true, true
	}
	if err := rows.Close(); err != nil {
		return err
	}
	if err := rows.Err(); err != nil {
		return err
	}
	if len(ended) == 0 {
		return nil
	}
	borgo.Disconnect(func(me Me, _ []string) bool { return ended[me.SID] })
	for user := range people {
		auditFrom(ctx, Event{Kind: "directory.signed-out", Subject: user, Nobody: true})
	}
	return nil
}

// ssoLogoutSeen is the flow's SeenLogout: the ids of the logout tokens
// taken, in the database, so that every piazza on it refuses a token
// another already took, and a restart forgets none. Each row goes once its
// token has run out, since none can be used after that anyway.
func ssoLogoutSeen(ctx context.Context, id string, until time.Time) (bool, error) {
	sum := sha256.Sum256([]byte(id))
	res, err := db.DB.ExecContext(ctx,
		`insert into oidc_logouts_seen (id, until) values ($1, $2) on conflict (id) do nothing`, hex.EncodeToString(sum[:]), until)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n == 0, err
}

// sweepLogoutsSeen forgets the logout tokens that have run out
func sweepLogoutsSeen(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx, `delete from oidc_logouts_seen where until < now()`); err != nil {
		borgo.LogContext(ctx).Error("sso: the logout tokens seen", "err", err)
	}
}
