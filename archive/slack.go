package archive

import (
	"fmt"
	"io"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"piazza/slackhook"
)

// Slack's export of a workspace, as its owner downloads it: users.json,
// channels.json, groups.json for the private channels, dms.json and
// mpims.json for the conversations when the export holds them, and a folder
// for each, with a file of messages for each day something was said.
//
// The files of a Slack export are addresses on Slack's servers that open
// with a token. This package calls nobody: a file comes in when the zip
// holds it - as the tools that export a workspace with its files put them,
// under __uploads/<id>/<name> or <channel>/attachments/<id>-<name> - or when
// the import fetched it before it began, with a token its owner gave for
// that once (api/slackfiles.go), and handed it over through UseFetched.
// Each message whose file is neither says so, with its name.

// what one day of a channel may weigh: a busy day in a big channel
const maxSlackDay = 64 << 20

// the people and the rooms, read whole
const maxSlackList = 64 << 20

// and the elements of their lists, and of one day's: what a decode costs is
// bounded by how many there are, not by the bytes (I1 of the attack round)
const (
	maxSlackListElems = 250_000
	maxSlackDayElems  = 200_000
)

type slackUser struct {
	ID                string `json:"id"`
	Name              string `json:"name"`
	RealName          string `json:"real_name"`
	Deleted           bool   `json:"deleted"`
	TZ                string `json:"tz"`
	IsAdmin           bool   `json:"is_admin"`
	IsOwner           bool   `json:"is_owner"`
	IsPrimaryOwner    bool   `json:"is_primary_owner"`
	IsRestricted      bool   `json:"is_restricted"`
	IsUltraRestricted bool   `json:"is_ultra_restricted"`
	IsBot             bool   `json:"is_bot"`
	IsAppUser         bool   `json:"is_app_user"`
	Profile           struct {
		Email       string `json:"email"`
		RealName    string `json:"real_name"`
		DisplayName string `json:"display_name"`
		Title       string `json:"title"`
	} `json:"profile"`
}

type slackChannel struct {
	ID         string   `json:"id"`
	Name       string   `json:"name"`
	Created    int64    `json:"created"`
	Creator    string   `json:"creator"`
	IsArchived bool     `json:"is_archived"`
	IsGeneral  bool     `json:"is_general"`
	Members    []string `json:"members"`
	Topic      struct {
		Value string `json:"value"`
	} `json:"topic"`
	Purpose struct {
		Value string `json:"value"`
	} `json:"purpose"`
	Pins []struct {
		ID string `json:"id"`
	} `json:"pins"`
}

type slackMessage struct {
	Type       string `json:"type"`
	Subtype    string `json:"subtype"`
	User       string `json:"user"`
	BotID      string `json:"bot_id"`
	Username   string `json:"username"`
	BotProfile *struct {
		Name string `json:"name"`
	} `json:"bot_profile"`
	Text     string `json:"text"`
	TS       string `json:"ts"`
	ThreadTS string `json:"thread_ts"`
	Edited   *struct {
		TS string `json:"ts"`
	} `json:"edited"`
	Reactions []struct {
		Name  string   `json:"name"`
		Users []string `json:"users"`
	} `json:"reactions"`
	Files    []slackFile `json:"files"`
	PinnedTo []string    `json:"pinned_to"`
}

type slackFile struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Title    string `json:"title"`
	Mimetype string `json:"mimetype"`
	Size     int64  `json:"size"`
	Mode     string `json:"mode"`
	Download string `json:"url_private_download"`
	Private  string `json:"url_private"`
}

// RemoteFile is a file a Slack export names and does not hold: where Slack
// keeps it, which opens with a token.
type RemoteFile struct {
	ID    string
	Name  string
	URL   string
	Bytes int64
}

// Fetched is what an import fetched of a Slack export's files before it
// began, by the file's id.
type Fetched interface {
	Has(id string) bool
	Open(id string) (io.ReadCloser, int64, error)
}

// Fetchable is a Source whose files may be fetched from where they are kept.
type Fetchable interface {
	// the files it names and does not hold, at most max of them; how many
	// more there were
	Remote(max int) ([]RemoteFile, int, error)
	UseFetched(Fetched)
}

type slackRoom struct {
	folder string
	pinned map[string]bool
}

type slackArchive struct {
	z     *Zip
	m     Manifest
	rooms map[string]*slackRoom
	skips skips
	// the files the zip holds, by their id, and those fetched before
	included map[string]string
	fetched  Fetched
}

