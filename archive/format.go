package archive

import (
	"archive/zip"
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strings"
	"time"
)

// piazza's own archive, version 1: a zip holding
//
//	workspace.json         the Manifest: the people, the rooms, the groups,
//	                       the emoji, and what the workspace decided
//	rooms/<ref>.jsonl      a room's messages, one Message a line, oldest first
//	files/<ref>            the files the messages carry, as they were sent
//	emoji/<name>           the workspace's own emoji
//
// Messages are lines so that neither the writer nor the reader ever holds
// a room in memory.
const (
	Format  = "piazza-workspace"
	Version = 1

	ManifestName = "workspace.json"
)

// Manifest is what an archive says about the workspace, everything but
// what was said in it.
type Manifest struct {
	Format     string    `json:"format"`
	Version    int       `json:"version"`
	ExportedAt time.Time `json:"exportedAt"`
	Name       string    `json:"name"`
	Address    string    `json:"address"`
	// days a message is kept; 0 keeps it
	RetentionDays int `json:"retentionDays,omitempty"`
	// from 0.8, the rules beside it: conversations between people (absent
	// follows the rooms, 0 keeps), and files and voice messages, which may
	// leave their message sooner. An older piazza reads none of these
	RetentionDMDays    *int `json:"retentionDmDays,omitempty"`
	RetentionFileDays  *int `json:"retentionFileDays,omitempty"`
	RetentionVoiceDays *int `json:"retentionVoiceDays,omitempty"`
	// what the owner moved from where it ships: permission -> "members" or "admins"
	Permissions map[string]string `json:"permissions,omitempty"`
	People      []Person          `json:"people"`
	Groups      []Group           `json:"groups"`
	Emoji       []Emoji           `json:"emoji"`
	Rooms       []Room            `json:"rooms"`
	// from 0.9, what the identity provider decided here: absent where it
	// decided nothing, and in an archive of an older piazza or of Slack
	Directory *Directory `json:"directory,omitempty"`
	// from 0.9, the roles the workspace named for itself, and who holds them
	Roles []CustomRole `json:"roles,omitempty"`
}

// CustomRole is a role a workspace named for itself: its capabilities, by
// the names of access.Capabilities, and who holds it.
type CustomRole struct {
	Name         string       `json:"name"`
	Capabilities []string     `json:"capabilities"`
	People       []RoleHolder `json:"people,omitempty"`
}

type RoleHolder struct {
	Person string `json:"person"`
	// "directory" where a rule of the identity provider gave it; absent by hand
	Source string `json:"source,omitempty"`
}

// Directory is what a workspace's identity provider decided in it: the
// rules its admins wrote, the owner's word that it decides who is in, what
// it gave whom, and the people and groups it holds over SCIM, under the ids
// the provider knows them by - so that a provider pointed at the workspace
// on another server goes on where it was. Never a SCIM token, nor its hash:
// a token opens one workspace on one server, and an owner makes a new one
// where the workspace lands, as for a bot's token or a webhook's address.
type Directory struct {
	Decides bool            `json:"decides"`
	Rules   []DirectoryRule `json:"rules"`
	// the role a rule last gave somebody, and the rooms the directory let
	// somebody into: what it takes back, and nothing anybody did by hand
	Granted []DirectoryGrant `json:"granted"`
	Rooms   []DirectoryRoom  `json:"rooms"`
	People  []SCIMPerson     `json:"scimPeople"`
	Groups  []SCIMGroup      `json:"scimGroups"`
	// how many SCIM tokens it had where it was exported: none is in here
	Tokens int `json:"scimTokens"`
}

// DirectoryRule is a rule: a group as the provider writes it, the role its
// people hold ("" for none), the rooms they are let into, and whose hand
// wrote it - which the rooms are checked by when it is applied.
type DirectoryRule struct {
	Group     string   `json:"group"`
	Role      string   `json:"role,omitempty"`
	Rooms     []string `json:"rooms"`
	CreatedBy string   `json:"createdBy,omitempty"`
	// from 0.9, the roles of the workspace's own it gives, by their names
	Roles []string `json:"roles,omitempty"`
}

