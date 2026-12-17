package api

import (
	"context"
	"database/sql"
	"errors"
	"net/http"
	"path"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/limitpg"

	"piazza/db"
	"piazza/lang"
)

// The attempt limits borgo leaves to the app. A proxy can count requests per
// address; only the app knows that thirty messages in ten seconds from one
// account is a script, or that the fifth reset for one inbox is harassment.
//
// Since 0.8 they are counted in the database (borgo's limitpg, the
// borgo_limits table), fixed windows every piazza on it shares: a restart no
// longer forgives a guesser the attempts they spent, and two instances count
// one visitor once. The few limits that are about this process's own work
// and come many times a second - the signals of a call - stay in its memory
// (borgo's MemoryLimitStore), where a count costs nothing.
type limiter struct {
	once  sync.Once
	store borgo.LimitStore
	// how the store is made: the database's, once it is open
	open func() borgo.LimitStore
}

var (
	limits = &limiter{open: func() borgo.LimitStore { return limitpg.New(db.DB) }}
	// this process's own
	localLimits = &limiter{open: func() borgo.LimitStore { return borgo.NewMemoryLimitStore() }}
)

func (l *limiter) get() borgo.LimitStore {
	l.once.Do(func() { l.store = l.open() })
	return l.store
}

// Take and Forgive make the limiter a borgo.LimitStore: borgo's own count
// of failed sign-ins (Auth.LimitStore, api/users.go) is kept beside
// piazza's, in the same table
func (l *limiter) Take(ctx context.Context, key string, most int, per time.Duration) (time.Duration, error) {
	return l.get().Take(ctx, key, most, per)
}

func (l *limiter) Forgive(ctx context.Context, key string) error {
	if f, ok := l.get().(borgo.LimitForgiver); ok {
		return f.Forgive(ctx, key)
	}
	return nil
}

// true while key has attempts left in its window; otherwise how long to
// wait. A count that cannot be kept - the database does not answer - is a
// refusal for a second, as borgo's own sign-in limit refuses: a limit that
// lets everybody through while it cannot count is no limit
func (l *limiter) allow(key string, most int, per time.Duration) (bool, time.Duration) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	wait, err := l.get().Take(ctx, key, most, per)
	if err != nil {
		borgo.LogContext(ctx).Error("limits", "err", err)
		return false, time.Second
	}
	return wait <= 0, wait
}

// The address a limit is counted against is borgo's: the peer, or behind a
// proxy BORGO_TRUSTED_PROXIES names - loopback alone when it is unset,
// since borgo 1.5.0 - the last address of X-Forwarded-For the proxy did not write
// for itself. A header from any other peer is that peer's own claim and is
// not read at all.
func clientIP(r *http.Request) string {
	return borgo.ClientIP(r)
}

// Returns false having already answered 429.
func throttle(w http.ResponseWriter, key string, most int, per time.Duration, what string) bool {
	if !instance.rateLimits {
		return true
	}
	ok, wait := limits.allow(key, most, per)
	if ok {
		return true
	}
	seconds := int(wait/time.Second) + 1
	w.Header().Set("Retry-After", strconv.Itoa(seconds))
	fail(w, http.StatusTooManyRequests, lang.Say("{what}. Try again {when}", "what", what, "when", waitWords(seconds)))
	return false
}

func waitWords(seconds int) string {
	switch {
	case seconds < 60:
		return "in a moment"
	case seconds < 3600:
		return lang.Say("in {n} minutes", "n", seconds/60+1)
	default:
		return lang.Say("in {n} hours", "n", seconds/3600+1)
	}
}

// by address, for whoever is not signed in yet
func throttleIP(w http.ResponseWriter, r *http.Request, name string, most int, per time.Duration, what string) bool {
	return throttle(w, name+"|ip|"+clientIP(r), most, per, what)
}

// by account, for whoever is
func throttleUser(w http.ResponseWriter, userID int64, name string, most int, per time.Duration, what string) bool {
	return throttle(w, name+"|user|"+strconv.FormatInt(userID, 10), most, per, what)
}

