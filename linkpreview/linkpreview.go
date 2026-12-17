// Package linkpreview reads what a web page says of itself - a title, a
// line of description, the site's name - for the card under a link.
//
// The server fetches an address a member typed, so the address is hostile
// until shown otherwise: it may name this machine, the database beside it,
// or a cloud's metadata service. What is fetched is decided at the socket:
// the address a name resolves to is checked, and that address is the one
// dialled, so a name cannot answer one thing to the check and another to
// the connection.
package linkpreview

import (
	"context"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

type Preview struct {
	URL         string `json:"url"`
	Title       string `json:"title"`
	Description string `json:"description"`
	Site        string `json:"site"`
}

const (
	maxPage      = 256 << 10
	maxRedirects = 3
	maxTitle     = 200
	maxText      = 300
)

var ErrRefused = errors.New("linkpreview: that address is not fetched")

var blocked = func() []*net.IPNet {
	var out []*net.IPNet
	for _, cidr := range []string{
		"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
		"192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24",
		"203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4",
		"::/128", "::1/128", "64:ff9b::/96", "64:ff9b:1::/48", "100::/64", "2001::/23", "2001:db8::/32", "2002::/16",
		"fc00::/7", "fe80::/10", "ff00::/8",
	} {
		_, n, err := net.ParseCIDR(cidr)
		if err != nil {
			panic(err)
		}
		out = append(out, n)
	}
	return out
}()

// Public reports whether an address is one on the open internet: not this
// machine, not a private or link-local network, not a range that maps onto
// one, not a range kept for documentation or for later.
func Public(ip net.IP) bool {
	if ip == nil {
		return false
	}
	// ::ffff:10.0.0.1 is 10.0.0.1
	if four := ip.To4(); four != nil {
		ip = four
	}
	for _, n := range blocked {
		if n.Contains(ip) {
			return false
		}
	}
	return true
}

// Fetcher reads previews. The zero value is ready and fetches only public
// addresses; Allow replaces that judgment, for a test's own server.
type Fetcher struct {
	Allow   func(net.IP) bool
	Timeout time.Duration
}

func (f *Fetcher) allow(ip net.IP) bool {
	if f.Allow != nil {
		return f.Allow(ip)
	}
	return Public(ip)
}

// Client is an http client that connects only where this fetcher is allowed
// to: for whatever else must call an address somebody typed.
func (f *Fetcher) Client() *http.Client { return f.client() }

func (f *Fetcher) client() *http.Client {
	dialer := &net.Dialer{Timeout: 4 * time.Second}
	transport := &http.Transport{
		// no proxy from the environment: the check is of the address this
		// process dials
		Proxy: nil,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			host, port, err := net.SplitHostPort(addr)
			if err != nil {
				return nil, err
			}
			if port != "80" && port != "443" && f.Allow == nil {
				return nil, fmt.Errorf("%w: port %s", ErrRefused, port)
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			for _, ip := range ips {
				if !f.allow(ip.IP) {
					// one private answer among public ones refuses the name
					return nil, fmt.Errorf("%w: %s resolves to %s", ErrRefused, host, ip.IP)
				}
			}
			var last error
			for _, ip := range ips {
				conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.IP.String(), port))
				if err == nil {
					return conn, nil
				}
				last = err
			}
			if last == nil {
				last = fmt.Errorf("%w: %s has no address", ErrRefused, host)
			}
			return nil, last
		},
		TLSHandshakeTimeout:    4 * time.Second,
		ResponseHeaderTimeout:  4 * time.Second,
		MaxResponseHeaderBytes: 32 << 10,
		DisableKeepAlives:      true,
	}
	timeout := f.Timeout
	if timeout == 0 {
		timeout = 6 * time.Second
	}
	return &http.Client{
		Transport: transport,
		Timeout:   timeout,
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			if len(via) > maxRedirects {
				return fmt.Errorf("%w: too many redirects", ErrRefused)
			}
			return fetchable(req.URL)
		},
	}
}

func fetchable(u *url.URL) error {
	if u.Scheme != "http" && u.Scheme != "https" {
		return fmt.Errorf("%w: scheme %q", ErrRefused, u.Scheme)
	}
	if u.User != nil {
		return fmt.Errorf("%w: credentials in the address", ErrRefused)
	}
	if u.Hostname() == "" {
		return fmt.Errorf("%w: no host", ErrRefused)
	}
	return nil
}

