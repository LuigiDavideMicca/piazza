package picture

import (
	"bytes"
	"encoding/binary"
	"errors"
	"hash/crc32"
	"image"
	"image/color"
	"image/gif"
	"image/jpeg"
	"image/png"
	"testing"
)

// a picture w x h, red in its top-left quarter and blue elsewhere
func quartered(w, h int) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			c := color.RGBA{0, 0, 255, 255}
			if x < w/2 && y < h/2 {
				c = color.RGBA{255, 0, 0, 255}
			}
			img.Set(x, y, c)
		}
	}
	return img
}

func jpegOf(t *testing.T, img image.Image) []byte {
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: 95}); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// withExif puts an APP1 segment after the start of a jpeg: the orientation,
// and a GPS directory that says where it was taken, with words in it the
// copies must not carry
func withExif(jpg []byte, orientation uint16) []byte {
	tiff := new(bytes.Buffer)
	tiff.WriteString("MM")
	binary.Write(tiff, binary.BigEndian, uint16(42))
	binary.Write(tiff, binary.BigEndian, uint32(8))
	// two entries: the orientation, and the GPS directory's place
	binary.Write(tiff, binary.BigEndian, uint16(2))
	binary.Write(tiff, binary.BigEndian, []uint16{0x0112, 3})
	binary.Write(tiff, binary.BigEndian, uint32(1))
	binary.Write(tiff, binary.BigEndian, []uint16{orientation, 0})
	binary.Write(tiff, binary.BigEndian, []uint16{0x8825, 4})
	binary.Write(tiff, binary.BigEndian, uint32(1))
	binary.Write(tiff, binary.BigEndian, uint32(38))
	binary.Write(tiff, binary.BigEndian, uint32(0))
	tiff.WriteString("GPS 45.4642N 9.1900E SECRET-PLACE")
	seg := append([]byte("Exif\x00\x00"), tiff.Bytes()...)
	out := []byte{0xff, 0xd8, 0xff, 0xe1}
	out = binary.BigEndian.AppendUint16(out, uint16(len(seg)+2))
	out = append(out, seg...)
	return append(out, jpg[2:]...)
}

func isRed(c color.Color) bool {
	r, g, b, _ := c.RGBA()
	return r > 0xb000 && g < 0x5000 && b < 0x5000
}

func decode(t *testing.T, th Thumb) image.Image {
	img, _, err := image.Decode(bytes.NewReader(th.Data))
	if err != nil {
		t.Fatalf("the copy does not decode: %v", err)
	}
	return img
}

func TestSizes(t *testing.T) {
	for _, c := range []struct {
		w, h       int
		want640    [2]int
		want160    [2]int
		thumbsFrom string
	}{
		{4000, 3000, [2]int{640, 480}, [2]int{160, 120}, "a landscape photograph"},
		{1080, 2400, [2]int{288, 640}, [2]int{72, 160}, "a phone's screenshot"},
		{300, 200, [2]int{300, 200}, [2]int{160, 106}, "a picture smaller than the box, never made larger"},
		{100, 80, [2]int{100, 80}, [2]int{100, 80}, "a picture smaller than both"},
		{20000, 3, [2]int{640, 1}, [2]int{160, 1}, "a ribbon, at least one pixel tall"},
	} {
		info, thumbs, err := Thumbnails(bytes.NewReader(jpegOf(t, quartered(c.w, c.h))), 640, 160)
		if err != nil {
			t.Fatalf("%s: %v", c.thumbsFrom, err)
		}
		if info.Width != c.w || info.Height != c.h || info.Format != "jpeg" {
			t.Errorf("%s: info %+v", c.thumbsFrom, info)
		}
		for i, want := range [][2]int{c.want640, c.want160} {
			got := thumbs[i]
			b := decode(t, got).Bounds()
			if got.Width != want[0] || got.Height != want[1] || b.Dx() != want[0] || b.Dy() != want[1] {
				t.Errorf("%s: copy %d is %dx%d (decodes %dx%d), want %dx%d", c.thumbsFrom, i, got.Width, got.Height, b.Dx(), b.Dy(), want[0], want[1])
			}
			if got.Type != "image/jpeg" {
				t.Errorf("%s: %s", c.thumbsFrom, got.Type)
			}
		}
	}
}

