package sealed

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
)

// Files are sealed as values are, with a key that is not where they are
// kept - envelope encryption: every file has a key of its own, random, and
// that key is kept at the head of the file, itself sealed with a key derived
// from DATA_KEY. A disk or a bucket read without DATA_KEY holds random
// bytes and their sizes.
//
// What a sealed file is, byte by byte:
//
//	magic      8  "\x89PZF\r\n\x1a\n", as PNG's, so that no text file begins so
//	version    1  1
//	key id     4  which DATA_KEY sealed the file's key
//	nonce     12  random, for the file's key
//	file key  48  the file's own key, 32 bytes, sealed: AES-256-GCM under the
//	              key derived from DATA_KEY, with the 13 bytes above and the
//	              name the file is kept under as associated data
//	segments      the file in pieces of 64 KiB, each sealed with the file's
//	              key, AES-256-GCM, 16 bytes of tag each
//
// The segments are the STREAM construction (Hoang, Reyhanitabar, Rogaway
// and Vizár, 2015), as age and Tink's streaming AEAD use it: the nonce of a
// segment is its number, eleven bytes big-endian, and a last byte that is 1
// on the last segment and 0 on every other. A segment moved, dropped or
// repeated does not open, nor does a file cut after a whole segment. The
// last segment holds at least a byte, unless the file is empty: then it is
// the one segment, and holds none. A file's key seals one file and nothing
// else, so a nonce made of a counter never repeats under it.
//
// The name binds the file to where it is kept: a file copied over another
// one's name does not open there. Pieces of 64 KiB, so that a video can be
// skipped through: a range is read and opened a segment at a time, and no
// more than the segments it touches.
//
// Only a DATA_KEY seals files, never the key derived from SESSION_SECRET:
// that one is replaced when the cookies' key is, and a file stranded by it
// would be gone for good. Without a DATA_KEY files are kept as they come,
// and the log says so at each start.

const (
	// what a sealed file begins with
	fileMagic   = "\x89PZF\r\n\x1a\n"
	fileVersion = 1
	// the bytes before the first segment
	FileHeaderSize = len(fileMagic) + 1 + 4 + 12 + 32 + 16
	// the bytes of a file in one segment, and what sealing adds to each
	FileSegment = 64 << 10
	fileTag     = 16

	labelFiles = "piazza files v1: DATA_KEY"
	labelWords = "piazza file words v1: DATA_KEY"
)

var (
	// ErrFileCut: a sealed file that is shorter or longer than its segments
	// say, or that ends where no last segment does.
	ErrFileCut = errors.New("the sealed file is cut short, or has bytes after its end")
)

type fileKey struct {
	id    [4]byte
	aead  cipher.AEAD
	words []byte
}

// Files is the keys files are sealed with: those derived from DATA_KEY and
// from the keys in DATA_KEY_PREVIOUS, the current one first.
type Files struct {
	keys  []fileKey
	seals bool
}

// Files is what this keyring seals files with. It seals only when the
// current key is a DATA_KEY; the previous DATA_KEYs still open.
func (k *Keyring) Files() *Files {
	if k == nil {
		return &Files{}
	}
	k.filesOnce.Do(func() { k.files = k.deriveFiles() })
	return k.files
}

func (k *Keyring) deriveFiles() *Files {
	f := &Files{}
	for i, with := range k.keys {
		if with.src.label != labelDataKey {
			continue
		}
		// HKDF-SHA256 again, from the same DATA_KEY under a label of its
		// own: the files' key is not the values' key, nor the words'
		raw, err := hkdf.Key(sha256.New, with.src.secret, nil, labelFiles, 32)
		if err != nil {
			continue
		}
		id, err := hkdf.Key(sha256.New, with.src.secret, nil, labelFiles+labelID, 4)
		if err != nil {
			continue
		}
		words, err := hkdf.Key(sha256.New, with.src.secret, nil, labelWords, 32)
		if err != nil {
			continue
		}
		block, err := aes.NewCipher(raw)
		if err != nil {
			continue
		}
		aead, err := cipher.NewGCM(block)
		if err != nil {
			continue
		}
		fk := fileKey{aead: aead, words: words}
		copy(fk.id[:], id)
		f.keys = append(f.keys, fk)
		if i == 0 {
			f.seals = true
		}
	}
	return f
}

