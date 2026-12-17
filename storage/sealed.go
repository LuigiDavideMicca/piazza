package storage

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"

	"piazza/sealed"
)

// ErrLooksSealed: a file begins as a sealed file does, on a server that has
// no key to open any. Either it was sealed under a DATA_KEY that is no
// longer set, or - likelier - it was uploaded before 0.9, which kept a
// member's bytes as they came, and its own first bytes happen to be the
// sealed head. Neither can be told from the other without the key. It is
// an ErrUnknownKey too, for whatever asks that
var ErrLooksSealed error = looksSealed{}

type looksSealed struct{}

func (looksSealed) Error() string {
	return "it begins as a sealed file does and this server has no DATA_KEY: sealed under a key no longer set, or - likelier - uploaded before 0.9 with first bytes that only look sealed; it cannot be read here, and nothing else is affected"
}

func (looksSealed) Is(target error) bool { return target == sealed.ErrUnknownKey }

// Sealed is a store that seals what it keeps (package sealed, files.go)
// and opens it again as it is read: what reaches the disk or the bucket is
// the sealed bytes, and what the app reads is the file. With no DATA_KEY
// it writes files as they come.
//
// It reads both kinds: a file kept before files were sealed is read as it
// is, so that an instance that sets a DATA_KEY keeps working while what it
// kept is sealed (Reseal), file by file, behind it.
func Sealed(s Store, files *sealed.Files) Store {
	return keys{sealing{inner: unwrap(Raw(s)), files: files}}
}

type sealing struct {
	inner Store
	files *sealed.Files
}

func unwrap(s Store) Store {
	if k, ok := s.(keys); ok {
		return k.Store
	}
	return s
}

// Raw is the store under a sealing one: the bytes as they are kept. What
// copies a store's files somewhere else copies them as they are.
func Raw(s Store) Store {
	s = unwrap(s)
	if sl, ok := s.(sealing); ok {
		return keys{sl.inner}
	}
	return keys{s}
}

func (s sealing) Name() string { return s.inner.Name() }

func (s sealing) Delete(ctx context.Context, key string) error { return s.inner.Delete(ctx, key) }

func (s sealing) Put(ctx context.Context, key string, r io.Reader, size int64, opts PutOptions) (Info, error) {
	if !s.files.Seals() {
		return s.putPlain(ctx, key, r, size, opts)
	}
	sealedReader, err := s.files.SealFile(key, r)
	if err != nil {
		return Info{}, err
	}
	sealedSize := int64(-1)
	if size >= 0 {
		sealedSize = sealed.SealedFileSize(size)
	}
	inner := PutOptions{
		// the kind of a file is the database's to say: a bucket is told
		// nothing of it
		ContentType: "application/octet-stream",
	}
	if opts.Max > 0 {
		inner.Max = sealed.SealedFileSize(opts.Max)
	}
	info, err := s.inner.Put(ctx, key, sealedReader, sealedSize, inner)
	if err != nil {
		return Info{}, err
	}
	if size >= 0 {
		info.Size = size
	} else {
		info.Size = plainSize(info.Size)
	}
	info.ContentType = opts.ContentType
	return info, nil
}

// putPlain writes a file as it came, unless it begins as a sealed file
// does: then behind the head that says it is plain (sealed.PlainHeader), so
// that it is never taken for a sealed one and refused. What decides is the
// store, as it writes, and not the bytes somebody uploaded.
func (s sealing) putPlain(ctx context.Context, key string, r io.Reader, size int64, opts PutOptions) (Info, error) {
	head := make([]byte, len(sealed.PlainHeader())-1)
	n, err := io.ReadFull(r, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return Info{}, err
	}
	head = head[:n]
	whole := io.MultiReader(bytes.NewReader(head), r)
	if !sealed.NeedsPlainHeader(head) {
		return s.inner.Put(ctx, key, whole, size, opts)
	}
	marked, extra := opts, int64(sealed.PlainHeaderSize)
	if size >= 0 {
		size += extra
	}
	if marked.Max > 0 {
		marked.Max += extra
	}
	info, err := s.inner.Put(ctx, key, io.MultiReader(bytes.NewReader(sealed.PlainHeader()), whole), size, marked)
	if err != nil {
		return Info{}, err
	}
	info.Size -= extra
	return info, nil
}

// the plain size of a sealed file of n bytes, as OpenFile works it out
func plainSize(n int64) int64 {
	body := n - int64(sealed.FileHeaderSize)
	segments := (body + sealed.FileSegment + 16 - 1) / (sealed.FileSegment + 16)
	return body - segments*16
}

func (s sealing) Open(ctx context.Context, key string) (Object, error) {
	o, err := s.inner.Open(ctx, key)
	if err != nil {
		return nil, err
	}
	return s.opened(key, o)
}