func TestOrientation(t *testing.T) {
	// stored 400 wide and 200 tall, red at its top left; each orientation
	// says how to turn it upright, and where the red then is
	plain := jpegOf(t, quartered(400, 200))
	for _, c := range []struct {
		o          uint16
		w, h       int
		redX, redY float64 // where the red quarter is, as fractions
	}{
		{1, 400, 200, 0.25, 0.25},
		{2, 400, 200, 0.75, 0.25},
		{3, 400, 200, 0.75, 0.75},
		{4, 400, 200, 0.25, 0.75},
		{5, 200, 400, 0.25, 0.25},
		{6, 200, 400, 0.75, 0.25},
		{7, 200, 400, 0.75, 0.75},
		{8, 200, 400, 0.25, 0.75},
	} {
		info, thumbs, err := Thumbnails(bytes.NewReader(withExif(plain, c.o)), 640, 160)
		if err != nil {
			t.Fatalf("orientation %d: %v", c.o, err)
		}
		if info.Orientation != int(c.o) || info.Width != c.w || info.Height != c.h {
			t.Errorf("orientation %d: info %+v, want %dx%d", c.o, info, c.w, c.h)
		}
		for _, th := range thumbs {
			img := decode(t, th)
			b := img.Bounds()
			if (b.Dx() > b.Dy()) != (c.w > c.h) {
				t.Errorf("orientation %d: copy %dx%d is not upright", c.o, b.Dx(), b.Dy())
			}
			x, y := int(c.redX*float64(b.Dx())), int(c.redY*float64(b.Dy()))
			if !isRed(img.At(x, y)) {
				t.Errorf("orientation %d: copy %dx%d is not red at %d,%d", c.o, b.Dx(), b.Dy(), x, y)
			}
		}
	}
}

func TestMetadataIsNotCarried(t *testing.T) {
	jpg := withExif(jpegOf(t, quartered(800, 600)), 1)
	if !bytes.Contains(jpg, []byte("SECRET-PLACE")) {
		t.Fatal("the test picture carries no metadata")
	}
	_, thumbs, err := Thumbnails(bytes.NewReader(jpg), 640, 160)
	if err != nil {
		t.Fatal(err)
	}
	for _, th := range thumbs {
		for _, word := range [][]byte{[]byte("SECRET-PLACE"), []byte("GPS"), []byte("Exif"), {0xff, 0xe1}} {
			if bytes.Contains(th.Data, word) {
				t.Errorf("a copy carries %q", word)
			}
		}
	}

	// a png's text chunks, which hold whatever the program that wrote it
	// put there, are not carried either
	var buf bytes.Buffer
	png.Encode(&buf, quartered(300, 300))
	withText := insertChunk(buf.Bytes(), "tEXt", []byte("Comment\x00SECRET-PLACE"))
	_, thumbs, err = Thumbnails(bytes.NewReader(withText), 640, 160)
	if err != nil {
		t.Fatal(err)
	}
	for _, th := range thumbs {
		if bytes.Contains(th.Data, []byte("SECRET-PLACE")) || bytes.Contains(th.Data, []byte("tEXt")) {
			t.Error("a png's copy carries its text")
		}
	}
}

func insertChunk(p []byte, kind string, data []byte) []byte {
	chunk := binary.BigEndian.AppendUint32(nil, uint32(len(data)))
	chunk = append(chunk, kind...)
	chunk = append(chunk, data...)
	chunk = binary.BigEndian.AppendUint32(chunk, crc32.ChecksumIEEE(append([]byte(kind), data...)))
	// after the signature and IHDR (8 + 25 bytes)
	out := append([]byte{}, p[:33]...)
	out = append(out, chunk...)
	return append(out, p[33:]...)
}

func TestSeeThroughStaysSeeThrough(t *testing.T) {
	img := image.NewNRGBA(image.Rect(0, 0, 900, 900))
	for i := range img.Pix {
		img.Pix[i] = 0
	}
	var buf bytes.Buffer
	png.Encode(&buf, img)
	info, thumbs, err := Thumbnails(bytes.NewReader(buf.Bytes()), 640, 160)
	if err != nil || info.Format != "png" {
		t.Fatal(err, info)
	}
	if thumbs[0].Type != "image/png" || thumbs[1].Type != "image/png" {
		t.Errorf("a see-through picture's copies are %s and %s", thumbs[0].Type, thumbs[1].Type)
	}
	if _, _, _, a := decode(t, thumbs[0]).At(10, 10).RGBA(); a != 0 {
		t.Errorf("alpha %d", a)
	}
}

