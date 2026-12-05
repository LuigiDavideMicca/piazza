package linkpreview

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPublicIsTheOpenInternetAndNothingElse(t *testing.T) {
	for _, private := range []string{
		"127.0.0.1", "127.8.8.8", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254",
		"100.64.0.1", "0.0.0.0", "224.0.0.1", "255.255.255.255", "198.18.0.1", "192.0.2.1",
		"::1", "::", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "2001:db8::1",
		"::ffff:127.0.0.1", "::ffff:10.0.0.1", "::ffff:169.254.169.254", "64:ff9b::a00:1", "2002:7f00:1::1",
	} {
		if Public(net.ParseIP(private)) {
			t.Errorf("%s is fetched", private)
		}
	}
	for _, public := range []string{"1.1.1.1", "8.8.8.8", "93.184.216.34", "2606:4700:4700::1111", "172.32.0.1", "100.128.0.1"} {
		if !Public(net.ParseIP(public)) {
			t.Errorf("%s is refused", public)
		}
	}
	if Public(nil) {
		t.Error("no address at all is fetched")
	}
}

func page(body string) *httptest.Server {
	return httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Write([]byte(body))
	}))
}

// a server on this machine is what an attacker's link names: refused by
// the fetcher as it ships, whatever the address is written as
func TestAServerOnThisMachineIsNotFetched(t *testing.T) {
	srv := page(`<title>the admin panel</title>`)
	defer srv.Close()
	_, port, _ := net.SplitHostPort(srv.Listener.Addr().String())
	var f Fetcher
	for _, address := range []string{
		srv.URL,
		"http://localhost:" + port,
		"http://127.1:" + port,
		"http://[::1]:" + port,
		"http://0x7f000001:" + port,
		"http://2130706433:" + port,
		"http://[::ffff:127.0.0.1]:" + port,
		"http://127.0.0.1",
		"http://169.254.169.254/latest/meta-data/",
		"http://10.0.0.1/",
		"http://user:pass@example.com/",
		"file:///etc/passwd",
		"gopher://example.com/",
		"ftp://example.com/",
		"http://",
	} {
		if p, err := f.Fetch(context.Background(), address); err == nil {
			t.Errorf("%s was fetched: %+v", address, p)
		}
	}
}

// a public page that sends the fetcher to a private address is followed
// to the door and no further
func TestARedirectToAPrivateAddressIsNotFollowed(t *testing.T) {
	inner := page(`<title>the database console</title>`)
	defer inner.Close()
	outer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, inner.URL, http.StatusFound)
	}))
	defer outer.Close()
	outerIP := net.ParseIP("127.0.0.1")
	_, innerPort, _ := net.SplitHostPort(inner.Listener.Addr().String())
	// the first hop is allowed as a test's server is; the second is judged
	// by port, which is all that tells the two apart on one machine
	hops := 0
	f := Fetcher{Allow: func(ip net.IP) bool {
		hops++
		return ip.Equal(outerIP) && hops == 1
	}}
	_, err := f.Fetch(context.Background(), outer.URL)
	if err == nil || !errors.Is(err, ErrRefused) {
		t.Fatalf("followed into %s: %v", innerPort, err)
	}
}

func TestFetchReadsWhatAPageSaysOfItself(t *testing.T) {
	allowAll := Fetcher{Allow: func(net.IP) bool { return true }}
	srv := page(`<!doctype html><html><head>
		<meta content="A plan for Friday" property="og:title">
		<meta name=description content='What we do &amp; when'>
		<meta property="og:site_name" content="The Paper">
		<title>ignored when og:title is there</title></head><body><meta property="og:title" content="in the body"></body></html>`)
	defer srv.Close()
	p, err := allowAll.Fetch(context.Background(), srv.URL+"/a?b=c")
	if err != nil {
		t.Fatal(err)
	}
	if p.Title != "A plan for Friday" || p.Description != "What we do & when" || p.Site != "The Paper" || p.URL != srv.URL+"/a?b=c" {
		t.Fatalf("%+v", p)
	}

	// not a page, an error status, a page that says nothing: no card
	for name, h := range map[string]http.HandlerFunc{
		"an image": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "image/png")
			w.Write([]byte("<title>x</title>"))
		},
		"a 404": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			w.WriteHeader(404)
			w.Write([]byte("<title>x</title>"))
		},
		"nothing said": func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html")
			w.Write([]byte("<p>hello</p>"))
		},
		"no content type": func(w http.ResponseWriter, r *http.Request) {
			w.Header()["Content-Type"] = nil
			w.Write([]byte("\x00\x01binary"))
		},
	} {
		s := httptest.NewServer(h)
		if p, err := allowAll.Fetch(context.Background(), s.URL); err == nil {
			t.Errorf("%s made a card: %+v", name, p)
		}
		s.Close()
	}

	// a page without end is read to its limit and no further
	endless := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html")
		w.Write([]byte("<title>Endless</title>"))
		chunk := []byte(strings.Repeat("x", 64<<10))
		for i := 0; i < 400; i++ {
			if _, err := w.Write(chunk); err != nil {
				return
			}
		}
	}))
	defer endless.Close()
	if p, err := allowAll.Fetch(context.Background(), endless.URL); err != nil || p.Title != "Endless" {
		t.Errorf("a long page: %+v %v", p, err)
	}
}

func TestParseKeepsTextAndNoMarkup(t *testing.T) {
	p := Parse(`<head><title>  Tom &amp; Jerry
		&lt;script&gt;alert(1)&lt;/script&gt; </title>
		<meta name="description" content="` + strings.Repeat("long ", 200) + `"></head>`)
	if p.Title != "Tom & Jerry <script>alert(1)</script>" {
		t.Errorf("title %q", p.Title)
	}
	if n := len([]rune(p.Description)); n > maxText || !strings.HasSuffix(p.Description, "…") {
		t.Errorf("description of %d runes", n)
	}
	if got := Parse(`<title>a` + "\x00\x1b[2J" + `b</title>`).Title; strings.ContainsAny(got, "\x00\x1b") {
		t.Errorf("control characters kept: %q", got)
	}
	if got := Parse("<title>\xff\xfe broken</title>").Title; got != "broken" {
		t.Errorf("invalid utf-8: %q", got)
	}
	if got := Parse(`<meta property="og:title" content="">` + `<title>fallback</title>`).Title; got != "fallback" {
		t.Errorf("an empty og:title: %q", got)
	}
}

func TestLinksAreWhatAMessagePointsAtAndNotWhatItShows(t *testing.T) {
	for body, want := range map[string]string{
		"see https://a.example/x, and https://b.example.":             "https://a.example/x https://b.example",
		"twice https://a.example https://a.example":                   "https://a.example",
		"in code `curl https://a.example` but https://b.example":      "https://b.example",
		"```\nhttps://a.example\n```\nhttps://b.example":              "https://b.example",
		"an unclosed ` tick https://a.example":                        "https://a.example",
		"three https://a.example https://b.example https://c.example": "https://a.example https://b.example",
		"none here, ftp://a.example":                                  "",
	} {
		if got := strings.Join(Links(body, 2), " "); got != want {
			t.Errorf("%q: %q, want %q", body, got, want)
		}
	}
}
