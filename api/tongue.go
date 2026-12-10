package api

import (
	"log"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// The language of a page nobody is signed in on. It was the browser's alone
// (Accept-Language); since 0.8 a visitor can choose one, from the header of
// every public page, and the choice is kept in a cookie that wins over the
// browser's.
//
// There is one place a page's language is decided - the root layout's
// loader, from the person's own setting and then from Accept-Language - and
// one more is not added: the middleware puts the cookie's language where the
// browser's was, before anything reads it. The pages kept one shared copy for
// each language are found by the same header, so a visitor who chose
// Italian is handed the Italian copy, and nothing is rendered twice.
//
// For somebody who has an account it is the same choice as the one in their
// settings (users.language): choosing in a header while signed in sets it,
// choosing in the settings sets the cookie, signing up carries it into the
// new account, and signing out leaves it behind, so that the door they see
// next is in their language.
//
// SEAM borgo 1.4: if the framework comes to negotiate a page's language
// from a cookie itself (its i18n round), inChosenLanguage and the widened
// Matcher in api/limit.go give way to it; the cookie's name, the route and
// what they mean for an account stay.
const languageCookie = "piazza_lang"

// the language this browser was told to use, or "" when it was told nothing
func chosenLanguage(r *http.Request) string {
	c, err := r.Cookie(languageCookie)
	if err != nil || c.Value == "" || !languages[c.Value] {
		return ""
	}
	return c.Value
}

// served over https: the cookie then travels over nothing else
func overTLS(r *http.Request) bool {
	return r.TLS != nil || strings.EqualFold(r.Header.Get("X-Forwarded-Proto"), "https") || strings.HasPrefix(instance.publicURL, "https://")
}

// rememberLanguage keeps the choice in this browser for a year; "" forgets
// it, and the browser's own language is followed again. The cookie holds a
// language code and nothing about anybody
func rememberLanguage(w http.ResponseWriter, r *http.Request, code string) {
	c := &http.Cookie{Name: languageCookie, Value: code, Path: "/", MaxAge: 365 * 24 * 60 * 60, SameSite: http.SameSiteLaxMode, HttpOnly: true, Secure: overTLS(r)}
	if code == "" {
		c.MaxAge = -1
	}
	http.SetCookie(w, c)
}

// inChosenLanguage is a page request as the pages are to see it: asked for
// in the language this browser chose, when it chose one. The answer says it
// depends on the cookie, for any cache further out
func inChosenLanguage(w http.ResponseWriter, r *http.Request) *http.Request {
	if r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodPost {
		return r
	}
	w.Header().Add("Vary", "Cookie")
	code := chosenLanguage(r)
	if code == "" {
		return r
	}
	told := r.Clone(r.Context())
	told.Header.Set("Accept-Language", code)
	return told
}

// where to go back to after choosing: the page the choice was made on, when
// it is one of this server's
func backFrom(r *http.Request) string {
	from, err := url.Parse(r.Referer())
	if err != nil || from.Host != r.Host || !strings.HasPrefix(from.Path, "/") || strings.HasPrefix(from.Path, "/api/") {
		return "/"
	}
	// a browser reads /\host and /<tab>/host as //host, which is another
	// site: a path that starts with two separators, or holds a backslash or
	// a control character anywhere, is not gone back to
	if len(from.Path) > 1 && from.Path[1] == '/' {
		return "/"
	}
	for _, c := range from.Path {
		if c == '\\' || c < 0x20 || c == 0x7f {
			return "/"
		}
	}
	// as it was written in the address, never decoded: %2F stays %2F
	back := from.EscapedPath()
	if from.RawQuery != "" {
		back += "?" + from.RawQuery
	}
	return back
}

// followed from a page of this server, by what the browser itself says
func fromHere(r *http.Request) bool {
	if site := r.Header.Get("Sec-Fetch-Site"); site != "" {
		return site == "same-origin"
	}
	from, err := url.Parse(r.Referer())
	return err == nil && from.Host != "" && from.Host == r.Host
}

// A plain link, so that it works where no script runs: it keeps the choice
// and goes back to the page it was made on. It changes nothing but the
// language the pages are shown in, which is why a link may do it.
//
//borgo:route GET /api/language
func chooseLanguage(w http.ResponseWriter, r *http.Request) {
	if !throttleIP(w, r, "language", 60, time.Minute, "slow down a little") {
		return
	}
	code := r.URL.Query().Get("to")
	if code == "" || !languages[code] {
		fail(w, http.StatusBadRequest, "piazza is not written in that language yet")
		return
	}
	rememberLanguage(w, r, code)
	// somebody signed in chose for their account: the same setting as on
	// their own page, and the pages read it from the signed cookie. Only
	// when the link was followed on a page of this server: a link on
	// somebody else's page changes the language of nobody's account
	if me, ok := borgo.GetSession[Me](r); ok && !me.Script && fromHere(r) {
		if _, err := db.DB.ExecContext(r.Context(), `update users set language = $1 where id = $2`, code, me.UserID); err != nil {
			log.Printf("language: %v", err)
		} else {
			me.Lang = code
			if err := borgo.SetSession(w, me, auth.MaxAge); err != nil {
				log.Printf("reissue session: %v", err)
			}
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	http.Redirect(w, r, backFrom(r), http.StatusSeeOther)
}
