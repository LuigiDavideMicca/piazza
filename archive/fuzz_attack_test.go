package archive

import (
	"archive/zip"
	"bytes"
	"io"
	"testing"
)

// attack round: any bytes as an archive, then every entry read through the limits
func FuzzAttackZip(f *testing.F) {
	var b bytes.Buffer
	w := zip.NewWriter(&b)
	e, _ := w.Create("manifest.json")
	e.Write([]byte(`{"version":1}`))
	w.Close()
	f.Add(b.Bytes())
	f.Fuzz(func(t *testing.T, data []byte) {
		z, err := newZip(bytes.NewReader(data), int64(len(data)), Limits{Entries: 50, Total: 1 << 20, Entry: 256 << 10})
		if err != nil {
			return
		}
		for name := range z.byName {
			if !SafeName(name) {
				t.Fatalf("unsafe name passed: %q", name)
			}
			rc, err := z.Read(name)
			if err == nil {
				n, _ := io.Copy(io.Discard, rc)
				rc.Close()
				if n > 256<<10 {
					t.Fatalf("entry read past its limit: %d", n)
				}
			}
		}
		if IsSlack(z) {
			if s, err := ReadSlack(z); err == nil {
				_ = s.Manifest()
			}
		}
		if IsPiazza(z) {
			if s, err := ReadPiazza(z); err == nil {
				_ = s.Manifest()
			}
		}
	})
}

func FuzzAttackSlackText(f *testing.F) {
	f.Add("<@U123> hi <#C1|general> <!here> :smile::skin-tone-2: <https://x.test|y>")
	f.Fuzz(func(t *testing.T, s string) {
		_ = mentions(s, fuzzNames{})
		_ = SlackEmoji(s)
		_ = Clip(s, 40)
		_ = tsRef(s)
	})
}

type fuzzNames struct{}

func (fuzzNames) Person(ref string) string { return "p" + ref }
func (fuzzNames) Room(ref string) string   { return "r" + ref }
