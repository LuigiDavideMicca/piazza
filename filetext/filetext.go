// Package filetext reads the words out of a file, so that search can find
// the file by them: a pdf, a Word document (docx), and anything that is
// text - notes, markdown, csv, json, source code.
//
// It reads bytes somebody else wrote, on the server, in the background: so
// it is written to be bounded before it is written to be complete. Every
// limit is in Limits - the bytes it is given, the bytes it may inflate, the
// pages, the characters it gives back, and the time - and nothing it is
// handed can make it recurse without end, allocate without end or run
// without end. A file it cannot read is ErrUnsupported, ErrEncrypted or
// ErrMalformed, and never a panic: one that escapes is caught and is
// ErrMalformed. Nothing here runs another program, and nothing needs more
// than the standard library.
//
// What it gives back is the words in reading order, as near as the file
// says it, with a space or a line between them: enough to be found by, not
// a copy of the document.
package filetext

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"mime"
	"path"
	"strings"
	"time"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

var (
	// ErrUnsupported: not a kind of file this reads
	ErrUnsupported = errors.New("filetext: not a kind of file that is read")
	// ErrEncrypted: a pdf with a password, or one encrypted without
	ErrEncrypted = errors.New("filetext: the file is encrypted")
	// ErrMalformed: it says it is one, and is not
	ErrMalformed = errors.New("filetext: the file is not what it says it is")
	// ErrTooLarge: more than Limits allows
	ErrTooLarge = errors.New("filetext: the file is too large to read")
)

// Limits bound one reading.
type Limits struct {
	// the bytes of the file itself
	MaxBytes int64
	// the bytes it may inflate to, all its parts together: a zip or a pdf
	// that says it holds little and unpacks to a lot stops here
	MaxInflated int64
	// the pages of a pdf that are read; the rest are not
	MaxPages int
	// the characters given back; the text is cut there
	MaxChars int
	// how long one reading may take, besides what ctx says
	MaxTime time.Duration
}

// Defaults are what piazza reads a file with.
var Defaults = Limits{MaxBytes: 32 << 20, MaxInflated: 128 << 20, MaxPages: 300, MaxChars: 100_000, MaxTime: 30 * time.Second}

// The kinds of file read.
const (
	Text = "text"
	PDF  = "pdf"
	DOCX = "docx"
)

// Kind says how a file is read, from what its bytes sniffed as and its
// name: "" for a file that is not read at all. A web page or an xml file
// is not read as text: its tags are not its words.
func Kind(name, sniffed string) string {
	media, _, _ := mime.ParseMediaType(sniffed)
	switch {
	case media == "application/pdf":
		return PDF
	case media == "application/zip" && strings.EqualFold(path.Ext(name), ".docx"):
		return DOCX
	case media == "text/plain":
		return Text
	}
	return ""
}

// Extract reads the words of a file of a kind Kind named.
func Extract(ctx context.Context, data []byte, kind, sniffed string, lim Limits) (text string, err error) {
	if lim.MaxBytes > 0 && int64(len(data)) > lim.MaxBytes {
		return "", ErrTooLarge
	}
	if lim.MaxTime > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, lim.MaxTime)
		defer cancel()
	}
	defer func() {
		if p := recover(); p != nil {
			text, err = "", fmt.Errorf("%w: %v", ErrMalformed, p)
		}
	}()
	w := &writer{max: lim.MaxChars}
	switch kind {
	case Text:
		err = readText(w, data, sniffed)
	case PDF:
		err = readPDF(ctx, w, data, lim)
	case DOCX:
		err = readDOCX(ctx, w, data, lim)
	default:
		return "", ErrUnsupported
	}
	// what was read before time ran out is kept: a long file is found by
	// its first pages
	if err != nil && !errors.Is(err, errFull) && !errors.Is(err, context.DeadlineExceeded) {
		return "", err
	}
	if err == nil && ctx.Err() != nil && w.b.Len() == 0 {
		return "", ctx.Err()
	}
	return w.String(), nil
}