// opened is what the app reads of a file open as it is kept
func (s sealing) opened(key string, o Object) (Object, error) {
	keyID, sealedFile, marked, err := formOf(o)
	if err != nil {
		o.Close()
		return nil, err
	}
	if marked {
		return markedPlain(o)
	}
	if !sealedFile {
		return o, nil
	}
	if !s.files.Opens(keyID) {
		o.Close()
		if len(s.files.Opening()) == 0 {
			// a server with no key at all: what begins as a sealed file
			// does is likelier a file kept before 0.9, which wrote a
			// member's bytes as they came, that only happens to begin that
			// way - and the key is not to be blamed for it
			return nil, fmt.Errorf("%s: %w", key, ErrLooksSealed)
		}
		return nil, fmt.Errorf("%s: %w", key, sealed.ErrUnknownKey)
	}
	f, err := s.files.OpenFile(key, o, o.Info().Size)
	if err != nil {
		o.Close()
		return nil, fmt.Errorf("%s: %w", key, err)
	}
	info := o.Info()
	info.Size = f.Size()
	info.ContentType = ""
	return &openFile{FileReader: f, closer: o, info: info}, nil
}

func (s sealing) Stat(ctx context.Context, key string) (Info, error) {
	o, err := s.Open(ctx, key)
	if err != nil {
		return Info{}, err
	}
	defer o.Close()
	return o.Info(), nil
}

// formOf reads the head of a file and puts the reader back at its start:
// sealed, and with which key; plain behind the head that says so (marked);
// or plain as it came
func formOf(o Object) (keyID string, isSealed, marked bool, err error) {
	head := make([]byte, sealed.FileHeaderSize)
	n, err := io.ReadFull(o, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) && !errors.Is(err, io.EOF) {
		return "", false, false, err
	}
	keyID, isSealed = sealed.SealedFile(head[:n])
	marked = sealed.PlainFile(head[:n])
	if _, err := o.Seek(0, io.SeekStart); err != nil {
		return "", false, false, err
	}
	return keyID, isSealed, marked, nil
}

// markedPlain is a marked plain file as the app reads it: from after its
// head, which no offset reaches
func markedPlain(o Object) (Object, error) {
	if _, err := o.Seek(int64(sealed.PlainHeaderSize), io.SeekStart); err != nil {
		o.Close()
		return nil, err
	}
	info := o.Info()
	info.Size -= int64(sealed.PlainHeaderSize)
	return &shifted{Object: o, info: info}, nil
}

type shifted struct {
	Object
	info Info
}

func (s *shifted) Info() Info { return s.info }

func (s *shifted) Seek(offset int64, whence int) (int64, error) {
	head := int64(sealed.PlainHeaderSize)
	switch whence {
	case io.SeekStart:
		if offset < 0 {
			return 0, errors.New("storage: seek before the start of the file")
		}
		offset += head
	case io.SeekCurrent, io.SeekEnd:
	default:
		return 0, errors.New("storage: seek: no such whence")
	}
	at, err := s.Object.Seek(offset, whence)
	if err != nil {
		return 0, err
	}
	if at < head {
		// back to the start of the file, and an error, as a seek before
		// the start of any file is
		s.Object.Seek(head, io.SeekStart)
		return 0, errors.New("storage: seek before the start of the file")
	}
	return at - head, nil
}

type openFile struct {
	*sealed.FileReader
	closer io.Closer
	info   Info
}

func (f *openFile) Info() Info   { return f.info }
func (f *openFile) Close() error { return f.closer.Close() }

// Form says how a file is kept: sealed, and with which key, or as it came.
func Form(ctx context.Context, s Store, key string) (keyID string, isSealed bool, err error) {
	if !ValidKey(key) {
		return "", false, refused(key)
	}
	o, err := unwrap(Raw(s)).Open(ctx, key)
	if err != nil {
		return "", false, err
	}
	defer o.Close()
	keyID, isSealed, _, err = formOf(o)
	return keyID, isSealed, err
}

// Reseal keeps a file again as the store keeps a new one: a file kept as
// it came is sealed, one sealed with a previous key is sealed with the
// current one under a new key of its own. Written whole or not at all, as
// every Put is: a reader that has the file open goes on reading what it
// opened, or, from a bucket, is refused rather than handed half of each.
//
// The file is copied first, as it is kept, to a file of the system's own:
// a file being written over cannot be the one read from on every system,
// and a bucket is told a size before the bytes. A file kept as it came is
// copied as it came, for the moments this takes, and the copy is removed.
func Reseal(ctx context.Context, s Store, key string) error {
	sl, ok := unwrap(s).(sealing)
	if !ok {
		return errors.New("storage: reseal: not a sealing store")
	}
	if !ValidKey(key) {
		return refused(key)
	}
	o, err := sl.inner.Open(ctx, key)
	if err != nil {
		return err
	}
	info := o.Info()
	spool, err := os.CreateTemp("", "piazza-reseal-*")
	if err != nil {
		o.Close()
		return err
	}
	defer func() {
		spool.Close()
		os.Remove(spool.Name())
	}()
	_, err = io.Copy(spool, o)
	o.Close()
	if err != nil {
		return err
	}
	if _, err := spool.Seek(0, io.SeekStart); err != nil {
		return err
	}
	plain, err := sl.opened(key, spooled{spool, info})
	if err != nil {
		return err
	}
	_, err = sl.Put(ctx, key, plain, plain.Info().Size, PutOptions{})
	return err
}

// a file of the system's own, read as an Object
type spooled struct {
	*os.File
	info Info
}

func (s spooled) Info() Info { return s.info }
