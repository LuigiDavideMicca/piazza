// Package policy is what an instance decides about the door, apart from
// anything that reads a database: whether a password opens it at all, how
// long a browser stays signed in and how long it may sit unused, and which
// passwords are refused. The operator decides it in .env, and a workspace's
// owner may only ask for less time than the operator gives.
package policy

import (
	_ "embed"
	"fmt"
	"piazza/lang"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Signin is SIGNIN: what a person signs in with.
type Signin string

const (
	// a password, or the identity provider where one is set: as piazza always did
	Password Signin = "password"
	// the identity provider only. A password opens nothing, except for the
	// accounts named in INSTANCE_ADMINS: the way in on the day the provider
	// is down
	Provider Signin = "provider"
)

// ParseSignin reads SIGNIN. A value nobody recognises is an error, to be
// refused at boot: a typo must not read as "password".
func ParseSignin(raw string) (Signin, error) {
	switch v := Signin(strings.ToLower(strings.TrimSpace(raw))); v {
	case Password, Provider:
		return v, nil
	}
	return "", fmt.Errorf(`SIGNIN: expected "password" or "provider", got %q`, raw)
}

// Passkeys is PASSKEYS: what a passkey may do at the door.
type Passkeys string

const (
	// a passkey signs its person in by itself, with the PIN or the
	// fingerprint its device asks, and is a second step after a password:
	// as piazza 0.8 shipped
	PasskeySignIn Passkeys = "sign-in"
	// a passkey is a second step only: after the password, never instead of
	// it. For an operator who counts "something you have" and "something
	// you know" as two, and a device's PIN as neither: the sign-in by passkey
	// alone is not offered and is refused if asked
	PasskeySecondStep Passkeys = "second-step"
)

// ParsePasskeys reads PASSKEYS. A value nobody recognises is an error, to be
// refused at boot: a typo must not read as "sign-in", which is the looser of
// the two.
func ParsePasskeys(raw string) (Passkeys, error) {
	switch v := Passkeys(strings.ToLower(strings.TrimSpace(raw))); v {
	case PasskeySignIn, PasskeySecondStep:
		return v, nil
	}
	return "", fmt.Errorf(`PASSKEYS: expected "sign-in" or "second-step", got %q`, raw)
}

// ---------------------------------------------------------------------------
// how long a browser stays signed in

const (
	// the shortest life a session may be given, and the longest
	MinLifetime = time.Hour
	MaxLifetime = 365 * 24 * time.Hour
	// the shortest time a browser may sit unused before it is signed out:
	// less, and somebody reading a long thread is signed out under their eyes
	MinIdle = 5 * time.Minute
	// how often a browser that is used is written down as seen, at most
	seenAtMost = 5 * time.Minute
)

// ParseLength reads a length of time as an operator writes one in .env: a
// whole number and a unit, m for minutes, h for hours, d for days - "30m",
// "12h", "14d". With orOff, "off" (or "0") is no length at all.
func ParseLength(name, raw string, orOff bool) (time.Duration, error) {
	v := strings.ToLower(strings.TrimSpace(raw))
	if orOff && (v == "off" || v == "0") {
		return 0, nil
	}
	expected := fmt.Errorf(`%s: expected a number and m, h or d ("30m", "12h", "14d"), got %q`, name, raw)
	if orOff {
		expected = fmt.Errorf(`%s: expected "off", or a number and m, h or d ("30m", "12h", "14d"), got %q`, name, raw)
	}
	if len(v) < 2 {
		return 0, expected
	}
	n, err := strconv.Atoi(v[:len(v)-1])
	if err != nil || n <= 0 || n > 100000 {
		return 0, expected
	}
	switch v[len(v)-1] {
	case 'm':
		return time.Duration(n) * time.Minute, nil
	case 'h':
		return time.Duration(n) * time.Hour, nil
	case 'd':
		return time.Duration(n) * 24 * time.Hour, nil
	}
	return 0, expected
}

// Sessions is how long a browser stays signed in: Lifetime from the moment
// it signed in, whatever it does, and Idle without being used. No Idle is
// no limit on that.
type Sessions struct {
	Lifetime time.Duration
	Idle     time.Duration
}

// Check says what is wrong with an instance's sessions, for the boot to refuse.
func (s Sessions) Check() error {
	if s.Lifetime < MinLifetime || s.Lifetime > MaxLifetime {
		return fmt.Errorf("SESSION_LIFETIME: from 1h to 365d, got %v", s.Lifetime)
	}
	if s.Idle != 0 && s.Idle < MinIdle {
		return fmt.Errorf("SESSION_IDLE: 5m or more, or off, got %v", s.Idle)
	}
	if s.Idle > s.Lifetime {
		return fmt.Errorf("SESSION_IDLE: %v is longer than SESSION_LIFETIME, %v, and would never be reached", s.Idle, s.Lifetime)
	}
	return nil
}

// Within is these sessions held to what a workspace asks besides, in
// minutes: the shorter of each wins, so what a workspace asks can only take
// time away. Zero or less is a workspace that asks nothing.
func (s Sessions) Within(lifetimeMinutes, idleMinutes int64) Sessions {
	if l := time.Duration(lifetimeMinutes) * time.Minute; l > 0 && l < s.Lifetime {
		s.Lifetime = l
	}
	if i := time.Duration(idleMinutes) * time.Minute; i > 0 && (s.Idle == 0 || i < s.Idle) {
		s.Idle = i
	}
	return s
}

// SeenEvery is how stale the note of when a browser was last used may get
// before a request writes it again: every few minutes, not on every request,
// and with an idle limit a twelfth of it, so the limit is kept to within that.
func (s Sessions) SeenEvery() time.Duration {
	if s.Idle > 0 && s.Idle/12 < seenAtMost {
		return s.Idle / 12
	}
	return seenAtMost
}

// Over says whether a browser that signed in at began, and was last written
// down as used at seen, is signed out now. The note of when it was used is
// late by up to SeenEvery: the limit is counted from the latest the last use
// can have been, so nobody is signed out early.
func (s Sessions) Over(began, seen, now time.Time) bool {
	if now.Sub(began) > s.Lifetime {
		return true
	}
	return s.Idle > 0 && now.Sub(seen) > s.Idle+s.SeenEvery()
}

// ---------------------------------------------------------------------------
// which passwords are refused

const (
	// the shortest a minimum may be set to, and the longest password taken
	MinPasswordFloor = 8
	MaxPasswordFloor = 128
	MaxPassword      = 1024
)

//go:embed common.txt
var commonList string

// the list, read once: a password is looked up as it is typed, lowercased
var common = func() map[string]struct{} {
	out := make(map[string]struct{}, 11000)
	for _, line := range strings.Split(commonList, "\n") {
		line = strings.TrimSpace(line)
		if line != "" && !strings.HasPrefix(line, "#") {
			out[line] = struct{}{}
		}
	}
	return out
}()

// CommonCount is how many passwords the list holds, for the admin page to say.
func CommonCount() int { return len(common) }

// Refusal is why a new password is not taken, in the words the form shows,
// or "" when it is. min is the instance's PASSWORD_MIN_LENGTH; username and
// email are the account's, whose names a password must not contain. Only a
// new password is asked: one already set goes on opening its account.
func Refusal(password string, min int, username, email string) string {
	n := utf8.RuneCountInString(password)
	if n < min {
		return lang.Say("at least {n} characters", "n", min)
	}
	if len(password) > MaxPassword {
		return "at most 1024 characters"
	}
	lower := strings.ToLower(password)
	if _, found := common[lower]; found {
		return "that password is one of the most common, and is tried first: choose another"
	}
	// a name of three letters or more: shorter, and it is in too many good passwords
	if name := strings.ToLower(strings.TrimSpace(username)); utf8.RuneCountInString(name) >= 3 && strings.Contains(lower, name) {
		return "a password must not contain your username"
	}
	local := strings.ToLower(strings.TrimSpace(email))
	if at := strings.LastIndexByte(local, '@'); at >= 0 {
		local = local[:at]
	}
	// the address as written, and as it is before a +tag
	for _, part := range []string{local, strings.SplitN(local, "+", 2)[0]} {
		if utf8.RuneCountInString(part) >= 3 && strings.Contains(lower, part) {
			return "a password must not contain the name in your email address"
		}
	}
	return ""
}
