// Package picture makes the small copies of a picture a room shows instead
// of the picture itself: a phone that scrolls through a room fetches a few
// tens of kilobytes for each, not the photograph a camera took.
//
// Pure Go, nothing outside the standard library but golang.org/x/image for
// webp and for scaling well: no cgo, no program run on the side. What is
// read is bounded before it is decoded, so a small file that says it is a
// picture of a billion pixels is refused from its header. A copy carries
// none of the original's metadata - no place it was taken, no camera, no
// time - because it is drawn again from the pixels alone.
package picture

import (
	"bufio"
	"bytes"
	"encoding/binary"
	"errors"
	"fmt"
	"image"
	"image/gif"
	"image/jpeg"
	"image/png"
	"io"

	"golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

// MaxPixels is the most a picture may have to be decoded here: fifty
// million (a 8660 x 5773 photograph), about 200 MB once decoded. A file
// that says more is never decoded at all.
const MaxPixels = 50_000_000

var (
	// ErrNotPicture: the bytes are none of the four kinds read here.
	ErrNotPicture = errors.New("picture: not a jpeg, png, gif or webp")
	// ErrTooLarge: more pixels than MaxPixels.
	ErrTooLarge = fmt.Errorf("picture: more than %d pixels", MaxPixels)
)

// Info is what a picture's header says.
type Info struct {
	// jpeg, png, gif or webp
	Format string
	// as the picture is meant to be seen: a photograph taken with the phone
	// on its side is as tall as it is shown, not as it was stored
	Width, Height int
	// the EXIF orientation of a jpeg, 1 to 8; 1 for anything else
	Orientation int
}

// Pixels is how many pixels decoding it makes.
func (i Info) Pixels() int64 { return int64(i.Width) * int64(i.Height) }

// Inspect reads the header of the picture and nothing more. A picture of
// more than MaxPixels is ErrTooLarge, with its Info.
func Inspect(r io.ReadSeeker) (Info, error) {
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return Info{}, err
	}
	head := make([]byte, 16)
	n, _ := io.ReadFull(r, head)
	head = head[:n]
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return Info{}, err
	}
	var (
		cfg    image.Config
		err    error
		format string
	)
	switch {
	case bytes.HasPrefix(head, []byte("\xff\xd8\xff")):
		format = "jpeg"
		cfg, err = jpeg.DecodeConfig(bufio.NewReader(r))
	case bytes.HasPrefix(head, []byte("\x89PNG\r\n\x1a\n")):
		format = "png"
		cfg, err = png.DecodeConfig(bufio.NewReader(r))
	case bytes.HasPrefix(head, []byte("GIF87a")) || bytes.HasPrefix(head, []byte("GIF89a")):
		format = "gif"
		cfg, err = gif.DecodeConfig(bufio.NewReader(r))
	case len(head) >= 12 && bytes.Equal(head[:4], []byte("RIFF")) && bytes.Equal(head[8:12], []byte("WEBP")):
		format = "webp"
		cfg, err = webp.DecodeConfig(bufio.NewReader(r))
	default:
		return Info{}, ErrNotPicture
	}
	if err != nil || cfg.Width <= 0 || cfg.Height <= 0 {
		return Info{}, ErrNotPicture
	}
	info := Info{Format: format, Width: cfg.Width, Height: cfg.Height, Orientation: 1}
	if format == "jpeg" {
		if _, err := r.Seek(0, io.SeekStart); err != nil {
			return Info{}, err
		}
		info.Orientation = jpegOrientation(r)
		if info.Orientation >= 5 {
			info.Width, info.Height = info.Height, info.Width
		}
	}
	if info.Pixels() > MaxPixels {
		return info, ErrTooLarge
	}
	return info, nil
}

// Thumb is one small copy.
type Thumb struct {
	// a jpeg for a picture with nothing see-through in it, a png otherwise
	Type          string
	Data          []byte
	Width, Height int
}

// Thumbnails decodes the picture once and makes one copy for each box,
// largest first: each fits within box x box pixels, upright, and is never
// larger than the picture. Of a gif it is the first frame.
func Thumbnails(r io.ReadSeeker, boxes ...int) (Info, []Thumb, error) {
	info, err := Inspect(r)
	if err != nil {
		return info, nil, err
	}
	if _, err := r.Seek(0, io.SeekStart); err != nil {
		return info, nil, err
	}
	var src image.Image
	br := bufio.NewReader(r)
	switch info.Format {
	case "jpeg":
		src, err = jpeg.Decode(br)
	case "png":
		src, err = png.Decode(br)
	case "gif":
		src, err = gif.Decode(br)
	case "webp":
		src, err = webp.Decode(br)
	}
	if err != nil {
		return info, nil, fmt.Errorf("%w: %v", ErrNotPicture, err)
	}
	// one kind for every copy, decided by the picture and not by each
	// copy: scaling may round an edge of a solid picture to a hair short of
	// solid, and its two copies would then differ in kind
	solid := opaque(src)
	out := make([]Thumb, 0, len(boxes))
	from, o := src, info.Orientation
	for _, box := range boxes {
		// each from the one before: the second copy of a photograph is
		// drawn from the first, not from fifty million pixels again
		upright := orient(scale(from, o, box), o)
		t, err := encode(upright, solid)
		if err != nil {
			return info, nil, err
		}
		out = append(out, t)
		// the copies after the first are already upright
		o, from = 1, upright
	}
	return info, out, nil
}

// fit is the size w x h takes within box x box, never larger than it was
func fit(w, h, box int) (int, int) {
	if w <= box && h <= box {
		return w, h
	}
	if w >= h {
		return box, max(1, int(int64(h)*int64(box)/int64(w)))
	}
	return max(1, int(int64(w)*int64(box)/int64(h))), box
}

