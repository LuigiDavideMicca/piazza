package api

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"io"
	"os"
	"strings"
	"testing"

	"piazza/archive"
	"piazza/db"
)

// Against a database, as the security log's tests are:
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run 'Retention|Hold' -v

type keptWorld struct {
	*world
	ws, owner, member         int64
	general, quick, vault, dm int64
	generalC, quickC, dmC     Channel
}

func newKeptWorld(t *testing.T) *keptWorld {
	openForLog(t)
	useStore(t)
	w := &world{t: t, ctx: context.Background()}
	t.Cleanup(w.cleanup)
	k := &keptWorld{world: w}
	k.owner, k.member = w.user("Olga", false), w.user("Marco", false)
	k.ws = w.id(`insert into workspaces (slug, name) values ($1, 'Kept') returning id`, "kept-"+randomHex(4))
	w.wss = append(w.wss, k.ws)
	w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner'), ($1, $3, 'member')`, k.ws, k.owner, k.member)
	room := func(slug, kind string) int64 {
		return w.id(`insert into channels (workspace_id, slug, name, kind) values ($1, $2, $2, $3) returning id`, k.ws, slug, kind)
	}
	k.general, k.quick, k.vault, k.dm = room("general", "public"), room("quick", "public"), room("vault", "private"), room("dm-a-b", "dm")
	k.generalC = Channel{ID: k.general, WorkspaceID: k.ws, Kind: "public", Name: "general"}
	k.quickC = Channel{ID: k.quick, WorkspaceID: k.ws, Kind: "public", Name: "quick"}
	k.dmC = Channel{ID: k.dm, WorkspaceID: k.ws, Kind: "dm"}
	return k
}

// a message said so many days ago
func (k *keptWorld) said(room, by int64, body string, daysAgo int) int64 {
	return k.id(`insert into messages (channel_id, user_id, body, created_at) values ($1, $2, $3, now() - make_interval(days => $4)) returning id`,
		room, by, body, daysAgo)
}

// a file on a message, put there so many days ago; voice makes it a voice message
func (k *keptWorld) file(message, room int64, daysAgo int, voice bool) string {
	key := randomHex(16)
	var ms any
	if voice {
		ms = 4000
	}
	k.exec(`insert into attachments (id, message_id, channel_id, filename, mime, bytes, created_at, voice_ms)
	        values ($1, $2, $3, 'f.bin', 'application/octet-stream', 3, now() - make_interval(days => $4), $5)`, key, message, room, daysAgo, ms)
	if err := putFile(k.ctx, uploads, key, []byte("abc")); err != nil {
		k.t.Fatal(err)
	}
	return key
}

func (k *keptWorld) there(message int64) bool {
	var n int
	db.DB.QueryRowContext(k.ctx, `select count(*) from messages where id = $1 and deleted_at is null`, message).Scan(&n)
	return n == 1
}

func (k *keptWorld) fileThere(key string) bool {
	var n int
	db.DB.QueryRowContext(k.ctx, `select count(*) from attachments where id = $1`, key).Scan(&n)
	return n == 1
}

func (k *keptWorld) stored(key string) bool {
	f, err := openFile(k.ctx, uploads, key)
	if err != nil {
		return false
	}
	f.Close()
	return true
}

func days(n int) *int { return &n }