type DirectoryGrant struct {
	Person string `json:"person"`
	Role   string `json:"role"`
}

type DirectoryRoom struct {
	Room   string `json:"room"`
	Person string `json:"person"`
}

// SCIMPerson is somebody the provider holds here, as it sent them.
type SCIMPerson struct {
	// the id piazza gave them, which the provider keeps and asks by
	ID          string `json:"id"`
	Person      string `json:"person"`
	ExternalID  string `json:"externalId,omitempty"`
	UserName    string `json:"userName"`
	Email       string `json:"email,omitempty"`
	GivenName   string `json:"givenName,omitempty"`
	FamilyName  string `json:"familyName,omitempty"`
	DisplayName string `json:"displayName,omitempty"`
	Active      bool   `json:"active"`
	// the provider made the account: its shown name is the provider's
	Made bool `json:"made,omitempty"`
}

// SCIMGroup is a group the provider holds here, the workspace's group of
// that handle.
type SCIMGroup struct {
	ID          string `json:"id"`
	Group       string `json:"group"`
	ExternalID  string `json:"externalId,omitempty"`
	DisplayName string `json:"displayName"`
}

// Person is somebody of the workspace, named in the archive by Ref.
type Person struct {
	Ref string `json:"ref"`
	// how they are found again on another server; "" when the archive
	// does not know
	Email       string `json:"email,omitempty"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Bio         string `json:"bio,omitempty"`
	Timezone    string `json:"timezone,omitempty"`
	// owner, admin, member or guest
	Role string `json:"role"`
	// a guest's last day
	Until *time.Time `json:"until,omitempty"`
	// "" for somebody inside; "deactivated", "expired" or "unclaimed" for
	// somebody away from the workspace
	Away string `json:"away,omitempty"`
	Bot  bool   `json:"bot,omitempty"`
}

// Group is a name that calls several people at once.
type Group struct {
	Handle  string   `json:"handle"`
	Name    string   `json:"name"`
	Members []string `json:"members"`
}

// Emoji is one of the workspace's own pictures, in the archive under File.
type Emoji struct {
	Name string `json:"name"`
	File string `json:"file"`
}

// Room is a room, a private room or a conversation, and where its messages are.
type Room struct {
	Ref     string `json:"ref"`
	Name    string `json:"name"`
	Address string `json:"address"`
	// public, private or dm
	Kind     string `json:"kind"`
	Topic    string `json:"topic,omitempty"`
	Archived bool   `json:"archived,omitempty"`
	// "admins" for a room of announcements
	Posting string `json:"posting,omitempty"`
	Calling string `json:"calling,omitempty"`
	Default bool   `json:"default,omitempty"`
	// the room's own rule for how long a message is kept: absent follows
	// the workspace, 0 keeps everything
	RetentionDays *int `json:"retentionDays,omitempty"`
	// who is in a private room or a conversation; nobody needs a key to a public one
	Members []string `json:"members,omitempty"`
	// from 0.9, who keeps the room in order
	Moderators []string  `json:"moderators,omitempty"`
	CreatedBy  string    `json:"createdBy,omitempty"`
	CreatedAt  time.Time `json:"createdAt"`
	// the entry its messages are in
	Messages string `json:"messages"`
	// the category a Discord channel was under: a section of the sidebar of
	// whoever brings it in. Never in piazza's own archive, where the sidebar
	// is each person's
	Section string `json:"-"`
	// from 0.9, the links kept at its top, in their order. An older piazza
	// reads none of them
	Links []RoomLink `json:"links,omitempty"`
}

// RoomLink is a link at the top of a room: a named address, or a message of
// the room (its Ref, among the room's messages)
type RoomLink struct {
	Title   string `json:"title"`
	URL     string `json:"url,omitempty"`
	Message int64  `json:"message,omitempty"`
}

// Message is one line of a room. Refs to other messages name messages of
// the same room, said before it.
type Message struct {
	Ref int64 `json:"ref"`
	// the Person who said it; "" with Name for somebody the archive has
	// only a name for, a bot of Slack's say, and with neither for an account
	// that was deleted
	Author   string     `json:"author,omitempty"`
	Name     string     `json:"name,omitempty"`
	Body     string     `json:"body"`
	At       time.Time  `json:"at"`
	EditedAt *time.Time `json:"editedAt,omitempty"`
	ReplyTo  int64      `json:"replyTo,omitempty"`
	// the message the thread it is in hangs under, and whether it was said
	// in the room as well
	ThreadRoot int64      `json:"threadRoot,omitempty"`
	AlsoInRoom bool       `json:"alsoInRoom,omitempty"`
	Pinned     bool       `json:"pinned,omitempty"`
	PinnedBy   string     `json:"pinnedBy,omitempty"`
	Forward    *Forward   `json:"forward,omitempty"`
	Files      []File     `json:"files,omitempty"`
	Reactions  []Reaction `json:"reactions,omitempty"`
	// what it said before each edit, the oldest first
	Edits []Edit `json:"edits,omitempty"`
	Poll  *Poll  `json:"poll,omitempty"`
}

// Forward is what a message carried from another room said, and who said it there.
type Forward struct {
	Author string `json:"author"`
	Body   string `json:"body"`
	Room   string `json:"room"`
}

// File is one a message carries, in the archive under "files/" + Ref.
type File struct {
	Ref   string `json:"ref"`
	Name  string `json:"name"`
	Mime  string `json:"mime"`
	Bytes int64  `json:"bytes"`
	// a voice message: how long it lasts, in milliseconds, and its shape.
	// Absent for any other file, and in an archive of before 0.7
	VoiceMs int    `json:"voiceMs,omitempty"`
	Wave    string `json:"wave,omitempty"`
}

type Reaction struct {
	Emoji  string   `json:"emoji"`
	People []string `json:"people"`
}

type Edit struct {
	Body string    `json:"body"`
	At   time.Time `json:"at"`
}

type Poll struct {
	Multiple bool     `json:"multiple,omitempty"`
	Closed   bool     `json:"closed,omitempty"`
	Options  []Option `json:"options"`
}

type Option struct {
	Label string   `json:"label"`
	Votes []string `json:"votes,omitempty"`
}

// HoldsName is the entry that says which legal holds a workspace has and
// had, and carries what was deleted by hand while one stood: an archive is
// how an owner hands over what a hold kept. An archive of a workspace that
// never had a hold has no such entry, and an import reads none of it: a
// hold is a duty of the place it was set in, not of a copy.
const HoldsName = "holds.json"

type Holds struct {
	Holds []Hold        `json:"holds"`
	Kept  []HeldMessage `json:"kept"`
}

type Hold struct {
	// "room" or "person", and which: a ref of the manifest, "" for somebody
	// or something no longer there
	Kind       string     `json:"kind"`
	Ref        string     `json:"ref,omitempty"`
	Name       string     `json:"name"`
	Reason     string     `json:"reason,omitempty"`
	SetBy      string     `json:"setBy"`
	SetAt      time.Time  `json:"setAt"`
	ReleasedAt *time.Time `json:"releasedAt,omitempty"`
	ReleasedBy string     `json:"releasedBy,omitempty"`
}

// HeldMessage is a message somebody deleted while a hold covered it
type HeldMessage struct {
	Ref       int64     `json:"ref"`
	Room      string    `json:"room"`
	Author    string    `json:"author,omitempty"`
	Body      string    `json:"body"`
	At        time.Time `json:"at"`
	DeletedAt time.Time `json:"deletedAt"`
	DeletedBy string    `json:"deletedBy,omitempty"`
	Files     []File    `json:"files,omitempty"`
}

// HeldEntry is where a held message's file is in the archive
func HeldEntry(ref string) string { return "held/" + ref }

// FileEntry is where a file is in the archive.
func FileEntry(ref string) string { return "files/" + ref }

// RoomEntry is where a room's messages are in the archive.
func RoomEntry(ref string) string { return "rooms/" + ref + ".jsonl" }

// a ref is a name a writer chose: it becomes part of an entry's name, so it
// is a word and nothing else
var refRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// ValidRef says whether a ref may name an entry.
func ValidRef(ref string) bool { return refRe.MatchString(ref) }

// ---------------------------------------------------------------------------
// what an import reads, whichever archive it came from

// Names are the names a workspace being imported gives what the archive
// names by ref: what a mention or a link in a message is written as.
type Names interface {
	// the username a person has here, "" when the archive did not say
	Person(ref string) string
	// the address a room has here
	Room(ref string) string
}

// Source is an archive as an import reads it: the manifest first, then each
// room's messages, oldest first, then the files they carry.
type Source interface {
	Manifest() *Manifest
	// each message of a room, in order, until fn says to stop
	Messages(room *Room, names Names, fn func(*Message) error) error
	// the bytes of a file a message carries; ErrMissing when the archive does
	// not have them
	File(f *File) (io.ReadCloser, int64, error)
	// the picture of one of the workspace's emoji
	Emoji(e *Emoji) (io.ReadCloser, int64, error)
	// what the reader left out, and why
	Skipped() []Skip
}

// Skip is something an archive held that the import does not bring in: a
// count, under a word the pages say in a sentence.
type Skip struct {
	Code  string `json:"code"`
	Count int    `json:"count"`
}

// skips counts what was left out, keeping the order things were first left out in
type skips struct {
	order []string
	n     map[string]int
}

func (s *skips) add(code string, n int) {
	if s.n == nil {
		s.n = map[string]int{}
	}
	if _, seen := s.n[code]; !seen {
		s.order = append(s.order, code)
	}
	s.n[code] += n
}

func (s *skips) list() []Skip {
	out := []Skip{}
	for _, code := range s.order {
		out = append(out, Skip{Code: code, Count: s.n[code]})
	}
	return out
}

// ---------------------------------------------------------------------------
// piazza's own, read

const (
	// workspace.json: people and rooms, never what was said. A workspace of
	// some thousands of people writes a few MB
	maxManifest = 32 << 20
	// and the elements of its lists, all of them: people, groups and their
	// members, rooms and theirs, emoji, the directory's rules. Each becomes a
	// struct of up to a few hundred bytes, so this is what bounds the memory
	// a manifest costs (I1 of the attack round: a 65 KB zip of "{}," asked
	// for 8 GB)
	maxManifestElems = 250_000
	// one line of a room: a message of 8,000 characters, its edits, its reactions
	maxLine = 4 << 20
	// and the elements of a line's lists: files, reactions and who gave
	// them, edits, a poll's options and votes
	maxLineElems = 20_000
)

type piazzaArchive struct {
	z *Zip
	m Manifest
}

// IsPiazza says whether a zip looks like piazza's own archive.
func IsPiazza(z *Zip) bool { return z.Has(ManifestName) }

// ReadPiazza reads piazza's own archive.
func ReadPiazza(z *Zip) (Source, error) {
	a := &piazzaArchive{z: z}
	if !z.Has(ManifestName) {
		return nil, fmt.Errorf("%w: %s", ErrMissing, ManifestName)
	}
	if err := z.ReadJSON(ManifestName, maxManifest, maxManifestElems, &a.m); err != nil {
		return nil, err
	}
	if a.m.Format != Format {
		return nil, FormatError{"this is not a workspace exported from piazza"}
	}
	if a.m.Version < 1 || a.m.Version > Version {
		return nil, FormatError{"this archive was written by a newer piazza: update this server first"}
	}
	for i := range a.m.Rooms {
		r := &a.m.Rooms[i]
		if !ValidRef(r.Ref) || r.Messages != RoomEntry(r.Ref) {
			return nil, fmt.Errorf("%w: a room's messages are named %q", ErrUnsafe, cut(r.Messages, 80))
		}
	}
	return a, nil
}

func (a *piazzaArchive) Manifest() *Manifest { return &a.m }
func (a *piazzaArchive) Skipped() []Skip     { return []Skip{} }

func (a *piazzaArchive) Messages(room *Room, _ Names, fn func(*Message) error) error {
	if !a.z.Has(room.Messages) {
		// a room nobody said anything in may have no file
		return nil
	}
	rc, err := a.z.Read(room.Messages)
	if err != nil {
		return err
	}
	defer rc.Close()
	return eachLine(rc, func(line []byte) error {
		var m Message
		if err := decodeBounded(line, maxLineElems, &m); errors.Is(err, ErrTooBig) {
			return fmt.Errorf("%w: a message of %s", err, cut(room.Messages, 80))
		} else if err != nil {
			return fmt.Errorf("a message of %s is not what it should be: %w", cut(room.Messages, 80), err)
		}
		return fn(&m)
	})
}

// eachLine reads lines of up to maxLine bytes, empty ones skipped
func eachLine(r io.Reader, fn func([]byte) error) error { return eachLineMax(r, maxLine, fn) }

// eachLineMax reads lines of up to max bytes, empty ones skipped
func eachLineMax(r io.Reader, max int, fn func([]byte) error) error {
	s := bufio.NewScanner(r)
	s.Buffer(make([]byte, 64<<10), max)
	for s.Scan() {
		line := s.Bytes()
		if len(strings.TrimSpace(string(line))) == 0 {
			continue
		}
		if err := fn(line); err != nil {
			return err
		}
	}
	if err := s.Err(); err != nil {
		if errors.Is(err, bufio.ErrTooLong) {
			return fmt.Errorf("%w: a line of more than %d bytes", ErrTooBig, max)
		}
		return err
	}
	return nil
}

func (a *piazzaArchive) File(f *File) (io.ReadCloser, int64, error) {
	if !ValidRef(f.Ref) {
		return nil, 0, fmt.Errorf("%w: a file is named %q", ErrUnsafe, cut(f.Ref, 80))
	}
	return a.open(FileEntry(f.Ref))
}

func (a *piazzaArchive) Emoji(e *Emoji) (io.ReadCloser, int64, error) {
	if e.File != "emoji/"+e.Name || !ValidRef(strings.ReplaceAll(e.Name, "+", "_")) {
		return nil, 0, fmt.Errorf("%w: an emoji is named %q", ErrUnsafe, cut(e.File, 80))
	}
	return a.open(e.File)
}

func (a *piazzaArchive) open(name string) (io.ReadCloser, int64, error) {
	if !a.z.Has(name) {
		return nil, 0, ErrMissing
	}
	rc, err := a.z.Read(name)
	return rc, a.z.Size(name), err
}

// ---------------------------------------------------------------------------
// piazza's own, written

// Writer writes piazza's archive as it goes: the manifest, then each room,
// then each file, never more than one message in memory.
type Writer struct {
	z    *zip.Writer
	room *json.Encoder
}

func NewWriter(w io.Writer) *Writer { return &Writer{z: zip.NewWriter(w)} }

// Manifest is written first.
func (w *Writer) Manifest(m *Manifest) error {
	m.Format, m.Version = Format, Version
	f, err := w.z.CreateHeader(&zip.FileHeader{Name: ManifestName, Method: zip.Deflate, Modified: m.ExportedAt})
	if err != nil {
		return err
	}
	enc := json.NewEncoder(f)
	enc.SetIndent("", "  ")
	return enc.Encode(m)
}

// Room begins a room's messages: each Message after it is a line of it,
// until the next Room or File.
func (w *Writer) Room(r *Room) error {
	f, err := w.z.CreateHeader(&zip.FileHeader{Name: r.Messages, Method: zip.Deflate, Modified: time.Now()})
	if err != nil {
		return err
	}
	w.room = json.NewEncoder(f)
	return nil
}

// Message writes one line of the room begun last.
func (w *Writer) Message(m *Message) error {
	if w.room == nil {
		return errors.New("archive: a message before its room")
	}
	return w.room.Encode(m)
}

// Entry writes a file's bytes as they are: a picture or a pdf is already
// as small as it gets.
func (w *Writer) Entry(name string, r io.Reader) error {
	w.room = nil
	f, err := w.z.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Store, Modified: time.Now()})
	if err != nil {
		return err
	}
	_, err = io.Copy(f, r)
	return err
}

// Close writes the zip's directory.
func (w *Writer) Close() error { return w.z.Close() }
