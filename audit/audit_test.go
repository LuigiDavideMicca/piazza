package audit

import (
	"bytes"
	"strings"
	"testing"
)

func TestNetwork(t *testing.T) {
	for raw, want := range map[string]string{
		"203.0.113.77":                  "203.0.113.0/24",
		"203.0.113.77:51234":            "203.0.113.0/24",
		" 198.51.100.1 ":                "198.51.100.0/24",
		"::ffff:203.0.113.9":            "203.0.113.0/24",
		"2001:db8:abcd:12:34::1":        "2001:db8:abcd::/48",
		"[2001:db8:abcd:12::1]:443":     "2001:db8:abcd::/48",
		"fe80::1%eth0":                  "fe80::/48",
		"127.0.0.1":                     "127.0.0.0/24",
		"":                              "",
		"not an address":                "",
		"203.0.113.77, 198.51.100.1":    "",
		"=HYPERLINK(\"http://x\",\"\")": "",
	} {
		if got := Network(raw); got != want {
			t.Errorf("Network(%q) = %q; want %q", raw, got, want)
		}
	}
}

func TestAgent(t *testing.T) {
	for ua, want := range map[string]string{
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0":                                                       "Firefox on Windows",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1": "Chrome on iOS",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15":                  "Safari on macOS",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0":                  "Edge on Windows",
		"Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36":                               "Chrome on Android",
		"curl/8.5.0":                    "curl",
		"python-requests/2.32":          "Python",
		"":                              "",
		"=cmd|' /C calc'!A0":            "",
		"<script>alert(1)</script>":     "",
		"Firefox/1 =1+1 \"; drop table": "Firefox",
	} {
		if got := Agent(ua); got != want {
			t.Errorf("Agent(%q) = %q; want %q", ua, got, want)
		}
	}
}

// The rule of the log: whatever a handler hands over, no secret and no whole
// address comes out.
func TestCleanKeepsNoSecret(t *testing.T) {
	secrets := []string{
		"pz_0123456789abcdef0123456789abcdef0123456789abcdef",                            // a bot's token
		"http://chat.example/api/hooks/9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822c", // a webhook's address
		"9f86d081884c7d659a2feaa0c55ad015",                                               // a session's id
		"JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP",                                               // what an authenticator app shares
		"ABCD-EFGH-IJKL-MNOP",                                                            // a recovery code
		"123456",                                                                         // six digits from the app
	}
	for _, secret := range secrets {
		got := Clean("bot "+secret+" made", 300)
		if strings.Contains(got, secret) || !strings.Contains(got, Hidden) {
			t.Errorf("Clean kept a secret: %q", got)
		}
	}
	for raw, want := range map[string]string{
		"signed in from 203.0.113.77":          "signed in from 203.0.113.0/24",
		"from 203.0.113.77:8080 again":         "from 203.0.113.0/24 again",
		"from 2001:db8:abcd:12:34::1 at night": "from 2001:db8:abcd::/48 at night",
		"@ada is now admin":                    "@ada is now admin",
		"#general (public)":                    "#general (public)",
		"messages are kept 365 days":           "messages are kept 365 days",
		"two\nlines\rand more":                 "two lines and more",
		"a\x00b":                               "a b",
	} {
		if got := Clean(raw, 300); got != want {
			t.Errorf("Clean(%q) = %q; want %q", raw, got, want)
		}
	}
	if got := Clean(strings.Repeat("è", 200), 301); len(got) > 301 || !strings.HasPrefix(strings.Repeat("è", 200), got) {
		t.Errorf("Clean cut a letter in half: %q", got)
	}
}

func TestCSVRunsNoFormula(t *testing.T) {
	var out bytes.Buffer
	c := NewCSV(&out)
	for _, cell := range []string{"=1+1", "+SUM(A1)", "-2+3", "@cmd", "\t=1", "\r=1", "plain", `say "hi", then`} {
		if err := c.Row(cell); err != nil {
			t.Fatal(err)
		}
	}
	if err := c.Flush(); err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(strings.TrimSpace(out.String()), "\n") {
		line = strings.TrimPrefix(strings.TrimSpace(line), `"`)
		if line == "" {
			continue
		}
		if strings.ContainsAny(line[:1], "=+-@\t\r") {
			t.Errorf("a cell a spreadsheet would run: %q", line)
		}
	}
	if !strings.Contains(out.String(), `"say ""hi"", then"`) {
		t.Errorf("a comma and a quote were not quoted: %q", out.String())
	}
}
