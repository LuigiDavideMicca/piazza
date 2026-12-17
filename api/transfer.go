package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/archive"
	"piazza/db"
	"piazza/env"
)

// A workspace carried out whole, and one brought in: an owner's export as a
// zip piazza can read back, an import of that zip into a new workspace on
// this server or another, and an import of the export Slack gives a
// workspace's owner. Each is a row in transfers and a file on disk beside
// the uploads; the work itself is a job on the queue, so a big one is done
// by the server in its own time and the page only watches it.
//
// An import never writes into a workspace that exists: it makes the one it
// fills, under an address nobody holds, in one transaction. What it cannot
// finish it leaves undone, all of it.

const (
	// how long an export waits to be downloaded, and an import to be
	// finished uploading and run
	transferLife = 24 * time.Hour
	// what one request of an upload carries: under BORGO_MAX_BODY and a
	// proxy's body limit as they ship
	importChunk = 8 << 20
	// an export smaller than these is answered at once by GET .../export;
	// a bigger one is written by the queue and downloaded from a link
	directMessages = 20_000
	directBytes    = 64 << 20
)

// what the queue does with them: one at a time in a process, given hours.
// An import that fails is not run again by itself - the archive is what it
// is - but one a restart cut off is taken up again from the start
var transferKinds = []jobs.Kind{
	{Name: "export", Concurrency: 1, Attempts: 2, Backoff: time.Minute, MaxBackoff: time.Minute, Timeout: 6 * time.Hour, Run: runExport},
	{Name: "import", Concurrency: 1, Attempts: 1, Timeout: 12 * time.Hour, Run: runImport},
}

func init() { workKinds = append(workKinds, transferKinds...) }

// where the files are: beside the uploads, never inside a path a request names
//
// Not in the store: an archive being received grows a piece at a time, which
// no bucket does, and a zip is read from anywhere in it, which a bucket does
// one request at a time. Both are on the disk under UPLOAD_DIR whatever
// STORAGE says - the volume the compose file mounts there in either case -
// for as long as the transfer lives, a day at most, and an export only until
// it is downloaded.
var transferRoot = filepath.Join(env.Must().UPLOAD_DIR, "transfers")

func transferDir() string { return transferRoot }

var transferIDRe = regexp.MustCompile(`^[a-f0-9]{32}$`)

func transferPath(id string) string {
	if !transferIDRe.MatchString(id) {
		// never reached with a request's words: ids are checked where they arrive
		panic("transfer: not an id")
	}
	return filepath.Join(transferDir(), id+".zip")
}

// Transfer is an export or an import as its page shows it.
type Transfer struct {
	ID string `json:"id"`
	// export, import (piazza's own archive), slack, mattermost or discord
	Kind string `json:"kind"`
	// receiving, waiting, running, done or failed
	State string `json:"state"`
	// an import: the address and name of the workspace it makes
	Address string `json:"address"`
	Name    string `json:"name"`
	// an import: the archive's size, and how much of it has arrived; an
	// export: how much it weighs once written
	Size     int64            `json:"size"`
	Bytes    int64            `json:"bytes"`
	Progress TransferProgress `json:"progress"`
	Report   *TransferReport  `json:"report"`
	// why it failed, in words the page shows
	Error      string    `json:"error"`
	Downloaded bool      `json:"downloaded"`
	CreatedAt  time.Time `json:"createdAt"`
	ExpiresAt  time.Time `json:"expiresAt"`
}

// TransferProgress is how far it has got
type TransferProgress struct {
	Rooms     int `json:"rooms"`
	RoomsDone int `json:"roomsDone"`
	Messages  int `json:"messages"`
	Files     int `json:"files"`
	// files an export could not read, and left out: their messages still
	// name them, and the log says which and why
	Unreadable int `json:"unreadable,omitempty"`
}

// TransferReport is what an import brought in, and what it left out and why
type TransferReport struct {
	// the address of the workspace it made
	Workspace string `json:"workspace"`
	Rooms     int    `json:"rooms"`
	Messages  int    `json:"messages"`
	Files     int    `json:"files"`
	// everybody the archive names; of them, those found among this server's
	// accounts, and those given an account to be claimed by an invite
	People       int            `json:"people"`
	Matched      int            `json:"matched"`
	Placeholders int            `json:"placeholders"`
	Skipped      []archive.Skip `json:"skipped"`
}

