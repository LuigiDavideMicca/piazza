package api

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"hash/crc32"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/LuigiDavideMicca/borgo"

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

// I7: the topics of a handshake are answered together, the same as each
// would be answered alone
func TestTopicsAreAnsweredTogether(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	me, other := w.user("Sock Et", false), w.user("Out Sider", false)
	ws := w.id(`insert into workspaces (slug, name) values ($1, 'Topics') returning id`, "topics-"+randomHex(4))
	elsewhere := w.id(`insert into workspaces (slug, name) values ($1, 'Else') returning id`, "else-"+randomHex(4))
	w.wss = append(w.wss, ws, elsewhere)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member'), ($1, $3, 'owner'), ($4, $3, 'owner')`, ws, me, other, elsewhere)
	open := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, other)
	secret := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'secret', 'secret', 'private', $2) returning id`, ws, other)
	mine := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'mine', 'mine', 'private', $2) returning id`, ws, other)
	far := w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'far', 'far', 'public', $2) returning id`, elsewhere, other)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3), ($4, $3), ($5, $3)`, mine, me, other, secret, open)
	w.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, open, me)
	said := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'hi') returning id`, open, other)
	hidden := w.id(`insert into messages (channel_id, user_id, body) values ($1, $2, 'psst') returning id`, secret, other)

	n := func(kind string, id int64) string { return kind + ":" + strconv.FormatInt(id, 10) }
	want := map[string]bool{
		n("user", me): true, n("user", other): false,
		n("workspace", ws): true, n("workspace", elsewhere): false,
		n("channel", open): true, n("channel", mine): true, n("channel", secret): false, n("channel", far): false,
		n("thread", said): true, n("thread", hidden): false,
		"channel:x": false, "nonsense": false, "channel:007": false,
	}
	topics := make([]string, 0, len(want))
	for topic := range want {
		topics = append(topics, topic)
	}
	got := mayHold(ctx, Me{UserID: me}, topics)
	for topic, held := range want {
		if got[topic] != held {
			t.Errorf("%s: held %v, want %v", topic, got[topic], held)
		}
		if alone := mayHold(ctx, Me{UserID: me}, []string{topic})[topic]; alone != held {
			t.Errorf("%s alone: held %v, want %v", topic, alone, held)
		}
	}
}

// I12: one workspace's many files do not come before another's one
func TestThumbnailsTakeTurnsBetweenWorkspaces(t *testing.T) {
	openForLog(t)
	useStore(t)
	withFileKeys(t, strings.Repeat("k", 44))
	ctx := context.Background()
	w := &world{t: t, ctx: ctx}
	defer w.cleanup()
	user := w.user("Bulk Sender", false)
	room := func(name string) int64 {
		ws := w.id(`insert into workspaces (slug, name) values ($1, $2) returning id`, name+"-"+randomHex(4), name)
		w.wss = append(w.wss, ws)
		return w.id(`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, 'general', 'general', 'public', $2) returning id`, ws, user)
	}
	busy, quiet := room("busy"), room("quiet")
	file := func(channel int64) string {
		id := randomHex(16)
		w.exec(`insert into attachments (id, channel_id, user_id, filename, mime, bytes) values ($1, $2, $3, 'a.png', 'image/png', 1)`, id, channel, user)
		t.Cleanup(func() { db.DB.Exec(`delete from borgo_jobs where key = 'thumb:' || $1`, id) })
		return id
	}
	var many []string
	for range 5 {
		id := file(busy)
		thumbsLater(ctx, id)
		many = append(many, id)
	}
	one := file(quiet)
	thumbsLater(ctx, one)
	var order []string
	rows, err := db.DB.Query(`select split_part(key, ':', 2) from borgo_jobs
	  where kind = 'thumb' and split_part(key, ':', 2) = any($1) order by run_at, id`, append(many, one))
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var id string
		rows.Scan(&id)
		order = append(order, id)
	}
	rows.Close()
	if len(order) != 6 || order[0] != many[0] || order[1] != one {
		t.Errorf("the quiet workspace's file is not second: %v (busy %v, quiet %s)", order, many, one)
	}
}

// a route past its turn for a connection answers busy, quickly, and says
// when to try again; any other error is left to the route
func TestAPoolRunDryIsABusyAnswer(t *testing.T) {
	rec := httptest.NewRecorder()
	if !answerBusy(rec, fmt.Errorf("upload: %w", borgo.ErrPoolBusy)) || rec.Code != http.StatusServiceUnavailable || rec.Header().Get("Retry-After") != "1" {
		t.Errorf("a pool run dry: %d %v", rec.Code, rec.Header())
	}
	if answerBusy(httptest.NewRecorder(), errors.New("something else")) {
		t.Error("another error was answered as busy")
	}
}

// I10: a NUL is refused with a 400, never taken to the database. A path or
// a query is piazza's to look at, for every route at once; a body bound by
// borgo is refused by borgo since 1.5.0, naming the field
func TestANULIsRefusedWhereverItComes(t *testing.T) {
	reached := false
	h := guardAPI(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { reached = true }))
	for _, target := range []string{"/api/w/acme/search?q=a%00b", "/api/w/acme%00/channels", "/api/scim/v2/Users?filter=a%00"} {
		reached = false
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("GET", target, nil))
		if rec.Code != http.StatusBadRequest || reached {
			t.Errorf("%s: %d, reached the route %v", target, rec.Code, reached)
		}
	}
	r := httptest.NewRequest("POST", "/api/w/acme/sections", strings.NewReader(`{"name":"a\u0000b"}`))
	r.Header.Set("Content-Type", "application/json")
	if _, err := borgo.Bind[NewSection](r); err == nil {
		t.Error("a body with a NUL was bound")
	} else {
		rec := httptest.NewRecorder()
		borgo.BindError(rec, err)
		if rec.Code != http.StatusBadRequest {
			t.Errorf("a body with a NUL: %d %s", rec.Code, rec.Body)
		}
	}
}
