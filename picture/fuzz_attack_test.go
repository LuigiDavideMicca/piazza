package picture

import (
	"bytes"
	"testing"
)

func FuzzAttackPicture(f *testing.F) {
	f.Add([]byte("\x89PNG\r\n\x1a\n"))
	f.Add([]byte("\xff\xd8\xff\xe1\x00\x10Exif\x00\x00MM\x00*\x00\x00\x00\x08"))
	f.Add([]byte("GIF89a\x01\x00\x01\x00"))
	f.Fuzz(func(t *testing.T, data []byte) {
		info, err := Inspect(bytes.NewReader(data))
		if err == nil && info.Pixels() <= 4_000_000 {
			Thumbnails(bytes.NewReader(data), 640, 160)
		}
	})
}