const transferColumns = `t.id, t.kind, t.state, t.address, t.name, t.size, t.bytes, t.progress, t.report, t.error,
       t.downloaded_at is not null, t.created_at, t.expires_at`

func scanTransfer(row interface{ Scan(...any) error }, t *Transfer) error {
	var progress, report []byte
	if err := row.Scan(&t.ID, &t.Kind, &t.State, &t.Address, &t.Name, &t.Size, &t.Bytes, &progress, &report, &t.Error,
		&t.Downloaded, &t.CreatedAt, &t.ExpiresAt); err != nil {
		return err
	}
	json.Unmarshal(progress, &t.Progress)
	if len(report) > 0 && string(report) != "null" {
		t.Report = &TransferReport{}
		json.Unmarshal(report, t.Report)
	}
	return nil
}

// newTransfer writes the row of one, its id fresh
func newTransfer(ctx context.Context, x querier, kind string, userID, workspaceID int64, state, address, name string, size int64) (Transfer, error) {
	var t Transfer
	err := scanTransfer(x.QueryRowContext(ctx,
		`insert into transfers as t (id, kind, user_id, workspace_id, state, address, name, size, expires_at)
		 values ($1, $2, $3, nullif($4::bigint, 0), $5, $6, $7, $8, now() + make_interval(secs => $9))
		 returning `+transferColumns,
		randomHex(16), kind, userID, workspaceID, state, address, name, size, transferLife.Seconds()), &t)
	return t, err
}

// a transfer of this person's, by the id the page holds: anybody else's is
// not there
func ownTransfer(ctx context.Context, id string, userID int64) (Transfer, int64, error) {
	var t Transfer
	var workspaceID int64
	if !transferIDRe.MatchString(id) {
		return t, 0, sql.ErrNoRows
	}
	const mine = ` from transfers t where t.id = $1 and t.user_id = $2 and t.expires_at > now()`
	if err := db.DB.QueryRowContext(ctx, `select coalesce(t.workspace_id, 0)`+mine, id, userID).Scan(&workspaceID); err != nil {
		return t, 0, err
	}
	err := scanTransfer(db.DB.QueryRowContext(ctx, `select `+transferColumns+mine, id, userID), &t)
	return t, workspaceID, err
}

// progressed writes how far a job has got, apart from its transaction: the
// page reads it while the work goes on
func progressed(id string, p TransferProgress) {
	raw, _ := json.Marshal(p)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if _, err := db.DB.ExecContext(ctx, `update transfers set progress = $2, updated_at = now() where id = $1`, id, raw); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("transfer %s: progress", id), "err", err)
	}
}

func transferFailed(id string, why string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if _, err := db.DB.ExecContext(ctx,
		`update transfers set state = 'failed', error = $2, updated_at = now() where id = $1`, id, cutTo(why, 500)); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("transfer %s", id), "err", err)
	}
}

// ---------------------------------------------------------------------------
// an owner's export

type ExportList struct {
	Exports []Transfer `json:"exports"`
}

// The export is made by the queue and waits a day for its owner to take it,
// once. The security log says who asked for it.
//
//borgo:route POST /api/w/{workspace}/exports
func requestExport(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "export", 6, time.Hour, "that is a lot of exports") {
		return
	}
	const broke = "could not prepare the export"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// one at a time for a workspace and a person: asking twice is asking once
	var busy bool
	if err := tx.QueryRowContext(r.Context(),
		`select exists (select 1 from transfers where kind = 'export' and user_id = $1 and workspace_id = $2
		                 and state in ('waiting', 'running') and expires_at > now())`, me.UserID, m.WorkspaceID).Scan(&busy); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if busy {
		fail(w, http.StatusConflict, "an export of this workspace is already being prepared")
		return
	}
	t, err := newTransfer(r.Context(), tx, "export", me.UserID, m.WorkspaceID, "waiting", r.PathValue("workspace"), "", 0)
	if err == nil {
		err = enqueue(r.Context(), tx, "export", t.ID, transferJob{ID: t.ID})
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		borgo.Log(r).Error("export", "err", err)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wakeWork()
	audit(r, Event{Kind: "export.workspace", Workspace: m.WorkspaceID})
	borgo.JSON(w, http.StatusCreated, t)
}

