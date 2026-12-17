package archive

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
)

// A JSON document too big to hold whole - a channel of DiscordChatExporter,
// all its messages in one array - is read a value at a time. Each value is
// cut out of the bytes by a scanner that keeps nothing but how deep it is,
// held to a number of bytes, then decoded with its elements counted (I1),
// so that what one value costs is bounded whatever the document weighs.

// stream reads the values of one JSON document in order.
type stream struct {
	r *bufio.Reader
}

func newStream(r io.Reader) *stream { return &stream{r: bufio.NewReaderSize(r, 64<<10)} }

var errNotJSON = errors.New("not JSON")

// peek is the next byte that is not white space, left unread
func (s *stream) peek() (byte, error) {
	for {
		b, err := s.r.ReadByte()
		if err != nil {
			return 0, err
		}
		switch b {
		case ' ', '\t', '\n', '\r':
			continue
		}
		s.r.UnreadByte()
		return b, nil
	}
}

// expect takes the next byte that is not white space, which must be want
func (s *stream) expect(want byte) error {
	b, err := s.peek()
	if err != nil {
		return err
	}
	if b != want {
		return fmt.Errorf("%w: %q where %q was expected", errNotJSON, b, want)
	}
	s.r.ReadByte()
	return nil
}

// value cuts the next value out whole, at most max bytes of it: a string,
// a number, a word, or an object or an array with everything in it
func (s *stream) value(max int) ([]byte, error) { return s.cut(max, true) }

// skip reads past the next value, whatever it weighs, keeping none of it
func (s *stream) skip() error {
	_, err := s.cut(0, false)
	return err
}

func (s *stream) cut(max int, keep bool) ([]byte, error) {
	first, err := s.peek()
	if err != nil {
		return nil, err
	}
	out := make([]byte, 0, 64)
	n := 0
	take := func(b byte) error {
		n++
		if !keep {
			return nil
		}
		if len(out) >= max {
			return fmt.Errorf("%w: a value of more than %d bytes", ErrTooBig, max)
		}
		out = append(out, b)
		return nil
	}
	switch first {
	case '"':
		s.r.ReadByte()
		take(first)
		if err := s.rest(take); err != nil {
			return nil, err
		}
		return out, nil
	case '{', '[':
		depth := 0
		for {
			b, err := s.r.ReadByte()
			if err != nil {
				return nil, unexpected(err)
			}
			if err := take(b); err != nil {
				return nil, err
			}
			switch b {
			case '"':
				if err := s.rest(take); err != nil {
					return nil, err
				}
			case '{', '[':
				depth++
				if depth > 200 {
					return nil, fmt.Errorf("%w: nested deeper than 200", errNotJSON)
				}
			case '}', ']':
				depth--
				if depth == 0 {
					return out, nil
				}
			}
		}
	default:
		// a number, true, false or null: up to what follows it
		for {
			b, err := s.r.ReadByte()
			if err == io.EOF {
				break
			}
			if err != nil {
				return nil, err
			}
			if b == ',' || b == '}' || b == ']' || b == ' ' || b == '\n' || b == '\r' || b == '\t' {
				s.r.UnreadByte()
				break
			}
			if err := take(b); err != nil {
				return nil, err
			}
		}
		if n == 0 {
			return nil, fmt.Errorf("%w: nothing where a value was expected", errNotJSON)
		}
		return out, nil
	}
}

// rest takes a string's bytes after its opening quote, up to its closing one
func (s *stream) rest(take func(byte) error) error {
	escaped := false
	for {
		b, err := s.r.ReadByte()
		if err != nil {
			return unexpected(err)
		}
		if err := take(b); err != nil {
			return err
		}
		switch {
		case escaped:
			escaped = false
		case b == '\\':
			escaped = true
		case b == '"':
			return nil
		}
	}
}

func unexpected(err error) error {
	if err == io.EOF {
		return io.ErrUnexpectedEOF
	}
	return err
}

// object walks the members of an object: fn is given each key and reads its
// value from the stream itself, with value, or with array for a long list.
func (s *stream) object(fn func(key string) error) error {
	if err := s.expect('{'); err != nil {
		return err
	}
	if b, err := s.peek(); err != nil {
		return unexpected(err)
	} else if b == '}' {
		s.r.ReadByte()
		return nil
	}
	for {
		raw, err := s.value(4 << 10)
		if err != nil {
			return unexpected(err)
		}
		var key string
		if err := json.Unmarshal(raw, &key); err != nil {
			return fmt.Errorf("%w: a key that is not a string", errNotJSON)
		}
		if err := s.expect(':'); err != nil {
			return unexpected(err)
		}
		if err := fn(key); err != nil {
			return err
		}
		b, err := s.peek()
		if err != nil {
			return unexpected(err)
		}
		s.r.ReadByte()
		switch b {
		case ',':
		case '}':
			return nil
		default:
			return fmt.Errorf("%w: %q between members", errNotJSON, b)
		}
	}
}

// array walks the elements of an array, each cut out as value does, at most
// max bytes, and hands each to fn; a null is an array of nothing
func (s *stream) array(max int, fn func(raw []byte) error) error {
	b, err := s.peek()
	if err != nil {
		return unexpected(err)
	}
	if b == 'n' {
		_, err := s.value(8)
		return err
	}
	if err := s.expect('['); err != nil {
		return err
	}
	if b, err := s.peek(); err != nil {
		return unexpected(err)
	} else if b == ']' {
		s.r.ReadByte()
		return nil
	}
	for {
		raw, err := s.value(max)
		if err != nil {
			return unexpected(err)
		}
		if err := fn(raw); err != nil {
			return err
		}
		b, err := s.peek()
		if err != nil {
			return unexpected(err)
		}
		s.r.ReadByte()
		switch b {
		case ',':
		case ']':
			return nil
		default:
			return fmt.Errorf("%w: %q between elements", errNotJSON, b)
		}
	}
}
