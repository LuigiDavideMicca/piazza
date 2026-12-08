package filetext

import (
	"archive/zip"
	"bytes"
	"compress/zlib"
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"
	"time"
)

// ---- pdfs written here, object by object

type pdfBuilder struct {
	objs    []string
	trailer string
}

// add writes an object and gives its number
func (b *pdfBuilder) add(body string) int {
	b.objs = append(b.objs, body)
	return len(b.objs)
}

func (b *pdfBuilder) set(num int, body string) { b.objs[num-1] = body }

func stream(dict, data string) string {
	return fmt.Sprintf("<< %s /Length %d >>\nstream\n%s\nendstream", dict, len(data), data)
}

func flated(dict string, data []byte) string {
	var z bytes.Buffer
	w := zlib.NewWriter(&z)
	w.Write(data)
	w.Close()
	return fmt.Sprintf("<< %s /Filter /FlateDecode /Length %d >>\nstream\n%s\nendstream", dict, z.Len(), z.String())
}

func (b *pdfBuilder) bytes(root int) []byte {
	var out bytes.Buffer
	out.WriteString("%PDF-1.7\n%\xe2\xe3\xcf\xd3\n")
	offsets := []int{}
	for i, o := range b.objs {
		offsets = append(offsets, out.Len())
		fmt.Fprintf(&out, "%d 0 obj\n%s\nendobj\n", i+1, o)
	}
	xref := out.Len()
	fmt.Fprintf(&out, "xref\n0 %d\n0000000000 65535 f \n", len(b.objs)+1)
	for _, off := range offsets {
		fmt.Fprintf(&out, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&out, "trailer\n<< /Size %d /Root %d 0 R %s >>\nstartxref\n%d\n%%%%EOF\n", len(b.objs)+1, root, b.trailer, xref)
	return out.Bytes()
}

// a pdf of pages, each a content stream shown in Helvetica
func simplePDF(pages ...string) []byte {
	b := &pdfBuilder{}
	catalog := b.add("")
	tree := b.add("")
	fontRef := b.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
	var kids []string
	for _, content := range pages {
		c := b.add(stream("", content))
		p := b.add(fmt.Sprintf("<< /Type /Page /Parent %d 0 R /Contents %d 0 R >>", tree, c))
		kids = append(kids, fmt.Sprintf("%d 0 R", p))
	}
	b.set(catalog, fmt.Sprintf("<< /Type /Catalog /Pages %d 0 R >>", tree))
	b.set(tree, fmt.Sprintf("<< /Type /Pages /Kids [%s] /Count %d /Resources << /Font << /F1 %d 0 R >> >> >>", strings.Join(kids, " "), len(kids), fontRef))
	return b.bytes(catalog)
}

func extract(t *testing.T, data []byte, kind string) string {
	t.Helper()
	text, err := Extract(context.Background(), data, kind, "", Defaults)
	if err != nil {
		t.Fatalf("%s: %v", kind, err)
	}
	return text
}

func TestASimplePDFIsReadInOrder(t *testing.T) {
	data := simplePDF(
		"BT /F1 12 Tf 72 720 Td (The quarterly budget) Tj 0 -14 Td (is late \\(again\\)) Tj ET",
		"BT /F1 12 Tf 72 720 Td [(Second)-250(page,)-250(caf\\351)] TJ T* (na\\357ve r\\351sum\\351) Tj ET",
	)
	got := extract(t, data, PDF)
	want := "The quarterly budget\nis late (again)\n\nSecond page, café\nnaïve résumé"
	if got != want {
		t.Errorf("got %q\nwant %q", got, want)
	}
}

// what most pdfs written today are: the objects packed in an object stream,
// compressed, a font that shows two-byte codes and maps them to Unicode,
// and no table at the end - the file is read without one
func TestACompressedPDFWithAMapToUnicodeAndAnObjectStream(t *testing.T) {
	cmap := `/CIDInit /ProcSet findresource begin 12 dict begin begincmap
1 begincodespacerange <0000> <FFFF> endcodespacerange
3 beginbfchar
<0001> <0043>
<0002> <0069>
<0003> <0061>
endbfchar
2 beginbfrange
<0004> <0004> <006F>
<0010> <0011> [<6771> <4EAC>]
endbfrange
1 beginbfrange
<0020> <0022> <0078>
endbfrange
endcmap CMapName currentdict /CMap defineresource pop end end`
	// "Ciao 東京 xyz", the space between kerned in
	content := "BT /F1 1 Tf [<0001000200030004> -400 <00100011> -400 <002000210022>] TJ ET"

	var out bytes.Buffer
	out.WriteString("%PDF-1.7\n")
	toUni := flated("", []byte(cmap))
	page := flated("", []byte(content))
	fmt.Fprintf(&out, "4 0 obj\n%s\nendobj\n", toUni)
	fmt.Fprintf(&out, "5 0 obj\n%s\nendobj\n", page)
	packed := []string{
		"<< /Type /Catalog /Pages 2 0 R >>",
		"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
		"<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> >>",
		"<< /Type /Font /Subtype /Type0 /BaseFont /Noto /Encoding /Identity-H /ToUnicode 4 0 R >>",
	}
	nums := []int{1, 2, 3, 6}
	var index, body strings.Builder
	for i, o := range packed {
		fmt.Fprintf(&index, "%d %d ", nums[i], body.Len())
		body.WriteString(o + "\n")
	}
	objstm := flated(fmt.Sprintf("/Type /ObjStm /N %d /First %d", len(packed), index.Len()), []byte(index.String()+body.String()))
	fmt.Fprintf(&out, "7 0 obj\n%s\nendobj\n", objstm)
	fmt.Fprintf(&out, "8 0 obj\n<< /Type /XRef /Root 1 0 R /Size 9 >>\nstream\nendstream\nendobj\nstartxref\n0\n%%%%EOF\n")

	got := extract(t, out.Bytes(), PDF)
	if got != "Ciao 東京 xyz" {
		t.Errorf("got %q", got)
	}
}

func TestAPDFFormIsReadWhereItIsDrawn(t *testing.T) {
	b := &pdfBuilder{}
	catalog := b.add("")
	tree := b.add("")
	form := b.add(stream("/Type /XObject /Subtype /Form /BBox [0 0 100 100] /Resources << /Font << /F1 5 0 R >> >>", "BT /F1 9 Tf (inside the form) Tj ET"))
	content := b.add(stream("", "BT /F1 9 Tf (before) Tj ET /X1 Do BT /F1 9 Tf 0 -20 Td (after) Tj ET"))
	b.add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
	// a form that draws itself is drawn a few times, and then not
	loop := b.add(stream("/Type /XObject /Subtype /Form /Resources << /XObject << /Me 7 0 R >> >>", "/Me Do"))
	page := b.add(fmt.Sprintf("<< /Type /Page /Parent %d 0 R /Contents %d 0 R /Resources << /Font << /F1 5 0 R >> /XObject << /X1 %d 0 R /L %d 0 R >> >> >>", tree, content, form, loop))
	b.set(catalog, fmt.Sprintf("<< /Type /Catalog /Pages %d 0 R >>", tree))
	b.set(tree, fmt.Sprintf("<< /Type /Pages /Kids [%d 0 R] /Count 1 >>", page))
	got := extract(t, b.bytes(catalog), PDF)
	if got != "before inside the form\nafter" {
		t.Errorf("got %q", got)
	}
}

func TestAnEncryptedPDFIsNotRead(t *testing.T) {
	data := simplePDF("BT /F1 12 Tf (secret) Tj ET")
	data = bytes.Replace(data, []byte("/Size"), []byte("/Encrypt 9 0 R /Size"), 1)
	if _, err := Extract(context.Background(), data, PDF, "", Defaults); !errors.Is(err, ErrEncrypted) {
		t.Errorf("an encrypted pdf: %v", err)
	}
}

func TestWhatIsNotAPDFIsRefusedQuietly(t *testing.T) {
	for name, data := range map[string][]byte{
		"empty":          nil,
		"words":          []byte("this is not a pdf at all"),
		"a header alone": []byte("%PDF-1.4\n"),
		"no pages":       []byte("%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\n"),
		"a broken dict":  []byte("%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R\n2 0 obj << /Kids [ 3 0 R"),
	} {
		if _, err := Extract(context.Background(), data, PDF, "", Defaults); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// what a file made to hurt the reader does: nesting without end, a page
// tree that is its own child, a stream that inflates to far more than it
// says, more pages than are read. Each ends, quickly, with what it can
func TestAHostilePDFEnds(t *testing.T) {
	deep := []byte("%PDF-1.4\n1 0 obj\n" + strings.Repeat("[", 200_000) + "\nendobj\n")
	if _, err := Extract(context.Background(), deep, PDF, "", Defaults); err == nil {
		t.Error("nesting without end was read")
	}

	b := &pdfBuilder{}
	catalog := b.add("")
	tree := b.add("")
	b.set(catalog, fmt.Sprintf("<< /Type /Catalog /Pages %d 0 R >>", tree))
	b.set(tree, fmt.Sprintf("<< /Type /Pages /Kids [%d 0 R %d 0 R] >>", tree, catalog))
	if _, err := Extract(context.Background(), b.bytes(catalog), PDF, "", Defaults); !errors.Is(err, ErrMalformed) {
		t.Errorf("a page tree that holds itself: %v", err)
	}

	// 64 MB of one letter, in a few kilobytes
	b = &pdfBuilder{}
	catalog = b.add("")
	tree = b.add("")
	content := b.add(flated("", []byte("BT ("+strings.Repeat("a", 64<<20)+") Tj ET")))
	page := b.add(fmt.Sprintf("<< /Type /Page /Parent %d 0 R /Contents %d 0 R >>", tree, content))
	b.set(catalog, fmt.Sprintf("<< /Type /Catalog /Pages %d 0 R >>", tree))
	b.set(tree, fmt.Sprintf("<< /Type /Pages /Kids [%d 0 R] >>", page))
	bomb := b.bytes(catalog)
	if len(bomb) > 1<<20 {
		t.Fatalf("the bomb is %d bytes", len(bomb))
	}
	lim := Defaults
	lim.MaxInflated = 1 << 20
	began := time.Now()
	text, err := Extract(context.Background(), bomb, PDF, "", lim)
	if err != nil || text != "" || time.Since(began) > 5*time.Second {
		t.Errorf("a stream past what may be inflated: %d characters, %v, in %v", len(text), err, time.Since(began))
	}

	many := make([]string, 50)
	for i := range many {
		many[i] = fmt.Sprintf("BT /F1 9 Tf (page %d) Tj ET", i+1)
	}
	lim = Defaults
	lim.MaxPages = 3
	text, err = Extract(context.Background(), simplePDF(many...), PDF, "", lim)
	if err != nil || text != "page 1\n\npage 2\n\npage 3" {
		t.Errorf("more pages than are read: %q %v", text, err)
	}
}

func TestTheTextIsCutAtItsLimit(t *testing.T) {
	lim := Defaults
	lim.MaxChars = 10
	text, err := Extract(context.Background(), []byte(strings.Repeat("word ", 100)), Text, "text/plain; charset=utf-8", lim)
	if err != nil || len([]rune(text)) > 10 || !strings.HasPrefix(text, "word word") {
		t.Errorf("%q %v", text, err)
	}
}

func TestATimeLimitEndsAReading(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	many := make([]string, 30)
	for i := range many {
		many[i] = "BT /F1 9 Tf (words) Tj ET"
	}
	if text, err := Extract(ctx, simplePDF(many...), PDF, "", Defaults); err == nil && text != "" {
		t.Errorf("a reading whose time was over went on: %q", text)
	}
}

// ---- text

func TestTextInTheEncodingsItComesIn(t *testing.T) {
	for _, c := range []struct {
		name, sniffed string
		data          []byte
		want          string
	}{
		{"utf-8", "text/plain; charset=utf-8", []byte("\xef\xbb\xbfbudget,report\n\n\n\nnext\tline\x00here"), "budget,report\n\nnext line here"},
		{"utf-16le", "text/plain; charset=utf-16le", []byte("\xff\xfeb\x00u\x00d\x00g\x00e\x00t\x00"), "budget"},
		{"utf-16be", "text/plain; charset=utf-16be", []byte("\xfe\xff\x00\x6c\x67\x71"), "l東"},
		{"windows-1252", "text/plain; charset=utf-8", []byte("caf\xe9 \x93quoted\x94"), "café “quoted”"},
		{"json", "text/plain; charset=utf-8", []byte(`{"invoice": 42, "note": "überweisung"}`), `{"invoice": 42, "note": "überweisung"}`},
	} {
		text, err := Extract(context.Background(), c.data, Text, c.sniffed, Defaults)
		if err != nil || text != c.want {
			t.Errorf("%s: %q %v, want %q", c.name, text, err, c.want)
		}
	}
}

// ---- docx

func docx(t *testing.T, parts map[string]string) []byte {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	for name, body := range parts {
		w, err := z.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(body))
	}
	z.Close()
	return buf.Bytes()
}

func TestADocxIsReadAParagraphToALine(t *testing.T) {
	doc := `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
<w:p><w:r><w:t>The </w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>quarterly</w:t></w:r><w:r><w:t xml:space="preserve"> budget &amp; plan</w:t></w:r></w:p>
<w:p><w:r><w:t>Name</w:t><w:tab/><w:t>Città</w:t></w:r><w:r><w:delText>removed</w:delText></w:r></w:p>
</w:body></w:document>`
	data := docx(t, map[string]string{"word/document.xml": doc, "word/footnotes.xml": `<w:footnotes xmlns:w="x"><w:footnote><w:p><w:r><w:t>a note</w:t></w:r></w:p></w:footnote></w:footnotes>`, "[Content_Types].xml": "<Types/>"})
	if got := extract(t, data, DOCX); got != "The quarterly budget & plan\nName Città\n\na note" {
		t.Errorf("got %q", got)
	}
}

func TestADocxThatIsNotOneOrIsABomb(t *testing.T) {
	if _, err := Extract(context.Background(), docx(t, map[string]string{"other.xml": "<a/>"}), DOCX, "", Defaults); !errors.Is(err, ErrMalformed) {
		t.Errorf("a zip with no document: %v", err)
	}
	if _, err := Extract(context.Background(), []byte("PK not a zip"), DOCX, "", Defaults); !errors.Is(err, ErrMalformed) {
		t.Errorf("not a zip: %v", err)
	}
	// a document of nothing but one huge attribute: inflates past the limit
	huge := `<w:document xmlns:w="x" a="` + strings.Repeat("z", 4<<20) + `"/>`
	lim := Defaults
	lim.MaxInflated = 1 << 20
	if _, err := Extract(context.Background(), docx(t, map[string]string{"word/document.xml": huge}), DOCX, "", lim); !errors.Is(err, ErrTooLarge) {
		t.Errorf("a document past the limit: %v", err)
	}
	// an entity it does not know is passed over, and nothing is fetched
	external := `<?xml version="1.0"?><!DOCTYPE d [<!ENTITY x SYSTEM "http://127.0.0.1:1/secret">]><w:document xmlns:w="x"><w:p><w:r><w:t>a &x; b</w:t></w:r></w:p></w:document>`
	text, _ := Extract(context.Background(), docx(t, map[string]string{"word/document.xml": external}), DOCX, "", Defaults)
	if strings.Contains(text, "secret") {
		t.Errorf("an external entity was read: %q", text)
	}
}

func TestKind(t *testing.T) {
	for _, c := range []struct{ name, sniffed, want string }{
		{"report.pdf", "application/pdf", PDF},
		{"notes.txt", "text/plain; charset=utf-8", Text},
		{"main.go", "text/plain; charset=utf-8", Text},
		{"data.json", "text/plain; charset=utf-8", Text},
		{"letter.docx", "application/zip", DOCX},
		{"LETTER.DOCX", "application/zip", DOCX},
		{"archive.zip", "application/zip", ""},
		{"page.html", "text/html; charset=utf-8", ""},
		{"photo.png", "image/png", ""},
		{"voice.webm", "audio/webm", ""},
	} {
		if got := Kind(c.name, c.sniffed); got != c.want {
			t.Errorf("%s (%s): %q, want %q", c.name, c.sniffed, got, c.want)
		}
	}
}

// whatever bytes it is handed, a reading ends without a panic
func FuzzExtract(f *testing.F) {
	f.Add(simplePDF("BT /F1 12 Tf (seed) Tj ET"), PDF)
	f.Add([]byte("%PDF-1.4\n1 0 obj << /Length 5 /Filter /FlateDecode >> stream\nxxxxx\nendstream endobj"), PDF)
	f.Add([]byte("%PDF-1.4 1 0 obj [<0001> (a\\) /N#41 1 0 R] endobj trailer << /Root 1 0 R >>"), PDF)
	f.Fuzz(func(t *testing.T, data []byte, kind string) {
		lim := Defaults
		lim.MaxTime = time.Second
		lim.MaxInflated = 4 << 20
		Extract(context.Background(), data, kind, "text/plain", lim)
	})
}

// a pdf as a browser prints one (Chromium, through Playwright): fonts that
// show two-byte codes, one text object for each font on a line, a Chinese
// and a Japanese sentence drawn in pieces by fonts that stand in for one
// another. testdata/chrome.pdf was printed from a page written for it
func TestAPDFABrowserPrinted(t *testing.T) {
	data, err := os.ReadFile("testdata/chrome.pdf")
	if err != nil {
		t.Fatal(err)
	}
	got := extract(t, data, PDF)
	want := "Quarterly budget review\nThe invoice for the staging server is late; perché la fattura non è arrivata?\n预算会议 will be on Monday. 東京都の予算 is attached. 회의 일정.\n\nSecond page: the xylophone appendix, naïve café résumé."
	if got != want {
		t.Errorf("got %q\nwant %q", got, want)
	}
}