//borgo:route GET /api/w/{workspace}/exports
func listExports(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+transferColumns+` from transfers t
		  where t.kind = 'export' and t.user_id = $1 and t.workspace_id = $2 and t.expires_at > now()
		  order by t.created_at desc limit 5`, me.UserID, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the exports")
		return
	}
	defer rows.Close()
	out := ExportList{Exports: []Transfer{}}
	for rows.Next() {
		var t Transfer
		if err := scanTransfer(rows, &t); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the exports")
			return
		}
		out.Exports = append(out.Exports, t)
	}
	borgo.JSON(w, http.StatusOK, out)
}

// A small workspace's export, written as it is read and never held: what
// scripts used before 0.6, now the same zip the queue writes. A big one is
// the queue's: this says so.
//
//borgo:route GET /api/w/{workspace}/export
func exportWorkspace(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	var messages, bytes int64
	if err := db.DB.QueryRowContext(r.Context(),
		`select (select count(*) from messages msg join channels c on c.id = msg.channel_id
		          where c.workspace_id = $1 and c.kind <> 'dm' and msg.deleted_at is null),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id
		          where c.workspace_id = $1 and c.kind <> 'dm')`, m.WorkspaceID).Scan(&messages, &bytes); err != nil {
		fail(w, http.StatusInternalServerError, "could not gather the workspace")
		return
	}
	if messages > directMessages || bytes > directBytes {
		fail(w, http.StatusConflict, "this workspace is too big to download in one go: prepare its export, and download it when it is ready")
		return
	}
	if !throttleUser(w, me.UserID, "export", 6, time.Hour, "that is a lot of exports") {
		return
	}
	audit(r, Event{Kind: "export.workspace", Workspace: m.WorkspaceID})
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="piazza-`+r.PathValue("workspace")+`.zip"`)
	w.Header().Set("Cache-Control", "no-store")
	// from here the answer has begun: what fails is logged, and the zip
	// ends where it broke - without its directory, which is how its reader
	// knows
	if err := writeWorkspaceArchive(r.Context(), w, m.WorkspaceID, nil); err != nil {
		borgo.Log(r).Error("export workspace", "err", err)
	}
}

// what the queue is handed: the row, by id
type transferJob struct {
	ID string `json:"id"`
}

func runExport(ctx context.Context, j jobs.Job) error {
	var p transferJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if !transferIDRe.MatchString(p.ID) {
		return jobs.Permanent(errors.New("not a transfer"))
	}
	var workspaceID sql.NullInt64
	var state string
	err := db.DB.QueryRowContext(ctx,
		`update transfers set state = 'running', updated_at = now() where id = $1 and state in ('waiting', 'running') and expires_at > now()
		 returning workspace_id, state`, p.ID).Scan(&workspaceID, &state)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && !workspaceID.Valid) {
		// asked for and gone: the workspace was closed, or the day is over
		return nil
	}
	if err != nil {
		return err
	}
	if err := os.MkdirAll(transferDir(), 0o700); err != nil {
		return err
	}
	path := transferPath(p.ID)
	part := path + ".part"
	f, err := os.OpenFile(part, os.O_CREATE|os.O_TRUNC|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	err = writeWorkspaceArchive(ctx, f, workspaceID.Int64, func(pr TransferProgress) { progressed(p.ID, pr) })
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(part, path)
	}
	if err != nil {
		os.Remove(part)
		if j.Final {
			transferFailed(p.ID, "the export could not be written: try again, and tell whoever runs this server if it fails again")
		}
		return err
	}
	info, _ := os.Stat(path)
	var size int64
	if info != nil {
		size = info.Size()
	}
	if _, err := db.DB.ExecContext(ctx,
		`update transfers set state = 'done', bytes = $2, updated_at = now() where id = $1`, p.ID, size); err != nil {
		os.Remove(path)
		return err
	}
	return nil
}

// Its owner takes it once, within the day, and only while they still own
// the workspace. Once it has gone out whole it is deleted.
//
//borgo:route GET /api/transfers/{id}/download
func downloadExport(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	const gone = "this export is not here: it was downloaded already, or its day is over"
	t, workspaceID, err := ownTransfer(r.Context(), r.PathValue("id"), me.UserID)
	if err != nil || t.Kind != "export" || t.State != "done" || t.Downloaded || workspaceID == 0 {
		fail(w, http.StatusNotFound, gone)
		return
	}
	var role Role
	if err := db.DB.QueryRowContext(r.Context(),
		`select m.role from memberships m where m.workspace_id = $1 and m.user_id = $2 and `+present("m"), workspaceID, me.UserID).Scan(&role); err != nil || role != RoleOwner {
		fail(w, http.StatusNotFound, gone)
		return
	}
	// taken by this request and no other: two tabs do not both download it
	res, err := db.DB.ExecContext(r.Context(),
		`update transfers set downloaded_at = now(), updated_at = now() where id = $1 and downloaded_at is null`, t.ID)
	if n, _ := res.RowsAffected(); err != nil || n != 1 {
		fail(w, http.StatusNotFound, gone)
		return
	}
	path := transferPath(t.ID)
	f, err := os.Open(path)
	if err != nil {
		fail(w, http.StatusNotFound, gone)
		return
	}
	defer f.Close()
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="piazza-`+t.Address+`.zip"`)
	w.Header().Set("Content-Length", strconv.FormatInt(t.Bytes, 10))
	w.Header().Set("Cache-Control", "no-store")
	if _, err := io.Copy(w, f); err != nil {
		// cut off: the link opens again, for the rest of its day
		db.DB.ExecContext(context.WithoutCancel(r.Context()), `update transfers set downloaded_at = null where id = $1`, t.ID)
		return
	}
	f.Close()
	if err := os.Remove(path); err != nil {
		borgo.Log(r).Error(fmt.Sprintf("export %s", t.ID), "err", err)
	}
}