// Fetch reads one page and what it says of itself. An address that is not
// a public web page, a page that is not html, or one that says nothing, is
// an error: there is no card to show.
func (f *Fetcher) Fetch(ctx context.Context, raw string) (Preview, error) {
	u, err := url.Parse(raw)
	if err != nil {
		return Preview{}, fmt.Errorf("%w: %v", ErrRefused, err)
	}
	if err := fetchable(u); err != nil {
		return Preview{}, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return Preview{}, err
	}
	req.Header.Set("User-Agent", "piazza-link-preview/1 (+https://github.com/LuigiDavideMicca/piazza)")
	req.Header.Set("Accept", "text/html,application/xhtml+xml;q=0.9")
	req.Header.Set("Accept-Language", "en")
	res, err := f.client().Do(req)
	if err != nil {
		return Preview{}, err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return Preview{}, fmt.Errorf("linkpreview: %s answered %d", u.Host, res.StatusCode)
	}
	kind := strings.ToLower(res.Header.Get("Content-Type"))
	if !strings.HasPrefix(kind, "text/html") && !strings.HasPrefix(kind, "application/xhtml+xml") {
		return Preview{}, fmt.Errorf("linkpreview: %s is %q, not a page", u.Host, kind)
	}
	page, err := io.ReadAll(io.LimitReader(res.Body, maxPage))
	if err != nil && len(page) == 0 {
		return Preview{}, err
	}
	p := Parse(string(page))
	if p.Title == "" {
		return Preview{}, fmt.Errorf("linkpreview: %s says nothing of itself", u.Host)
	}
	p.URL = raw
	if p.Site == "" {
		p.Site = strings.TrimPrefix(res.Request.URL.Hostname(), "www.")
	}
	return p, nil
}

var (
	metaTag  = regexp.MustCompile(`(?is)<meta\b([^>]*)>`)
	attrPair = regexp.MustCompile(`(?is)([a-z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))`)
	titleTag = regexp.MustCompile(`(?is)<title\b[^>]*>(.*?)</title>`)
	spaces   = regexp.MustCompile(`\s+`)
	headEnd  = regexp.MustCompile(`(?i)</head>`)
)

// Parse reads the title, description and site name a page declares: its
// Open Graph tags first, then the plain ones. What comes out is text - tags
// are not kept, entities are decoded once, and it is cut to a card's length.
func Parse(page string) Preview {
	// a page's head is where this lives; a body full of markup is not read
	// found without changing a byte: strings.ToLower turns each byte that
	// is not UTF-8 into three, and an index in the lowered copy is then
	// past the end of the page (I9 of the attack round)
	if at := headEnd.FindStringIndex(page); at != nil && at[0] > 0 {
		page = page[:at[0]]
	}
	found := map[string]string{}
	for _, m := range metaTag.FindAllStringSubmatch(page, 200) {
		var name, content string
		for _, a := range attrPair.FindAllStringSubmatch(m[1], 12) {
			value := a[2] + a[3] + a[4]
			switch strings.ToLower(a[1]) {
			case "property", "name":
				name = strings.ToLower(strings.TrimSpace(value))
			case "content":
				content = value
			}
		}
		if name != "" && content != "" && found[name] == "" {
			found[name] = content
		}
	}
	first := func(names ...string) string {
		for _, n := range names {
			if v := clean(found[n]); v != "" {
				return v
			}
		}
		return ""
	}
	p := Preview{
		Title:       first("og:title", "twitter:title"),
		Description: first("og:description", "twitter:description", "description"),
		Site:        first("og:site_name", "application-name"),
	}
	if p.Title == "" {
		if m := titleTag.FindStringSubmatch(page); m != nil {
			p.Title = clean(m[1])
		}
	}
	p.Title, p.Description, p.Site = cut(p.Title, maxTitle), cut(p.Description, maxText), cut(p.Site, 80)
	return p
}

func clean(s string) string {
	s = strings.ToValidUTF8(s, "")
	s = html.UnescapeString(s)
	// what is left of a tag after decoding is still not markup to anybody:
	// it is shown as text. Control characters are not shown at all
	s = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, s)
	return strings.TrimSpace(spaces.ReplaceAllString(s, " "))
}

func cut(s string, most int) string {
	if utf8.RuneCountInString(s) <= most {
		return s
	}
	return strings.TrimSpace(string([]rune(s)[:most-1])) + "…"
}

var linkRe = regexp.MustCompile(`https?://[^\s<>"]+`)

// Links is the addresses a message points at, in order, each once, up to
// most. What is inside a code span or a fenced block is shown to be read,
// not followed, and is left out.
func Links(body string, most int) []string {
	var out []string
	seen := map[string]bool{}
	fenced := false
	for _, line := range strings.Split(body, "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "```") {
			fenced = !fenced
			continue
		}
		if fenced {
			continue
		}
		parts := strings.Split(line, "`")
		for i, part := range parts {
			// odd pieces are between two backticks - unless the last tick
			// was never closed, and then the piece is plain text
			if i%2 == 1 && i < len(parts)-1 {
				continue
			}
			for _, raw := range linkRe.FindAllString(part, 20) {
				link := strings.TrimRight(raw, ".,;:!?)*_~")
				if seen[link] {
					continue
				}
				seen[link] = true
				if out = append(out, link); len(out) == most {
					return out
				}
			}
		}
	}
	return out
}
