package scim

import "testing"

func FuzzAttackFilter(f *testing.F) {
	f.Add(`userName eq "ada@example.com" and emails[type eq "work"].value eq "x"`)
	f.Fuzz(func(t *testing.T, raw string) {
		fl, err := ParseFilter(raw)
		if err != nil {
			return
		}
		for _, c := range fl {
			c.Matches("a", "B")
		}
	})
}
