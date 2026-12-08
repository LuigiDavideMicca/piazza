package filetext

import (
	"bytes"
	"compress/flate"
	"compress/zlib"
	"context"
	"encoding/ascii85"
	"encoding/hex"
	"errors"
	"io"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
)

// A pdf is read without trusting its table of contents: every object in the
// file is found by where it begins ("12 0 obj"), and every object packed in
// an object stream by the stream's own index. A file whose cross-reference
// table is broken, or was cut short, is read as far as it goes. The pages
// are taken in the order the page tree gives them; their text is what the
// content streams show, through each font's map to Unicode where it has
// one, and Windows' code page where a simple font has none.
//
// Not read: an encrypted pdf (ErrEncrypted), text drawn as pictures (a
// scan), and a font that has neither a map to Unicode nor a simple
// encoding - its text is a list of glyph numbers that say nothing.

const (
	// how deep an array or a dictionary may nest, and a reference may lead
	// to another, before the file is taken to be lying
	maxNesting = 64
	maxChain   = 16
	// how many forms a page may draw inside one another
	maxForms = 8
)

type (
	pdfName  string
	pdfRef   struct{ num, gen int }
	pdfDict  map[pdfName]any
	pdfArray []any
	pdfKey   string // an operator in a content stream
)

type pdfStream struct {
	dict pdfDict
	raw  []byte
}

type pdfDoc struct {
	ctx      context.Context
	data     []byte
	objs     map[int]any
	trailers []pdfDict
	budget   int64 // the bytes still allowed to be inflated
	fonts    map[any]*font
}

var (
	objRe     = regexp.MustCompile(`(?:^|[\s>\]}])(\d{1,10})\s+(\d{1,5})\s+obj\b`)
	encryptRe = regexp.MustCompile(`/Encrypt\s*(?:\d+\s+\d+\s+R|<<)`)
	trailerRe = regexp.MustCompile(`trailer\s*<<`)
)

func readPDF(ctx context.Context, w *writer, data []byte, lim Limits) error {
	head := data[:min(len(data), 1024)]
	if !bytes.Contains(head, []byte("%PDF-")) {
		return ErrMalformed
	}
	if encryptRe.Match(data) {
		return ErrEncrypted
	}
	d := &pdfDoc{ctx: ctx, data: data, objs: map[int]any{}, budget: lim.MaxInflated, fonts: map[any]*font{}}
	if d.budget <= 0 {
		d.budget = 128 << 20
	}
	d.scan()
	if len(d.objs) == 0 {
		return ErrMalformed
	}
	pages := d.pages(lim.MaxPages)
	if len(pages) == 0 {
		return ErrMalformed
	}
	for i, p := range pages {
		if err := ctx.Err(); err != nil {
			return err
		}
		if i > 0 {
			if err := w.rune('\n'); err != nil {
				return err
			}
			w.rune('\n')
		}
		res, _ := d.resolve(p.res).(pdfDict)
		if err := d.show(w, d.contents(p.page), res, 0); err != nil {
			return err
		}
	}
	return nil
}

// scan finds every object of the file, the later of two with one number
// winning (an update appended to a file says the newer), then the objects
// packed inside object streams, which no direct object of the same number
// overrides
func (d *pdfDoc) scan() {
	// what looks like an object inside a stream's bytes is not one
	inside := 0
	for _, m := range objRe.FindAllSubmatchIndex(d.data, -1) {
		if d.ctx.Err() != nil {
			return
		}
		if m[0] < inside {
			continue
		}
		num, _ := strconv.Atoi(string(d.data[m[2]:m[3]]))
		p := &parser{data: d.data, pos: m[1]}
		v, err := p.value(0)
		if err != nil {
			continue
		}
		if dict, ok := v.(pdfDict); ok {
			if raw, ok := p.stream(dict); ok {
				v = &pdfStream{dict: dict, raw: raw}
				inside = p.pos
			}
		}
		d.objs[num] = v
	}
	for _, m := range trailerRe.FindAllIndex(d.data, -1) {
		p := &parser{data: d.data, pos: m[1] - 2}
		if v, err := p.value(0); err == nil {
			if dict, ok := v.(pdfDict); ok {
				d.trailers = append(d.trailers, dict)
			}
		}
	}
	nums := make([]int, 0, len(d.objs))
	for num := range d.objs {
		nums = append(nums, num)
	}
	sort.Ints(nums)
	for _, num := range nums {
		s, ok := d.objs[num].(*pdfStream)
		if !ok || s.dict["Type"] != pdfName("ObjStm") {
			continue
		}
		d.unpack(s)
	}
}

