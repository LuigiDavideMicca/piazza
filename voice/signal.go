package voice

import (
	"errors"
	"regexp"
	"strings"
)

// What two browsers say to each other to connect goes through the server
// as text it does not interpret. It is still checked for what it claims to
// be: the relay is a way to make another person's browser parse something,
// and it carries nothing that is not a session description or a candidate
// of a size one of those has.

const (
	// MaxSDP is generous for six people with a camera and a screen each;
	// descriptions measured in a full call are under a tenth of it
	MaxSDP       = 64 << 10
	MaxCandidate = 1024
	// MaxBatch is how many signals ride in one request: candidates arrive
	// in a burst, and one request for each would be the burst again
	MaxBatch = 32
	// MaxSignalBody bounds the request before any of it is parsed
	MaxSignalBody = 160 << 10
)

type Candidate struct {
	Candidate        string `json:"candidate"`
	SDPMid           string `json:"sdpMid"`
	SDPMLineIndex    *int   `json:"sdpMLineIndex"`
	UsernameFragment string `json:"usernameFragment"`
}

// Signal is one step of two browsers agreeing: an offer, its answer, or a
// way to reach one of them
type Signal struct {
	Kind string `json:"kind"`
	SDP  string `json:"sdp"`
	// the ids of the sender's two streams, so the other side can tell a face
	// from a shared screen
	Main      string     `json:"main"`
	Screen    string     `json:"screen"`
	Candidate *Candidate `json:"candidate"`
}

var (
	ErrKind      = errors.New("a signal is an offer, an answer or a candidate")
	ErrSDP       = errors.New("that is not a session description")
	ErrCandidate = errors.New("that is not a candidate")
	ErrBatch     = errors.New("1 to 32 signals at a time")
	ErrTooLarge  = errors.New("that is too large for a signal")

	streamID = regexp.MustCompile(`^[A-Za-z0-9{}\-_]{0,64}$`)
)

func printable(s string, lines bool) bool {
	for _, r := range s {
		if r == '\r' || r == '\n' {
			if !lines {
				return false
			}
			continue
		}
		if r < 0x20 || r == 0x7f || r == 0xfffd {
			return false
		}
	}
	return true
}

func (s Signal) Validate() error {
	switch s.Kind {
	case "offer", "answer":
		if s.Candidate != nil {
			return ErrSDP
		}
		if len(s.SDP) > MaxSDP {
			return ErrTooLarge
		}
		if !strings.HasPrefix(s.SDP, "v=0") || !strings.Contains(s.SDP, "\nm=") && !strings.Contains(s.SDP, "\ns=") || !printable(s.SDP, true) {
			return ErrSDP
		}
		if !streamID.MatchString(s.Main) || !streamID.MatchString(s.Screen) {
			return ErrSDP
		}
		return nil
	case "candidate":
		c := s.Candidate
		if c == nil || s.SDP != "" || s.Main != "" || s.Screen != "" {
			return ErrCandidate
		}
		if len(c.Candidate) > MaxCandidate || len(c.SDPMid) > 32 || len(c.UsernameFragment) > 256 {
			return ErrTooLarge
		}
		// the empty candidate says there are no more
		if c.Candidate != "" && !strings.HasPrefix(c.Candidate, "candidate:") {
			return ErrCandidate
		}
		if !printable(c.Candidate, false) || !printable(c.SDPMid, false) || !printable(c.UsernameFragment, false) {
			return ErrCandidate
		}
		if c.SDPMLineIndex != nil && (*c.SDPMLineIndex < 0 || *c.SDPMLineIndex > 64) {
			return ErrCandidate
		}
		return nil
	}
	return ErrKind
}

// ValidateBatch is asked of every signalling request before anything is
// relayed: all of it is sound, or none of it goes
func ValidateBatch(signals []Signal) error {
	if len(signals) == 0 || len(signals) > MaxBatch {
		return ErrBatch
	}
	for _, s := range signals {
		if err := s.Validate(); err != nil {
			return err
		}
	}
	return nil
}