// A room's own rule stands before the workspace's, conversations have
// theirs, files and voice messages leave sooner than their messages, what
// is pinned stays - and the preview counts exactly what the sweep takes.
func TestRetentionByRoomAndByKind(t *testing.T) {
	k := newKeptWorld(t)
	old := k.said(k.general, k.member, "forty days old, in a room of thirty", 40)
	young := k.said(k.general, k.member, "twenty days old", 20)
	pinned := k.said(k.general, k.member, "old and pinned", 40)
	k.exec(`update messages set pinned_at = now() where id = $1`, pinned)
	inQuick := k.said(k.quick, k.member, "ten days old, in a room of seven", 10)
	quickYoung := k.said(k.quick, k.member, "three days old, in a room of seven", 3)
	inVault := k.said(k.vault, k.member, "a year old, in a room that keeps everything", 365)
	inDM := k.said(k.dm, k.member, "fifteen days old, between two people", 15)
	dmYoung := k.said(k.dm, k.member, "five days old, between two people", 5)
	withFile := k.said(k.general, k.member, "words and a file of twelve days", 12)
	oldFile := k.file(withFile, k.general, 12, false)
	onlyVoice := k.said(k.general, k.member, "", 6)
	oldVoice := k.file(onlyVoice, k.general, 6, true)
	youngVoice := k.file(k.said(k.general, k.member, "", 1), k.general, 1, true)
	goesWithMessage := k.file(old, k.general, 40, false)

	rules := Retention{Days: 30, DMDays: days(14), FileDays: days(10), VoiceDays: days(5)}
	k.exec(`update channels set retention_days = 7 where id = $1`, k.quick)
	k.exec(`update channels set retention_days = 0 where id = $1`, k.vault)

	// the preview first, with nothing set on the workspace yet: it counts
	// from what it is handed
	got, err := countPast(k.ctx, k.ws, RetentionTrial{Retention: rules})
	if err != nil {
		t.Fatal(err)
	}
	if got.RoomMessages != 2 || got.DMMessages != 1 || got.Files != 1 || got.VoiceMessages != 1 || got.Pinned != 1 || got.Held != 0 || got.Oldest == nil {
		t.Fatalf("the preview counts %+v", got)
	}
	// and it changed nothing
	if !k.there(old) || !k.there(inQuick) || !k.there(inDM) || !k.fileThere(oldFile) {
		t.Fatal("the preview took something away")
	}
	// a room's rule tried before it is set
	tried, err := countPast(k.ctx, k.ws, RetentionTrial{Retention: rules, ChannelID: k.vault, RoomDays: days(100)})
	if err != nil || tried.RoomMessages != 3 {
		t.Fatalf("a rule tried on the vault counts %+v (%v)", tried, err)
	}

	k.exec(`update workspaces set retention_days = 30, retention_dm_days = 14, retention_file_days = 10, retention_voice_days = 5 where id = $1`, k.ws)
	sweepOld(k.ctx)

	for name, id := range map[string]int64{"past the workspace's rule": old, "past its room's rule": inQuick, "past the conversations' rule": inDM} {
		if k.there(id) {
			t.Errorf("a message %s is still there", name)
		}
	}
	for name, id := range map[string]int64{"inside the rule": young, "pinned": pinned, "inside its room's rule": quickYoung,
		"in a room that keeps everything": inVault, "inside the conversations' rule": dmYoung, "whose file went": withFile} {
		if !k.there(id) {
			t.Errorf("a message %s is gone", name)
		}
	}
	if k.fileThere(oldFile) || k.stored(oldFile) {
		t.Error("a file past the files' rule is still there")
	}
	if k.fileThere(oldVoice) || k.stored(oldVoice) || k.there(onlyVoice) {
		t.Error("a voice message past its rule is still there, or its empty message is")
	}
	if !k.fileThere(youngVoice) || !k.stored(youngVoice) {
		t.Error("a voice message inside its rule is gone")
	}
	if k.fileThere(goesWithMessage) || k.stored(goesWithMessage) {
		t.Error("the file of a message that went is still there")
	}
	// swept, the preview of the same rules has nothing left to count
	after, err := countPast(k.ctx, k.ws, RetentionTrial{Retention: rules})
	if err != nil || after.RoomMessages+after.DMMessages+after.Files+after.VoiceMessages != 0 || after.Pinned != 1 {
		t.Fatalf("after the sweep the preview counts %+v (%v)", after, err)
	}
	// conversations with a rule of 0 are kept whatever the rooms' rule
	k.exec(`update workspaces set retention_days = 1, retention_dm_days = 0 where id = $1`, k.ws)
	sweepOld(k.ctx)
	if !k.there(dmYoung) || k.there(young) {
		t.Error("conversations kept for good followed the rooms' rule")
	}
}