// unpack reads the objects an object stream holds
func (d *pdfDoc) unpack(s *pdfStream) {
	n, _ := d.resolve(s.dict["N"]).(int)
	first, _ := d.resolve(s.dict["First"]).(int)
	body, err := d.decode(s)
	if err != nil || n <= 0 || n > 1_000_000 || first <= 0 || first > len(body) {
		return
	}
	idx := &parser{data: body[:first]}
	for i := 0; i < n; i++ {
		num, ok1 := idx.int()
		off, ok2 := idx.int()
		if !ok1 || !ok2 || first+off >= len(body) || off < 0 {
			return
		}
		if _, there := d.objs[num]; there {
			continue
		}
		p := &parser{data: body, pos: first + off}
		if v, err := p.value(0); err == nil {
			d.objs[num] = v
		}
	}
}

// resolve follows a reference to what it names, a few steps at most
func (d *pdfDoc) resolve(v any) any {
	for range maxChain {
		r, ok := v.(pdfRef)
		if !ok {
			return v
		}
		v = d.objs[r.num]
	}
	return nil
}

type pageAt struct {
	page pdfDict
	res  any
}

// pages walks the page tree from the document's root, each page with the
// resources it has or inherits; a file whose tree cannot be walked gives
// its page objects in the order of their numbers
func (d *pdfDoc) pages(max int) []pageAt {
	if max <= 0 {
		max = 300
	}
	var root pdfDict
	for i := len(d.trailers) - 1; i >= 0 && root == nil; i-- {
		root, _ = d.resolve(d.trailers[i]["Root"]).(pdfDict)
	}
	if root == nil {
		// the root named by a cross-reference stream, or any catalog
		nums := make([]int, 0, len(d.objs))
		for num := range d.objs {
			nums = append(nums, num)
		}
		sort.Ints(nums)
		for _, num := range nums {
			switch o := d.objs[num].(type) {
			case *pdfStream:
				if o.dict["Type"] == pdfName("XRef") {
					if r, ok := d.resolve(o.dict["Root"]).(pdfDict); ok {
						root = r
					}
				}
			case pdfDict:
				if o["Type"] == pdfName("Catalog") && root == nil {
					root = o
				}
			}
		}
	}
	var out []pageAt
	seen := map[pdfRef]bool{}
	var walk func(node any, res any, depth int)
	walk = func(node any, res any, depth int) {
		if len(out) >= max || depth > maxNesting {
			return
		}
		if r, ok := node.(pdfRef); ok {
			if seen[r] {
				return
			}
			seen[r] = true
		}
		dict, ok := d.resolve(node).(pdfDict)
		if !ok {
			return
		}
		if own, there := dict["Resources"]; there {
			res = own
		}
		if kids, ok := d.resolve(dict["Kids"]).(pdfArray); ok && dict["Type"] != pdfName("Page") {
			for _, kid := range kids {
				walk(kid, res, depth+1)
			}
			return
		}
		if dict["Type"] == pdfName("Page") || (dict["Type"] == nil && dict["Contents"] != nil) {
			out = append(out, pageAt{page: dict, res: res})
		}
	}
	if root != nil {
		walk(root["Pages"], nil, 0)
	}
	if len(out) > 0 {
		return out
	}
	nums := make([]int, 0, len(d.objs))
	for num, o := range d.objs {
		if dict, ok := o.(pdfDict); ok && dict["Type"] == pdfName("Page") {
			nums = append(nums, num)
		}
	}
	sort.Ints(nums)
	for _, num := range nums[:min(len(nums), max)] {
		dict := d.objs[num].(pdfDict)
		res := dict["Resources"]
		if res == nil {
			// inherited: the parents', as far as they go
			for parent, i := d.resolve(dict["Parent"]), 0; parent != nil && i < maxNesting; i++ {
				pd, ok := parent.(pdfDict)
				if !ok {
					break
				}
				if r, there := pd["Resources"]; there {
					res = r
					break
				}
				parent = d.resolve(pd["Parent"])
			}
		}
		out = append(out, pageAt{page: dict, res: res})
	}
	return out
}

