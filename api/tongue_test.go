package api

import (
	"net/http/httptest"
	"testing"
)

// The link that sets a language goes back to the page it was on, when that
// is a page of this server, and to the front page for anything else: no
// address written into a Referer takes a reader to another site.
func TestLanguageGoesBackToThisServerOnly(t *testing.T) {
	for referer, want := range map[string]string{
		"http://chat.example/about":                    "/about",
		"http://chat.example/w/acme/search?q=a%20b":    "/w/acme/search?q=a%20b",
		"http://chat.example/caf%C3%A9":                "/caf%C3%A9",
		"":                                             "/",
		"http://evil.example/about":                    "/",
		"http://chat.example/api/admin/settings":       "/",
		"http://chat.example//evil.example":            "/",
		"http://chat.example/%5Cevil.example":          "/",
		"http://chat.example/%5C%5Cevil.example":       "/",
		"http://chat.example/%2Fevil.example":          "/",
		"http://chat.example/%09/evil.example":         "/",
		"http://chat.example/%0A/evil.example":         "/",
		"http://chat.example/a%5C..%5Cb":               "/",
		"http://chat.example/a%0D%0ASet-Cookie:%20x=1": "/",
	} {
		r := httptest.NewRequest("GET", "http://chat.example/api/language?to=it", nil)
		if referer != "" {
			r.Header.Set("Referer", referer)
		}
		if got := backFrom(r); got != want {
			t.Errorf("from %q: back to %q, want %q", referer, got, want)
		}
	}
}
