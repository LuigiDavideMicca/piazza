// Package archive reads and writes a workspace carried out of piazza and
// back in: piazza's own archive, and the export Slack gives a workspace's
// owner. It touches no database and calls no address. Every zip it opens is
// somebody else's: how many entries it holds, how much they unpack to and
// what they are called are all read as claims, checked before anything is
// unpacked and counted again while it is.
package archive

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"sort"
	"strings"
	"unicode/utf8"
)

// Limits are what an archive may hold before it is refused whole.
type Limits struct {
	// entries, folders included
	Entries int
	// bytes, everything unpacked, as the zip says and as it turns out
	Total int64
	// bytes, one entry unpacked
	Entry int64
}

var (
	// ErrUnsafe: an entry's name is a path that would leave the archive, or
	// is not a name at all. Nothing is ever unpacked by its name, and an
	// archive that tries is not one piazza wrote
	ErrUnsafe = errors.New("the archive names a file outside itself")
	// ErrTooBig: more entries, or more bytes unpacked, than the limits
	ErrTooBig = errors.New("the archive unpacks to more than this server takes")
	// ErrNotZip: not a zip at all
	ErrNotZip = errors.New("the file is not a zip archive")
	// ErrMissing: an entry the format needs is not there
	ErrMissing = errors.New("the archive is missing a file it needs")
)

// FormatError is an archive that is not what it says it is, in words its
// page can show.
type FormatError struct{ Words string }

func (e FormatError) Error() string { return e.Words }

// Zip is an archive opened for reading, its names checked.
type Zip struct {
	file   *os.File
	reader *zip.Reader
	byName map[string]*zip.File
	limits Limits
	// what has been unpacked so far, every entry together
	read int64
}

// Open reads an archive's directory and refuses it whole when a name is
// unsafe, two entries share one, or what it says it holds is beyond limits.
func Open(path string, l Limits) (*Zip, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	info, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, err
	}
	z, err := newZip(f, info.Size(), l)
	if err != nil {
		f.Close()
		return nil, err
	}
	z.file = f
	return z, nil
}

func newZip(r io.ReaderAt, size int64, l Limits) (*Zip, error) {
	zr, err := zip.NewReader(r, size)
	if err != nil {
		return nil, ErrNotZip
	}
	if len(zr.File) > l.Entries {
		return nil, fmt.Errorf("%w: %d files, of %d at most", ErrTooBig, len(zr.File), l.Entries)
	}
	z := &Zip{reader: zr, byName: make(map[string]*zip.File, len(zr.File)), limits: l}
	var total uint64
	for _, f := range zr.File {
		if !SafeName(f.Name) {
			return nil, fmt.Errorf("%w: %q", ErrUnsafe, cut(f.Name, 80))
		}
		// a link is a name for another file, here or anywhere: nothing an
		// export writes, and nothing read here follows one
		if f.Mode()&fs.ModeSymlink != 0 || f.Mode()&(fs.ModeDevice|fs.ModeNamedPipe|fs.ModeSocket) != 0 {
			return nil, fmt.Errorf("%w: %q is a link", ErrUnsafe, cut(f.Name, 80))
		}
		if _, twice := z.byName[f.Name]; twice {
			return nil, fmt.Errorf("%w: %q is in it twice", ErrUnsafe, cut(f.Name, 80))
		}
		if f.UncompressedSize64 > uint64(l.Entry) {
			return nil, fmt.Errorf("%w: %q unpacks to %d bytes", ErrTooBig, cut(f.Name, 80), f.UncompressedSize64)
		}
		total += f.UncompressedSize64
		if total > uint64(l.Total) {
			return nil, fmt.Errorf("%w: more than %d bytes unpacked", ErrTooBig, l.Total)
		}
		z.byName[f.Name] = f
	}
	return z, nil
}

// SafeName is a name that stays inside the archive wherever it is read: a
// relative path of forward slashes, no step up, no drive, no device, no
// control character.
func SafeName(name string) bool {
	if name == "" || len(name) > 512 || !utf8.ValidString(name) {
		return false
	}
	if strings.ContainsAny(name, "\\\x00:") || strings.HasPrefix(name, "/") {
		return false
	}
	for _, r := range name {
		if r < 0x20 || r == 0x7f {
			return false
		}
	}
	for _, part := range strings.Split(strings.TrimSuffix(name, "/"), "/") {
		if part == "" || part == "." || part == ".." {
			return false
		}
	}
	return true
}

func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}

// Close lets go of the file.
func (z *Zip) Close() error {
	if z.file != nil {
		return z.file.Close()
	}
	return nil
}

// Has says whether an entry of that name is there.
func (z *Zip) Has(name string) bool {
	f, ok := z.byName[name]
	return ok && !f.FileInfo().IsDir()
}