// contents is what a page draws: its content stream, or its streams one
// after the other
func (d *pdfDoc) contents(page pdfDict) []byte {
	var out []byte
	add := func(v any) {
		if s, ok := d.resolve(v).(*pdfStream); ok {
			if b, err := d.decode(s); err == nil {
				out = append(out, b...)
				out = append(out, '\n')
			}
		}
	}
	switch c := d.resolve(page["Contents"]).(type) {
	case pdfArray:
		for _, part := range c {
			add(part)
		}
	default:
		add(c)
	}
	return out
}

var errBudget = errors.New("filetext: inflated past the limit")

// decode undoes a stream's filters, within what is left of the budget.
// A filter that is a picture's (DCT, JPX, JBIG2, CCITT) is not undone
func (d *pdfDoc) decode(s *pdfStream) ([]byte, error) {
	var filters []any
	switch f := d.resolve(s.dict["Filter"]).(type) {
	case pdfName:
		filters = []any{f}
	case pdfArray:
		filters = f
	}
	if len(filters) > 4 {
		return nil, ErrUnsupported
	}
	var params []any
	switch p := d.resolve(s.dict["DecodeParms"]).(type) {
	case pdfDict:
		params = []any{p}
	case pdfArray:
		params = p
	}
	b := s.raw
	for i, f := range filters {
		if i < len(params) {
			if p, ok := d.resolve(params[i]).(pdfDict); ok {
				if pred, _ := d.resolve(p["Predictor"]).(int); pred > 1 {
					return nil, ErrUnsupported
				}
			}
		}
		var err error
		switch d.resolve(f) {
		case pdfName("FlateDecode"), pdfName("Fl"):
			b, err = d.inflate(b)
		case pdfName("ASCIIHexDecode"), pdfName("AHx"):
			b, err = unhex(b)
		case pdfName("ASCII85Decode"), pdfName("A85"):
			b, err = un85(b)
		case pdfName("RunLengthDecode"), pdfName("RL"):
			b, err = d.unrun(b)
		default:
			return nil, ErrUnsupported
		}
		if err != nil {
			return nil, err
		}
	}
	return b, nil
}

// inflate takes what a stream holds as far as it goes: a stream cut short
// is read up to the cut, as a reader of the file would
func (d *pdfDoc) inflate(b []byte) ([]byte, error) {
	var r io.Reader
	if zr, err := zlib.NewReader(bytes.NewReader(b)); err == nil {
		defer zr.Close()
		r = zr
	} else {
		fr := flate.NewReader(bytes.NewReader(b))
		defer fr.Close()
		r = fr
	}
	out, err := io.ReadAll(io.LimitReader(r, d.budget+1))
	if int64(len(out)) > d.budget {
		d.budget = 0
		return nil, errBudget
	}
	d.budget -= int64(len(out))
	if err != nil && len(out) == 0 {
		return nil, ErrMalformed
	}
	return out, nil
}

func unhex(b []byte) ([]byte, error) {
	clean := make([]byte, 0, len(b))
	for _, c := range b {
		if c == '>' {
			break
		}
		if isHex(c) {
			clean = append(clean, c)
		}
	}
	if len(clean)%2 == 1 {
		clean = append(clean, '0')
	}
	out := make([]byte, len(clean)/2)
	_, err := hex.Decode(out, clean)
	return out, err
}

func un85(b []byte) ([]byte, error) {
	b = bytes.TrimSpace(b)
	b = bytes.TrimPrefix(b, []byte("<~"))
	if i := bytes.Index(b, []byte("~>")); i >= 0 {
		b = b[:i]
	}
	out := make([]byte, 4*len(b)/5+4)
	n, _, err := ascii85.Decode(out, b, true)
	return out[:n], err
}

