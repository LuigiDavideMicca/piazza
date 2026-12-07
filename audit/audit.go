// Package audit is what the security log may hold, apart from the database
// that holds it: an address cut to its network, a browser named by its family,
// words cleaned of anything that looks like a secret, and a row written out as
// CSV that a spreadsheet will not run.
//
// The rule, which every line of the log keeps: nothing in it is a secret (a
// password, a code, a token, a webhook's address, a session's id), nothing in
// it is what somebody said (a message, a file), and no address in it is whole.
// Handlers hand over names and fixed words; what they hand over passes through
// Clean all the same, so a slip in one of them is caught here, and the tests
// beside this file say so.
package audit

import (
	"encoding/csv"
	"io"
	"net"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

// Network is an address cut to its network, as the access log cuts it: the
// first three parts of an IPv4 address (/24), the first three groups of an
// IPv6 one (/48). Enough to tell a person's home from another country, not
// enough to name the house. Anything that is not an address is "".
func Network(raw string) string {
	raw = strings.TrimSpace(raw)
	if host, _, err := net.SplitHostPort(raw); err == nil {
		raw = host
	}
	// a zone names an interface of this machine, never a visitor
	if at := strings.IndexByte(raw, '%'); at >= 0 {
		raw = raw[:at]
	}
	ip := net.ParseIP(raw)
	if ip == nil {
		return ""
	}
	if v4 := ip.To4(); v4 != nil {
		return v4.Mask(net.CIDRMask(24, 32)).String() + "/24"
	}
	return ip.Mask(net.CIDRMask(48, 128)).String() + "/48"
}

// Agent is what a browser says it is, in the few words a person recognises:
// "Firefox on Windows", "Safari on iOS", "curl". Never what it said: that is
// as long and as particular as a fingerprint, and whoever sends it chooses
// every byte. The answer is always one of the names below, or "".
func Agent(ua string) string {
	var name string
	switch {
	case strings.Contains(ua, "Edg/") || strings.Contains(ua, "EdgA/") || strings.Contains(ua, "EdgiOS/"):
		name = "Edge"
	case strings.Contains(ua, "OPR/") || strings.Contains(ua, "Opera"):
		name = "Opera"
	case strings.Contains(ua, "Firefox/") || strings.Contains(ua, "FxiOS/"):
		name = "Firefox"
	case strings.Contains(ua, "Chrome/") || strings.Contains(ua, "CriOS/") || strings.Contains(ua, "Chromium/"):
		name = "Chrome"
	case strings.Contains(ua, "Safari/") || strings.Contains(ua, "AppleWebKit/"):
		name = "Safari"
	case strings.HasPrefix(ua, "curl/"):
		return "curl"
	case strings.HasPrefix(ua, "Wget/"):
		return "Wget"
	case strings.HasPrefix(ua, "python-requests/") || strings.HasPrefix(ua, "Python-urllib/") || strings.HasPrefix(ua, "python-httpx/") || strings.HasPrefix(ua, "aiohttp/"):
		return "Python"
	case strings.HasPrefix(ua, "Go-http-client/"):
		return "Go"
	case strings.HasPrefix(ua, "node") || strings.HasPrefix(ua, "undici") || strings.HasPrefix(ua, "axios/"):
		return "Node"
	case strings.HasPrefix(ua, "Bun/"):
		return "Bun"
	}
	var system string
	switch {
	case strings.Contains(ua, "iPhone") || strings.Contains(ua, "iPad") || strings.Contains(ua, "iPod"):
		system = "iOS"
	case strings.Contains(ua, "Android"):
		system = "Android"
	case strings.Contains(ua, "Windows"):
		system = "Windows"
	case strings.Contains(ua, "CrOS"):
		system = "ChromeOS"
	case strings.Contains(ua, "Mac OS X") || strings.Contains(ua, "Macintosh"):
		system = "macOS"
	case strings.Contains(ua, "Linux"):
		system = "Linux"
	}
	switch {
	case name != "" && system != "":
		return name + " on " + system
	case name != "":
		return name
	}
	return system
}

var (
	// the shapes a secret of piazza's takes: a token (pz_ and hex), a webhook's
	// address or a session's id (a long run of hex), what an authenticator
	// app shares (a long run of base32), a recovery code (four groups of
	// four), and six or more digits in a row (a code from the app)
	secretShapes = []*regexp.Regexp{
		regexp.MustCompile(`pz_[0-9A-Za-z]+`),
		regexp.MustCompile(`/api/hooks/[^\s]+`),
		regexp.MustCompile(`[0-9A-Fa-f]{16,}`),
		regexp.MustCompile(`[A-Z2-7]{16,}`),
		regexp.MustCompile(`\b[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}-[A-Z2-7]{4}\b`),
		regexp.MustCompile(`\b\d{6,}\b`),
	}
	addressish = regexp.MustCompile(`[0-9A-Fa-f:.%\[\]]{7,}`)
)

// Hidden is what stands where Clean took something out.
const Hidden = "[hidden]"

// Clean is the last thing a line's words pass before they are kept: a target
// or a reason, as a handler wrote it. Up to most bytes of valid text on one
// line; whatever has the shape of a secret, hidden; any whole address, cut to
// its network. What is left is what the handler meant to say, which was a
// name and never one of these.
func Clean(s string, most int) string {
	s = strings.ToValidUTF8(s, "")
	s = strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || r == ' ' || r == ' ' {
			return ' '
		}
		return r
	}, s)
	for _, shape := range secretShapes {
		s = shape.ReplaceAllString(s, Hidden)
	}
	s = addressish.ReplaceAllStringFunc(s, func(found string) string {
		bare := strings.Trim(found, "[]")
		if net.ParseIP(strings.SplitN(bare, "%", 2)[0]) == nil {
			if host, _, err := net.SplitHostPort(found); err != nil || net.ParseIP(host) == nil {
				return found
			}
		}
		return Network(bare)
	})
	s = strings.TrimSpace(s)
	if len(s) > most {
		s = s[:most]
		for !utf8.ValidString(s) {
			s = s[:len(s)-1]
		}
	}
	return s
}

// Cell is one value of a CSV row made safe to open: a spreadsheet runs a cell
// that begins with = + - @ (or a tab or a return before one of them) as a
// formula, and a name somebody chose can begin with any of them. Such a cell
// is begun with an apostrophe, which the spreadsheet shows as text.
func Cell(s string) string {
	if s == "" {
		return s
	}
	switch s[0] {
	case '=', '+', '-', '@', '\t', '\r', '\n':
		return "'" + s
	}
	return s
}

// CSV writes rows, every cell through Cell. Quoting a comma or a quote is
// encoding/csv's; what a spreadsheet does with the cell is Cell's.
type CSV struct{ w *csv.Writer }

func NewCSV(w io.Writer) *CSV { return &CSV{w: csv.NewWriter(w)} }

func (c *CSV) Row(cells ...string) error {
	safe := make([]string, len(cells))
	for i, cell := range cells {
		safe[i] = Cell(cell)
	}
	return c.w.Write(safe)
}

func (c *CSV) Flush() error {
	c.w.Flush()
	return c.w.Error()
}
