package api

import (
	"context"
	"log"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// How piazza looks to its person: a setting of the account, the same on
// every device they sign in on (users.theme, users.density, users.contrast).
//
//   - The theme - light, dark, or what the system says - is borgo's own
//     (theme.ts): the cookie borgo_theme, read by the front before a byte of
//     the page is written, so <html> says data-theme from the first paint.
//     On every page somebody signed in opens, inChosenTheme hands the front
//     their account's choice in that cookie, the way inChosenLanguage hands
//     it their language: a browser they never chose on is painted right the
//     first time, and stays so after they sign out.
//   - The fourth theme, and everybody's until they choose another, is the
//     hour's: dark at night, light by day, by the clock of whoever looks.
//     borgo knows only its three words, and the server does not know the
//     visitor's hour, so following the hour is choosing none of borgo's:
//     no borgo_theme cookie at all. borgo paints its default, "system", and
//     public/phase.js - in the head, before the first paint - sees no
//     choice in the cookie and writes data-paper, night or day, by the hour
//     it already keeps for the sky (style.scss; FRICTION F43).
//   - The density - comfortable, or compact - and more contrast are piazza's:
//     the frame of every page reads them on the server (pages/_layout.tsx,
//     LookOf) and writes them on itself, so they too are there before the
//     first paint.
//
// Choosing in the settings changes all three at once in the tab that chose,
// and is said to the person's other tabs and devices (the "look" event).

//borgo:type Theme "hour" | "light" | "dark" | "system"
type Theme string

//borgo:type Density "comfortable" | "compact"
type Density string

//borgo:type Contrast "system" | "more"
type Contrast string

type Look struct {
	// "hour" is dark at night and light by day, by the visitor's own clock;
	// "system" follows what the device says, light or dark
	Theme Theme `json:"theme"`
	// "compact" draws more messages on a screen: smaller faces, tighter lines
	Density Density `json:"density"`
	// "more" makes every word and line stronger; "system" does so only when
	// the device asks for more contrast
	Contrast Contrast `json:"contrast"`
}

var (
	themes    = map[Theme]bool{"hour": true, "light": true, "dark": true, "system": true}
	densities = map[Density]bool{"comfortable": true, "compact": true}
	contrasts = map[Contrast]bool{"system": true, "more": true}
)

// borgo's cookie: THEME_COOKIE in borgo-framework's theme.ts, which its
// front reads to paint the page
const themeCookie = "borgo_theme"

// a year, as borgo keeps it
const themeMaxAge = 31_536_000

func lookOf(ctx context.Context, userID int64) (Look, error) {
	var l Look
	err := db.DB.QueryRowContext(ctx, `select theme, density, contrast from users where id = $1`, userID).Scan(&l.Theme, &l.Density, &l.Contrast)
	return l, err
}

// the render service's question, for the frame of every page: how this
// person wants piazza to look (pages/_layout.tsx)
//
//borgo:export
func LookOf(ctx context.Context, userID int64) (*Look, error) {
	l, err := lookOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	return &l, nil
}

// keepTheme writes borgo's cookie in this browser: not HttpOnly, as borgo
// writes it, since the page that flips the theme writes the same cookie.
// The hour's is no cookie: the one there was is taken away
func keepTheme(w http.ResponseWriter, r *http.Request, theme Theme) {
	if theme == "hour" {
		http.SetCookie(w, &http.Cookie{Name: themeCookie, Value: "", Path: "/", MaxAge: -1, SameSite: http.SameSiteLaxMode, Secure: overTLS(r)})
		return
	}
	http.SetCookie(w, &http.Cookie{Name: themeCookie, Value: string(theme), Path: "/", MaxAge: themeMaxAge, SameSite: http.SameSiteLaxMode, Secure: overTLS(r)})
}

// borgoTheme is whether a cookie's value is one of borgo's three words:
// anything else borgo paints as its default, as it does no cookie
// (themeFromCookie in theme.ts, pageTheme in isr.go)
func borgoTheme(value string) bool {
	return value == "light" || value == "dark" || value == "system"
}

// withCookie is a Cookie header with one cookie set to a value, every other
// cookie as it was; an empty value leaves the cookie out
func withCookie(headers []string, name, value string) string {
	var kept []string
	for _, header := range headers {
		for _, part := range strings.Split(header, ";") {
			part = strings.TrimSpace(part)
			if part == "" {
				continue
			}
			if n, _, _ := strings.Cut(part, "="); strings.TrimSpace(n) == name {
				continue
			}
			kept = append(kept, part)
		}
	}
	if value != "" {
		kept = append(kept, name+"="+value)
	}
	return strings.Join(kept, "; ")
}

// inChosenTheme is a page request painted in the theme its person chose for
// their account, when they are signed in: borgo's front reads the theme
// from its cookie, so the request it reads carries the account's, and the
// browser is told to keep it. A file, an asset, a script with a token and
// a visitor nobody signed in are left as they came
func inChosenTheme(w http.ResponseWriter, r *http.Request) *http.Request {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return r
	}
	if strings.Contains(path.Base(path.Clean(r.URL.Path)), ".") {
		return r
	}
	me, ok := borgo.GetSession[Me](r)
	if !ok || me.Script {
		return r
	}
	l, err := lookOf(r.Context(), me.UserID)
	if err != nil || !themes[l.Theme] {
		return r
	}
	held, err := r.Cookie(themeCookie)
	switch {
	case err == nil && held.Value == string(l.Theme):
		return r
	case l.Theme == "hour" && (err != nil || !borgoTheme(held.Value)):
		// none of borgo's words: its default is painted, and phase.js
		// follows the hour over it
		return r
	}
	keepTheme(w, r, l.Theme)
	painted := r.Clone(r.Context())
	said := string(l.Theme)
	if l.Theme == "hour" {
		said = ""
	}
	if cookie := withCookie(r.Header.Values("Cookie"), themeCookie, said); cookie != "" {
		painted.Header.Set("Cookie", cookie)
	} else {
		painted.Header.Del("Cookie")
	}
	return painted
}

//borgo:route PUT /api/profile/look
func setLook(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if !throttleUser(w, me.UserID, "look", 60, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[Look](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	switch {
	case !themes[in.Theme]:
		failField(w, http.StatusBadRequest, "theme", "a theme is the hour's, light, dark or the system's")
		return
	case !densities[in.Density]:
		failField(w, http.StatusBadRequest, "density", "the messages are comfortable or compact")
		return
	case !contrasts[in.Contrast]:
		failField(w, http.StatusBadRequest, "contrast", "more contrast is on, or the system's")
		return
	}
	var before Look
	if err := db.DB.QueryRowContext(r.Context(),
		`update users u set theme = $2, density = $3, contrast = $4 from (select theme, density, contrast from users where id = $1 for update) old
		  where u.id = $1 returning old.theme, old.density, old.contrast`,
		me.UserID, in.Theme, in.Density, in.Contrast).Scan(&before.Theme, &before.Density, &before.Contrast); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	keepTheme(w, r, in.Theme)
	// the person's other tabs and devices take it at once; a tab that only
	// said again what it was already told tells nobody
	if before != in {
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", me.UserID), "look", in); err != nil {
			log.Printf("push look: %v", err)
		}
	}
	borgo.JSON(w, http.StatusOK, in)
}
