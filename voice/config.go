package voice

import (
	"fmt"
	"regexp"
	"strings"
	"time"
)

const (
	// DefaultMax is how many people one call holds when nobody said
	DefaultMax = 6
	// HardMax is the most an operator may ask for. Every person sends to
	// every other: at twelve, each browser encodes and uploads eleven times.
	// Past that a call needs a server that forwards media, which piazza does
	// not have
	HardMax = 12
	maxURLs = 8
)

// Settings is what the environment says, as written
type Settings struct {
	Voice      string
	Max        int
	StunURLs   string
	TurnURLs   string
	TurnSecret string
}

// Config is what it means
type Config struct {
	On         bool
	Max        int
	Stun       []string
	Turn       []string
	turnSecret string
}

// ICEServer is one entry of what a browser's RTCPeerConnection is given
type ICEServer struct {
	URLs       []string `json:"urls"`
	Username   string   `json:"username,omitempty"`
	Credential string   `json:"credential,omitempty"`
}

var (
	stunURL = regexp.MustCompile(`^stuns?:[A-Za-z0-9.\-]+(:[0-9]{1,5})?$|^stuns?:\[[0-9A-Fa-f:]+\](:[0-9]{1,5})?$`)
	turnURL = regexp.MustCompile(`^turns?:([A-Za-z0-9.\-]+|\[[0-9A-Fa-f:]+\])(:[0-9]{1,5})?(\?transport=(udp|tcp))?$`)
)

func list(raw string) []string {
	out := []string{}
	for _, part := range strings.Split(raw, ",") {
		if part = strings.TrimSpace(part); part != "" {
			out = append(out, part)
		}
	}
	return out
}

// Parse refuses what it does not understand, by the variable's name: a
// relay that is half configured must not read as "no relay", and a typo in
// VOICE must not read as "on".
func Parse(s Settings) (Config, error) {
	c := Config{Max: s.Max, turnSecret: strings.TrimSpace(s.TurnSecret)}
	switch strings.ToLower(strings.TrimSpace(s.Voice)) {
	case "on":
		c.On = true
	case "off":
	default:
		return Config{}, fmt.Errorf(`VOICE: expected "on" or "off", got %q`, s.Voice)
	}
	if c.Max < 2 || c.Max > HardMax {
		return Config{}, fmt.Errorf("VOICE_MAX: a call holds 2 to %d people, got %d. Every browser sends to every other; more than that needs a media server", HardMax, s.Max)
	}
	c.Stun, c.Turn = list(s.StunURLs), list(s.TurnURLs)
	if len(c.Stun) > maxURLs || len(c.Turn) > maxURLs {
		return Config{}, fmt.Errorf("VOICE_STUN_URLS, VOICE_TURN_URLS: up to %d addresses each", maxURLs)
	}
	for _, u := range c.Stun {
		if !stunURL.MatchString(u) {
			return Config{}, fmt.Errorf("VOICE_STUN_URLS: %q is not stun:host or stun:host:port", u)
		}
	}
	for _, u := range c.Turn {
		if !turnURL.MatchString(u) {
			return Config{}, fmt.Errorf("VOICE_TURN_URLS: %q is not turn:host:port, turns:host:port, or either with ?transport=udp or tcp", u)
		}
	}
	if len(c.Turn) > 0 && c.turnSecret == "" {
		return Config{}, fmt.Errorf("VOICE_TURN_SECRET: VOICE_TURN_URLS names a relay, and nobody is let onto one without the secret it shares with piazza")
	}
	if len(c.Turn) == 0 && c.turnSecret != "" {
		return Config{}, fmt.Errorf("VOICE_TURN_URLS: VOICE_TURN_SECRET is set and no relay is named")
	}
	if c.turnSecret != "" && len(c.turnSecret) < 16 {
		return Config{}, fmt.Errorf("VOICE_TURN_SECRET: 16 characters or more. openssl rand -hex 24")
	}
	return c, nil
}

// Relay is whether a call that cannot connect directly has somewhere to go
func (c Config) Relay() bool { return len(c.Turn) > 0 }

// ICEServers is what one person's browser is told for one call: the
// operator's STUN servers if any were named, and the relay with a
// credential that is this person's and runs out. With nothing configured
// it is empty, and a browser then asks nobody outside the call for anything.
func (c Config) ICEServers(userID int64, now time.Time) []ICEServer {
	out := []ICEServer{}
	if len(c.Stun) > 0 {
		out = append(out, ICEServer{URLs: c.Stun})
	}
	if len(c.Turn) > 0 {
		name, pass := Credential(c.turnSecret, userID, now.Add(CredentialLife))
		out = append(out, ICEServer{URLs: c.Turn, Username: name, Credential: pass})
	}
	return out
}