// A hold suspends retention for its room and for its person, keeps aside
// what is deleted by hand, is carried by the export, and lets go of what
// it kept when it is released.
func TestLegalHoldSuspendsDeletion(t *testing.T) {
	k := newKeptWorld(t)
	k.exec(`update workspaces set retention_days = 30 where id = $1`, k.ws)
	inHeldRoom := k.said(k.quick, k.owner, "old, in a room under a hold", 90)
	byHeldPerson := k.said(k.general, k.member, "old, by somebody under a hold", 90)
	byHeldInDM := k.said(k.dm, k.member, "old, by them, between two people", 90)
	byOther := k.said(k.general, k.owner, "old, by nobody held", 90)
	fileOfHeld := k.file(byHeldPerson, k.general, 90, false)
	k.exec(`update workspaces set retention_file_days = 10 where id = $1`, k.ws)

	hold := func(kind string, room, person any, name string) int64 {
		return k.id(`insert into legal_holds (workspace_id, kind, channel_id, user_id, name, reason, set_by, set_by_name)
		             values ($1, $2, $3, $4, $5, 'matter 12', $6, '@olga') returning id`, k.ws, kind, room, person, name, k.owner)
	}
	roomHold := hold("room", k.quick, nil, "#quick")
	personHold := hold("person", nil, k.member, "@marco")

	got, err := countPast(k.ctx, k.ws, RetentionTrial{Retention: Retention{Days: 30}})
	if err != nil || got.RoomMessages != 1 || got.Held != 3 {
		t.Fatalf("under two holds the preview counts %+v (%v)", got, err)
	}
	sweepOld(k.ctx)
	if !k.there(inHeldRoom) || !k.there(byHeldPerson) || !k.there(byHeldInDM) || !k.fileThere(fileOfHeld) {
		t.Fatal("retention took something a hold covers")
	}
	if k.there(byOther) {
		t.Fatal("a hold kept what it does not cover")
	}
	if n, _ := holdsStanding(k.ctx, k.ws, 0); n != 2 {
		t.Fatalf("%d holds stand", n)
	}
	if kept, _ := roomHeld(k.ctx, k.generalC); !kept {
		t.Error("a room somebody under a hold wrote in may be deleted")
	}

	// deleted by hand: out of the room, kept aside with its file's bytes
	msg := Message{ID: byHeldPerson, UserID: k.member, Body: "old, by somebody under a hold"}
	tx, err := db.DB.BeginTx(k.ctx, nil)
	if err != nil {
		t.Fatal(err)
	}
	kept, err := keepAside(k.ctx, tx, k.generalC, msg, "@marco")
	if err != nil || !kept {
		t.Fatalf("a held message was not kept aside: %v %v", kept, err)
	}
	tx.ExecContext(k.ctx, `update messages set deleted_at = now(), body = '' where id = $1`, byHeldPerson)
	tx.ExecContext(k.ctx, `delete from attachments where message_id = $1`, byHeldPerson)
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
	var body string
	db.DB.QueryRowContext(k.ctx, `select body from held_messages where message_id = $1`, byHeldPerson).Scan(&body)
	if body != msg.Body || !k.stored(fileOfHeld) || k.fileThere(fileOfHeld) {
		t.Fatalf("kept aside: %q, file stored %v, file on the message %v", body, k.stored(fileOfHeld), k.fileThere(fileOfHeld))
	}
	// what nobody holds is not kept aside
	tx, _ = db.DB.BeginTx(k.ctx, nil)
	if kept, err := keepAside(k.ctx, tx, k.generalC, Message{ID: byOther, UserID: k.owner}, "@olga"); kept || err != nil {
		t.Errorf("a message no hold covers was kept aside: %v %v", kept, err)
	}
	tx.Rollback()

	// the export carries the holds and what they kept, and not the
	// conversation between two people
	var zipped bytes.Buffer
	if err := writeWorkspaceArchive(k.ctx, &zipped, k.ws, nil); err != nil {
		t.Fatal(err)
	}
	z, err := zip.NewReader(bytes.NewReader(zipped.Bytes()), int64(zipped.Len()))
	if err != nil {
		t.Fatal(err)
	}
	var holds archive.Holds
	var heldFile bool
	for _, f := range z.File {
		switch f.Name {
		case archive.HoldsName:
			rc, _ := f.Open()
			raw, _ := io.ReadAll(rc)
			rc.Close()
			if err := json.Unmarshal(raw, &holds); err != nil {
				t.Fatal(err)
			}
		case archive.HeldEntry(fileOfHeld):
			heldFile = true
		}
	}
	if len(holds.Holds) != 2 || len(holds.Kept) != 1 || holds.Kept[0].Body != msg.Body || len(holds.Kept[0].Files) != 1 || !heldFile {
		t.Fatalf("the export carries %+v, held file %v", holds, heldFile)
	}
	if holds.Holds[0].Reason != "matter 12" || holds.Holds[0].SetBy != "@olga" {
		t.Errorf("the export does not say who set a hold and why: %+v", holds.Holds[0])
	}
	if strings.Contains(zipped.String(), "between two people") {
		t.Error("the export carries a conversation between two people")
	}

	// released: what was kept aside only for it is destroyed, and retention runs
	k.exec(`update legal_holds set released_at = now(), released_by_name = '@olga' where id = $1`, personHold)
	purgeUnheld(k.ctx, k.ws)
	sweepOld(k.ctx)
	var left int
	db.DB.QueryRowContext(k.ctx, `select count(*) from held_messages where workspace_id = $1`, k.ws).Scan(&left)
	if left != 0 || k.stored(fileOfHeld) {
		t.Errorf("released, %d messages are still kept aside, file stored %v", left, k.stored(fileOfHeld))
	}
	if k.there(byHeldInDM) {
		t.Error("released, retention still spares what the hold covered")
	}
	if !k.there(inHeldRoom) {
		t.Error("releasing one hold released the other")
	}
	k.exec(`update legal_holds set released_at = now() where id = $1`, roomHold)
	sweepOld(k.ctx)
	if k.there(inHeldRoom) {
		t.Error("with every hold released, retention spares the room")
	}
}