func (d *pdfDoc) unrun(b []byte) ([]byte, error) {
	var out []byte
	for i := 0; i < len(b); {
		n := int(b[i])
		i++
		switch {
		case n == 128:
			return out, nil
		case n < 128:
			end := min(len(b), i+n+1)
			out = append(out, b[i:end]...)
			i = end
		case i < len(b):
			out = append(out, bytes.Repeat([]byte{b[i]}, 257-n)...)
			i++
		}
		if int64(len(out)) > d.budget {
			return nil, errBudget
		}
	}
	d.budget -= int64(len(out))
	return out, nil
}

// ---------------------------------------------------------------------------
// what a page shows

// show reads a content stream's text operators. A form it draws is read in
// its place, a few deep at most.
//
// Where a word ends is not in a pdf: a line is often drawn as several runs,
// each put in its place. A run on a new line is a new line; a run on the
// same line is a new word only where it starts clearly after where the run
// before ended, as far as that can be told without the font's widths - an
// em for a wide character, half of one for any other. Search finds a term
// inside a longer word, so two words run together are still found, and a
// Chinese or Japanese sentence drawn in pieces is not cut by spaces that
// were never there.
func (d *pdfDoc) show(w *writer, content []byte, res pdfDict, depth int) error {
	p := &parser{data: content, content: true}
	var stack []any
	var f *font
	// where the line is and where it started, where the next run goes, how
	// large the type is, and where the last run on this line began and
	// about where it ended
	var lastY, lineX, x, shownFrom, shownTo float64
	haveY, shown := false, false
	size, scale := 1.0, 1.0
	em := func() float64 { return math.Max(size*scale, 0.01) }
	fonts, _ := d.resolve(res["Font"]).(pdfDict)
	xobjects, _ := d.resolve(res["XObject"]).(pdfDict)
	newline := func() error {
		shown = false
		return w.rune('\n')
	}
	say := func(s []byte) error {
		if f == nil {
			f = simpleFont
		}
		text := f.decode(s)
		if text == "" {
			return nil
		}
		if shown && (x > shownTo+em() || x < shownFrom-em()) {
			if err := w.rune(' '); err != nil {
				return err
			}
		}
		shownFrom, shownTo, shown = x, x+em()*width(text), true
		x = shownTo
		return w.text(text)
	}
	for steps := 0; ; steps++ {
		if steps%4096 == 0 && d.ctx.Err() != nil {
			return d.ctx.Err()
		}
		v, err := p.value(0)
		if err == io.EOF {
			return nil
		}
		if err != nil {
			// a stream that breaks is read up to where it broke
			return nil
		}
		op, isOp := v.(pdfKey)
		if !isOp {
			if len(stack) < 64 {
				stack = append(stack, v)
			}
			continue
		}
		arg := func(i int) any {
			if i < len(stack) {
				return stack[i]
			}
			return nil
		}
		last := func() any {
			if len(stack) > 0 {
				return stack[len(stack)-1]
			}
			return nil
		}
		switch op {
		case "BT":
			// the matrix starts again; where the last run ended is kept, since
			// a line is often drawn as one text object for each font in it
			scale, lineX, x = 1, 0, 0
		case "Tf":
			if name, ok := arg(0).(pdfName); ok {
				f = d.font(fonts[name])
			}
			if n := math.Abs(number(arg(1))); n > 0 {
				size = n
			}
		case "Tj":
			if s, ok := last().(string); ok {
				err = say([]byte(s))
			}
		case "'", "\"":
			if err = newline(); err == nil {
				x = lineX
				if s, ok := last().(string); ok {
					err = say([]byte(s))
				}
			}
		case "TJ":
			parts, _ := last().(pdfArray)
			for _, part := range parts {
				switch k := part.(type) {
				case string:
					err = say([]byte(k))
				case int, float64:
					shift := number(k)
					x -= shift / 1000 * em()
					shownTo = x
					if shift < -180 {
						err = w.rune(' ')
					}
				}
				if err != nil {
					break
				}
			}
		case "Td", "TD":
			if y := number(arg(1)); y != 0 {
				err = newline()
			}
			lineX += number(arg(0)) * scale
			x = lineX
		case "T*":
			err = newline()
			x = lineX
		case "Tm":
			if a := math.Abs(number(arg(0))); a > 0 {
				scale = a
			} else if dd := math.Abs(number(arg(3))); dd > 0 {
				scale = dd
			}
			y := number(arg(5))
			if haveY && math.Abs(y-lastY) > em()/4 {
				err = newline()
			}
			lastY, haveY = y, true
			lineX = number(arg(4))
			x = lineX
		case "Do":
			if name, ok := arg(0).(pdfName); ok && depth < maxForms {
				if form, ok := d.resolve(xobjects[name]).(*pdfStream); ok && form.dict["Subtype"] == pdfName("Form") {
					inner, ok := d.resolve(form.dict["Resources"]).(pdfDict)
					if !ok {
						inner = res
					}
					if body, derr := d.decode(form); derr == nil {
						// a form is a place of its own: its words are not the run's
						if err = w.rune(' '); err == nil {
							err = d.show(w, body, inner, depth+1)
						}
						shown = false
						if err == nil {
							err = w.rune(' ')
						}
					}
				}
			}
		}
		if err != nil {
			return err
		}
		stack = stack[:0]
	}
}