// Seals reports whether new files are sealed.
func (f *Files) Seals() bool { return f != nil && f.seals }

// KeyID names the key new files are sealed with, in eight hex digits, or
// "" when they are not sealed.
func (f *Files) KeyID() string {
	if !f.Seals() {
		return ""
	}
	return hex.EncodeToString(f.keys[0].id[:])
}

// Opening names every key a sealed file opens with, the current one first
// where it seals: what `piazza unseal-files` needs one of.
func (f *Files) Opening() []string {
	if f == nil {
		return nil
	}
	out := make([]string, 0, len(f.keys))
	for _, k := range f.keys {
		out = append(out, hex.EncodeToString(k.id[:]))
	}
	return out
}

// Opens reports whether a file sealed with the key named is one these keys
// open.
func (f *Files) Opens(id string) bool {
	return f.find(id) != nil
}

func (f *Files) find(id string) *fileKey {
	if f == nil {
		return nil
	}
	for i := range f.keys {
		if hex.EncodeToString(f.keys[i].id[:]) == id {
			return &f.keys[i]
		}
	}
	return nil
}

// SealedFileSize is how many bytes a file of plain bytes is once sealed.
func SealedFileSize(plain int64) int64 {
	segments := max(1, (plain+FileSegment-1)/FileSegment)
	return int64(FileHeaderSize) + plain + segments*fileTag
}

// SealedFile reports whether the first bytes of a file are those of a
// sealed one, and which key sealed it. A file kept as it came, from before
// files were sealed, is not.
func SealedFile(head []byte) (keyID string, ok bool) {
	if len(head) < len(fileMagic)+5 || string(head[:len(fileMagic)]) != fileMagic || head[len(fileMagic)] != fileVersion {
		return "", false
	}
	return hex.EncodeToString(head[len(fileMagic)+1 : len(fileMagic)+5]), true
}

// A file kept as it came that itself begins with the magic - somebody can
// upload one, on purpose or because it is a sealed file of another server -
// would be taken for a sealed one by SealedFile, and not open. So a file
// written plain whose first bytes are the magic is written behind a short
// head that says it is plain: the magic and version 0, nine bytes, which
// PlainFile reads and the store takes off again. Whether a file is sealed
// is then never guessed from what somebody uploaded: every file piazza
// writes from 0.9 that begins with the magic is either sealed (version 1),
// written by the sealer, or marked plain (version 0), written by the store.
// One written plain before 0.9 that begins with the magic cannot be told
// from a sealed one, as it could not then: it is the only file it breaks.
const plainVersion = 0

// PlainHeaderSize is the bytes of the head a marked plain file begins with.
const PlainHeaderSize = len(fileMagic) + 1

// PlainHeader is the head of a file written plain that begins with the
// magic: NeedsPlainHeader says which.
func PlainHeader() []byte { return []byte(fileMagic + string(rune(plainVersion))) }

// NeedsPlainHeader reports whether a file about to be written plain begins
// as a sealed file does, and must be written behind PlainHeader. head is its
// first bytes, as many as there are up to len(fileMagic).
func NeedsPlainHeader(head []byte) bool {
	return len(head) >= len(fileMagic) && string(head[:len(fileMagic)]) == fileMagic
}

// PlainFile reports whether the first bytes of a file are the head of a
// marked plain file: its own bytes follow, from PlainHeaderSize on.
func PlainFile(head []byte) bool {
	return len(head) >= PlainHeaderSize && string(head[:len(fileMagic)]) == fileMagic && head[len(fileMagic)] == plainVersion
}

// the nonce of segment n
func segmentNonce(n uint64, last bool) []byte {
	nonce := make([]byte, 12)
	binary.BigEndian.PutUint64(nonce[3:11], n)
	if last {
		nonce[11] = 1
	}
	return nonce
}

