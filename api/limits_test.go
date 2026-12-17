package api

import (
	"bytes"
	"context"
	"encoding/binary"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"piazza/db"
)

// a png's header for a picture of w x h, which is all Inspect reads
func pngHeader(w, h uint32) []byte {
	var b bytes.Buffer
	b.WriteString("\x89PNG\r\n\x1a\n")
	ihdr := make([]byte, 13)
	binary.BigEndian.PutUint32(ihdr[0:], w)
	binary.BigEndian.PutUint32(ihdr[4:], h)
	ihdr[8], ihdr[9] = 8, 6
	binary.Write(&b, binary.BigEndian, uint32(len(ihdr)))
	chunk := append([]byte("IHDR"), ihdr...)
	b.Write(chunk)
	binary.Write(&b, binary.BigEndian, crc32.ChecksumIEEE(chunk))
	return b.Bytes()
}

// I11: a face and an emoji are refused by their sides, before anything decodes
func TestPicturesAreHeldToTheirSides(t *testing.T) {
	for _, c := range []struct {
		w, h uint32
		side int
		over bool
	}{
		{4096, 4096, maxFaceSide, false},
		{4097, 10, maxFaceSide, true},
		{100000, 100000, maxFaceSide, true},
		{1024, 512, maxEmojiSide, false},
		{40000, 40000, maxEmojiSide, true},
	} {
		if got := sideOver(bytes.NewReader(pngHeader(c.w, c.h)), c.side); got != c.over {
			t.Errorf("%dx%d against %d: over %v", c.w, c.h, c.side, got)
		}
	}
	if sideOver(strings.NewReader("not a picture"), 1) {
		t.Error("what is not a picture is the store's to refuse")
	}
}

// I3: below the floor nothing is taken, and the answer says why
func TestTheDiskFloor(t *testing.T) {
	was := diskFree
	t.Cleanup(func() { diskFree = was })
	diskFree = func(string) (int64, bool) { return 2 << 30, true }
	w := httptest.NewRecorder()
	if diskShort(w, 512<<20) {
		t.Errorf("2 GB free, 512 MB asked, a floor of 1 GB: refused")
	}
	if !diskShort(w, 1536<<20) || w.Code != http.StatusInsufficientStorage {
		t.Errorf("2 GB free, 1.5 GB asked: %d", w.Code)
	}
	diskFree = func(string) (int64, bool) { return 0, false }
	if diskShort(httptest.NewRecorder(), 1<<40) {
		t.Error("a disk that cannot say is refused")
	}
}

// I3 and I4, against the database: the day's budget and the workspace's
// quota are each taken in one step, so that uploads sent together find no
// room that only one of them has
func TestBudgetsHoldUnderUploadsSentTogether(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	user := w.user("Fill Er", false)
	defer db.DB.Exec(`delete from upload_days where user_id = $1`, user)

	setLive(t, func(l *liveSettings) { l.maxUploadDayBytes = 100 })
	var mu sync.Mutex
	took, wg := 0, sync.WaitGroup{}
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			rec := httptest.NewRecorder()
			if spendUploadDay(rec, httptest.NewRequest("POST", "/", nil), user, 30) {
				mu.Lock()
				took++
				mu.Unlock()
			} else if rec.Code != http.StatusForbidden {
				t.Errorf("past the budget: %d %s", rec.Code, rec.Body)
			}
		}()
	}
	wg.Wait()
	if took != 3 {
		t.Errorf("%d uploads of 30 bytes fit in a day of 100", took)
	}
	refundUploadDay(ctx, user, 30)
	if !spendUploadDay(httptest.NewRecorder(), httptest.NewRequest("POST", "/", nil), user, 30) {
		t.Error("what was given back cannot be spent again")
	}

	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Quota') returning id`, "quota-"+randomHex(4))
	w.wss = append(w.wss, ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, ws, user)
	room := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, user)
	setLive(t, func(l *liveSettings) { l.maxStorageBytes = 50 })
	kept := 0
	for i := range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			full, err := recordAttachment(ctx, ws, randomHex(16), room, user, "f.txt", "text/plain", int64(20), nil, nil, "none", nil, nil, "none")
			if err != nil {
				t.Errorf("upload %d: %v", i, err)
			}
			if !full {
				mu.Lock()
				kept++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if kept != 2 {
		t.Errorf("%d files of 20 bytes kept under a quota of 50", kept)
	}
}
