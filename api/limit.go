package api

import (
	"net"
	"net/http"
	"path"
	"piazza/lang"
	"strconv"
	"strings"
	"sync"
	"time"
)

// The attempt limits borgo leaves to the app. A proxy can count requests per
// address; only the app knows that thirty messages in ten seconds from one
// account is a script, or that the fifth reset for one inbox is harassment.
// Fixed windows, held in this process like presence and the relay: one
// instance, and a restart forgives everybody.
type window struct {
	count int
	until time.Time
}

type limiter struct {
	mu   sync.Mutex
	hits map[string]*window
}

var limits = &limiter{hits: map[string]*window{}}

// true while key has attempts left in its window; otherwise how long to wait
func (l *limiter) allow(key string, most int, per time.Duration) (bool, time.Duration) {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	w := l.hits[key]
	if w == nil || now.After(w.until) {
		w = &window{until: now.Add(per)}
		l.hits[key] = w
	}
	w.count++
	if w.count > most {
		return false, time.Until(w.until)
	}
	return true, 0
}

func (l *limiter) sweep() {
	now := time.Now()
	l.mu.Lock()
	defer l.mu.Unlock()
	for key, w := range l.hits {
		if now.After(w.until) {
			delete(l.hits, key)
		}
	}
}

func init() {
	go func() {
		for range time.Tick(time.Minute) {
			limits.sweep()
		}
	}()
}

func privateAddress(raw string) bool {
	ip := net.ParseIP(strings.TrimSpace(raw))
	return ip == nil || ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsUnspecified()
}

// The address a limit is counted against. The peer is the visitor when the
// app faces the internet itself. Behind a proxy on a private address the
// peer is the proxy, and the visitor is the last address in X-Forwarded-For
// that is not private: the one the outermost proxy of ours wrote. A header
// from a public peer is that peer's own claim and is not read at all.
func clientIP(r *http.Request) string {
	peer, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		peer = r.RemoteAddr
	}
	if !privateAddress(peer) {
		return peer
	}
	chain := strings.Split(r.Header.Get("X-Forwarded-For"), ",")
	for i := len(chain) - 1; i >= 0; i-- {
		if hop := strings.TrimSpace(chain[i]); hop != "" && !privateAddress(hop) {
			return hop
		}
	}
	return peer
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
// page is asked for in the language its browser chose (api/tongue.go).
var Matcher = []string{"/*"}

func Middleware(next http.Handler) http.Handler {
	guarded := guardAPI(next)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if p := path.Clean(r.URL.Path); p == "/api" || strings.HasPrefix(p, "/api/") {
			guarded.ServeHTTP(w, r)
			return
		}
		next.ServeHTTP(w, inChosenLanguage(w, r))
	})
}

func guardAPI(next http.Handler) http.Handler {
	return withToken(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !secondStepGate(w, r) {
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