func TestGifIsItsFirstFrame(t *testing.T) {
	pal := color.Palette{color.RGBA{255, 0, 0, 255}, color.RGBA{0, 0, 255, 255}}
	red := image.NewPaletted(image.Rect(0, 0, 800, 400), pal)
	blue := image.NewPaletted(image.Rect(0, 0, 800, 400), pal)
	for i := range blue.Pix {
		blue.Pix[i] = 1
	}
	var buf bytes.Buffer
	if err := gif.EncodeAll(&buf, &gif.GIF{Image: []*image.Paletted{red, blue}, Delay: []int{10, 10}}); err != nil {
		t.Fatal(err)
	}
	info, thumbs, err := Thumbnails(bytes.NewReader(buf.Bytes()), 640, 160)
	if err != nil || info.Format != "gif" || info.Width != 800 {
		t.Fatal(err, info)
	}
	if !isRed(decode(t, thumbs[0]).At(100, 100)) {
		t.Error("the copy is not the first frame")
	}
	if thumbs[0].Width != 640 || thumbs[0].Height != 320 {
		t.Errorf("%dx%d", thumbs[0].Width, thumbs[0].Height)
	}
}

// a png that says it is 10000 x 10000 in its first 33 bytes, and is a few
// dozen bytes: decoding it would ask for 400 MB
func bomb(w, h uint32) []byte {
	ihdr := binary.BigEndian.AppendUint32(nil, w)
	ihdr = binary.BigEndian.AppendUint32(ihdr, h)
	ihdr = append(ihdr, 8, 6, 0, 0, 0)
	p := []byte("\x89PNG\r\n\x1a\n")
	p = binary.BigEndian.AppendUint32(p, uint32(len(ihdr)))
	p = append(p, "IHDR"...)
	p = append(p, ihdr...)
	p = binary.BigEndian.AppendUint32(p, crc32.ChecksumIEEE(append([]byte("IHDR"), ihdr...)))
	p = binary.BigEndian.AppendUint32(p, 0)
	p = append(p, "IEND"...)
	return binary.BigEndian.AppendUint32(p, crc32.ChecksumIEEE([]byte("IEND")))
}

func TestBombIsRefusedFromItsHeader(t *testing.T) {
	info, thumbs, err := Thumbnails(bytes.NewReader(bomb(10000, 10000)), 640, 160)
	if !errors.Is(err, ErrTooLarge) || thumbs != nil {
		t.Fatalf("%v, %d copies", err, len(thumbs))
	}
	if info.Width != 10000 || info.Pixels() != 100_000_000 {
		t.Errorf("info %+v", info)
	}
	// one wide ribbon is as many pixels as a square
	if _, _, err := Thumbnails(bytes.NewReader(bomb(1_000_000, 51)), 640); !errors.Is(err, ErrTooLarge) {
		t.Errorf("a ribbon of 51 million pixels: %v", err)
	}
	// and a jpeg turned on its side is counted the same
	if _, err := Inspect(bytes.NewReader(bomb(7071, 7072))); !errors.Is(err, ErrTooLarge) {
		t.Errorf("just over: %v", err)
	}
	if _, err := Inspect(bytes.NewReader(bomb(5000, 5000))); err != nil {
		t.Errorf("25 megapixels: %v", err)
	}
}

func TestWhatIsNotAPicture(t *testing.T) {
	for name, b := range map[string][]byte{
		"a pdf":           []byte("%PDF-1.7\n1 0 obj"),
		"nothing":         nil,
		"html":            []byte("<html><img src=x onerror=alert(1)>"),
		"a cut-off jpeg":  {0xff, 0xd8, 0xff, 0xe0, 0, 16},
		"a png with junk": append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{7}, 40)...),
		"an svg":          []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`),
	} {
		if _, _, err := Thumbnails(bytes.NewReader(b), 640); !errors.Is(err, ErrNotPicture) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestOrientationOfBrokenExif(t *testing.T) {
	plain := jpegOf(t, quartered(40, 20))
	for name, seg := range map[string][]byte{
		"a directory past the end": append([]byte("Exif\x00\x00MM\x00\x2a"), 0xff, 0xff, 0xff, 0x00, 0, 0, 0, 0),
		"an unknown byte order":    []byte("Exif\x00\x00XX\x00\x2a\x00\x00\x00\x08\x00\x00"),
		"too many entries":         []byte("Exif\x00\x00II\x2a\x00\x08\x00\x00\x00\xff\xff\x12\x01"),
	} {
		jpg := []byte{0xff, 0xd8, 0xff, 0xe1}
		jpg = binary.BigEndian.AppendUint16(jpg, uint16(len(seg)+2))
		jpg = append(jpg, seg...)
		jpg = append(jpg, plain[2:]...)
		info, err := Inspect(bytes.NewReader(jpg))
		if err != nil || info.Orientation != 1 || info.Width != 40 {
			t.Errorf("%s: %+v %v", name, info, err)
		}
	}
}
