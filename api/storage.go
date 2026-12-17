package api

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/url"
	"os"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/env"
	"piazza/storage"
)

// Every file piazza keeps - attachments, faces, a workspace's emoji, the
// small copies of pictures - is in one store, on this disk or in a bucket
// (STORAGE). This file is what borgo.Uploads was for a directory: what the
// bytes are, under which name they are kept, and the headers a download
// goes out with. Who may have them is each handler's, and is asked before
// anything here is.

// sealed with the files' keys by UseFileKeys (atrest.go), once main has
// loaded them
var store = openStore(env.Must())

func openStore(e env.Server) storage.Store {
	s, err := storage.New(storage.Settings{
		Kind: e.STORAGE, Dir: e.UPLOAD_DIR,
		Endpoint: deref(e.S3_ENDPOINT), Bucket: deref(e.S3_BUCKET), Region: e.S3_REGION, Prefix: deref(e.S3_PREFIX),
		AccessKey: deref(e.S3_ACCESS_KEY_ID), SecretKey: derefRaw(e.S3_SECRET_ACCESS_KEY), PathStyle: e.S3_PATH_STYLE,
	})
	if err != nil {
		log.Fatalf("piazza: %v", err)
	}
	return s
}

// a secret is taken as it was written: a space at its end is part of it
func derefRaw(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

// CheckStorage says in the log where the files are, and asks a bucket at
// boot whether it is there, these keys may use it, and it keeps its
// contents to itself. A bucket that does not answer is said, not refused:
// the database is what piazza cannot start without, and an upload that
// fails says so to whoever tried.
func CheckStorage() {
	s3 := storage.Bucket(store)
	if s3 == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := s3.Check(ctx); err != nil {
		log.Printf("piazza: files are kept in %s, which cannot be used now: %v", s3.Name(), err)
		return
	}
	if s3.Public(ctx) {
		log.Printf("piazza: WARNING: %s lists what it holds to anybody who asks: make it private - piazza never needs it to be public", s3.Name())
	}
	if endpoint, err := url.Parse(deref(env.Must().S3_ENDPOINT)); err == nil && endpoint.Scheme == "http" && !privateHost(endpoint.Hostname()) {
		log.Printf("piazza: WARNING: %s is reached over plain http: the files cross the network unencrypted", s3.Name())
	}
	log.Printf("piazza: files are kept in %s", s3.Name())
}

func privateHost(host string) bool {
	return host == "localhost" || strings.HasPrefix(host, "127.") || strings.HasPrefix(host, "10.") ||
		strings.HasPrefix(host, "192.168.") || !strings.Contains(host, ".")
}

// Each kind of file is a borgo.Uploads in a folder of its own of the one
// store: the sniffing, the random keys, the types a face or an emoji may
// be, and the headers a download goes out with are borgo's. The keys of
// files kept before 0.9 are the same shape (32 hex characters, a suffix
// for a small copy), in the same folders, so nothing kept moves.
var (
	// at the top of the store, where they have always been
	uploads    = &borgo.Uploads{Store: currentStore{}}
	avatars    = &borgo.Uploads{Store: currentStore{}, Prefix: "avatars", Types: pictureTypes}
	emojiFiles = &borgo.Uploads{Store: currentStore{}, Prefix: "emoji", Types: pictureTypes}
	// the small copies of pictures, <attachment>.640 and <attachment>.160,
	// written by SaveAs
	thumbFiles = &borgo.Uploads{Store: currentStore{}, Prefix: "thumbs"}
)

// currentStore is the store as it is when a file is read or written: main
// seals it with the files' keys (UseFileKeys, api/atrest.go) after the
// Uploads above were made
type currentStore struct{}

func (currentStore) Put(ctx context.Context, key string, r io.Reader, size int64, opts storage.PutOptions) (storage.Info, error) {
	return store.Put(ctx, key, r, size, opts)
}

func (currentStore) Open(ctx context.Context, key string) (storage.Object, error) {
	return store.Open(ctx, key)
}

func (currentStore) Stat(ctx context.Context, key string) (storage.Info, error) {
	return store.Stat(ctx, key)
}

func (currentStore) Delete(ctx context.Context, key string) error { return store.Delete(ctx, key) }

func (currentStore) Name() string { return store.Name() }

// putFile keeps bytes piazza made itself - a small copy of a picture -
// under a key it chose: the file's own and a suffix
func putFile(ctx context.Context, u *borgo.Uploads, key string, b []byte) error {
	_, err := u.SaveAs(ctx, key, "", bytes.NewReader(b), int64(len(b)))
	return err
}

// openFile reads a file back, for an export or the words read out of it;
// storage.ErrNotFound when it is not there. borgo.Uploads serves a file and
// does not open one (FRICTION.md F44): the folder is said here again
func openFile(ctx context.Context, u *borgo.Uploads, key string) (storage.Object, error) {
	folder := ""
	if u.Prefix != "" {
		folder = strings.TrimSuffix(u.Prefix, "/") + "/"
	}
	return store.Open(ctx, folder+key)
}

// removeAttachments takes away the bytes of attachments whose rows are
// gone, with their small copies. After the rows, always: a file with no row
// is litter, a row with no file is a broken message.
func removeAttachments(ids []string) {
	for _, id := range ids {
		if err := uploads.Remove(id); err != nil {
			log.Printf("remove attachment %s: %v", id, err)
		}
		for _, size := range thumbSizes {
			if err := thumbFiles.Remove(id + "." + size.suffix); err != nil {
				log.Printf("remove attachment %s: %v", id, err)
			}
		}
	}
}

// MoveFiles copies every file of UPLOAD_DIR into the store STORAGE names:
// `piazza move-files`, run once with STORAGE=s3 set, before the app is
// started on the bucket. A file already there with the same size is passed
// over, so a copy that was cut short is run again from the start and ends
// where it would have. Nothing is deleted from the disk: that is the
// operator's, once the app has been seen working on the bucket.
func MoveFiles(out io.Writer) error {
	s3 := storage.Bucket(store)
	if s3 == nil {
		return errors.New("STORAGE is not s3: set STORAGE=s3 and the S3_ settings, then run this again")
	}
	ctx := context.Background()
	if err := s3.Check(ctx); err != nil {
		return err
	}
	dir := env.Must().UPLOAD_DIR
	if _, err := os.Stat(dir); err != nil {
		return fmt.Errorf("UPLOAD_DIR %s: %w", dir, err)
	}
	disk, err := storage.New(storage.Settings{Dir: dir})
	if err != nil {
		return err
	}
	// the files as they are kept, sealed or not, into the bucket as they
	// are: a file is sealed for its name, and the name does not change
	bucket := storage.Raw(store)
	var copied, there, moved int64
	err = storage.Walk(dir, func(key string, size int64) error {
		if info, err := bucket.Stat(ctx, key); err == nil {
			if info.Size == size {
				there++
				return nil
			}
		} else if !errors.Is(err, storage.ErrNotFound) {
			return err
		}
		f, err := disk.Open(ctx, key)
		if err != nil {
			return err
		}
		defer f.Close()
		if _, err := bucket.Put(ctx, key, f, f.Info().Size, storage.PutOptions{}); err != nil {
			return err
		}
		copied++
		moved += size
		if copied%100 == 0 {
			fmt.Fprintf(out, "move-files: %d copied so far\n", copied)
		}
		return nil
	})
	fmt.Fprintf(out, "move-files: %d files copied (%d MB), %d were there already, into %s\n", copied, moved>>20, there, s3.Name())
	if err != nil {
		return err
	}
	if s3.Public(ctx) {
		fmt.Fprintf(out, "move-files: WARNING: %s lists what it holds to anybody who asks: make it private\n", s3.Name())
	}
	return nil
}