// Size is what an entry says it unpacks to; -1 when it is not there.
func (z *Zip) Size(name string) int64 {
	if f, ok := z.byName[name]; ok {
		return int64(f.UncompressedSize64)
	}
	return -1
}

// Names are the entries under a folder ("" for all), in order, folders left out.
func (z *Zip) Names(prefix string) []string {
	var out []string
	for name, f := range z.byName {
		if strings.HasPrefix(name, prefix) && !f.FileInfo().IsDir() {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out
}

// Read unpacks one entry, counting what comes out: one byte past what it
// said it holds, past the limit for one entry, or past the archive's whole,
// and the read fails.
func (z *Zip) Read(name string) (io.ReadCloser, error) {
	f, ok := z.byName[name]
	if !ok || f.FileInfo().IsDir() {
		return nil, fmt.Errorf("%w: %s", ErrMissing, cut(name, 80))
	}
	rc, err := f.Open()
	if err != nil {
		return nil, fmt.Errorf("%s: %w", cut(name, 80), err)
	}
	return &counted{rc: rc, z: z, left: min(int64(f.UncompressedSize64), z.limits.Entry)}, nil
}

type counted struct {
	rc   io.ReadCloser
	z    *Zip
	left int64
}

func (c *counted) Read(p []byte) (int, error) {
	if c.left <= 0 {
		// one byte more than it said is a lie, and a lie is where a bomb hides
		var one [1]byte
		n, err := c.rc.Read(one[:])
		switch {
		case n > 0, errors.Is(err, zip.ErrFormat):
			return 0, ErrTooBig
		case err != nil && err != io.EOF:
			// a checksum that does not match is a file that is not what it was
			return 0, err
		}
		return 0, io.EOF
	}
	if int64(len(p)) > c.left {
		p = p[:c.left]
	}
	n, err := c.rc.Read(p)
	c.left -= int64(n)
	c.z.read += int64(n)
	if c.z.read > c.z.limits.Total {
		return n, ErrTooBig
	}
	return n, err
}

func (c *counted) Close() error { return c.rc.Close() }

// ReadJSON unpacks one entry of at most max bytes, holding at most elems
// elements of arrays in all, as JSON into v. The bytes alone do not bound
// what a decode costs: "{}," is three bytes and becomes a struct of a few
// hundred in a slice, so a 64 MiB list of them asks for gigabytes. The
// elements are counted on the raw bytes, before anything is made of them.
func (z *Zip) ReadJSON(name string, max int64, elems int, v any) error {
	if size := z.Size(name); size > max {
		return fmt.Errorf("%w: %s is %d bytes", ErrTooBig, cut(name, 80), size)
	}
	rc, err := z.Read(name)
	if err != nil {
		return err
	}
	defer rc.Close()
	raw, err := io.ReadAll(io.LimitReader(rc, max+1))
	if err != nil {
		return err
	}
	if int64(len(raw)) > max {
		return fmt.Errorf("%w: %s is more than %d bytes", ErrTooBig, cut(name, 80), max)
	}
	if err := decodeBounded(raw, elems, v); err != nil {
		if errors.Is(err, ErrTooBig) {
			return fmt.Errorf("%w: %s", err, cut(name, 80))
		}
		return fmt.Errorf("%s is not what it should be: %w", cut(name, 80), err)
	}
	return nil
}

// decodeBounded decodes raw into v when its arrays hold at most elems
// elements in all, and refuses it with ErrTooBig when they hold more.
func decodeBounded(raw []byte, elems int, v any) error {
	if err := countElements(raw, elems); err != nil {
		return err
	}
	return json.Unmarshal(raw, v)
}

// countElements walks raw's tokens and counts every value that is an element
// of an array, at any depth. It keeps only a stack of where it is, so what
// it costs is the size of raw and not what raw would decode to. Raw that is
// not JSON is left to the decode that follows, which says why.
func countElements(raw []byte, elems int) error {
	d := json.NewDecoder(bytes.NewReader(raw))
	// for each open container: whether it is an array, and for an object
	// whether the next token is a key
	type level struct{ array, key bool }
	stack := []level{}
	n := 0
	for {
		tok, err := d.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return nil
		}
		if dl, ok := tok.(json.Delim); ok && (dl == ']' || dl == '}') {
			if len(stack) > 0 {
				stack = stack[:len(stack)-1]
			}
			continue
		}
		if len(stack) > 0 {
			top := &stack[len(stack)-1]
			switch {
			case top.array:
				n++
				if n > elems {
					return fmt.Errorf("%w: more than %d elements", ErrTooBig, elems)
				}
			case top.key:
				// a key: its value comes next
				top.key = false
				continue
			default:
				top.key = true
			}
		}
		if dl, ok := tok.(json.Delim); ok {
			stack = append(stack, level{array: dl == '[', key: dl == '{'})
		}
	}
}