// width is about how many ems a run of text takes: a wide character one,
// a space a little over a quarter, any other half
func width(s string) float64 {
	n := 0.0
	for _, r := range s {
		switch {
		case r == ' ':
			n += 0.28
		case unicode.In(r, unicode.Han, unicode.Hiragana, unicode.Katakana, unicode.Hangul) || (r >= 0xff00 && r <= 0xffef):
			n += 1
		default:
			n += 0.5
		}
	}
	return n
}

func number(v any) float64 {
	switch n := v.(type) {
	case int:
		return float64(n)
	case float64:
		return n
	}
	return 0
}

// ---------------------------------------------------------------------------
// fonts

// font turns the bytes a page shows into characters: by the font's map to
// Unicode, its codes one or two bytes long; or, for a simple font, by its
// encoding and the names of the glyphs it changes
// a code a font shows, and how many bytes it was written in: <41> and
// <0041> are two codes
type code struct {
	v uint32
	n int
}

type font struct {
	cmap   map[code]string
	widths []int // the lengths, in bytes, a code may have, shortest first
	single *[256]string
	none   bool // a composite font with no map: nothing it shows can be read
}

var simpleFont = &font{single: &winAnsi}

func (d *pdfDoc) font(ref any) *font {
	key := ref
	if r, ok := ref.(pdfRef); ok {
		key = r
	} else if _, ok := ref.(pdfDict); ok {
		key = nil
	}
	if key != nil {
		if f, ok := d.fonts[key]; ok {
			return f
		}
	}
	f := d.makeFont(ref)
	if key != nil {
		d.fonts[key] = f
	}
	return f
}

func (d *pdfDoc) makeFont(ref any) *font {
	dict, ok := d.resolve(ref).(pdfDict)
	if !ok {
		return simpleFont
	}
	if s, ok := d.resolve(dict["ToUnicode"]).(*pdfStream); ok {
		if body, err := d.decode(s); err == nil {
			if f := parseCMap(body); f != nil {
				return f
			}
		}
	}
	if dict["Subtype"] == pdfName("Type0") {
		return &font{none: true}
	}
	table := winAnsi
	switch enc := d.resolve(dict["Encoding"]).(type) {
	case pdfName:
		if enc == "MacRomanEncoding" {
			table = macRoman
		}
	case pdfDict:
		if d.resolve(enc["BaseEncoding"]) == pdfName("MacRomanEncoding") {
			table = macRoman
		}
		if diffs, ok := d.resolve(enc["Differences"]).(pdfArray); ok {
			code := 0
			for _, x := range diffs {
				switch v := d.resolve(x).(type) {
				case int:
					code = v
				case pdfName:
					if code >= 0 && code < 256 {
						if g, ok := glyph(string(v)); ok {
							table[code] = g
						}
					}
					code++
				}
			}
		}
	}
	return &font{single: &table}
}