// The api's one middleware. It stands in front of the two routes that are
// borgo's own handlers, where a limit cannot be the handler's first line
// (every other limit is), it turns a token into its bot: api/middleware.go,
// and it holds at the door an account that owes this server a second step:
// api/secondstep.go.
//
// Since 0.8 it also stands in front of the pages, for one thing only: a
// page is shown in the language its person chose in their settings, which
// the front is told with borgo.SetLanguage (api/tongue.go, i18n.ts) - and
// since 0.9 in the theme they chose, in borgo's cookie (api/look.go).
var Matcher = []string{"/*"}

func Middleware(next http.Handler) http.Handler {
	guarded := guardAPI(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// a SAML provider's answer, posted from the provider's own page: borgo
		// refuses a post to /api from another site, after this middleware, and
		// this one is answered here, before. It carries no authority of a
		// session - its signature is what it is worth - and api/saml.go checks
		// it, and the browser it comes back to, as nothing else (api/saml.go)
		if r.Method == http.MethodPost && path.Clean(r.URL.Path) == "/api/saml/acs" {
			samlACS(w, r)
			return
		}
		if p := path.Clean(r.URL.Path); p == "/api" || strings.HasPrefix(p, "/api/") {
			guarded.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, inChosenTheme(w, inChosenLanguage(r)))
	})
}

func guardAPI(next http.Handler) http.Handler {
	return withToken(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Postgres keeps no NUL in text: a path or a query that carries one
		// is refused here, for every route at once, instead of failing at
		// the database with a 500 (I10 of the attack round). A body is
		// refused by borgo.Bind since 1.5.0, field by field; what piazza
		// decodes itself is its own to look at - SCIM's in api/scim.go
		if hasNUL(r) {
			if strings.HasPrefix(path.Clean(r.URL.Path), "/api/scim/") {
				scimRefuse(w, http.StatusBadRequest, "invalidValue", "a NUL character is not text")
				return
			}
			fail(w, http.StatusBadRequest, "a NUL character is not text")
			return
		}
		if !secondStepGate(w, r) {
			return
		}
		// a visitor of the demo calls the routes api/demoroutes.go opens, in
		// the demo workspace, and no other
		if !demoGate(w, r) {
			return
		}
		if r.Method == http.MethodPost {
			switch path.Clean(r.URL.Path) {
			case "/api/login":
				// ten tries a minute stops a guesser and no person; the hour's
				// cap is for whoever paces themselves under the first
				if !throttleIP(w, r, "login", 10, time.Minute, "too many attempts to sign in") ||
					!throttleIP(w, r, "login-hour", 60, time.Hour, "too many attempts to sign in") {
					return
				}
			case "/api/signup":
				if !throttleIP(w, r, "signup", 10, time.Hour, "too many accounts from this address") {
					return
				}
			}
		}
		next.ServeHTTP(w, r)
	}))
}

// hasNUL says whether a request's path or query holds a NUL, written as
// such or as %00
func hasNUL(r *http.Request) bool {
	return strings.ContainsRune(r.URL.Path, 0) || strings.Contains(r.URL.RawQuery, "%00") ||
		strings.Contains(r.URL.RawPath, "%00") || strings.ContainsRune(r.URL.RawQuery, 0)
}

// A route that can hold a connection of the pool while it waits - on a
// lock others hold, on a copy to the disk - takes it through heldConn: at
// most poolWait is spent waiting for one, and past it the route answers
// busy (answerBusy) and leaves the pool to everybody else. Twenty uploads
// sent together, or an import's pieces, then cost a quick 503 to the ones
// past the pool, and not every page of the server (borgo.PoolConn).
const poolWait = 2 * time.Second

func heldConn(ctx context.Context) (*sql.Conn, error) {
	return borgo.PoolConn(ctx, db.DB, poolWait)
}

// answerBusy is the 503 for a route heldConn refused, and false for any
// other error, which is the caller's to answer
func answerBusy(w http.ResponseWriter, err error) bool {
	if !errors.Is(err, borgo.ErrPoolBusy) {
		return false
	}
	w.Header().Set("Retry-After", "1")
	fail(w, http.StatusServiceUnavailable, "the server is busy: try again in a moment")
	return true
}
