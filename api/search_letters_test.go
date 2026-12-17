package api

import (
	"testing"

	"piazza/db"
)

// Greek loses its tonos and its dialytika, and a Vietnamese word its tones
// and none of its letters (0134), in the database as in lib/search.ts, whose
// tests hold the same cases.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run SearchFolds -v
func TestSearchFoldsGreekAndVietnamese(t *testing.T) {
	openForLog(t)
	for _, c := range []struct{ text, want string }{
		{"Καλημέρα, Ευρωπαϊκή ΐ ἄνθρωπος", "καλημερα, ευρωπαικη ι ανθρωποσ"},
		{"Phở đường Tiếng Việt ăn ở", "phơ đương tiêng viêt ăn ơ"},
		{"cà phê tôi você", "ca phe toi voce"},
		// what 0130 did stays done
		{"Perché così? Año, AÇÃO, Müller", "perche cosi? ano, acao, muller"},
		{"йёж ガイド 회의 øæ", "йёж ガイド 회의 øæ"},
		{"plain words", "plain words"},
	} {
		var got string
		if err := db.DB.QueryRow(`select search_plain($1)`, c.text).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != c.want {
			t.Errorf("search_plain(%q) = %q, want %q", c.text, got, c.want)
		}
	}
	// and a word asked without its marks finds the word written with them,
	// through the index's grams and the check against the text
	for _, c := range []struct {
		written, asked string
		found          bool
	}{
		{"Καλημέρα σε όλους", "καλημερα", true},
		{"καλημερα σε ολους", "Καλημέρα", true},
		{"Η Ευρωπαϊκή Ένωση", "ευρωπαικη", true},
		{"Tối nay ăn phở không?", "phở", true},
		{"Tối nay ăn phở không?", "phơ", true},
		{"Tối nay ăn phở không?", "phờ", true},
		// "phố", the street, is another word: its letters say so
		{"Tối nay ăn phở không?", "phố", false},
		{"Perché no", "perche", true},
	} {
		var found bool
		if err := db.DB.QueryRow(`select search_plain_grams($1) @> search_plain_asks(array[search_plain($2)])
		                                 and strpos(search_plain($1), search_plain($2)) > 0`, c.written, c.asked).Scan(&found); err != nil {
			t.Fatal(err)
		}
		if found != c.found {
			t.Errorf("%q asked in %q: found %v, want %v", c.asked, c.written, found, c.found)
		}
	}
}