// errFull: the text has all the characters it may have
var errFull = errors.New("filetext: enough")

// writer gathers the words: control characters made spaces, runs of spaces
// one, at most two line breaks in a row, and no more than max characters.
// A space or a break is written when the word after it is, so that none is
// left at the end
type writer struct {
	b      strings.Builder
	n, max int
	space  bool
	breaks int
}

func (w *writer) full() bool { return w.max > 0 && w.n >= w.max }

func (w *writer) rune(r rune) error {
	switch {
	case r == '\n' || r == '\f' || r == '\v' || r == '\u2028' || r == '\u2029':
		if w.n > 0 {
			w.breaks = min(w.breaks+1, 2)
		}
		return nil
	case r == utf8.RuneError || r == 0xfeff || r == '\u00ad':
		return nil
	case unicode.IsSpace(r) || unicode.IsControl(r):
		if w.n > 0 {
			w.space = true
		}
		return nil
	}
	pending := w.breaks
	if pending == 0 && w.space {
		pending = 1
	}
	if w.max > 0 && w.n+pending >= w.max {
		return errFull
	}
	if w.breaks > 0 {
		w.b.WriteString("\n\n"[:w.breaks])
		w.n += w.breaks
	} else if w.space {
		w.b.WriteByte(' ')
		w.n++
	}
	w.space, w.breaks = false, 0
	w.b.WriteRune(r)
	w.n++
	return nil
}

func (w *writer) text(s string) error {
	for _, r := range s {
		if err := w.rune(r); err != nil {
			return err
		}
	}
	return nil
}

func (w *writer) String() string { return strings.TrimSpace(w.b.String()) }

// ---------------------------------------------------------------------------
// text

// readText takes a file that sniffed as text: UTF-8, UTF-16 with its mark,
// or, when the bytes are not UTF-8, the Windows code page most such files
// were written in
func readText(w *writer, data []byte, sniffed string) error {
	_, params, _ := mime.ParseMediaType(sniffed)
	charset := strings.ToLower(params["charset"])
	switch {
	case charset == "utf-16be" || bytes.HasPrefix(data, []byte{0xfe, 0xff}):
		return w.text(utf16Text(bytes.TrimPrefix(data, []byte{0xfe, 0xff}), true))
	case charset == "utf-16le" || bytes.HasPrefix(data, []byte{0xff, 0xfe}):
		return w.text(utf16Text(bytes.TrimPrefix(data, []byte{0xff, 0xfe}), false))
	}
	data = bytes.TrimPrefix(data, []byte{0xef, 0xbb, 0xbf})
	if utf8.Valid(data) {
		return w.text(string(data))
	}
	for _, c := range data {
		if err := w.rune(win1252(c)); err != nil {
			return err
		}
	}
	return nil
}

func utf16Text(data []byte, big bool) string {
	units := make([]uint16, 0, len(data)/2)
	for i := 0; i+1 < len(data); i += 2 {
		if big {
			units = append(units, uint16(data[i])<<8|uint16(data[i+1]))
		} else {
			units = append(units, uint16(data[i+1])<<8|uint16(data[i]))
		}
	}
	return string(utf16.Decode(units))
}

// the characters Windows-1252 puts where Latin-1 has controls
var cp1252 = [32]rune{
	'€', 0, '‚', 'ƒ', '„', '…', '†', '‡', 'ˆ', '‰', 'Š', '‹', 'Œ', 0, 'Ž', 0,
	0, '‘', '’', '“', '”', '•', '–', '—', '˜', '™', 'š', '›', 'œ', 0, 'ž', 'Ÿ',
}

func win1252(c byte) rune {
	if c >= 0x80 && c < 0xa0 {
		if r := cp1252[c-0x80]; r != 0 {
			return r
		}
		return ' '
	}
	return rune(c)
}
