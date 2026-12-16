package sealed

import (
	"bytes"
	"io"
	"testing"
)

func BenchmarkSealFile(b *testing.B) {
	f := ringOfB(b).Files()
	plain := make([]byte, 8<<20)
	b.SetBytes(int64(len(plain)))
	for b.Loop() {
		r, _ := f.SealFile("abc", bytes.NewReader(plain))
		io.Copy(io.Discard, r)
	}
}

func BenchmarkOpenFile(b *testing.B) {
	f := ringOfB(b).Files()
	plain := make([]byte, 8<<20)
	r, _ := f.SealFile("abc", bytes.NewReader(plain))
	stored, _ := io.ReadAll(r)
	b.SetBytes(int64(len(plain)))
	for b.Loop() {
		o, err := f.OpenFile("abc", bytes.NewReader(stored), int64(len(stored)))
		if err != nil {
			b.Fatal(err)
		}
		io.Copy(io.Discard, o)
	}
}

func ringOfB(b *testing.B) *Keyring {
	src, _ := DataKey(keyA)
	k, err := New(src)
	if err != nil {
		b.Fatal(err)
	}
	return k
}
