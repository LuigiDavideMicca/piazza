package filetext

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"io"
)

// A Word document is a zip of xml files: its words are the runs of text of
// word/document.xml, a paragraph to a line, followed by its footnotes and
// endnotes. The parts are read as they are inflated, never more than what
// is left of Limits.MaxInflated, and the xml is read by the standard
// library's decoder, which fetches nothing and expands no entity but the
// five xml has.

var docxParts = []string{"word/document.xml", "word/footnotes.xml", "word/endnotes.xml"}

func readDOCX(ctx context.Context, w *writer, data []byte, lim Limits) error {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return ErrMalformed
	}
	byName := map[string]*zip.File{}
	for _, f := range z.File {
		byName[f.Name] = f
	}
	if byName[docxParts[0]] == nil {
		return ErrMalformed
	}
	budget := lim.MaxInflated
	if budget <= 0 {
		budget = 128 << 20
	}
	for i, name := range docxParts {
		f := byName[name]
		if f == nil {
			continue
		}
		if i > 0 {
			w.rune('\n')
		}
		rc, err := f.Open()
		if err != nil {
			return ErrMalformed
		}
		counted := &limited{r: rc, left: budget}
		err = docxText(ctx, w, counted)
		rc.Close()
		budget = counted.left
		switch {
		case errors.Is(err, errBudget):
			return ErrTooLarge
		case errors.Is(err, errFull), errors.Is(err, context.DeadlineExceeded), errors.Is(err, context.Canceled):
			return err
		case err != nil && i == 0:
			return ErrMalformed
		}
	}
	return nil
}

// limited is a reader that refuses to give more than left bytes
type limited struct {
	r    io.Reader
	left int64
}

func (l *limited) Read(p []byte) (int, error) {
	if l.left <= 0 {
		return 0, errBudget
	}
	if int64(len(p)) > l.left {
		p = p[:l.left]
	}
	n, err := l.r.Read(p)
	l.left -= int64(n)
	return n, err
}

func docxText(ctx context.Context, w *writer, r io.Reader) error {
	dec := xml.NewDecoder(r)
	dec.Strict = false
	inText := false
	for steps := 0; ; steps++ {
		if steps%4096 == 0 && ctx.Err() != nil {
			return ctx.Err()
		}
		tok, err := dec.Token()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		switch t := tok.(type) {
		case xml.StartElement:
			switch t.Name.Local {
			case "t", "delText":
				inText = t.Name.Local == "t"
			case "tab":
				err = w.rune('\t')
			case "br", "cr":
				err = w.rune('\n')
			}
		case xml.EndElement:
			switch t.Name.Local {
			case "t", "delText":
				inText = false
			case "p":
				err = w.rune('\n')
			case "tc":
				err = w.rune('\t')
			}
		case xml.CharData:
			if inText {
				err = w.text(string(t))
			}
		}
		if err != nil {
			return err
		}
	}
}
