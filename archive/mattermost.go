package archive

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

// Mattermost's bulk export, as `mmctl export create` writes it: a zip with
// import.jsonl - one object a line, each a version, a team, a channel, a
// user, a bot, a post with its answers, a direct channel, a direct post or
// an emoji - and data/ beside it, the files the posts carry and the
// emoji's pictures under the paths the lines give.
//
// The posts of every channel come in one file, in the order of their ids,
// which is not the order they were written in. They are read once, each
// line written as it came to a spool on the disk with where it begins kept
// for its channel, so that a channel's posts are then read back in the
// order they were said with only that index in memory: 24 bytes a post.
//
// An import makes one workspace, and a Mattermost server may hold several
// teams: the one named, or the first, comes in, with the conversations its
// people had; the channels of the others are counted and left out.

const (
	// one line: a post with every answer of its thread, their reactions and files
	maxMattermostLine      = 16 << 20
	maxMattermostLineElems = 200_000
	// what the index of the posts may hold: 4 million posts is 96 MB of it
	maxMattermostPosts = 4_000_000
)

type mmPostRef struct {
	at  int64
	off int64
	n   int32
}

type mmUser struct {
	Username  string `json:"username"`
	Email     string `json:"email"`
	Nickname  string `json:"nickname"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Position  string `json:"position"`
	Roles     string `json:"roles"`
	DeleteAt  int64  `json:"delete_at"`
	Teams     []struct {
		Name     string `json:"name"`
		Roles    string `json:"roles"`
		Channels []struct {
			Name string `json:"name"`
		} `json:"channels"`
	} `json:"teams"`
}

type mmChannel struct {
	Team        string `json:"team"`
	Name        string `json:"name"`
	DisplayName string `json:"display_name"`
	Type        string `json:"type"`
	Header      string `json:"header"`
	Purpose     string `json:"purpose"`
	DeletedAt   int64  `json:"deleted_at"`
}

type mmReaction struct {
	User      string `json:"user"`
	EmojiName string `json:"emoji_name"`
}

type mmAttachment struct {
	Path string `json:"path"`
}

type mmReply struct {
	User        string          `json:"user"`
	Type        string          `json:"type"`
	Message     string          `json:"message"`
	Props       json.RawMessage `json:"props"`
	CreateAt    int64           `json:"create_at"`
	EditAt      int64           `json:"edit_at"`
	FlaggedBy   []string        `json:"flagged_by"`
	Reactions   []mmReaction    `json:"reactions"`
	Attachments []mmAttachment  `json:"attachments"`
	IsPinned    bool            `json:"is_pinned"`
}

type mmPost struct {
	mmReply
	Team           string    `json:"team"`
	Channel        string    `json:"channel"`
	ChannelMembers []string  `json:"channel_members"`
	Replies        []mmReply `json:"replies"`
}

type mmLine struct {
	Type    string `json:"type"`
	Version int    `json:"version"`
	Team    *struct {
		Name        string `json:"name"`
		DisplayName string `json:"display_name"`
	} `json:"team"`
	Channel *mmChannel `json:"channel"`
	User    *mmUser    `json:"user"`
	Bot     *struct {
		Username    string `json:"username"`
		DisplayName string `json:"display_name"`
		DeleteAt    int64  `json:"delete_at"`
	} `json:"bot"`
	Post          *mmPost `json:"post"`
	DirectPost    *mmPost `json:"direct_post"`
	DirectChannel *struct {
		Members      []string `json:"members"`
		Participants []struct {
			Username string `json:"username"`
		} `json:"participants"`
		Header string `json:"header"`
	} `json:"direct_channel"`
	Emoji *struct {
		Name  string `json:"name"`
		Image string `json:"image"`
	} `json:"emoji"`
}

type mattermostArchive struct {
	z      *Zip
	m      Manifest
	skips  skips
	spool  *os.File
	posts  map[string][]mmPostRef
	people map[string]string // username -> ref
	emoji  map[string]string // name -> entry
	files  map[string]string // a file's ref -> its entry
	nfiles int
}

// MattermostEntry is the file of lines in Mattermost's export: import.jsonl,
// or the one .jsonl at the top of the zip; "" when there is none.
func MattermostEntry(z *Zip) string {
	if z.Has("import.jsonl") {
		return "import.jsonl"
	}
	found := ""
	for _, name := range z.Names("") {
		if !strings.Contains(name, "/") && strings.HasSuffix(name, ".jsonl") {
			if found != "" {
				return ""
			}
			found = name
		}
	}
	return found
}

// IsMattermost says whether a zip looks like Mattermost's bulk export.
func IsMattermost(z *Zip) bool { return MattermostEntry(z) != "" }

// ReadMattermost reads Mattermost's bulk export: the team named (by its
// name or what it shows, "" for the first), and the posts spooled to a file
// made at spool, which the Source's Close takes away.
func ReadMattermost(z *Zip, team, spool string) (Source, error) {
	entry := MattermostEntry(z)
	if entry == "" {
		return nil, fmt.Errorf("%w: import.jsonl", ErrMissing)
	}
	f, err := os.OpenFile(spool, os.O_CREATE|os.O_EXCL|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	a := &mattermostArchive{z: z, spool: f, posts: map[string][]mmPostRef{}, people: map[string]string{}, emoji: map[string]string{}, files: map[string]string{}}
	if err := a.read(entry, team); err != nil {
		a.Close()
		return nil, err
	}
	return a, nil
}

// the key of a channel: its team and its name, as the lines name it
func mmKey(team, channel string) string {
	return strings.ToLower(team) + "\x00" + strings.ToLower(channel)
}

// the key of a conversation: its people, in order
func mmDMKey(members []string) string {
	m := make([]string, 0, len(members))
	seen := map[string]bool{}
	for _, u := range members {
		u = strings.ToLower(u)
		if !seen[u] {
			seen[u] = true
			m = append(m, u)
		}
	}
	sort.Strings(m)
	return "\x01" + strings.Join(m, "\x00")
}

func (a *mattermostArchive) read(entry, wanted string) error {
	rc, err := a.z.Read(entry)
	if err != nil {
		return err
	}
	defer rc.Close()

	type teamSeen struct{ name, display string }
	var teams []teamSeen
	var channels []mmChannel
	var users []mmUser
	type dm struct {
		members []string
		header  string
	}
	var dms []dm
	dmSeen := map[string]bool{}
	var bots []mmLine
	// who wrote in each team's channels, and how many posts each key holds
	authors := map[string]map[string]bool{}
	total := 0
	var off int64
	lines := 0
	sawVersion := false

	err = eachLineMax(rc, maxMattermostLine, func(line []byte) error {
		lines++
		var l mmLine
		if err := decodeBounded(line, maxMattermostLineElems, &l); errors.Is(err, ErrTooBig) {
			return fmt.Errorf("%w: line %d of %s", err, lines, entry)
		} else if err != nil {
			return fmt.Errorf("line %d of %s is not what it should be: %w", lines, entry, err)
		}
		switch l.Type {
		case "version":
			sawVersion = true
			if l.Version != 1 {
				return FormatError{"this export was written in a version of Mattermost's format piazza does not read"}
			}
		case "team":
			if l.Team != nil && l.Team.Name != "" && len(teams) < 1000 {
				teams = append(teams, teamSeen{l.Team.Name, l.Team.DisplayName})
			}
		case "channel":
			if l.Channel != nil && len(channels) < 100_000 {
				channels = append(channels, *l.Channel)
			}
		case "user":
			if l.User != nil && len(users) < 200_000 {
				users = append(users, *l.User)
			}
		case "bot":
			if l.Bot != nil && len(bots) < 10_000 {
				bots = append(bots, l)
			}
		case "direct_channel":
			if l.DirectChannel != nil {
				members := l.DirectChannel.Members
				for _, p := range l.DirectChannel.Participants {
					members = append(members, p.Username)
				}
				key := mmDMKey(members)
				if !dmSeen[key] && len(dms) < 100_000 {
					dmSeen[key] = true
					dms = append(dms, dm{members: members, header: l.DirectChannel.Header})
				}
			}
		case "post", "direct_post":
			p := l.Post
			key := ""
			if l.Type == "post" && p != nil {
				key = mmKey(p.Team, p.Channel)
				if authors[strings.ToLower(p.Team)] == nil {
					authors[strings.ToLower(p.Team)] = map[string]bool{}
				}
				byTeam := authors[strings.ToLower(p.Team)]
				byTeam[strings.ToLower(p.User)] = true
				for _, r := range p.Replies {
					byTeam[strings.ToLower(r.User)] = true
				}
			} else if l.Type == "direct_post" && l.DirectPost != nil {
				p = l.DirectPost
				key = mmDMKey(p.ChannelMembers)
				if !dmSeen[key] && len(dms) < 100_000 {
					dmSeen[key] = true
					dms = append(dms, dm{members: p.ChannelMembers})
				}
			}
			if p == nil {
				a.skips.add("mattermost-unreadable", 1)
				return nil
			}
			if total++; total > maxMattermostPosts {
				return fmt.Errorf("%w: more than %d posts", ErrTooBig, maxMattermostPosts)
			}
			n, err := a.spool.Write(line)
			if err == nil {
				_, err = a.spool.Write([]byte{'\n'})
				n++
			}
			if err != nil {
				return err
			}
			a.posts[key] = append(a.posts[key], mmPostRef{at: p.CreateAt, off: off, n: int32(len(line))})
			off += int64(n)
		case "emoji":
			if l.Emoji != nil {
				a.addEmoji(l.Emoji.Name, l.Emoji.Image)
			}
		case "role", "scheme":
			// what roles mean on that server: piazza's are its own
		default:
			a.skips.add("mattermost-unreadable", 1)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if !sawVersion && len(teams) == 0 && len(users) == 0 {
		return FormatError{"this is not Mattermost's bulk export: import.jsonl holds no team and nobody"}
	}

	// the team that comes in
	team := ""
	for _, t := range teams {
		if wanted == "" || strings.EqualFold(t.name, wanted) || strings.EqualFold(strings.TrimSpace(t.display), strings.TrimSpace(wanted)) {
			team = t.name
			a.m.Name = t.display
			break
		}
	}
	if team == "" && len(teams) > 0 {
		if wanted != "" {
			return FormatError{"this export holds no team by that name: leave the team empty, or name one it holds"}
		}
		team = teams[0].name
	}
	lteam := strings.ToLower(team)

	a.m = Manifest{Format: "mattermost", Version: Version, ExportedAt: time.Now().UTC(), Name: a.m.Name, People: []Person{}, Groups: []Group{}, Emoji: []Emoji{}, Rooms: []Room{}}

	// the people: whoever is in the team, or wrote in it, or speaks with somebody who is
	inTeam := map[string]bool{}
	for _, u := range users {
		for _, t := range u.Teams {
			if strings.EqualFold(t.Name, team) {
				inTeam[strings.ToLower(u.Username)] = true
			}
		}
	}
	for u := range authors[lteam] {
		inTeam[u] = true
	}
	if len(teams) <= 1 {
		// one team: everybody on the server was in it, or could have been
		for _, u := range users {
			inTeam[strings.ToLower(u.Username)] = true
		}
	}
	keptDMs := []dm{}
	for _, d := range dms {
		one := false
		for _, u := range d.members {
			one = one || inTeam[strings.ToLower(u)]
		}
		if !one {
			a.skips.add("mattermost-other-teams", 1)
			continue
		}
		for _, u := range d.members {
			inTeam[strings.ToLower(u)] = true
		}
		keptDMs = append(keptDMs, d)
	}

	members := map[string][]string{} // channel name -> refs of who is in it
	for _, u := range users {
		name := strings.ToLower(strings.TrimSpace(u.Username))
		if name == "" || a.people[name] != "" || !inTeam[name] {
			continue
		}
		ref := "u" + strconv.Itoa(len(a.m.People)+1)
		a.people[name] = ref
		p := Person{Ref: ref, Email: strings.ToLower(strings.TrimSpace(u.Email)), Username: u.Username, Bio: u.Position, Role: "member"}
		p.DisplayName = firstOf(strings.TrimSpace(u.FirstName+" "+u.LastName), u.Nickname, u.Username)
		roles := " " + u.Roles + " "
		for _, t := range u.Teams {
			if strings.EqualFold(t.Name, team) {
				roles += " " + t.Roles + " "
				for _, c := range t.Channels {
					members[strings.ToLower(c.Name)] = append(members[strings.ToLower(c.Name)], ref)
				}
			}
		}
		switch {
		case strings.Contains(roles, " system_admin ") || strings.Contains(roles, " team_admin "):
			p.Role = "admin"
		case strings.Contains(roles, " system_guest ") || strings.Contains(roles, " team_guest "):
			p.Role = "guest"
		}
		if u.DeleteAt > 0 {
			p.Away = "deactivated"
		}
		a.m.People = append(a.m.People, p)
	}
	for _, b := range bots {
		name := strings.ToLower(strings.TrimSpace(b.Bot.Username))
		if name == "" || a.people[name] != "" {
			continue
		}
		ref := "u" + strconv.Itoa(len(a.m.People)+1)
		a.people[name] = ref
		p := Person{Ref: ref, Username: b.Bot.Username, DisplayName: firstOf(b.Bot.DisplayName, b.Bot.Username), Role: "member", Bot: true}
		if b.Bot.DeleteAt > 0 {
			p.Away = "deactivated"
		}
		a.m.People = append(a.m.People, p)
	}
	if kept := countUsersKept(users, a.people); kept < len(users) {
		a.skips.add("mattermost-other-people", len(users)-kept)
	}

	// the rooms of the team, and the conversations of its people
	byKey := map[string]string{}
	for _, c := range channels {
		if !strings.EqualFold(c.Team, team) {
			a.skips.add("mattermost-other-teams", 1)
			continue
		}
		key := mmKey(c.Team, c.Name)
		if byKey[key] != "" || strings.TrimSpace(c.Name) == "" {
			continue
		}
		ref := "c" + strconv.Itoa(len(a.m.Rooms)+1)
		byKey[key] = ref
		room := Room{Ref: ref, Name: firstOf(c.DisplayName, c.Name), Address: c.Name, Topic: firstOf(c.Header, c.Purpose), Archived: c.DeletedAt > 0, Messages: key}
		switch c.Type {
		case "O":
			room.Kind = "public"
		case "P":
			room.Kind = "private"
			room.Members = members[strings.ToLower(c.Name)]
		default:
			a.skips.add("mattermost-rooms", 1)
			continue
		}
		if strings.EqualFold(c.Name, "town-square") {
			room.Address, room.Default = "general", true
		}
		a.m.Rooms = append(a.m.Rooms, room)
	}
	for _, d := range keptDMs {
		key := mmDMKey(d.members)
		if byKey[key] != "" {
			continue
		}
		ref := "d" + strconv.Itoa(len(a.m.Rooms)+1)
		byKey[key] = ref
		room := Room{Ref: ref, Kind: "dm", Topic: d.header, Messages: key}
		seen := map[string]bool{}
		for _, u := range d.members {
			if r := a.people[strings.ToLower(u)]; r != "" && !seen[r] {
				seen[r] = true
				room.Members = append(room.Members, r)
			} else if r == "" {
				// somebody the export does not name: the importer makes it a private room
				room.Members = append(room.Members, "-")
			}
		}
		a.m.Rooms = append(a.m.Rooms, room)
	}
	// the posts of channels that do not come in
	for key, refs := range a.posts {
		if byKey[key] == "" {
			a.skips.add("mattermost-other-posts", len(refs))
			delete(a.posts, key)
			continue
		}
		sort.SliceStable(refs, func(i, j int) bool { return refs[i].at < refs[j].at })
	}
	for name, entry := range a.emoji {
		a.m.Emoji = append(a.m.Emoji, Emoji{Name: name, File: entry})
	}
	sort.Slice(a.m.Emoji, func(i, j int) bool { return a.m.Emoji[i].Name < a.m.Emoji[j].Name })
	return nil
}

func countUsersKept(users []mmUser, kept map[string]string) int {
	n := 0
	for _, u := range users {
		if kept[strings.ToLower(strings.TrimSpace(u.Username))] != "" {
			n++
		}
	}
	return min(n, len(users))
}

// an entry the export names by a path: the path as it is, or under data/,
// where mmctl puts the files; never anything outside the zip
func (a *mattermostArchive) entry(p string) string {
	if p == "" || !SafeName(p) {
		return ""
	}
	for _, name := range []string{p, "data/" + p} {
		if a.z.Has(name) {
			return name
		}
	}
	return ""
}

var mmEmojiName = regexp.MustCompile(`^[a-z0-9_+-]{2,30}$`)

func (a *mattermostArchive) addEmoji(name, image string) {
	name = strings.ToLower(strings.TrimSpace(name))
	entry := a.entry(image)
	if !mmEmojiName.MatchString(name) || entry == "" || len(a.emoji) >= 5000 {
		a.skips.add("emoji", 1)
		return
	}
	if _, twice := a.emoji[name]; !twice {
		a.emoji[name] = entry
	}
}

func (a *mattermostArchive) Manifest() *Manifest { return &a.m }
func (a *mattermostArchive) Skipped() []Skip     { return a.skips.list() }

// Close lets go of the spool, and takes it away.
func (a *mattermostArchive) Close() error {
	if a.spool == nil {
		return nil
	}
	name := a.spool.Name()
	a.spool.Close()
	a.spool = nil
	return os.Remove(name)
}

func (a *mattermostArchive) Emoji(e *Emoji) (io.ReadCloser, int64, error) {
	entry, ok := a.emoji[e.Name]
	if !ok {
		return nil, 0, ErrMissing
	}
	rc, err := a.z.Read(entry)
	return rc, a.z.Size(entry), err
}

func (a *mattermostArchive) File(f *File) (io.ReadCloser, int64, error) {
	entry, ok := a.files[f.Ref]
	if !ok {
		return nil, 0, ErrMissing
	}
	rc, err := a.z.Read(entry)
	return rc, a.z.Size(entry), err
}

func (a *mattermostArchive) Messages(room *Room, names Names, fn func(*Message) error) error {
	refs := a.posts[room.Messages]
	// what a room's posts need of the files is let go of with it
	a.files = map[string]string{}
	seq := int64(0)
	buf := make([]byte, 0, 4096)
	for _, r := range refs {
		if cap(buf) < int(r.n) {
			buf = make([]byte, r.n)
		}
		buf = buf[:r.n]
		if _, err := a.spool.ReadAt(buf, r.off); err != nil {
			return err
		}
		var l mmLine
		if err := decodeBounded(buf, maxMattermostLineElems, &l); err != nil {
			return err
		}
		p := l.Post
		if p == nil {
			p = l.DirectPost
		}
		if p == nil {
			continue
		}
		seq++
		root, ok := a.message(&p.mmReply, seq, 0, names)
		if !ok {
			// the answers of a notice are answers to nothing: they stand in the room
			if len(p.Replies) > 0 {
				a.skips.add("thread-missing", len(p.Replies))
			}
		} else if err := fn(root); err != nil {
			return err
		}
		replies := p.Replies
		sort.SliceStable(replies, func(i, j int) bool { return replies[i].CreateAt < replies[j].CreateAt })
		for i := range replies {
			seq++
			under := int64(0)
			if ok {
				under = root.Ref
			}
			m, kept := a.message(&replies[i], seq, under, names)
			if !kept {
				continue
			}
			if err := fn(m); err != nil {
				return err
			}
		}
	}
	return nil
}

// @someone, as Mattermost writes a mention
var mmMentionRe = regexp.MustCompile(`(^|[^\w@.-])@([a-z0-9][a-z0-9._-]{0,63})`)

func (a *mattermostArchive) message(p *mmReply, ref, root int64, names Names) (*Message, bool) {
	if strings.HasPrefix(p.Type, "system_") {
		a.skips.add("mattermost-notices", 1)
		return nil, false
	}
	if p.CreateAt <= 0 {
		a.skips.add("mattermost-unreadable", 1)
		return nil, false
	}
	m := &Message{Ref: ref, At: time.UnixMilli(p.CreateAt).UTC(), ThreadRoot: root, Pinned: p.IsPinned}
	if r := a.people[strings.ToLower(p.User)]; r != "" {
		m.Author = r
	} else if p.User != "" {
		m.Name = p.User
	}
	if p.EditAt > 0 {
		at := time.UnixMilli(p.EditAt).UTC()
		m.EditedAt = &at
	}
	body := p.Message
	if names != nil && strings.Contains(body, "@") {
		body = mmMentionRe.ReplaceAllStringFunc(body, func(found string) string {
			parts := mmMentionRe.FindStringSubmatch(found)
			if r := a.people[strings.ToLower(parts[2])]; r != "" {
				if here := names.Person(r); here != "" {
					return parts[1] + "@" + here
				}
			}
			return found
		})
	}
	if extra := mmPropsText(p.Props); extra != "" {
		if body != "" {
			body += "\n"
		}
		body += extra
	}
	m.Body = body
	if len(p.FlaggedBy) > 0 {
		a.skips.add("mattermost-saved", len(p.FlaggedBy))
	}
	for _, f := range p.Attachments {
		entry := a.entry(f.Path)
		name := path.Base(strings.ReplaceAll(f.Path, "\\", "/"))
		if entry == "" {
			if name == "" || name == "." || name == "/" {
				name = "a file"
			}
			if m.Body != "" {
				m.Body += "\n"
			}
			m.Body += "📎 " + name + " (not in the export)"
			a.skips.add("files-missing", 1)
			continue
		}
		a.nfiles++
		fref := "f" + strconv.Itoa(a.nfiles)
		a.files[fref] = entry
		m.Files = append(m.Files, File{Ref: fref, Name: name, Bytes: a.z.Size(entry)})
	}
	if strings.TrimSpace(m.Body) == "" && len(m.Files) == 0 {
		a.skips.add("messages-empty", 1)
		return nil, false
	}
	type gathered struct {
		emoji  string
		people []string
	}
	var order []string
	byEmoji := map[string]*gathered{}
	for _, r := range p.Reactions {
		glyph := SlackEmoji(r.EmojiName)
		if glyph == "" {
			if _, own := a.emoji[strings.ToLower(r.EmojiName)]; own {
				glyph = ":" + strings.ToLower(r.EmojiName) + ":"
			}
		}
		who := a.people[strings.ToLower(r.User)]
		if glyph == "" || who == "" {
			a.skips.add("reactions", 1)
			continue
		}
		g := byEmoji[glyph]
		if g == nil {
			g = &gathered{emoji: glyph}
			byEmoji[glyph] = g
			order = append(order, glyph)
		}
		g.people = append(g.people, who)
	}
	for _, e := range order {
		m.Reactions = append(m.Reactions, Reaction{Emoji: e, People: byEmoji[e].people})
	}
	return m, true
}

// what an integration attached to a post, as text: its title and its words
func mmPropsText(raw json.RawMessage) string {
	if len(raw) == 0 || !bytes.Contains(raw, []byte("attachments")) {
		return ""
	}
	var props struct {
		Attachments []struct {
			Pretext  string `json:"pretext"`
			Title    string `json:"title"`
			Text     string `json:"text"`
			Fallback string `json:"fallback"`
		} `json:"attachments"`
	}
	if json.Unmarshal(raw, &props) != nil {
		return ""
	}
	var out []string
	for i, at := range props.Attachments {
		if i >= 20 {
			break
		}
		words := strings.TrimSpace(strings.Join(nonEmpty(at.Pretext, at.Title, at.Text), "\n"))
		if words == "" {
			words = strings.TrimSpace(at.Fallback)
		}
		if words != "" {
			out = append(out, "> "+strings.ReplaceAll(words, "\n", "\n> "))
		}
	}
	return strings.Join(out, "\n")
}

func nonEmpty(words ...string) []string {
	var out []string
	for _, w := range words {
		if w = strings.TrimSpace(w); w != "" && utf8.ValidString(w) {
			out = append(out, w)
		}
	}
	return out
}
