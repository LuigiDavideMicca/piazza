package api

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"slices"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/storage"
)

// What an import and an export ask of the store beyond what a form does:
// bytes that arrive from an archive, not from a request, and files read
// back to be written into one. Both go through the store, on a disk or in a
// bucket alike.

// SaveReader keeps bytes that did not arrive in a form - a file unpacked
// from an archive - under a random key, as Save keeps a form's. At most max
// bytes: one more is borgo.ErrUploadTooLarge. They are spooled to a file of
// the system's own first, because a bucket is told a file's size and hash
// before its bytes, and an archive's entry says neither truthfully.
func (a area) SaveReader(ctx context.Context, name string, r io.Reader, max int64) (borgo.Stored, error) {
	spool, err := os.CreateTemp("", "piazza-file-*")
	if err != nil {
		return borgo.Stored{}, err
	}
	defer func() {
		spool.Close()
		os.Remove(spool.Name())
	}()
	size, err := io.Copy(spool, io.LimitReader(r, max+1))
	if err != nil {
		return borgo.Stored{}, err
	}
	if size > max {
		return borgo.Stored{}, fmt.Errorf("%w: more than %d bytes", borgo.ErrUploadTooLarge, max)
	}
	head := make([]byte, 512)
	n, err := spool.ReadAt(head, 0)
	if err != nil && !errors.Is(err, io.EOF) {
		return borgo.Stored{}, err
	}
	kind := http.DetectContentType(head[:n])
	if len(a.types) > 0 {
		media, _, _ := mime.ParseMediaType(kind)
		if !slices.Contains(a.types, media) {
			return borgo.Stored{}, fmt.Errorf("%w: %s", borgo.ErrUploadType, media)
		}
	}
	stored := borgo.Stored{Key: newFileKey(), Name: cleanFileName(name), Type: kind, Size: size}
	if _, err := spool.Seek(0, io.SeekStart); err != nil {
		return borgo.Stored{}, err
	}
	if _, err := store.Put(ctx, a.folder+stored.Key, spool, size, storage.PutOptions{ContentType: kind}); err != nil {
		return borgo.Stored{}, err
	}
	return stored, nil
}

// Open reads a file of the area back; storage.ErrNotFound when it is not there.
func (a area) Open(ctx context.Context, key string) (storage.Object, error) {
	return store.Open(ctx, a.folder+key)
}
