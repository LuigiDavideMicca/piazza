package filetext

import (
	"strconv"
	"strings"
)

// The two encodings a simple font names most, and the names of the glyphs
// a font's /Differences puts in their place.

// winAnsi is Windows-1252: what a simple font with no encoding of its own
// is read as, since most files that have one were written on Windows
var winAnsi = func() (t [256]string) {
	for c := 0x20; c < 0x100; c++ {
		t[c] = string(win1252(byte(c)))
	}
	t[0x7f] = ""
	return t
}()

var macRoman = func() (t [256]string) {
	for c := 0x20; c < 0x7f; c++ {
		t[c] = string(rune(c))
	}
	upper := []rune("ÄÅÇÉÑÖÜáàâäãåçéèêëíìîïñóòôöõúùûü†°¢£§•¶ß®©™´¨≠ÆØ∞±≤≥¥µ∂∑∏π∫ªºΩæø¿¡¬√ƒ≈∆«»… ÀÃÕŒœ–—“”‘’÷◊ÿŸ⁄€‹›ﬁﬂ‡·‚„‰ÂÊÁËÈÍÎÏÌÓÔÒÚÛÙıˆ˜¯˘˙˚¸˝˛ˇ")
	for i, r := range upper {
		t[0x80+i] = string(r)
	}
	return t
}()

var glyphs = map[string]rune{
	"space": ' ', "exclam": '!', "quotedbl": '"', "numbersign": '#', "dollar": '$', "percent": '%',
	"ampersand": '&', "quotesingle": '\'', "quoteright": '’', "quoteleft": '‘', "parenleft": '(',
	"parenright": ')', "asterisk": '*', "plus": '+', "comma": ',', "hyphen": '-', "period": '.',
	"slash": '/', "colon": ':', "semicolon": ';', "less": '<', "equal": '=', "greater": '>',
	"question": '?', "at": '@', "bracketleft": '[', "backslash": '\\', "bracketright": ']',
	"asciicircum": '^', "underscore": '_', "grave": '`', "braceleft": '{', "bar": '|',
	"braceright": '}', "asciitilde": '~', "zero": '0', "one": '1', "two": '2', "three": '3',
	"four": '4', "five": '5', "six": '6', "seven": '7', "eight": '8', "nine": '9',
	"bullet": '•', "endash": '–', "emdash": '—', "quotedblleft": '“', "quotedblright": '”',
	"quotesinglbase": '‚', "quotedblbase": '„', "ellipsis": '…', "dagger": '†', "daggerdbl": '‡',
	"trademark": '™', "copyright": '©', "registered": '®', "degree": '°', "section": '§',
	"paragraph": '¶', "cent": '¢', "sterling": '£', "yen": '¥', "Euro": '€', "currency": '¤',
	"guillemotleft": '«', "guillemotright": '»', "guilsinglleft": '‹', "guilsinglright": '›',
	"exclamdown": '¡', "questiondown": '¿', "periodcentered": '·', "multiply": '×', "divide": '÷',
	"minus": '−', "nbspace": ' ', "germandbls": 'ß', "ae": 'æ', "AE": 'Æ', "oe": 'œ', "OE": 'Œ',
	"oslash": 'ø', "Oslash": 'Ø', "eth": 'ð', "Eth": 'Ð', "thorn": 'þ', "Thorn": 'Þ',
	"dotlessi": 'ı', "lslash": 'ł', "Lslash": 'Ł', "fi": 'ﬁ', "fl": 'ﬂ', "ff": 'ﬀ', "ffi": 'ﬃ',
	"ffl": 'ﬄ', "perthousand": '‰', "florin": 'ƒ', "plusminus": '±', "mu": 'µ', "ordfeminine": 'ª',
	"ordmasculine": 'º', "onehalf": '½', "onequarter": '¼', "threequarters": '¾', "logicalnot": '¬',
}

// the marks a glyph's name may end in, as the combining characters they are:
// "eacute" is e and an acute, which search's fold puts back together
var accents = []struct {
	name string
	mark rune
}{
	{"acute", '́'}, {"grave", '̀'}, {"circumflex", '̂'}, {"dieresis", '̈'},
	{"tilde", '̃'}, {"ring", '̊'}, {"cedilla", '̧'}, {"caron", '̌'},
	{"breve", '̆'}, {"macron", '̄'}, {"ogonek", '̨'}, {"dotaccent", '̇'},
	{"hungarumlaut", '̋'}, {"commaaccent", '̦'},
}

// glyph is the character a glyph's name stands for; an accented letter is
// given as its letter and its mark
func glyph(name string) (string, bool) {
	if r, ok := glyphs[name]; ok {
		return string(r), true
	}
	if len(name) == 1 && (name[0] >= 'a' && name[0] <= 'z' || name[0] >= 'A' && name[0] <= 'Z') {
		return name, true
	}
	if hexPart, ok := strings.CutPrefix(name, "uni"); ok && len(hexPart) >= 4 {
		return codePoint(hexPart[:4])
	}
	if hexPart, ok := strings.CutPrefix(name, "u"); ok && len(hexPart) >= 4 && len(hexPart) <= 6 {
		return codePoint(hexPart)
	}
	for _, a := range accents {
		if base, ok := strings.CutSuffix(name, a.name); ok && len(base) == 1 {
			if b, ok := glyph(base); ok {
				return b + string(a.mark), true
			}
		}
	}
	return "", false
}

func codePoint(h string) (string, bool) {
	v, err := strconv.ParseUint(h, 16, 32)
	if err != nil || v == 0 || v >= 0x110000 || (v >= 0xd800 && v <= 0xdfff) {
		return "", false
	}
	return string(rune(v)), true
}
