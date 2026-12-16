package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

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

// an area of the store: one folder of it, and what it accepts
type area struct {
	// "" for attachments, which have always been at the top
	folder string
	// the media types a file may sniff as; empty accepts any
	types []string
}

var (
	uploads    = area{}
	avatars    = area{folder: "avatars/", types: []string{"image/png", "image/jpeg", "image/webp", "image/gif"}}
	emojiFiles = area{folder: "emoji/", types: []string{"image/png", "image/jpeg", "image/webp", "image/gif"}}
	// the small copies of pictures: <attachment>.640 and <attachment>.160
	thumbFiles = area{folder: "thumbs/"}
)

// Save keeps a file a form sent, under a random key. What it is comes
// from its bytes, never from what the client said; its name has any path
// and control characters taken out.
func (a area) Save(ctx context.Context, f borgo.File) (borgo.Stored, error) {
	src, err := f.Open()
	if err != nil {
		return borgo.Stored{}, err
	}
	defer src.Close()
	rs, ok := src.(io.ReadSeeker)
	if !ok {
		return borgo.Stored{}, errors.New("piazza: an upload that cannot be read twice")
	}
	head := make([]byte, 512)
	n, err := io.ReadFull(rs, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return borgo.Stored{}, err
	}
	kind := http.DetectContentType(head[:n])
	if len(a.types) > 0 {
		media, _, _ := mime.ParseMediaType(kind)
		if !slices.Contains(a.types, media) {
			return borgo.Stored{}, fmt.Errorf("%w: %s", borgo.ErrUploadType, media)
		}
	}
	size, err := rs.Seek(0, io.SeekEnd)
	if err != nil {
		return borgo.Stored{}, err
	}
	if _, err := rs.Seek(0, io.SeekStart); err != nil {
		return borgo.Stored{}, err
	}
	stored := borgo.Stored{Key: newFileKey(), Name: cleanFileName(f.Name), Type: kind, Size: size}
	if _, err := store.Put(ctx, a.folder+stored.Key, rs, size, storage.PutOptions{ContentType: kind}); err != nil {
		return borgo.Stored{}, err
	}
	return stored, nil
}

// Put keeps bytes piazza made itself under a key it chose
func (a area) Put(ctx context.Context, key string, b []byte) error {
	_, err := store.Put(ctx, a.folder+key, bytes.NewReader(b), int64(len(b)), storage.PutOptions{})
	return err
}

// Remove deletes the file; one already gone is not an error.
func (a area) Remove(key string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	return store.Delete(ctx, a.folder+key)
}

// Serve answers with the file, once the caller has decided this request may
// have it: as what it sniffed as, never sniffed again by the browser,
// sandboxed if it is opened as a page, kept out of shared caches, and
// inline only for the pictures a browser draws without running. The same
// headers borgo.Uploads wrote, from either store.
func (a area) Serve(w http.ResponseWriter, r *http.Request, s borgo.Stored) {
	a.serve(w, r, s, false)
}

// ServePreview is Serve for a pdf the page shows in a frame of its own
// origin, and nobody else's. Anything else goes out as Serve sends it.
func (a area) ServePreview(w http.ResponseWriter, r *http.Request, s borgo.Stored) {
	a.serve(w, r, s, true)
}

var (
	inlineTypes  = []string{"image/png", "image/jpeg", "image/gif", "image/webp"}
	previewTypes = []string{"application/pdf"}
)

func (a area) serve(w http.ResponseWriter, r *http.Request, s borgo.Stored, preview bool) {
	if !storage.ValidKey(a.folder + s.Key) {
		http.NotFound(w, r)
		return
	}
	file, err := store.Open(r.Context(), a.folder+s.Key)
	if errors.Is(err, storage.ErrNotFound) {
		http.NotFound(w, r)
		return
	}
	if err != nil {
		log.Printf("files: open %s%s: %v", a.folder, s.Key, err)
		fail(w, http.StatusBadGateway, "the file could not be read just now")
		return
	}
	defer file.Close()
	media, _, _ := mime.ParseMediaType(s.Type)
	disposition := "attachment"
	if slices.Contains(inlineTypes, media) {
		disposition = "inline"
	}
	h := w.Header()
	contentType := s.Type
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	h.Set("Content-Type", contentType)
	h.Set("X-Content-Type-Options", "nosniff")
	if preview && slices.Contains(previewTypes, media) {
		// no sandbox: a browser's own viewer does not open inside one. What
		// replaces it is who may frame the file, said twice, for the
		// browsers that read one header and the ones that read the other
		disposition = "inline"
		h.Set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'self'")
		h.Set("X-Frame-Options", "SAMEORIGIN")
	} else {
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
	}
	h.Set("Cache-Control", "private, no-cache")
	h.Set("Content-Disposition", mime.FormatMediaType(disposition, map[string]string{"filename": cleanFileName(s.Name)}))
	http.ServeContent(w, r, "", file.Info().ModTime, file)
}

// 128 random bits, as borgo.Uploads made them: the keys of files already
// kept are the same shape
func newFileKey() string {
	key := make([]byte, 16)
	rand.Read(key)
	return hex.EncodeToString(key)
}

// cleanFileName keeps the last path element of either separator, drops
// control characters, the invisible format ones (a right-to-left override
// shows invoice<U+202E>gnp.exe as invoiceexe.png) and invalid utf-8, and
// caps it at 255 bytes: borgo.Uploads' rule, kept the same
func cleanFileName(name string) string {
	if i := strings.LastIndexAny(name, `/\`); i >= 0 {
		name = name[i+1:]
	}
	var b strings.Builder
	for _, r := range strings.ToValidUTF8(name, "") {
		if r < 0x20 || r == 0x7f || (r >= 0x80 && r < 0xa0) || unicode.Is(unicode.Cf, r) {
			continue
		}
		if b.Len()+utf8.RuneLen(r) > 255 {
			break
		}
		b.WriteRune(r)
	}
	name = strings.TrimSpace(b.String())
	if name == "" || name == "." || name == ".." {
		return "file"
	}
	return name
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