// how an export, or an import, is getting on: its own person's, nobody else's
//
//borgo:route GET /api/transfers/{id}
func readTransfer(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	t, _, err := ownTransfer(r.Context(), r.PathValue("id"), me.UserID)
	if err != nil {
		fail(w, http.StatusNotFound, "no such transfer")
		return
	}
	borgo.JSON(w, http.StatusOK, t)
}

// ---------------------------------------------------------------------------
// an import: who may, the archive arriving a piece at a time, and the start

// why this person may not bring a workspace in, or "" when they may: the
// instance's admins as it ships, or whoever may open a workspace
func cannotImport(ctx context.Context, userID int64) (string, error) {
	if isInstanceAdmin(ctx, userID) {
		return "", nil
	}
	if live().workspaceImport != "creators" {
		return "on this server workspaces are brought in by its admins: ask one of them", nil
	}
	return cannotCreate(ctx, userID)
}

type ImportList struct {
	// whether this person may bring a workspace in, and what stands in the way
	May bool   `json:"may"`
	Why string `json:"why"`
	// bytes an archive may weigh, and what one piece of an upload carries
	MaxBytes int64      `json:"maxBytes"`
	Chunk    int64      `json:"chunk"`
	Imports  []Transfer `json:"imports"`
}

//borgo:route GET /api/imports
func listImports(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	why, err := cannotImport(r.Context(), me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the imports")
		return
	}
	out := ImportList{May: why == "", Why: why, MaxBytes: live().importMaxBytes, Chunk: importChunk, Imports: []Transfer{}}
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+transferColumns+` from transfers t
		  where t.kind <> 'export' and t.user_id = $1 and t.expires_at > now()
		  order by t.created_at desc limit 5`, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the imports")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var t Transfer
		if err := scanTransfer(rows, &t); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the imports")
			return
		}
		out.Imports = append(out.Imports, t)
	}
	borgo.JSON(w, http.StatusOK, out)
}

type NewImport struct {
	// "piazza", for an archive piazza wrote; "slack", for Slack's export;
	// "mattermost", for Mattermost's bulk export; "discord", for
	// DiscordChatExporter's JSON export of a server
	Source string `json:"source"`
	// of an export that holds several, the Mattermost team or the Discord
	// server that comes in, by its name; "" for the first team, or the
	// server with the most channels
	Team string `json:"team,omitempty"`
	// the workspace it makes: an address nobody holds, and a name
	Address string `json:"address"`
	Name    string `json:"name"`
	// the archive's size in bytes
	Size int64 `json:"size"`
}

