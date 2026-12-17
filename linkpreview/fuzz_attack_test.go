package linkpreview

import "testing"

func FuzzAttackParse(f *testing.F) {
	f.Add(`<head><meta property="og:title" content="a"><title>t</title></head>`)
	f.Fuzz(func(t *testing.T, page string) {
		p := Parse(page)
		for _, s := range []string{p.Title, p.Description, p.Site} {
			for _, r := range s {
				if r < 0x20 {
					t.Fatalf("control character kept: %q", s)
				}
			}
		}
		Links(page, 2)
	})
}
