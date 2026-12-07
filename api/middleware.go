package api

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// A request that carries a token instead of a cookie is its bot's: every
// handler behind reads the bot from the session, as it reads a person, and
// asks the same questions of the database - is it in this workspace, may it
// read this room. What a token never does is what an account does for
// itself: it has no profile to change, no workspace to open, no instance to
// run.

const tokenPrefix = "pz_"

func newToken() string { return tokenPrefix + randomHex(24) }

// where a token speaks: the rooms and what is said in them
func tokenMay(path string) bool {
	if !strings.HasPrefix(path, "/api/w/") && path != "/api/me" && !strings.HasPrefix(path, "/api/attachments/") {
		return false
	}
	// and not the keys to the workspace itself
	for _, mine := range []string{"/integrations", "/bots", "/webhooks", "/outgoing", "/invites", "/members", "/retention", "/actions", "/emoji", "/groups", "/sessions"} {
		if strings.Contains(path, mine) {
			return false
		}
	}
	return true
}

// withToken is the first thing api/limit.go's Middleware does
func withToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || !strings.HasPrefix(token, tokenPrefix) {
			next.ServeHTTP(w, r)
			return
		}
		var me Me
		var id int64
		var seen *time.Time
		err := db.DB.QueryRowContext(r.Context(),
			`select t.id, u.id, u.username, u.display_name, t.last_used_at
			   from api_tokens t join users u on u.id = t.user_id
			  where t.token_hash = $1 and u.suspended_at is null`, tokenHash(token)).Scan(&id, &me.UserID, &me.Username, &me.DisplayName, &seen)
		if err != nil {
			fail(w, http.StatusUnauthorized, "that token opens nothing here")
			return
		}
		// a script is quick, and a broken one is quicker
		if ok, wait := limits.allow("token|"+strconv.FormatInt(id, 10), 120, time.Minute); !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
			fail(w, http.StatusTooManyRequests, "that is a lot for one minute")
			return
		}
		if !tokenMay(r.URL.Path) {
			fail(w, http.StatusForbidden, "a token speaks in rooms: this is for the people who keep the workspace")
			return
		}
		if seen == nil || time.Since(*seen) > 5*time.Minute {
			db.DB.ExecContext(r.Context(), `update api_tokens set last_used_at = now() where id = $1`, id)
		}
		me.Script = true
		next.ServeHTTP(w, borgo.WithSession(r, me))
	})
}