// scale draws src smaller, in the orientation it was stored in: the box is
// measured on the picture as it is seen, so its sides swap for a picture
// stored on its side
func scale(src image.Image, orientation, box int) *image.RGBA {
	b := src.Bounds()
	w, h := b.Dx(), b.Dy()
	if orientation >= 5 {
		h2, w2 := fit(h, w, box)
		w, h = w2, h2
	} else {
		w, h = fit(w, h, box)
	}
	dst := image.NewRGBA(image.Rect(0, 0, w, h))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, b, draw.Src, nil)
	return dst
}

// orient turns a picture stored as EXIF orientation o says upright
func orient(src *image.RGBA, o int) *image.RGBA {
	if o < 2 || o > 8 {
		return src
	}
	w, h := src.Bounds().Dx(), src.Bounds().Dy()
	dw, dh := w, h
	if o >= 5 {
		dw, dh = h, w
	}
	dst := image.NewRGBA(image.Rect(0, 0, dw, dh))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			var dx, dy int
			switch o {
			case 2: // mirrored
				dx, dy = w-1-x, y
			case 3: // upside down
				dx, dy = w-1-x, h-1-y
			case 4: // mirrored upside down
				dx, dy = x, h-1-y
			case 5: // mirrored, on its side
				dx, dy = y, x
			case 6: // turned a quarter to the left: a quarter to the right puts it up
				dx, dy = h-1-y, x
			case 7: // mirrored, on its other side
				dx, dy = h-1-y, w-1-x
			case 8: // turned a quarter to the right
				dx, dy = y, w-1-x
			}
			si := src.PixOffset(x, y)
			di := dst.PixOffset(dx, dy)
			copy(dst.Pix[di:di+4], src.Pix[si:si+4])
		}
	}
	return dst
}

// opaque says whether nothing in the picture can be seen through. A
// picture that cannot say is taken as one that may be
func opaque(img image.Image) bool {
	if o, ok := img.(interface{ Opaque() bool }); ok {
		return o.Opaque()
	}
	return false
}

func encode(img *image.RGBA, solid bool) (Thumb, error) {
	var buf bytes.Buffer
	t := Thumb{Width: img.Bounds().Dx(), Height: img.Bounds().Dy()}
	// written by Go's own encoders, which write the pixels and their size
	// and nothing else: whatever the original carried stays with it
	if solid {
		t.Type = "image/jpeg"
		if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 82}); err != nil {
			return Thumb{}, err
		}
	} else {
		t.Type = "image/png"
		enc := png.Encoder{CompressionLevel: png.BestCompression}
		if err := enc.Encode(&buf, img); err != nil {
			return Thumb{}, err
		}
	}
	t.Data = buf.Bytes()
	return t, nil
}

// jpegOrientation finds the orientation in a jpeg's EXIF, in the segments
// before the picture begins; 1 when there is none or it cannot be read.
// At most the first megabyte is looked at.
func jpegOrientation(r io.Reader) int {
	br := bufio.NewReader(io.LimitReader(r, 1<<20))
	var soi [2]byte
	if _, err := io.ReadFull(br, soi[:]); err != nil || soi != [2]byte{0xff, 0xd8} {
		return 1
	}
	for {
		b, err := br.ReadByte()
		if err != nil {
			return 1
		}
		if b != 0xff {
			return 1
		}
		marker, err := br.ReadByte()
		for err == nil && marker == 0xff {
			marker, err = br.ReadByte()
		}
		if err != nil {
			return 1
		}
		switch {
		case marker == 0xd9 || marker == 0xda: // the end, or the picture itself
			return 1
		case marker == 0x01 || (marker >= 0xd0 && marker <= 0xd7): // no length
			continue
		}
		var size [2]byte
		if _, err := io.ReadFull(br, size[:]); err != nil {
			return 1
		}
		n := int(binary.BigEndian.Uint16(size[:])) - 2
		if n < 0 {
			return 1
		}
		if marker == 0xe1 && n >= 14 {
			seg := make([]byte, n)
			if _, err := io.ReadFull(br, seg); err != nil {
				return 1
			}
			if bytes.HasPrefix(seg, []byte("Exif\x00\x00")) {
				return tiffOrientation(seg[6:])
			}
			continue
		}
		if _, err := br.Discard(n); err != nil {
			return 1
		}
	}
}

// tiffOrientation reads tag 0x0112 of the first directory of an EXIF block
func tiffOrientation(t []byte) int {
	if len(t) < 8 {
		return 1
	}
	var order binary.ByteOrder
	switch string(t[:2]) {
	case "II":
		order = binary.LittleEndian
	case "MM":
		order = binary.BigEndian
	default:
		return 1
	}
	if order.Uint16(t[2:4]) != 42 {
		return 1
	}
	at := int64(order.Uint32(t[4:8]))
	if at < 8 || at+2 > int64(len(t)) {
		return 1
	}
	count := int64(order.Uint16(t[at : at+2]))
	for i := int64(0); i < count; i++ {
		e := at + 2 + i*12
		if e+12 > int64(len(t)) {
			return 1
		}
		if order.Uint16(t[e:e+2]) != 0x0112 {
			continue
		}
		// a SHORT, held in the first two bytes of the value
		if order.Uint16(t[e+2:e+4]) != 3 {
			return 1
		}
		if o := int(order.Uint16(t[e+8 : e+10])); o >= 1 && o <= 8 {
			return o
		}
		return 1
	}
	return 1
}
