// Package storage is where the bytes of piazza's files live: a directory on
// this machine, or a bucket of an S3-compatible service. Everything that
// was kept in UPLOAD_DIR - attachments, faces, a workspace's emoji, the
// small copies of pictures - goes through one Store, so where it lives is a
// setting and not a question every handler asks.
//
// The stores are borgo's (package storage of borgo 1.4, which began as this
// one): the directory, and the bucket spoken to in Signature Version 4 with
// the standard library alone. What stays here is piazza's own: the
// variables that choose one, which keep the names they had, and the rule
// of which keys piazza makes, narrower than borgo's and checked before any
// key reaches a store.
//
// A Store knows keys and bytes, and nothing about who may read them: the
// app decides that before it opens anything, and then streams the bytes
// itself. Nothing here ever makes a file reachable without the app.
package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path/filepath"
	"strings"

	bstorage "github.com/LuigiDavideMicca/borgo/storage"
)

type (
	Store      = bstorage.Store
	Object     = bstorage.Object
	Info       = bstorage.Info
	PutOptions = bstorage.PutOptions
)

// ErrNotFound: no object under that key.
var ErrNotFound = bstorage.ErrNotFound

// ErrInvalidKey: not a key piazza makes; nothing is read or written.
var ErrInvalidKey = bstorage.ErrInvalidKey

// Settings is what the environment says about where the files go.
type Settings struct {
	// "disk" (or empty) or "s3"
	Kind string
	// the directory, for disk
	Dir string
	// the bucket, for s3
	Endpoint  string
	Bucket    string
	Region    string
	Prefix    string
	AccessKey string
	SecretKey string
	PathStyle bool
}

// what borgo calls a setting, and what piazza's .env calls it
var names = strings.NewReplacer("Endpoint", "S3_ENDPOINT", "Bucket", "S3_BUCKET", "Prefix", "S3_PREFIX",
	"PathStyle", "S3_PATH_STYLE", "storage: ", "")

// New is the store the settings describe. Settings that are incomplete or
// malformed are an error naming each thing wrong by its variable, and the
// boot is refused: a bucket half set up must not quietly fall back to the
// disk, nor the other way round.
func New(s Settings) (Store, error) {
	switch strings.ToLower(strings.TrimSpace(s.Kind)) {
	case "", "disk":
		if strings.TrimSpace(s.Dir) == "" {
			return nil, errors.New("UPLOAD_DIR: a directory is needed for STORAGE=disk")
		}
		return keys{bstorage.Disk{Dir: s.Dir}}, nil
	case "s3":
		var missing []string
		for _, f := range []struct{ name, value string }{
			{"S3_ENDPOINT", s.Endpoint}, {"S3_BUCKET", s.Bucket},
			{"S3_ACCESS_KEY_ID", s.AccessKey}, {"S3_SECRET_ACCESS_KEY", s.SecretKey},
		} {
			if strings.TrimSpace(f.value) == "" {
				missing = append(missing, f.name)
			}
		}
		if len(missing) > 0 {
			return nil, fmt.Errorf("STORAGE=s3 needs %s set", strings.Join(missing, ", "))
		}
		bucket, err := bstorage.NewS3(bstorage.S3Config{
			Endpoint: s.Endpoint, Bucket: s.Bucket, Region: s.Region, Prefix: s.Prefix,
			AccessKeyID: s.AccessKey, SecretAccessKey: s.SecretKey, PathStyle: s.PathStyle,
		})
		if err != nil {
			return nil, errors.New(names.Replace(err.Error()))
		}
		return keys{bucket}, nil
	default:
		return nil, fmt.Errorf(`STORAGE: expected "disk" or "s3", got %q`, s.Kind)
	}
}

// Bucket is the bucket under a store New made, or nil for a directory: what
// asks the bucket at boot whether it is there and private
func Bucket(s Store) *bstorage.S3 {
	b, _ := unwrap(Raw(s)).(*bstorage.S3)
	return b
}

// keys is a store that reads and writes only the keys piazza makes
type keys struct{ Store }

func (k keys) Put(ctx context.Context, key string, r io.Reader, size int64, opts PutOptions) (Info, error) {
	if !ValidKey(key) {
		return Info{}, refused(key)
	}
	return k.Store.Put(ctx, key, r, size, opts)
}

func (k keys) Open(ctx context.Context, key string) (Object, error) {
	if !ValidKey(key) {
		return nil, refused(key)
	}
	return k.Store.Open(ctx, key)
}

func (k keys) Stat(ctx context.Context, key string) (Info, error) {
	if !ValidKey(key) {
		return Info{}, refused(key)
	}
	return k.Store.Stat(ctx, key)
}

func (k keys) Delete(ctx context.Context, key string) error {
	if !ValidKey(key) {
		return refused(key)
	}
	return k.Store.Delete(ctx, key)
}

// ValidKey says whether a key is one piazza makes: a name of 32 hex
// characters, perhaps in one of the folders below, perhaps with a suffix of
// lower-case letters and digits after a dot. Nothing else is read or
// written, so no key a request carries can climb out of the place the files
// are kept, on a disk or in a bucket, nor name a file of borgo's own there.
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
	if len(key) > 80 {
		key = key[:80] + "…"
	}
	return fmt.Errorf("%w: %q is not a key piazza makes", bstorage.ErrInvalidKey, key)
}

// Walk calls fn with the key and the size of every file in the directory
// that is one piazza made; anything else there is passed over. A directory
// not made yet holds nothing.
func Walk(dir string, fn func(key string, size int64) error) error {
	return filepath.WalkDir(dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) && path == dir {
				return nil
			}
			return err
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(dir, path)
		if err != nil {
			return err
		}
		key := filepath.ToSlash(rel)
		if !ValidKey(key) {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		return fn(key, info.Size())
	})
}