//borgo:route POST /api/imports
func createImport(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	if why, err := cannotImport(r.Context(), me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not begin the import")
		return
	} else if why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	in, err := borgo.Bind[NewImport](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	kind := map[string]string{"piazza": "import", "slack": "slack", "mattermost": "mattermost", "discord": "discord"}[in.Source]
	if kind == "" {
		failField(w, http.StatusBadRequest, "source", `the archive is "piazza", "slack", "mattermost" or "discord"`)
		return
	}
	in.Team = strings.TrimSpace(in.Team)
	if len(in.Team) > 80 || strings.ContainsFunc(in.Team, unicode.IsControl) || (in.Team != "" && kind != "mattermost" && kind != "discord") {
		failField(w, http.StatusBadRequest, "team", "a team or a server is named for Mattermost or Discord only, up to 80 characters")
		return
	}
	in.Address = strings.ToLower(strings.TrimSpace(in.Address))
	in.Name = strings.TrimSpace(in.Name)
	if !slugRe.MatchString(in.Address) || reservedSlugs[in.Address] {
		failField(w, http.StatusBadRequest, "address", "2-39 characters: lowercase letters, digits and dashes")
		return
	}
	if in.Name == "" || len(in.Name) > 80 {
		failField(w, http.StatusBadRequest, "name", "a name is required, up to 80 characters")
		return
	}
	if in.Size <= 0 || in.Size > live().importMaxBytes {
		failField(w, http.StatusRequestEntityTooLarge, "size", "that archive is bigger than this server takes (IMPORT_MAX_MB)")
		return
	}
	var taken, busy bool
	if err := db.DB.QueryRowContext(r.Context(),
		`select exists (select 1 from workspaces where slug = $1),
		        exists (select 1 from transfers where kind <> 'export' and user_id = $2
		                 and state in ('receiving', 'waiting', 'running') and expires_at > now())`, in.Address, me.UserID).Scan(&taken, &busy); err != nil {
		fail(w, http.StatusInternalServerError, "could not begin the import")
		return
	}
	if taken {
		failField(w, http.StatusConflict, "address", "that address is taken")
		return
	}
	if busy {
		fail(w, http.StatusConflict, "you are bringing in another workspace: let it finish, or let its day run out")
		return
	}
	if !throttleUser(w, me.UserID, "import", 10, 24*time.Hour, "that is a lot of imports for one day") {
		return
	}
	// the archive waits on this disk whatever STORAGE says, and needs
	// room for itself above the floor
	if diskShort(w, in.Size) {
		return
	}
	if err := os.MkdirAll(transferDir(), 0o700); err != nil {
		borgo.Log(r).Error("import", "err", err)
		fail(w, http.StatusInternalServerError, "could not begin the import")
		return
	}
	t, err := newTransfer(r.Context(), db.DB, kind, me.UserID, 0, "receiving", in.Address, in.Name, in.Size)
	if err == nil && in.Team != "" {
		_, err = db.DB.ExecContext(r.Context(), `update transfers set team = $2 where id = $1`, t.ID, in.Team)
	}
	if err == nil {
		var f *os.File
		if f, err = os.OpenFile(transferPath(t.ID), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600); err == nil {
			err = f.Close()
		}
	}
	if err != nil {
		borgo.Log(r).Error("import", "err", err)
		fail(w, http.StatusInternalServerError, "could not begin the import")
		return
	}
	borgo.JSON(w, http.StatusCreated, t)
}

type Received struct {
	Bytes int64 `json:"bytes"`
}

// One piece of the archive, its bytes the body, at the offset it says: a
// piece already received is not taken twice, and one past what has arrived
// is refused, so an upload cut off goes on from where it stopped.
//
//borgo:route PUT /api/imports/{id}
func receiveImport(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	at, err := strconv.ParseInt(r.URL.Query().Get("at"), 10, 64)
	if err != nil || at < 0 {
		failField(w, http.StatusBadRequest, "at", "where the piece goes is a number of bytes")
		return
	}
	id := r.PathValue("id")
	const broke = "could not take that piece of the archive"
	if !transferIDRe.MatchString(id) {
		fail(w, http.StatusNotFound, "no such import, or it is no longer taking pieces")
		return
	}
	// No transaction is open while the body arrives: a piece may take its
	// time, and a connection held for it is one nobody else gets. Thirty
	// slow pieces held the whole pool and stopped the server for everyone
	// (I2 of the attack round). The piece goes to a file of its own first,
	// and only then is the row taken, for as long as a copy on this disk
	// takes. One piece of an import is in flight at a time
	if !piecesInFlight.take(id) {
		refuse(w, http.StatusConflict, ErrorBody{Error: "a piece of this import is already on its way", Field: "at"})
		return
	}
	defer piecesInFlight.done(id)
	var size, have int64
	if db.DB.QueryRowContext(r.Context(),
		`select size, bytes from transfers where id = $1 and user_id = $2 and kind <> 'export'
		  and state = 'receiving' and expires_at > now()`, id, me.UserID).Scan(&size, &have) != nil {
		fail(w, http.StatusNotFound, "no such import, or it is no longer taking pieces")
		return
	}
	if at < have {
		borgo.JSON(w, http.StatusOK, Received{Bytes: have})
		return
	}
	if at > have {
		// what has arrived is said in the body's bytes, for the page to go on from
		refuse(w, http.StatusConflict, ErrorBody{Error: "send the piece that follows what has arrived", Field: "at"})
		return
	}
	if diskShort(w, min(importChunk, size-have)) {
		return
	}
	piece, err := os.CreateTemp(transferDir(), id+".piece-*")
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer os.Remove(piece.Name())
	defer piece.Close()
	// no more than a piece, and no more than the archive said it weighs
	n, err := io.Copy(piece, io.LimitReader(r.Body, min(importChunk, size-have)+1))
	if err == nil && (n > importChunk || have+n > size) {
		failField(w, http.StatusRequestEntityTooLarge, "size", "that is more than the archive was said to weigh")
		return
	}
	if err != nil {
		fail(w, http.StatusBadRequest, "could not read the piece")
		return
	}
	got, err := appendPiece(r.Context(), id, me.UserID, at, piece, n)
	switch {
	case errors.Is(err, errPieceMoved):
		// another server of the same database took a piece meanwhile
		refuse(w, http.StatusConflict, ErrorBody{Error: "send the piece that follows what has arrived", Field: "at"})
		return
	case errors.Is(err, sql.ErrNoRows):
		fail(w, http.StatusNotFound, "no such import, or it is no longer taking pieces")
		return
	case answerBusy(w, err):
		return
	case err != nil:
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	borgo.JSON(w, http.StatusOK, Received{Bytes: got})
}

var errPieceMoved = errors.New("transfer: the archive grew meanwhile")

// appendPiece writes a piece that has arrived whole onto its archive, at
// the offset it was sent for, under the transfer's row: a short
// transaction, for as long as a copy of at most importChunk bytes on this
// disk takes
func appendPiece(ctx context.Context, id string, userID, at int64, piece *os.File, n int64) (int64, error) {
	conn, err := heldConn(ctx)
	if err != nil {
		return 0, err
	}
	defer conn.Close()
	tx, err := conn.BeginTx(ctx, nil)
	if err != nil {
		return 0, err
	}
	defer tx.Rollback()
	var have int64
	if err := tx.QueryRowContext(ctx,
		`select bytes from transfers where id = $1 and user_id = $2 and kind <> 'export'
		  and state = 'receiving' and expires_at > now() for update`, id, userID).Scan(&have); err != nil {
		return 0, err
	}
	if have != at {
		return 0, errPieceMoved
	}
	f, err := os.OpenFile(transferPath(id), os.O_WRONLY, 0o600)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	if _, err := f.Seek(have, io.SeekStart); err != nil {
		return 0, err
	}
	if _, err := piece.Seek(0, io.SeekStart); err != nil {
		return 0, err
	}
	written, err := io.Copy(f, io.LimitReader(piece, n))
	if err == nil && written != n {
		err = io.ErrShortWrite
	}
	if err == nil {
		err = f.Sync()
	}
	if err == nil {
		_, err = tx.ExecContext(ctx, `update transfers set bytes = $2, updated_at = now() where id = $1`, id, have+n)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		f.Truncate(have)
		return 0, err
	}
	return have + n, nil
}

// the imports a piece is arriving for, in this process
type inFlight struct {
	mu  sync.Mutex
	ids map[string]bool
}

var piecesInFlight = &inFlight{ids: map[string]bool{}}

func (f *inFlight) take(id string) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.ids[id] {
		return false
	}
	f.ids[id] = true
	return true
}

func (f *inFlight) done(id string) {
	f.mu.Lock()
	delete(f.ids, id)
	f.mu.Unlock()
}

// StartImport is what the start may carry: for Slack's export, a token
// that opens its files on Slack's servers, used once to fetch them and
// never kept (api/slackfiles.go)
type StartImport struct {
	SlackToken string `json:"slackToken,omitempty"`
}

// The archive has arrived whole: the queue takes it from here.
//
//borgo:route POST /api/imports/{id}/start
func startImport(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	// asked again: who may import is read now, not when the upload began
	if why, err := cannotImport(r.Context(), me.UserID); err != nil || why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	var start StartImport
	if r.ContentLength != 0 {
		if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&start); err != nil && !errors.Is(err, io.EOF) {
			failField(w, http.StatusBadRequest, "slackToken", "the start carries a Slack token or nothing")
			return
		}
	}
	start.SlackToken = strings.TrimSpace(start.SlackToken)
	if start.SlackToken != "" && !slackTokenRe.MatchString(start.SlackToken) {
		failField(w, http.StatusBadRequest, "slackToken", "that is not a Slack token: one begins with xoxb- or xoxp-")
		return
	}
	id := r.PathValue("id")
	const broke = "could not start the import"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	var t Transfer
	if !transferIDRe.MatchString(id) || scanTransfer(tx.QueryRowContext(r.Context(),
		`update transfers t set state = 'waiting', updated_at = now()
		  where t.id = $1 and t.user_id = $2 and t.kind <> 'export' and t.state = 'receiving'
		    and t.bytes = t.size and t.expires_at > now()
		 returning `+transferColumns, id, me.UserID), &t) != nil {
		fail(w, http.StatusConflict, "this import has not received its whole archive, or has started already")
		return
	}
	if start.SlackToken != "" && t.Kind != "slack" {
		failField(w, http.StatusBadRequest, "slackToken", "a Slack token is for Slack's export only")
		return
	}
	// held before the job can run, and never in what the queue keeps
	if start.SlackToken != "" {
		holdSlackToken(t.ID, start.SlackToken)
	}
	if err := enqueue(r.Context(), tx, "import", t.ID, transferJob{ID: t.ID}); err != nil || tx.Commit() != nil {
		takeSlackToken(t.ID)
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	wakeWork()
	borgo.JSON(w, http.StatusOK, t)
}

// ---------------------------------------------------------------------------
// sweeping

// What a day has passed over goes, its file with it; and a file no row
// names - its workspace closed, its account deleted - goes too.
func sweepTransfers(ctx context.Context) {
	forgetSlackTokens()
	rows, err := db.DB.QueryContext(ctx,
		`delete from transfers where expires_at < now() or (kind = 'export' and downloaded_at < now() - interval '1 hour') returning id`)
	if err != nil {
		borgo.LogContext(ctx).Error("sweep transfers", "err", err)
		return
	}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil && transferIDRe.MatchString(id) {
			os.Remove(transferPath(id))
			os.Remove(transferPath(id) + ".part")
		}
	}
	rows.Close()
	entries, err := os.ReadDir(transferDir())
	if err != nil {
		return
	}
	for _, e := range entries {
		// a piece left by a process that stopped while it arrived is
		// "<id>.piece-<random>", and goes with its hour like the rest
		// what an import spooled or fetched beside its archive is
		// "<id>.scratch-<random>", and goes once the longest import is over
		if strings.Contains(e.Name(), ".scratch-") {
			if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > 13*time.Hour {
				os.RemoveAll(filepath.Join(transferDir(), e.Name()))
			}
			continue
		}
		name, _, _ := strings.Cut(e.Name(), ".piece-")
		id := strings.TrimSuffix(strings.TrimSuffix(name, ".part"), ".zip")
		if name != e.Name() {
			if info, err := e.Info(); err == nil && time.Since(info.ModTime()) > time.Hour {
				os.Remove(filepath.Join(transferDir(), e.Name()))
			}
			continue
		}
		info, err := e.Info()
		if err != nil || !transferIDRe.MatchString(id) || time.Since(info.ModTime()) < time.Hour {
			continue
		}
		var kept bool
		if db.DB.QueryRowContext(ctx, `select exists (select 1 from transfers where id = $1)`, id).Scan(&kept) == nil && !kept {
			os.Remove(filepath.Join(transferDir(), e.Name()))
		}
	}
}
