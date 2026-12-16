package api

import (
	"context"
	"net/http"
	"path"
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

// Where a token speaks is api/tokenroutes.go: a list of the routes it may
// call, each with what it asks of the token - to read, or to write. A route
// that is not in the list is closed to every token, so a route added
// tomorrow is closed until somebody decides otherwise, and a test fails
// until somebody decides at all.

// what a token may do, as its row says it
const (
	scopeRead  = "read"
	scopeWrite = "write"
)

// tokenMay answers whether a request is one a token with these scopes may
// make. The route is found as the api's own mux finds it, by the same
// patterns, so /api/w/acme/channels/7/messages and its pattern cannot
// disagree about what the path means.
func tokenMay(r *http.Request, scopes []string) bool {
	_, pattern := tokenMux.Handler(r)
	need, ok := tokenRoutes[pattern]
	if !ok || need == tokenNever {
		return false
	}
	for _, s := range scopes {
		if s == string(need) {
			return true
		}
	}
	return false
}

var tokenMux = func() *http.ServeMux {
	mux := http.NewServeMux()
	for pattern, need := range tokenRoutes {
		if need != tokenNever {
			mux.Handle(pattern, http.NotFoundHandler())
		}
	}
	return mux
}()

// withToken is the first thing api/limit.go's Middleware does
func withToken(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		if !ok || !strings.HasPrefix(token, tokenPrefix) {
			next.ServeHTTP(w, r)
			return
		}
		var me Me
		var id, workspaceID int64
		var seen, expires *time.Time
		var usedToday, personal bool
		var name, slug, scopeList string
		// a bot is in its workspace for as long as it exists; a person's token
		// opens what the person may open, while they are in the workspace
		err := db.DB.QueryRowContext(r.Context(),
			`select t.id, t.workspace_id, u.id, u.username, u.display_name, t.last_used_at, coalesce(t.used_on = current_date, false),
			        t.personal, t.name, array_to_string(t.scopes, ','), t.expires_at, w.slug
			   from api_tokens t join users u on u.id = t.user_id join workspaces w on w.id = t.workspace_id
			  where t.token_hash = $1 and u.suspended_at is null
			    and (not t.personal or not `+lapsed("u")+`)
			    and (not t.personal or exists (select 1 from memberships m
			          where m.workspace_id = t.workspace_id and m.user_id = t.user_id and m.role <> 'guest' and `+present("m")+`))`,
			tokenHash(token)).Scan(&id, &workspaceID, &me.UserID, &me.Username, &me.DisplayName, &seen, &usedToday,
			&personal, &name, &scopeList, &expires, &slug)
		scopes := strings.Split(scopeList, ",")
		if err != nil {
			fail(w, http.StatusUnauthorized, "that token opens nothing here")
			return
		}
		if expires != nil && !expires.After(time.Now()) {
			fail(w, http.StatusUnauthorized, "that token has run out: make a new one")
			return
		}
		if personal && !live().personalTokens {
			fail(w, http.StatusUnauthorized, "personal tokens are switched off on this server")
			return
		}
		// a script is quick, and a broken one is quicker
		if ok, wait := limits.allow("token|"+strconv.FormatInt(id, 10), 120, time.Minute); !ok {
			w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
			fail(w, http.StatusTooManyRequests, "that is a lot for one minute")
			return
		}
		if !tokenMay(r, scopes) {
			fail(w, http.StatusForbidden, "a token speaks in rooms: this is for the people who keep the workspace")
			return
		}
		// a token is of one workspace. A bot is in no other; a person may be,
		// and their token opens none of the others, nor a file kept in one
		if !tokenInside(r, workspaceID, slug) {
			fail(w, http.StatusNotFound, "no such workspace")
			return
		}
		if seen == nil || time.Since(*seen) > 5*time.Minute {
			db.DB.ExecContext(r.Context(), `update api_tokens set last_used_at = now() where id = $1`, id)
		}
		// the security log hears of a token once a day, the first time it
		// opens something that day: a script's every call would bury the rest.
		// The day is marked first, so two calls at once write one line
		if !usedToday {
			if res, err := db.DB.ExecContext(r.Context(),
				`update api_tokens set used_on = current_date where id = $1 and used_on is distinct from current_date`, id); err == nil {
				if n, _ := res.RowsAffected(); n == 1 {
					target := me.DisplayName
					kind := "token.used"
					if personal {
						kind, target = "token.personal-used", personalTokenLabel(name)
					}
					audit(r, Event{Kind: kind, Actor: me.UserID, ActorName: "@" + me.Username, Workspace: workspaceID, Target: target})
				}
			}
		}
		me.Script = true
		me.Personal = personal
		// and which key it was, by its fingerprint, for a stream that asks
		// after it while it lasts (api/events.go)
		r = borgo.WithSession(r, me)
		r = r.WithContext(context.WithValue(r.Context(), heldTokenKey{}, heldToken{id: id, workspaceID: workspaceID, hash: tokenHash(token)}))
		next.ServeHTTP(w, r)
	})
}

// tokenInside says whether what a request names is in the token's own
// workspace: the workspace in the path, or the room a file hangs in
func tokenInside(r *http.Request, workspaceID int64, slug string) bool {
	// read as the mux reads it: /api/w/mine/../theirs names theirs
	asked := path.Clean(r.URL.Path)
	rest, ok := strings.CutPrefix(asked, "/api/w/")
	if ok {
		named, _, _ := strings.Cut(rest, "/")
		return named == slug
	}
	rest, ok = strings.CutPrefix(asked, "/api/attachments/")
	if !ok {
		return true
	}
	key, _, _ := strings.Cut(rest, "/")
	var where int64
	if err := db.DB.QueryRowContext(r.Context(),
		`select c.workspace_id from attachments a join channels c on c.id = a.channel_id where a.id = $1`, key).Scan(&where); err != nil {
		return false
	}
	return where == workspaceID
}