// SealFile is what to store for a file kept under name: a reader of its
// sealed bytes, made as they are read. The file's key is made here, and
// lives in no other place than the head of what is read.
func (f *Files) SealFile(name string, plain io.Reader) (io.Reader, error) {
	if !f.Seals() {
		return nil, ErrNoKey
	}
	with := f.keys[0]
	fileKey := make([]byte, 32)
	if _, err := rand.Read(fileKey); err != nil {
		return nil, err
	}
	head := make([]byte, 0, FileHeaderSize)
	head = append(head, fileMagic...)
	head = append(head, fileVersion)
	head = append(head, with.id[:]...)
	nonce := make([]byte, 12)
	if _, err := rand.Read(nonce); err != nil {
		return nil, err
	}
	head = append(head, nonce...)
	head = with.aead.Seal(head, nonce, fileKey, fileAAD(head[:len(fileMagic)+5], name))
	block, err := aes.NewCipher(fileKey)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	return &sealing{src: plain, aead: aead, out: head, buf: make([]byte, FileSegment+1)}, nil
}

// what the file's key is sealed with besides itself: the head before it,
// and the name, so that a file's key opens only at its own name
func fileAAD(head []byte, name string) []byte {
	aad := make([]byte, 0, len(head)+len(name))
	aad = append(aad, head...)
	return append(aad, name...)
}

// sealing reads a segment and one byte more: whether that byte is there is
// what says whether the segment is the last
type sealing struct {
	src  io.Reader
	aead cipher.AEAD
	out  []byte
	// what was read and not sealed yet: a segment, and the byte after it
	buf     []byte
	have    int
	n       uint64
	done    bool
	srcDone bool
}

func (s *sealing) Read(p []byte) (int, error) {
	for len(s.out) == 0 {
		if s.done {
			return 0, io.EOF
		}
		if err := s.next(); err != nil {
			return 0, err
		}
	}
	n := copy(p, s.out)
	s.out = s.out[n:]
	return n, nil
}

func (s *sealing) next() error {
	// fill to a segment and a byte, or to the end of the source
	for !s.srcDone && s.have < len(s.buf) {
		m, err := s.src.Read(s.buf[s.have:])
		s.have += m
		if err == io.EOF {
			s.srcDone = true
		} else if err != nil {
			return err
		}
	}
	take := min(s.have, FileSegment)
	last := s.have <= FileSegment
	if s.n == 1<<32 {
		// a file of 256 TiB: further than any upload goes
		return errors.New("sealed: a file too large to seal")
	}
	s.out = s.aead.Seal(s.out[:0], segmentNonce(s.n, last), s.buf[:take], nil)
	s.n++
	copy(s.buf, s.buf[take:s.have])
	s.have -= take
	s.done = last
	return nil
}

// FileReader is a sealed file being read: its plain bytes, opened a segment
// at a time, as a download with a range asks for them.
type FileReader struct {
	src  io.ReadSeeker
	aead cipher.AEAD
	// the plain size, and the sealed one
	size, sealedSize int64
	segments         int64
	// where the reader is, in plain bytes
	off int64
	// the segment opened last, and where src is in sealed bytes
	seg    int64
	plain  []byte
	srcOff int64
	buf    []byte
}

// OpenFile opens a sealed file kept under name, of sealedSize bytes, read
// from its first byte. An error says why, never what the file holds:
// ErrUnknownKey for a key this server does not have, ErrRefused for a file
// that was changed or moved to another name, ErrFileCut for one whose size
// does not hold.
func (f *Files) OpenFile(name string, src io.ReadSeeker, sealedSize int64) (*FileReader, error) {
	head := make([]byte, FileHeaderSize)
	if _, err := io.ReadFull(src, head); err != nil {
		if errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, io.EOF) {
			return nil, ErrFileCut
		}
		return nil, err
	}
	id, ok := SealedFile(head)
	if !ok {
		return nil, ErrMalformed
	}
	with := f.find(id)
	if with == nil {
		return nil, ErrUnknownKey
	}
	at := len(fileMagic) + 5
	fileKey, err := with.aead.Open(nil, head[at:at+12], head[at+12:], fileAAD(head[:at], name))
	if err != nil {
		return nil, ErrRefused
	}
	block, err := aes.NewCipher(fileKey)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	body := sealedSize - int64(FileHeaderSize)
	if body < fileTag {
		return nil, ErrFileCut
	}
	segments := (body + FileSegment + fileTag - 1) / (FileSegment + fileTag)
	lastLen := body - (segments-1)*(FileSegment+fileTag)
	// a last segment holds a byte, unless it is the only one
	if lastLen < fileTag || (segments > 1 && lastLen == fileTag) {
		return nil, ErrFileCut
	}
	return &FileReader{
		src: src, aead: aead, size: body - segments*fileTag, sealedSize: sealedSize,
		segments: segments, seg: -1, srcOff: int64(FileHeaderSize),
		buf: make([]byte, FileSegment+fileTag),
	}, nil
}

