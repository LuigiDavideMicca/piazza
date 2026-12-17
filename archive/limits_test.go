package archive

import (
	"errors"
	"runtime"
	"strings"
	"testing"
)

// I1 of the attack round: a manifest of 1 MiB of empty people, and Slack's
// lists of the same, are refused by their count before they are decoded,
// and the refusal costs memory of the order of the file, not gigabytes.
func TestAListOfEmptyElementsIsRefusedByItsCount(t *testing.T) {
	n := (1 << 20) / 3
	empties := "[" + strings.Repeat("{},", n-1) + "{}]"
	manifest := `{"format":"piazza-workspace","version":1,"people":` + empties + `}`
	cases := map[string]map[string][]byte{
		"piazza":         {ManifestName: []byte(manifest)},
		"slack":          {"users.json": []byte(empties), "channels.json": []byte("[]")},
		"slack channels": {"users.json": []byte("[]"), "channels.json": []byte(`[{"id":"C1","name":"a","members":["` + strings.Repeat(`U1","`, n) + `U1"]}]`)},
	}
	for name, entries := range cases {
		path := zipOf(t, entries)
		z, err := Open(path, Limits{Entries: 10, Total: 64 << 20, Entry: 64 << 20})
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		runtime.GC()
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		if IsPiazza(z) {
			_, err = ReadPiazza(z)
		} else {
			_, err = ReadSlack(z)
		}
		runtime.ReadMemStats(&after)
		z.Close()
		if !errors.Is(err, ErrTooBig) {
			t.Errorf("%s: %d empty elements are read: %v", name, n, err)
		}
		if spent := after.TotalAlloc - before.TotalAlloc; spent > 64<<20 {
			t.Errorf("%s: refusing cost %d MiB", name, spent>>20)
		}
	}
}

// a message line of a room is bounded the same way
func TestAMessageOfEmptyReactionsIsRefused(t *testing.T) {
	line := `{"ref":1,"body":"x","at":"2026-01-01T00:00:00Z","reactions":[` + strings.Repeat("{},", maxLineElems) + "{}]}"
	var m Message
	if err := decodeBounded([]byte(line), maxLineElems, &m); !errors.Is(err, ErrTooBig) {
		t.Errorf("a message with %d reactions is read: %v", maxLineElems+1, err)
	}
	if err := decodeBounded([]byte(`{"ref":1,"reactions":[{"emoji":"x","people":["a","b"]}],"edits":[]}`), 3, &m); err != nil || len(m.Reactions) != 1 {
		t.Errorf("a message of three elements, the most, is refused: %v", err)
	}
}

// what is counted are the elements of arrays, at any depth, and nothing else
func TestCountElements(t *testing.T) {
	for raw, want := range map[string]int{
		`{}`:                           0,
		`[]`:                           0,
		`[1,2,3]`:                      3,
		`{"a":[1,[2,3]],"b":{"c":[]}}`: 4,
		`{"a":"[1,2]","b":["x"]}`:      1,
		`[{"a":[{}]},null]`:            3,
	} {
		if err := countElements([]byte(raw), want); err != nil {
			t.Errorf("%s: %v with %d allowed", raw, err, want)
		}
		if want > 0 {
			if err := countElements([]byte(raw), want-1); !errors.Is(err, ErrTooBig) {
				t.Errorf("%s: passes with %d allowed", raw, want-1)
			}
		}
	}
}