// IsSlack says whether a zip looks like Slack's export.
func IsSlack(z *Zip) bool {
	return z.Has("users.json") && (z.Has("channels.json") || z.Has("groups.json") || z.Has("dms.json") || z.Has("mpims.json"))
}

// ReadSlack reads Slack's export of a workspace.
func ReadSlack(z *Zip) (Source, error) {
	if !IsSlack(z) {
		return nil, fmt.Errorf("%w: users.json and channels.json", ErrMissing)
	}
	a := &slackArchive{z: z, rooms: map[string]*slackRoom{}, included: slackIncluded(z)}
	a.m = Manifest{Format: "slack", Version: Version, ExportedAt: time.Now().UTC(), People: []Person{}, Groups: []Group{}, Emoji: []Emoji{}, Rooms: []Room{}}

	var users []slackUser
	if err := z.ReadJSON("users.json", maxSlackList, maxSlackListElems, &users); err != nil {
		return nil, err
	}
	seen := map[string]bool{}
	for _, u := range users {
		if !ValidRef(u.ID) || seen[u.ID] {
			continue
		}
		seen[u.ID] = true
		p := Person{Ref: u.ID, Email: strings.ToLower(strings.TrimSpace(u.Profile.Email)), Username: u.Name, Timezone: u.TZ, Bio: u.Profile.Title, Role: "member"}
		p.DisplayName = firstOf(u.Profile.DisplayName, u.Profile.RealName, u.RealName, u.Name, "someone from Slack")
		switch {
		// whoever brings the workspace in owns it here: Slack's owners
		// keep everything they could do, but the last word
		case u.IsOwner || u.IsPrimaryOwner || u.IsAdmin:
			p.Role = "admin"
		case u.IsRestricted || u.IsUltraRestricted:
			p.Role = "guest"
		}
		if u.IsBot || u.IsAppUser || u.ID == "USLACKBOT" {
			p.Bot, p.Email = true, ""
		}
		if u.Deleted {
			p.Away = "deactivated"
		}
		a.m.People = append(a.m.People, p)
	}

	lists := []struct {
		file, kind string
		byID       bool
	}{{"channels.json", "public", false}, {"groups.json", "private", false}, {"mpims.json", "dm", false}, {"dms.json", "dm", true}}
	for _, l := range lists {
		if !z.Has(l.file) {
			continue
		}
		var channels []slackChannel
		if err := z.ReadJSON(l.file, maxSlackList, maxSlackListElems, &channels); err != nil {
			return nil, err
		}
		for _, c := range channels {
			if !ValidRef(c.ID) || a.rooms[c.ID] != nil {
				continue
			}
			folder := c.Name
			if l.byID {
				folder = c.ID
			}
			// the folder is a name somebody else wrote: it is looked up, never
			// opened as a path, and one that is not a plain name is no room
			if folder == "" || !SafeName(folder) || strings.Contains(folder, "/") {
				a.skips.add("slack-rooms", 1)
				continue
			}
			room := Room{Ref: c.ID, Name: c.Name, Address: c.Name, Kind: l.kind, Archived: c.IsArchived, Messages: folder, CreatedBy: c.Creator}
			if c.Created > 0 {
				room.CreatedAt = time.Unix(c.Created, 0).UTC()
			}
			room.Topic = firstOf(c.Topic.Value, c.Purpose.Value)
			if c.IsGeneral {
				room.Address, room.Default = "general", true
			}
			if l.kind != "public" {
				room.Members = c.Members
			}
			if l.kind == "dm" {
				room.Name = ""
			}
			pinned := map[string]bool{}
			for _, p := range c.Pins {
				pinned[p.ID] = true
			}
			a.rooms[c.ID] = &slackRoom{folder: folder, pinned: pinned}
			a.m.Rooms = append(a.m.Rooms, room)
		}
	}
	return a, nil
}

func firstOf(words ...string) string {
	for _, w := range words {
		if w = strings.TrimSpace(w); w != "" {
			return w
		}
	}
	return ""
}

func (a *slackArchive) Manifest() *Manifest { return &a.m }
func (a *slackArchive) Skipped() []Skip     { return a.skips.list() }

func (a *slackArchive) Emoji(*Emoji) (io.ReadCloser, int64, error) { return nil, 0, ErrMissing }

