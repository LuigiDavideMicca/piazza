package filetext

import (
	"bytes"
	"errors"
	"io"
	"strconv"
)

// parser reads the values of a pdf - numbers, names, strings, arrays,
// dictionaries, references - from a file's bytes or a content stream's. In
// a content stream a bare word is an operator; in the file it is a keyword.
// It never reads past its bytes, and refuses to nest deeper than
// maxNesting.
type parser struct {
	data    []byte
	pos     int
	content bool
}

var errSyntax = errors.New("filetext: pdf syntax")

func isSpace(c byte) bool {
	return c == ' ' || c == '\n' || c == '\r' || c == '\t' || c == '\f' || c == 0
}

func isDelim(c byte) bool {
	switch c {
	case '(', ')', '<', '>', '[', ']', '{', '}', '/', '%':
		return true
	}
	return false
}

func (p *parser) skip() {
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		switch {
		case isSpace(c):
			p.pos++
		case c == '%':
			for p.pos < len(p.data) && p.data[p.pos] != '\n' && p.data[p.pos] != '\r' {
				p.pos++
			}
		default:
			return
		}
	}
}

// int reads a whole number, as an object stream's index lists them
func (p *parser) int() (int, bool) {
	p.skip()
	start := p.pos
	for p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '9' && p.pos-start < 10 {
		p.pos++
	}
	if p.pos == start {
		return 0, false
	}
	n, err := strconv.Atoi(string(p.data[start:p.pos]))
	return n, err == nil
}

func (p *parser) value(depth int) (any, error) {
	if depth > maxNesting {
		return nil, errSyntax
	}
	p.skip()
	if p.pos >= len(p.data) {
		return nil, io.EOF
	}
	c := p.data[p.pos]
	switch {
	case c == '/':
		return p.name(), nil
	case c == '(':
		return p.literal(), nil
	case c == '<' && p.pos+1 < len(p.data) && p.data[p.pos+1] == '<':
		p.pos += 2
		return p.dict(depth)
	case c == '<':
		return p.hexString(), nil
	case c == '[':
		p.pos++
		var out pdfArray
		for {
			p.skip()
			if p.pos >= len(p.data) {
				return out, nil
			}
			if p.data[p.pos] == ']' {
				p.pos++
				return out, nil
			}
			v, err := p.value(depth + 1)
			if err != nil {
				return nil, err
			}
			if len(out) < 1<<16 {
				out = append(out, v)
			}
		}
	case c == '+' || c == '-' || c == '.' || (c >= '0' && c <= '9'):
		return p.number(), nil
	case c == ')' || c == '>' || c == ']' || c == '{' || c == '}':
		p.pos++
		return pdfKey(string(c)), nil
	}
	start := p.pos
	for p.pos < len(p.data) && !isSpace(p.data[p.pos]) && !isDelim(p.data[p.pos]) && p.pos-start < 64 {
		p.pos++
	}
	word := string(p.data[start:p.pos])
	if p.pos == start {
		p.pos++
		return pdfKey(word), nil
	}
	switch word {
	case "true":
		return true, nil
	case "false":
		return false, nil
	case "null":
		return nil, nil
	}
	if p.content && word == "BI" {
		p.inlineImage()
	}
	return pdfKey(word), nil
}

// an inline image's bytes are not text: everything to its EI is passed over
func (p *parser) inlineImage() {
	at := bytes.Index(p.data[p.pos:], []byte("ID"))
	if at < 0 {
		p.pos = len(p.data)
		return
	}
	from := p.pos + at + 2
	for i := from; i+2 <= len(p.data); i++ {
		if p.data[i] == 'E' && i+1 < len(p.data) && p.data[i+1] == 'I' && (i == 0 || isSpace(p.data[i-1])) && (i+2 == len(p.data) || isSpace(p.data[i+2])) {
			p.pos = i + 2
			return
		}
	}
	p.pos = len(p.data)
}

func (p *parser) name() pdfName {
	p.pos++
	var b []byte
	for p.pos < len(p.data) && !isSpace(p.data[p.pos]) && !isDelim(p.data[p.pos]) && len(b) < 256 {
		c := p.data[p.pos]
		if c == '#' && p.pos+2 < len(p.data) && isHex(p.data[p.pos+1]) && isHex(p.data[p.pos+2]) {
			v, _ := strconv.ParseUint(string(p.data[p.pos+1:p.pos+3]), 16, 8)
			b = append(b, byte(v))
			p.pos += 3
			continue
		}
		b = append(b, c)
		p.pos++
	}
	return pdfName(b)
}

