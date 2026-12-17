package policy

import (
	"testing"
	"time"
)

func TestParseSignin(t *testing.T) {
	for raw, want := range map[string]Signin{"password": Password, "provider": Provider, " Provider ": Provider} {
		if got, err := ParseSignin(raw); err != nil || got != want {
			t.Errorf("ParseSignin(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
	// a typo is not "password", and neither is nothing at all: the default is env.ts's to give
	for _, raw := range []string{"", "sso", "oidc", "both", "off", "provider,password"} {
		if got, err := ParseSignin(raw); err == nil {
			t.Errorf("ParseSignin(%q) = %q; want it refused", raw, got)
		}
	}
}

func TestParsePasskeys(t *testing.T) {
	for raw, want := range map[string]Passkeys{"sign-in": PasskeySignIn, "second-step": PasskeySecondStep, " Second-Step ": PasskeySecondStep} {
		if got, err := ParsePasskeys(raw); err != nil || got != want {
			t.Errorf("ParsePasskeys(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
	// a typo is not "sign-in": the looser reading is never the one guessed
	for _, raw := range []string{"", "on", "off", "second step", "2fa", "signin"} {
		if got, err := ParsePasskeys(raw); err == nil {
			t.Errorf("ParsePasskeys(%q) = %q; want it refused", raw, got)
		}
	}
}

func TestParseLength(t *testing.T) {
	for raw, want := range map[string]time.Duration{"30m": 30 * time.Minute, "12h": 12 * time.Hour, "14d": 14 * 24 * time.Hour, " 2D ": 48 * time.Hour} {
		if got, err := ParseLength("X", raw, false); err != nil || got != want {
			t.Errorf("ParseLength(%q) = %v, %v; want %v", raw, got, err, want)
		}
	}
	for _, raw := range []string{"", "off", "0", "14", "d", "-3d", "1.5h", "3w", "10s", "14days", "1e3m"} {
		if got, err := ParseLength("X", raw, false); err == nil {
			t.Errorf("ParseLength(%q) = %v; want it refused", raw, got)
		}
	}
	for _, raw := range []string{"off", "OFF", "0"} {
		if got, err := ParseLength("X", raw, true); err != nil || got != 0 {
			t.Errorf("ParseLength(%q, orOff) = %v, %v; want no length", raw, got, err)
		}
	}
}

func TestSessionsCheck(t *testing.T) {
	day := 24 * time.Hour
	for _, ok := range []Sessions{{Lifetime: 14 * day}, {Lifetime: time.Hour, Idle: 5 * time.Minute}, {Lifetime: day, Idle: day}} {
		if err := ok.Check(); err != nil {
			t.Errorf("%+v: %v", ok, err)
		}
	}
	for _, bad := range []Sessions{{Lifetime: 30 * time.Minute}, {Lifetime: 400 * day}, {Lifetime: day, Idle: time.Minute}, {Lifetime: day, Idle: 2 * day}} {
		if err := bad.Check(); err == nil {
			t.Errorf("%+v: want it refused", bad)
		}
	}
}

func TestAWorkspaceOnlyTakesTimeAway(t *testing.T) {
	day := 24 * time.Hour
	instance := Sessions{Lifetime: 14 * day, Idle: 2 * time.Hour}
	cases := []struct {
		lifetime, idle int64
		want           Sessions
	}{
		{0, 0, instance},
		{60, 30, Sessions{Lifetime: time.Hour, Idle: 30 * time.Minute}},
		// asking for more than the instance gives is asking for nothing
		{30 * 24 * 60, 24 * 60, instance},
		{-5, -5, instance},
	}
	for _, c := range cases {
		if got := instance.Within(c.lifetime, c.idle); got != c.want {
			t.Errorf("Within(%d, %d) = %+v; want %+v", c.lifetime, c.idle, got, c.want)
		}
	}
	// where the instance has no idle limit, a workspace may set one
	if got := (Sessions{Lifetime: 14 * day}).Within(0, 15); got.Idle != 15*time.Minute {
		t.Errorf("an idle limit of a workspace on an instance without one: %+v", got)
	}
}

func TestOver(t *testing.T) {
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	s := Sessions{Lifetime: 14 * 24 * time.Hour}
	if s.Over(now.Add(-13*24*time.Hour), now.Add(-13*24*time.Hour), now) {
		t.Error("a browser thirteen days in, unused since, is still signed in without an idle limit")
	}
	if !s.Over(now.Add(-15*24*time.Hour), now, now) {
		t.Error("a browser fifteen days in is signed out, however recently used")
	}
	s.Idle = 60 * time.Minute
	if s.SeenEvery() != 5*time.Minute {
		t.Errorf("seen every %v", s.SeenEvery())
	}
	if s.Over(now.Add(-time.Hour*3), now.Add(-64*time.Minute), now) {
		t.Error("the note of a use may be late by five minutes: sixty-four minutes is not yet over")
	}
	if !s.Over(now.Add(-time.Hour*3), now.Add(-66*time.Minute), now) {
		t.Error("sixty-six minutes unused is over")
	}
	short := Sessions{Lifetime: time.Hour, Idle: 12 * time.Minute}
	if short.SeenEvery() != time.Minute {
		t.Errorf("a twelfth of twelve minutes: %v", short.SeenEvery())
	}
}

func TestRefusal(t *testing.T) {
	refused := map[string][3]string{
		"short":    {"nine-char", "ada", "ada@example.test"},
		"common":   {"Password123", "ada", "ada@example.test"},
		"common 2": {"qwertyuiop", "ada", "ada@example.test"},
		"username": {"bright-Marcello-2026", "marcello", "m@example.test"},
		"email":    {"x-rossi.lucia-long", "lucy", "Rossi.Lucia@example.test"},
		"+tag":     {"pass-alessandro-word", "ale", "alessandro+chat@example.test"},
	}
	for what, c := range refused {
		if Refusal(c[0], 10, c[1], c[2]) == "" {
			t.Errorf("%s: %q was taken", what, c[0])
		}
	}
	for _, ok := range [][3]string{
		{"correct horse battery staple", "ada1x", "ada1x@example.test"},
		// a name of two letters is in too many good passwords to be refused
		{"jo-and-the-long-river", "jo", "jo@example.test"},
		{"ùnicode-stays-ten", "piero", "piero@example.test"},
	} {
		if why := Refusal(ok[0], 10, ok[1], ok[2]); why != "" {
			t.Errorf("%q refused: %s", ok[0], why)
		}
	}
	if Refusal("twelve chars", 12, "", "") != "" || Refusal("eleven char", 12, "", "") == "" {
		t.Error("the minimum is the instance's")
	}
	if CommonCount() < 10000 {
		t.Errorf("the list holds %d", CommonCount())
	}
}