// slackIncluded finds the files a zip holds beside Slack's export, by the
// id each is named under: __uploads/<id>/<name>, as slackdump and the
// exports made for Mattermost put them, or <channel>/attachments/<id>-<name>
func slackIncluded(z *Zip) map[string]string {
	out := map[string]string{}
	for _, name := range z.Names("") {
		parts := strings.Split(name, "/")
		id := ""
		switch {
		case len(parts) == 3 && parts[0] == "__uploads":
			id = parts[1]
		case len(parts) == 3 && parts[1] == "attachments":
			id, _, _ = strings.Cut(parts[2], "-")
		}
		if id != "" && ValidRef(id) && out[id] == "" {
			out[id] = name
		}
	}
	return out
}

func (a *slackArchive) File(f *File) (io.ReadCloser, int64, error) {
	if entry := a.included[f.Ref]; entry != "" {
		rc, err := a.z.Read(entry)
		return rc, a.z.Size(entry), err
	}
	if a.fetched != nil && a.fetched.Has(f.Ref) {
		return a.fetched.Open(f.Ref)
	}
	return nil, 0, ErrMissing
}

func (a *slackArchive) UseFetched(f Fetched) { a.fetched = f }

// Remote reads every day of every room for the files it names that the zip
// does not hold and that Slack still keeps, once each.
func (a *slackArchive) Remote(max int) ([]RemoteFile, int, error) {
	var out []RemoteFile
	more := 0
	seen := map[string]bool{}
	for _, room := range a.m.Rooms {
		sr := a.rooms[room.Ref]
		if sr == nil {
			continue
		}
		prefix := sr.folder + "/"
		for _, name := range a.z.Names(prefix) {
			if !dayRe.MatchString(strings.TrimPrefix(name, prefix)) {
				continue
			}
			var day []struct {
				Files []slackFile `json:"files"`
			}
			if err := a.z.ReadJSON(name, maxSlackDay, maxSlackDayElems, &day); err != nil {
				return nil, 0, err
			}
			for _, m := range day {
				for _, f := range m.Files {
					url := firstOf(f.Download, f.Private)
					if !ValidRef(f.ID) || seen[f.ID] || a.included[f.ID] != "" || url == "" || f.Mode == "tombstone" || f.Mode == "hidden_by_limit" {
						continue
					}
					seen[f.ID] = true
					if len(out) >= max {
						more++
						continue
					}
					out = append(out, RemoteFile{ID: f.ID, Name: firstOf(f.Name, f.Title, "file"), URL: url, Bytes: f.Size})
				}
			}
		}
	}
	return out, more, nil
}