// Size is how many plain bytes the file holds.
func (r *FileReader) Size() int64 { return r.size }

func (r *FileReader) Read(p []byte) (int, error) {
	if r.off >= r.size {
		// an empty file is one segment of none: it is opened all the same, so
		// that a file whose tag does not hold is refused and not read as empty
		if r.size == 0 && r.seg < 0 {
			if err := r.load(0); err != nil {
				return 0, err
			}
		}
		return 0, io.EOF
	}
	n := r.off / FileSegment
	if n != r.seg {
		if err := r.load(n); err != nil {
			return 0, err
		}
	}
	m := copy(p, r.plain[r.off-n*FileSegment:])
	r.off += int64(m)
	return m, nil
}

func (r *FileReader) load(n int64) error {
	from := int64(FileHeaderSize) + n*(FileSegment+fileTag)
	if r.srcOff != from {
		if _, err := r.src.Seek(from, io.SeekStart); err != nil {
			return err
		}
		r.srcOff = from
	}
	length := min(int64(FileSegment+fileTag), r.sealedSize-from)
	if _, err := io.ReadFull(r.src, r.buf[:length]); err != nil {
		if errors.Is(err, io.ErrUnexpectedEOF) || errors.Is(err, io.EOF) {
			return ErrFileCut
		}
		return err
	}
	r.srcOff += length
	plain, err := r.aead.Open(r.buf[:0], segmentNonce(uint64(n), n == r.segments-1), r.buf[:length], nil)
	if err != nil {
		r.seg = -1
		return fmt.Errorf("segment %d: %w", n, ErrRefused)
	}
	r.plain, r.seg = plain, n
	return nil
}

func (r *FileReader) Seek(offset int64, whence int) (int64, error) {
	var at int64
	switch whence {
	case io.SeekStart:
		at = offset
	case io.SeekCurrent:
		at = r.off + offset
	case io.SeekEnd:
		at = r.size + offset
	default:
		return 0, errors.New("sealed: seek: whence")
	}
	if at < 0 {
		return 0, errors.New("sealed: seek before the start")
	}
	r.off = at
	return at, nil
}

// WordsKey is a key the words read out of files are indexed under
// (WordsKeys).
type WordsKey struct {
	ID  string
	key []byte
}

// WordsKeys are the keys of the index of the words read out of files, the
// current one first, or none when files are not sealed. The index keeps,
// for each character and each pair of characters of the words, a number
// made with this key - an HMAC-SHA256 of the character or the pair, cut to
// 32 bits - in place of the character or the pair itself. A search asks
// for the same numbers. It is what is called a blind index, and it is not
// encryption: the same pair is the same number in every file, so whoever
// has the database can count them and compare files with each other. It
// hides the words from somebody reading a dump, and no more
// (docs/files-at-rest.md says what the server still sees).
func (f *Files) WordsKeys() []WordsKey {
	if !f.Seals() {
		return nil
	}
	out := make([]WordsKey, 0, len(f.keys))
	for _, k := range f.keys {
		out = append(out, WordsKey{ID: hex.EncodeToString(k.id[:]), key: k.words})
	}
	return out
}

// Blind is the number the index keeps for one gram, as search_pairs makes
// them.
func (w WordsKey) Blind(gram int32) int32 {
	mac := hmac.New(sha256.New, w.key)
	var b [4]byte
	binary.BigEndian.PutUint32(b[:], uint32(gram))
	mac.Write(b[:])
	return int32(binary.BigEndian.Uint32(mac.Sum(nil)[:4]))
}

// BlindAll is Blind for every gram of a list, each once.
func (w WordsKey) BlindAll(grams []int32) []int32 {
	seen := make(map[int32]bool, len(grams))
	out := make([]int32, 0, len(grams))
	for _, g := range grams {
		if seen[g] {
			continue
		}
		seen[g] = true
		out = append(out, w.Blind(g))
	}
	return out
}