// An archive of 0.8 says the rules beside the first one, and an import
// takes them.
func TestRetentionRulesCrossAnExport(t *testing.T) {
	k := newKeptWorld(t)
	k.exec(`update workspaces set retention_days = 90, retention_dm_days = 0, retention_file_days = 30 where id = $1`, k.ws)
	k.exec(`update channels set retention_days = 7 where id = $1`, k.quick)
	k.said(k.general, k.owner, "something to carry", 1)
	path := t.TempDir() + "/kept.zip"
	var zipped bytes.Buffer
	if err := writeWorkspaceArchive(k.ctx, &zipped, k.ws, nil); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, zipped.Bytes(), 0o600); err != nil {
		t.Fatal(err)
	}
	setLive(t, func(l *liveSettings) { l.workspaceImport = "creators" })
	_, ws, err := importInto(t, k.world, "import", path, k.owner)
	if err != nil {
		t.Fatal(err)
	}
	rules, err := readRules(k.ctx, ws)
	if err != nil || rules.Days != 90 || rules.DMDays == nil || *rules.DMDays != 0 || rules.FileDays == nil || *rules.FileDays != 30 || rules.VoiceDays != nil {
		t.Fatalf("imported rules: %+v (%v)", rules, err)
	}
	var quick int
	db.DB.QueryRowContext(k.ctx, `select coalesce(retention_days, -1) from channels where workspace_id = $1 and slug = 'quick'`, ws).Scan(&quick)
	if quick != 7 {
		t.Errorf("the room's own rule arrived as %d", quick)
	}
}