var dayRe = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}\.json$`)

// what Slack writes by itself into a channel - somebody joined, the topic
// changed - and is not what anybody said
var spoken = map[string]bool{"": true, "thread_broadcast": true, "bot_message": true, "file_share": true, "me_message": true, "file_comment": true}

func (a *slackArchive) Messages(room *Room, names Names, fn func(*Message) error) error {
	sr := a.rooms[room.Ref]
	if sr == nil {
		return nil
	}
	prefix := sr.folder + "/"
	for _, name := range a.z.Names(prefix) {
		if !dayRe.MatchString(strings.TrimPrefix(name, prefix)) {
			continue
		}
		var day []slackMessage
		if err := a.z.ReadJSON(name, maxSlackDay, maxSlackDayElems, &day); err != nil {
			return err
		}
		sort.SliceStable(day, func(i, j int) bool { return tsRef(day[i].TS) < tsRef(day[j].TS) })
		for i := range day {
			m, ok := a.message(&day[i], sr, names)
			if !ok {
				continue
			}
			if err := fn(m); err != nil {
				return err
			}
		}
	}
	return nil
}

func (a *slackArchive) message(s *slackMessage, room *slackRoom, names Names) (*Message, bool) {
	if s.Type != "" && s.Type != "message" {
		return nil, false
	}
	if !spoken[s.Subtype] {
		a.skips.add("slack-notices", 1)
		return nil, false
	}
	ref := tsRef(s.TS)
	if ref <= 0 {
		a.skips.add("slack-unreadable", 1)
		return nil, false
	}
	m := &Message{Ref: ref, At: tsTime(s.TS), AlsoInRoom: s.Subtype == "thread_broadcast"}
	if s.User != "" && ValidRef(s.User) {
		m.Author = s.User
	}
	if m.Author == "" || s.Subtype == "bot_message" {
		name := s.Username
		if s.BotProfile != nil && name == "" {
			name = s.BotProfile.Name
		}
		if name != "" {
			m.Author, m.Name = "", name
		}
	}
	if s.ThreadTS != "" && s.ThreadTS != s.TS {
		m.ThreadRoot = tsRef(s.ThreadTS)
	} else {
		m.AlsoInRoom = false
	}
	if s.Edited != nil && s.Edited.TS != "" {
		at := tsTime(s.Edited.TS)
		m.EditedAt = &at
	}
	body := slackhook.Convert(mentions(s.Text, names))
	for _, f := range s.Files {
		name := firstOf(f.Name, f.Title, "a file")
		if ValidRef(f.ID) && (a.included[f.ID] != "" || (a.fetched != nil && a.fetched.Has(f.ID))) {
			m.Files = append(m.Files, File{Ref: f.ID, Name: name, Mime: f.Mimetype, Bytes: f.Size})
			continue
		}
		if body != "" {
			body += "\n"
		}
		body += "📎 " + name + " (not carried over from Slack)"
		a.skips.add("slack-files", 1)
	}
	m.Body = slackhook.Clip(body, 8000)
	if strings.TrimSpace(m.Body) == "" && len(m.Files) == 0 {
		a.skips.add("slack-empty", 1)
		return nil, false
	}
	m.Pinned = room.pinned[s.TS] || len(s.PinnedTo) > 0
	for _, r := range s.Reactions {
		glyph := SlackEmoji(r.Name)
		if glyph == "" {
			a.skips.add("slack-reactions", 1)
			continue
		}
		m.Reactions = append(m.Reactions, Reaction{Emoji: glyph, People: r.Users})
	}
	return m, true
}

// <@U123>, <@U123|name>, <#C123>, <#C123|name>
var slackRefRe = regexp.MustCompile(`<([@#])([A-Z0-9]{2,32})(\|[^<>\n]*)?>`)

// mentions names whom a message names, and which room, as they are called here
func mentions(text string, names Names) string {
	if names == nil || !strings.Contains(text, "<") {
		return text
	}
	return slackRefRe.ReplaceAllStringFunc(text, func(found string) string {
		parts := slackRefRe.FindStringSubmatch(found)
		var name string
		if parts[1] == "@" {
			name = names.Person(parts[2])
		} else {
			name = names.Room(parts[2])
		}
		if name == "" {
			return found
		}
		return "<" + parts[1] + parts[2] + "|" + name + ">"
	})
}

// tsRef is a message's ts as one number: microseconds since 1970, which is
// what Slack's six decimals are
func tsRef(ts string) int64 {
	sec, frac, _ := strings.Cut(ts, ".")
	s, err := strconv.ParseInt(sec, 10, 64)
	if err != nil || s <= 0 || s > math.MaxInt64/1_000_000-1 {
		return 0
	}
	frac = (frac + "000000")[:6]
	f, err := strconv.ParseInt(frac, 10, 64)
	if err != nil || f < 0 {
		return 0
	}
	return s*1_000_000 + f
}

func tsTime(ts string) time.Time {
	ref := tsRef(ts)
	return time.UnixMicro(ref).UTC()
}

// SlackEmoji is the emoji a name Slack gives a reaction stands for, "" for
// one of its own or a workspace's own picture: those have no glyph here.
func SlackEmoji(name string) string {
	// a skin tone is said after the name: the hand is the same hand
	name, _, _ = strings.Cut(name, "::")
	if g, ok := slackGlyphs[name]; ok {
		return g
	}
	return ""
}

// the names Slack's reactions are most often made of
var slackGlyphs = map[string]string{
	"+1": "👍", "thumbsup": "👍", "-1": "👎", "thumbsdown": "👎", "heart": "❤️", "joy": "😂", "tada": "🎉", "eyes": "👀",
	"pray": "🙏", "clap": "👏", "raised_hands": "🙌", "fire": "🔥", "rocket": "🚀", "100": "💯", "white_check_mark": "✅",
	"heavy_check_mark": "✔️", "x": "❌", "ok_hand": "👌", "wave": "👋", "muscle": "💪", "smile": "😄", "smiley": "😃",
	"grinning": "😀", "laughing": "😆", "satisfied": "😆", "sweat_smile": "😅", "rolling_on_the_floor_laughing": "🤣",
	"slightly_smiling_face": "🙂", "upside_down_face": "🙃", "wink": "😉", "blush": "😊", "innocent": "😇",
	"heart_eyes": "😍", "star-struck": "🤩", "kissing_heart": "😘", "yum": "😋", "stuck_out_tongue": "😛",
	"stuck_out_tongue_winking_eye": "😜", "hugging_face": "🤗", "thinking_face": "🤔", "neutral_face": "😐",
	"expressionless": "😑", "smirk": "😏", "unamused": "😒", "face_with_rolling_eyes": "🙄", "grimacing": "😬",
	"relieved": "😌", "pensive": "😔", "sleepy": "😪", "sleeping": "😴", "mask": "😷", "nauseated_face": "🤢",
	"exploding_head": "🤯", "sunglasses": "😎", "nerd_face": "🤓", "confused": "😕", "worried": "😟",
	"slightly_frowning_face": "🙁", "open_mouth": "😮", "astonished": "😲", "flushed": "😳", "cry": "😢", "sob": "😭",
	"scream": "😱", "disappointed": "😞", "weary": "😩", "tired_face": "😫", "angry": "😠", "rage": "😡",
	"skull": "💀", "hankey": "💩", "poop": "💩", "clown_face": "🤡", "ghost": "👻", "robot_face": "🤖", "party_face": "🥳",
	"partying_face": "🥳", "pleading_face": "🥺", "melting_face": "🫠", "saluting_face": "🫡", "handshake": "🤝",
	"v": "✌️", "crossed_fingers": "🤞", "point_up": "☝️", "point_right": "👉", "point_left": "👈", "point_down": "👇",
	"fist": "✊", "facepunch": "👊", "punch": "👊", "brain": "🧠", "heart_hands": "🫶", "orange_heart": "🧡",
	"yellow_heart": "💛", "green_heart": "💚", "blue_heart": "💙", "purple_heart": "💜", "black_heart": "🖤",
	"white_heart": "🤍", "broken_heart": "💔", "two_hearts": "💕", "sparkling_heart": "💖", "sparkles": "✨",
	"star": "⭐", "star2": "🌟", "dizzy": "💫", "boom": "💥", "collision": "💥", "confetti_ball": "🎊", "balloon": "🎈",
	"gift": "🎁", "trophy": "🏆", "first_place_medal": "🥇", "question": "❓", "exclamation": "❗",
	"heavy_exclamation_mark": "❗", "warning": "⚠️", "bulb": "💡", "pushpin": "📌", "bell": "🔔", "lock": "🔒",
	"key": "🔑", "alarm_clock": "⏰", "coffee": "☕", "wine_glass": "🍷", "beer": "🍺", "beers": "🍻",
	"clinking_glasses": "🥂", "pizza": "🍕", "cake": "🍰", "birthday": "🎂", "cookie": "🍪", "popcorn": "🍿",
	"see_no_evil": "🙈", "dog": "🐶", "cat": "🐱", "unicorn_face": "🦄", "bee": "🐝", "bug": "🐛", "rainbow": "🌈",
	"sunny": "☀️", "zap": "⚡", "snowflake": "❄️", "earth_africa": "🌍", "ocean": "🌊", "computer": "💻",
	"memo": "📝", "pencil2": "✏️", "mag": "🔍", "wrench": "🔧", "hammer": "🔨", "gear": "⚙️", "package": "📦",
	"thread": "🧵", "moneybag": "💰", "chart_with_upwards_trend": "📈", "chart_with_downwards_trend": "📉",
	"calendar": "📅", "date": "📅", "email": "📧", "paperclip": "📎", "books": "📚", "headphones": "🎧",
	"camera": "📷", "art": "🎨", "soccer": "⚽", "running": "🏃", "runner": "🏃", "house": "🏠", "car": "🚗",
	"airplane": "✈️", "ship": "🚢", "hourglass": "⌛", "stopwatch": "⏱️", "heavy_plus_sign": "➕",
	"heavy_minus_sign": "➖", "arrow_up": "⬆️", "arrow_down": "⬇️", "arrow_right": "➡️", "arrow_left": "⬅️",
	"repeat": "🔁", "no_entry": "⛔", "no_entry_sign": "🚫", "red_circle": "🔴", "large_green_circle": "🟢",
	"large_blue_circle": "🔵", "white_circle": "⚪", "black_circle": "⚫", "speech_balloon": "💬", "zzz": "💤",
	"wavy_dash": "〰️", "copyright": "©️", "registered": "®️", "tm": "™️",
}

// Clip is a name of at most n characters, for a room's or a person's.
func Clip(s string, n int) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}
