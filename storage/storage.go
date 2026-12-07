// Package storage is where the bytes of piazza's files live: a directory on
// this machine, or a bucket of an S3-compatible service. Everything that
// was kept in UPLOAD_DIR - attachments, faces, a workspace's emoji, the
// small copies of pictures - goes through one Store, so where it lives is a
// setting and not a question every handler asks.
//
// A Store knows keys and bytes, and nothing about who may read them: the
// app decides that before it opens anything, and then streams the bytes
// itself. Nothing here ever makes a file reachable without the app.
package storage

import (
	"context"
	"errors"
	"io"
	"strings"
	"time"
)

// ErrNotFound: no object under that key.
var ErrNotFound = errors.New("storage: no such file")

// Store holds files under keys.
type Store interface {
	// Put writes the size bytes of r under key, replacing what was there.
	// A write that fails leaves nothing readable under the key.
	Put(ctx context.Context, key string, r io.ReadSeeker, size int64) error
	// Open is the file under key, to be read and seeked in, as a download
	// with a range asks. ErrNotFound when there is none.
	Open(ctx context.Context, key string) (Object, error)
	// Remove deletes the file; one already gone is not an error.
	Remove(ctx context.Context, key string) error
	// Name says where the files are, for the log: never a secret.
	Name() string
}

// Object is one file being read.
type Object interface {
	io.ReadSeekCloser
	Size() int64
	ModTime() time.Time
}

// ValidKey says whether a key is one piazza makes: a name of 32 hex
// characters, perhaps in one of the folders below, perhaps with a suffix of
// lower-case letters and digits after a dot. Nothing else is read or
// written, so no key a request carries can climb out of the place the files
// are kept, on a disk or in a bucket.
func ValidKey(key string) bool {
	if folder, rest, ok := strings.Cut(key, "/"); ok {
		switch folder {
		case "avatars", "emoji", "thumbs":
		default:
			return false
		}
		key = rest
	}
	name, suffix, dotted := strings.Cut(key, ".")
	if len(name) != 32 || !lowerHex(name) {
		return false
	}
	if dotted {
		if suffix == "" || len(suffix) > 8 {
			return false
		}
		for i := 0; i < len(suffix); i++ {
			c := suffix[i]
			if !('0' <= c && c <= '9' || 'a' <= c && c <= 'z') {
				return false
			}
		}
	}
	return true
}

func lowerHex(s string) bool {
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !('0' <= c && c <= '9' || 'a' <= c && c <= 'f') {
			return false
		}
	}
	return true
}

func refused(key string) error {
	return errors.New("storage: " + quote(key) + " is not a key piazza makes")
}

func quote(s string) string {
	if len(s) > 80 {
		s = s[:80] + "…"
	}
	return `"` + s + `"`
}