func (f *font) decode(s []byte) string {
	if f.none {
		return ""
	}
	if f.single != nil {
		var out strings.Builder
		for _, c := range s {
			out.WriteString(f.single[c])
		}
		return out.String()
	}
	var b []byte
	for i := 0; i < len(s); {
		matched := false
		for _, n := range f.widths {
			if i+n > len(s) {
				break
			}
			var v uint32
			for _, c := range s[i : i+n] {
				v = v<<8 | uint32(c)
			}
			if t, ok := f.cmap[code{v, n}]; ok {
				b = append(b, t...)
				i += n
				matched = true
				break
			}
		}
		if !matched {
			// a code the map does not name: skipped, by the shortest width
			i += max(1, f.widths[0])
		}
	}
	return string(b)
}

var (
	cmapToken = regexp.MustCompile(`(?s)begincodespacerange(.*?)endcodespacerange|beginbfchar(.*?)endbfchar|beginbfrange(.*?)endbfrange`)
	hexToken  = regexp.MustCompile(`<([0-9A-Fa-f\s]*)>|\[([^\]]*)\]`)
)

// parseCMap reads a font's map to Unicode: its code lengths, and the codes
// and ranges of codes it names
func parseCMap(body []byte) *font {
	f := &font{cmap: map[code]string{}}
	lengths := map[int]bool{}
	for _, m := range cmapToken.FindAllSubmatch(body, -1) {
		switch {
		case m[1] != nil:
			for _, h := range hexToken.FindAllSubmatch(m[1], -1) {
				if n := len(compactHex(h[1])) / 2; n >= 1 && n <= 4 {
					lengths[n] = true
				}
			}
		case m[2] != nil:
			toks := hexToken.FindAllSubmatch(m[2], -1)
			for i := 0; i+1 < len(toks); i += 2 {
				v, n, ok := hexCode(toks[i][1])
				if !ok {
					continue
				}
				f.cmap[code{v, n}] = unicodeOf(toks[i+1][1])
				lengths[n] = true
			}
		case m[3] != nil:
			toks := hexToken.FindAllSubmatch(m[3], -1)
			for i := 0; i+2 < len(toks); i += 3 {
				lo, n, ok1 := hexCode(toks[i][1])
				hi, _, ok2 := hexCode(toks[i+1][1])
				if !ok1 || !ok2 || hi < lo || hi-lo > 65535 || len(f.cmap) > 200_000 {
					continue
				}
				lengths[n] = true
				if toks[i+2][2] != nil {
					// a list: one destination for each code
					list := hexToken.FindAllSubmatch(toks[i+2][2], -1)
					for k, item := range list {
						if lo+uint32(k) > hi {
							break
						}
						f.cmap[code{lo + uint32(k), n}] = unicodeOf(item[1])
					}
					continue
				}
				base := []rune(unicodeOf(toks[i+2][1]))
				if len(base) == 0 {
					continue
				}
				for c := lo; c <= hi; c++ {
					out := append([]rune{}, base...)
					out[len(out)-1] += rune(c - lo)
					f.cmap[code{c, n}] = string(out)
				}
			}
		}
	}
	if len(f.cmap) == 0 {
		return nil
	}
	for n := range lengths {
		f.widths = append(f.widths, n)
	}
	sort.Ints(f.widths)
	return f
}

func compactHex(b []byte) []byte {
	out := make([]byte, 0, len(b))
	for _, c := range b {
		if isHex(c) {
			out = append(out, c)
		}
	}
	return out
}

func hexCode(b []byte) (uint32, int, bool) {
	h := compactHex(b)
	if len(h) == 0 || len(h) > 8 {
		return 0, 0, false
	}
	if len(h)%2 == 1 {
		h = append(h, '0')
	}
	v, err := strconv.ParseUint(string(h), 16, 32)
	return uint32(v), len(h) / 2, err == nil
}

// a destination of a map is UTF-16, big-endian
func unicodeOf(b []byte) string {
	h := compactHex(b)
	raw := make([]byte, len(h)/2)
	hex.Decode(raw, h[:len(raw)*2])
	units := make([]uint16, 0, len(raw)/2)
	for i := 0; i+1 < len(raw); i += 2 {
		units = append(units, uint16(raw[i])<<8|uint16(raw[i+1]))
	}
	return string(utf16.Decode(units))
}

func isHex(c byte) bool {
	return '0' <= c && c <= '9' || 'a' <= c && c <= 'f' || 'A' <= c && c <= 'F'
}