func (p *parser) literal() string {
	p.pos++
	var b []byte
	open := 1
	for p.pos < len(p.data) {
		c := p.data[p.pos]
		p.pos++
		switch c {
		case '(':
			open++
		case ')':
			if open--; open == 0 {
				return string(b)
			}
		case '\\':
			if p.pos >= len(p.data) {
				return string(b)
			}
			e := p.data[p.pos]
			p.pos++
			switch e {
			case 'n':
				c = '\n'
			case 'r':
				c = '\r'
			case 't':
				c = '\t'
			case 'b':
				c = '\b'
			case 'f':
				c = '\f'
			case '\r':
				if p.pos < len(p.data) && p.data[p.pos] == '\n' {
					p.pos++
				}
				continue
			case '\n':
				continue
			default:
				if e >= '0' && e <= '7' {
					v := int(e - '0')
					for k := 0; k < 2 && p.pos < len(p.data) && p.data[p.pos] >= '0' && p.data[p.pos] <= '7'; k++ {
						v = v*8 + int(p.data[p.pos]-'0')
						p.pos++
					}
					c = byte(v)
				} else {
					c = e
				}
			}
		}
		b = append(b, c)
	}
	return string(b)
}

func (p *parser) hexString() string {
	p.pos++
	end := bytes.IndexByte(p.data[p.pos:], '>')
	if end < 0 {
		end = len(p.data) - p.pos
	}
	raw, _ := unhex(p.data[p.pos : p.pos+end])
	p.pos += end + 1
	return string(raw)
}

func (p *parser) dict(depth int) (pdfDict, error) {
	out := pdfDict{}
	for {
		p.skip()
		if p.pos >= len(p.data) {
			return out, nil
		}
		if p.data[p.pos] == '>' {
			p.pos++
			if p.pos < len(p.data) && p.data[p.pos] == '>' {
				p.pos++
			}
			return out, nil
		}
		if p.data[p.pos] != '/' {
			// a key that is not a name: the dictionary is not one
			return nil, errSyntax
		}
		key := p.name()
		v, err := p.value(depth + 1)
		if err != nil {
			return out, nil
		}
		if len(out) < 4096 {
			out[key] = v
		}
	}
}

// number reads an integer or a real; in the file, "12 0 R" is a reference
func (p *parser) number() any {
	start := p.pos
	if c := p.data[p.pos]; c == '+' || c == '-' {
		p.pos++
	}
	dot := false
	for p.pos < len(p.data) && p.pos-start < 32 {
		c := p.data[p.pos]
		if c == '.' && !dot {
			dot = true
		} else if c < '0' || c > '9' {
			break
		}
		p.pos++
	}
	text := string(p.data[start:p.pos])
	if dot {
		f, _ := strconv.ParseFloat(text, 64)
		return f
	}
	n, err := strconv.Atoi(text)
	if err != nil {
		return 0
	}
	if !p.content {
		// a generation number and R after it make a reference
		save := p.pos
		if gen, ok := p.int(); ok {
			p.skip()
			if p.pos < len(p.data) && p.data[p.pos] == 'R' && (p.pos+1 == len(p.data) || isSpace(p.data[p.pos+1]) || isDelim(p.data[p.pos+1])) {
				p.pos++
				return pdfRef{num: n, gen: gen}
			}
		}
		p.pos = save
	}
	return n
}

// stream reads the bytes of a stream that follows a dictionary just read:
// as long as its /Length says when that ends where the stream does, and up
// to the endstream that follows otherwise
func (p *parser) stream(dict pdfDict) ([]byte, bool) {
	p.skip()
	if !bytes.HasPrefix(p.data[p.pos:], []byte("stream")) {
		return nil, false
	}
	start := p.pos + len("stream")
	if start < len(p.data) && p.data[start] == '\r' {
		start++
	}
	if start < len(p.data) && p.data[start] == '\n' {
		start++
	}
	if n, ok := dict["Length"].(int); ok && n >= 0 && start+n <= len(p.data) {
		rest := &parser{data: p.data, pos: start + n}
		rest.skip()
		if bytes.HasPrefix(p.data[rest.pos:], []byte("endstream")) {
			p.pos = rest.pos + len("endstream")
			return p.data[start : start+n], true
		}
	}
	end := bytes.Index(p.data[start:], []byte("endstream"))
	if end < 0 {
		return nil, false
	}
	raw := p.data[start : start+end]
	raw = bytes.TrimSuffix(raw, []byte("\n"))
	raw = bytes.TrimSuffix(raw, []byte("\r"))
	p.pos = start + end + len("endstream")
	return raw, true
}
