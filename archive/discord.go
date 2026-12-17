package archive

import (
	"errors"
	"fmt"
	"io"
	"net/url"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Discord gives a server's owner no export of it. What people use is
// DiscordChatExporter (github.com/Tyrrrz/DiscordChatExporter), whose JSON
// export is a file per channel - the server and the channel it is of, then
// every message in an array - with, when it was run with --media, the files,
// the pictures of the emoji and the rest beside it, the message naming each
// by a path relative to its file. A zip of those files, in folders or not,
// is what this reads.
//
// One server comes in: the one named, or the one with the most channels in
// the zip. Its text channels become rooms, under the categories they were in
// (the sections of the sidebar of whoever brings it in), and its threads the
// threads of the message they hang from. Conversations exported beside it
// ("Direct Messages") come too. Nobody's address is in such an export: every
// person is a placeholder, to be claimed.

const (
	// one message: its words, embeds, reactions and who gave them
	maxDiscordMessage      = 4 << 20
	maxDiscordMessageElems = 50_000
	// the server and the channel, before the messages
	maxDiscordHead = 1 << 20
	// people seen in all the messages: placeholders made for each
	maxDiscordPeople = 100_000
)

type dceUser struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Nickname string `json:"nickname"`
	IsBot    bool   `json:"isBot"`
}

type dceEmoji struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	ImageURL string `json:"imageUrl"`
}

type dceMessage struct {
	ID              string  `json:"id"`
	Type            string  `json:"type"`
	Timestamp       string  `json:"timestamp"`
	TimestampEdited *string `json:"timestampEdited"`
	IsPinned        bool    `json:"isPinned"`
	Content         string  `json:"content"`
	Author          dceUser `json:"author"`
	Attachments     []struct {
		ID            string `json:"id"`
		URL           string `json:"url"`
		FileName      string `json:"fileName"`
		FileSizeBytes int64  `json:"fileSizeBytes"`
	} `json:"attachments"`
	Embeds []struct {
		Title       string `json:"title"`
		URL         string `json:"url"`
		Description string `json:"description"`
		Fields      []struct {
			Name  string `json:"name"`
			Value string `json:"value"`
		} `json:"fields"`
	} `json:"embeds"`
	Stickers []struct {
		Name string `json:"name"`
	} `json:"stickers"`
	Reactions []struct {
		Emoji dceEmoji  `json:"emoji"`
		Count int       `json:"count"`
		Users []dceUser `json:"users"`
	} `json:"reactions"`
	Mentions  []dceUser `json:"mentions"`
	Reference *struct {
		MessageID string `json:"messageId"`
		ChannelID string `json:"channelId"`
	} `json:"reference"`
}

type dceHead struct {
	Guild struct {
		ID   string `json:"id"`
		Name string `json:"name"`
	}
	Channel struct {
		ID         string `json:"id"`
		Type       string `json:"type"`
		CategoryID string `json:"categoryId"`
		Category   string `json:"category"`
		Name       string `json:"name"`
		Topic      string `json:"topic"`
	}
}

type dceChannel struct {
	entry string
	head  dceHead
	// a thread: the channel it hangs from, and the message it hangs from there
	thread bool
	parent string
}

type discordArchive struct {
	z        *Zip
	m        Manifest
	skips    skips
	channels map[string]*dceChannel // by id
	threads  map[string][]string    // a channel's id -> its threads' ids
	roots    map[string]int64       // a thread's id -> the message it hangs from
	people   map[string]string      // a person's id -> their username there
	emoji    map[string]string      // a custom emoji's name here -> its entry
	emojiOf  map[string]string      // a custom emoji's id -> its name here
	files    map[string]string      // a file's ref -> its entry
	nfiles   int
}

// dceHeadOf reads a file's server and channel, as far as its messages
func dceHeadOf(z *Zip, entry string) (dceHead, bool) {
	var h dceHead
	rc, err := z.Read(entry)
	if err != nil {
		return h, false
	}
	defer rc.Close()
	s := newStream(rc)
	var guild, channel bool
	stop := errors.New("enough")
	err = s.object(func(key string) error {
		switch key {
		case "guild", "channel":
			raw, err := s.value(maxDiscordHead)
			if err != nil {
				return err
			}
			if err := decodeBounded(raw, 10_000, map[string]any{"guild": &h.Guild, "channel": &h.Channel}[key]); err != nil {
				return err
			}
			guild = guild || key == "guild"
			channel = channel || key == "channel"
		default:
			if guild && channel {
				return stop
			}
			return s.skip()
		}
		return nil
	})
	if err != nil && err != stop {
		return h, false
	}
	return h, guild && channel && ValidRef(h.Channel.ID) && h.Channel.Name != ""
}

// IsDiscord says whether a zip holds a channel exported by DiscordChatExporter.
func IsDiscord(z *Zip) bool {
	for _, name := range z.Names("") {
		if strings.HasSuffix(strings.ToLower(name), ".json") {
			if _, ok := dceHeadOf(z, name); ok {
				return true
			}
		}
	}
	return false
}

// a thread's kinds, as DiscordChatExporter writes them
func dceThread(kind string) bool { return strings.HasSuffix(kind, "Thread") }

func dceDM(kind string) bool { return kind == "DirectTextChat" || kind == "DirectGroupTextChat" }

// ReadDiscord reads DiscordChatExporter's JSON export of a server: the one
// named, by its name or id, or the one with the most channels.
func ReadDiscord(z *Zip, server string) (Source, error) {
	a := &discordArchive{z: z, channels: map[string]*dceChannel{}, threads: map[string][]string{}, roots: map[string]int64{},
		people: map[string]string{}, emoji: map[string]string{}, emojiOf: map[string]string{}, files: map[string]string{}}
	byGuild := map[string][]*dceChannel{}
	guildNames := map[string]string{}
	for _, name := range z.Names("") {
		if !strings.HasSuffix(strings.ToLower(name), ".json") {
			continue
		}
		h, ok := dceHeadOf(z, name)
		if !ok {
			continue
		}
		c := &dceChannel{entry: name, head: h, thread: dceThread(h.Channel.Type)}
		if c.thread {
			c.parent = h.Channel.CategoryID
		}
		gid := h.Guild.ID
		if dceDM(h.Channel.Type) {
			gid = "dm"
		}
		byGuild[gid] = append(byGuild[gid], c)
		guildNames[gid] = h.Guild.Name
	}
	if len(byGuild) == 0 {
		return nil, FormatError{"this is not a DiscordChatExporter export: no file in it is a channel exported as JSON"}
	}
	chosen := ""
	for gid, chans := range byGuild {
		if gid == "dm" {
			continue
		}
		if server != "" {
			if strings.EqualFold(gid, server) || strings.EqualFold(strings.TrimSpace(guildNames[gid]), strings.TrimSpace(server)) {
				chosen = gid
			}
			continue
		}
		if chosen == "" || len(chans) > len(byGuild[chosen]) || (len(chans) == len(byGuild[chosen]) && gid < chosen) {
			chosen = gid
		}
	}
	if server != "" && chosen == "" {
		return nil, FormatError{"this export holds no server by that name: leave it empty, or name one it holds"}
	}
	a.m = Manifest{Format: "discord", Version: Version, ExportedAt: time.Now().UTC(), Name: guildNames[chosen], People: []Person{}, Groups: []Group{}, Emoji: []Emoji{}, Rooms: []Room{}}
	var kept []*dceChannel
	for gid, chans := range byGuild {
		if gid != chosen && gid != "dm" {
			a.skips.add("discord-other-servers", len(chans))
			continue
		}
		for _, c := range chans {
			if a.channels[c.head.Channel.ID] != nil {
				a.skips.add("discord-twice", 1)
				continue
			}
			a.channels[c.head.Channel.ID] = c
			kept = append(kept, c)
		}
	}
	sort.Slice(kept, func(i, j int) bool { return kept[i].entry < kept[j].entry })

	// a thread whose channel is not in the zip is a room of its own
	for _, c := range kept {
		if c.thread {
			if p := a.channels[c.parent]; p != nil && !p.thread {
				a.threads[c.parent] = append(a.threads[c.parent], c.head.Channel.ID)
			} else {
				c.thread = false
			}
		}
	}

	// once through every message: the people, the conversations' members,
	// where each thread hangs, the emoji of the server's own
	type personSeen struct {
		dceUser
		order int
	}
	seen := map[string]*personSeen{}
	note := func(u dceUser) string {
		if !ValidRef(u.ID) {
			return ""
		}
		if p := seen[u.ID]; p != nil {
			if p.Nickname == "" {
				p.Nickname = u.Nickname
			}
			return u.ID
		}
		if len(seen) >= maxDiscordPeople {
			return ""
		}
		seen[u.ID] = &personSeen{u, len(seen)}
		return u.ID
	}
	members := map[string][]string{}
	for _, c := range kept {
		id := c.head.Channel.ID
		threadIDs := map[string]bool{}
		for _, t := range a.threads[id] {
			threadIDs[t] = true
		}
		in := map[string]bool{}
		err := a.each(c, func(m *dceMessage) error {
			if who := note(m.Author); who != "" && dceDM(c.head.Channel.Type) && !in[who] {
				in[who] = true
				members[id] = append(members[id], who)
			}
			for _, u := range m.Mentions {
				note(u)
			}
			for _, r := range m.Reactions {
				for _, u := range r.Users {
					note(u)
				}
				a.noteEmoji(c, r.Emoji)
			}
			// a thread hangs from the message of its own id, or from the
			// notice that it was started
			if threadIDs[m.ID] {
				a.roots[m.ID] = snowflake(m.ID)
			} else if m.Type == "ThreadCreated" && m.Reference != nil && threadIDs[m.Reference.ChannelID] && a.roots[m.Reference.ChannelID] == 0 {
				a.roots[m.Reference.ChannelID] = snowflake(m.ID)
			}
			return nil
		})
		if err != nil {
			return nil, err
		}
	}
	ordered := make([]*personSeen, 0, len(seen))
	for _, p := range seen {
		ordered = append(ordered, p)
	}
	sort.Slice(ordered, func(i, j int) bool { return ordered[i].order < ordered[j].order })
	for _, p := range ordered {
		a.people[p.ID] = p.Name
		a.m.People = append(a.m.People, Person{Ref: p.ID, Username: p.Name, DisplayName: firstOf(p.Nickname, p.Name, "someone from Discord"), Role: "member", Bot: p.IsBot})
	}
	for _, c := range kept {
		if c.thread {
			continue
		}
		h := c.head.Channel
		room := Room{Ref: h.ID, Name: h.Name, Address: h.Name, Topic: h.Topic, Kind: "public", Messages: c.entry, Section: h.Category}
		if dceDM(h.Type) {
			room.Kind, room.Name, room.Section, room.Members = "dm", "", "", members[h.ID]
		}
		a.m.Rooms = append(a.m.Rooms, room)
	}
	for name, entry := range a.emoji {
		a.m.Emoji = append(a.m.Emoji, Emoji{Name: name, File: entry})
	}
	sort.Slice(a.m.Emoji, func(i, j int) bool { return a.m.Emoji[i].Name < a.m.Emoji[j].Name })
	return a, nil
}

// each hands every message of a channel's file to fn, in the order it holds them
func (a *discordArchive) each(c *dceChannel, fn func(*dceMessage) error) error {
	rc, err := a.z.Read(c.entry)
	if err != nil {
		return err
	}
	defer rc.Close()
	s := newStream(rc)
	err = s.object(func(key string) error {
		if key != "messages" {
			return s.skip()
		}
		return s.array(maxDiscordMessage, func(raw []byte) error {
			var m dceMessage
			if err := decodeBounded(raw, maxDiscordMessageElems, &m); errors.Is(err, ErrTooBig) {
				return fmt.Errorf("%w: a message of %s", err, cut(c.entry, 80))
			} else if err != nil {
				a.skips.add("discord-unreadable", 1)
				return nil
			}
			return fn(&m)
		})
	})
	switch {
	case err == nil:
		return nil
	case errors.Is(err, ErrTooBig):
		return err
	case errors.Is(err, errNotJSON), errors.Is(err, io.ErrUnexpectedEOF):
		return fmt.Errorf("%s is not what it should be: %w", cut(c.entry, 80), err)
	}
	return err
}

func snowflake(id string) int64 {
	n, err := strconv.ParseInt(id, 10, 64)
	if err != nil || n <= 0 {
		return 0
	}
	return n
}

// local is the entry a path of the export names, relative to the file that
// names it: a path in the zip, never one out of it, and never an address
func (a *discordArchive) local(c *dceChannel, ref string) string {
	if ref == "" || strings.Contains(ref, "://") || strings.HasPrefix(ref, "/") || strings.Contains(ref, "\\") {
		return ""
	}
	if decoded, err := url.PathUnescape(ref); err == nil {
		ref = decoded
	}
	name := path.Clean(path.Join(path.Dir(c.entry), ref))
	if !SafeName(name) || !a.z.Has(name) {
		return ""
	}
	return name
}

var dceEmojiName = regexp.MustCompile(`[^a-z0-9_+-]+`)

// noteEmoji keeps a server's own emoji whose picture is in the zip
func (a *discordArchive) noteEmoji(c *dceChannel, e dceEmoji) {
	if e.ID == "" || !ValidRef(e.ID) || a.emojiOf[e.ID] != "" {
		return
	}
	entry := a.local(c, e.ImageURL)
	name := strings.Trim(dceEmojiName.ReplaceAllString(strings.ToLower(e.Name), "_"), "_")
	if len(name) > 30 {
		name = name[:30]
	}
	if entry == "" || len(name) < 2 || len(a.emoji) >= 5000 {
		return
	}
	for n := 2; a.emoji[name] != ""; n++ {
		name = strings.TrimSuffix(name[:min(len(name), 27)], "_") + "_" + strconv.Itoa(n)
	}
	a.emoji[name] = entry
	a.emojiOf[e.ID] = name
}

func (a *discordArchive) Manifest() *Manifest { return &a.m }
func (a *discordArchive) Skipped() []Skip     { return a.skips.list() }

func (a *discordArchive) Emoji(e *Emoji) (io.ReadCloser, int64, error) {
	entry, ok := a.emoji[e.Name]
	if !ok {
		return nil, 0, ErrMissing
	}
	rc, err := a.z.Read(entry)
	return rc, a.z.Size(entry), err
}

func (a *discordArchive) File(f *File) (io.ReadCloser, int64, error) {
	entry, ok := a.files[f.Ref]
	if !ok {
		return nil, 0, ErrMissing
	}
	rc, err := a.z.Read(entry)
	return rc, a.z.Size(entry), err
}

// what Discord writes by itself and nobody said
var dceSpoken = map[string]bool{"Default": true, "Reply": true, "ChatInputCommand": true, "ContextMenuCommand": true, "ThreadCreated": true, "": true}

func (a *discordArchive) Messages(room *Room, names Names, fn func(*Message) error) error {
	c := a.channels[room.Ref]
	if c == nil {
		return nil
	}
	a.files = map[string]string{}
	err := a.each(c, func(d *dceMessage) error {
		m, ok := a.message(c, d, names, 0)
		if !ok {
			return nil
		}
		return fn(m)
	})
	if err != nil {
		return err
	}
	for _, tid := range a.threads[room.Ref] {
		t := a.channels[tid]
		root := a.roots[tid]
		if root == 0 {
			// the message it hangs from is not in the export: its first
			// message stands in the room, and the rest hang from it
			a.skips.add("discord-thread-start", 1)
		}
		err := a.each(t, func(d *dceMessage) error {
			if d.Type == "ThreadStarterMessage" {
				return nil
			}
			m, ok := a.message(t, d, names, root)
			if !ok {
				return nil
			}
			if root == 0 {
				root = m.Ref
				m.ThreadRoot = 0
				if strings.TrimSpace(t.head.Channel.Name) != "" {
					m.Body = "🧵 " + t.head.Channel.Name + "\n" + m.Body
				}
			}
			return fn(m)
		})
		if err != nil {
			return err
		}
	}
	return nil
}

var (
	dceUserRe    = regexp.MustCompile(`<@!?([0-9]{1,24})>`)
	dceChannelRe = regexp.MustCompile(`<#([0-9]{1,24})>`)
	dceRoleRe    = regexp.MustCompile(`<@&[0-9]{1,24}>`)
	dceEmojiRe   = regexp.MustCompile(`<a?:([A-Za-z0-9_~-]{1,64}):([0-9]{1,24})>`)
	dceTimeRe    = regexp.MustCompile(`<t:(-?[0-9]{1,12})(:[tTdDfFR])?>`)
)

// DiscordText is a message's words as piazza writes them: a mention of a
// person by their username here, a channel by its address, an emoji of the
// server's own by its name, a time as a time
func DiscordText(s string, names Names, emojiOf func(id string) string) string {
	if !strings.Contains(s, "<") {
		return s
	}
	s = dceUserRe.ReplaceAllStringFunc(s, func(found string) string {
		id := dceUserRe.FindStringSubmatch(found)[1]
		if names != nil {
			if name := names.Person(id); name != "" {
				return "@" + name
			}
		}
		return "@someone"
	})
	s = dceChannelRe.ReplaceAllStringFunc(s, func(found string) string {
		id := dceChannelRe.FindStringSubmatch(found)[1]
		if names != nil {
			if slug := names.Room(id); slug != "" {
				return "#" + slug
			}
		}
		return "#a-channel"
	})
	s = dceRoleRe.ReplaceAllString(s, "@a-role")
	s = dceEmojiRe.ReplaceAllStringFunc(s, func(found string) string {
		parts := dceEmojiRe.FindStringSubmatch(found)
		if emojiOf != nil {
			if name := emojiOf(parts[2]); name != "" {
				return ":" + name + ":"
			}
		}
		return ":" + parts[1] + ":"
	})
	s = dceTimeRe.ReplaceAllStringFunc(s, func(found string) string {
		n, err := strconv.ParseInt(dceTimeRe.FindStringSubmatch(found)[1], 10, 64)
		if err != nil || n < -62135596800 || n > 253402300799 {
			return found
		}
		return time.Unix(n, 0).UTC().Format("2006-01-02 15:04 UTC")
	})
	return s
}

func (a *discordArchive) message(c *dceChannel, d *dceMessage, names Names, root int64) (*Message, bool) {
	if !dceSpoken[d.Type] {
		a.skips.add("discord-notices", 1)
		return nil, false
	}
	ref := snowflake(d.ID)
	at, err := time.Parse(time.RFC3339Nano, d.Timestamp)
	if ref == 0 || err != nil {
		a.skips.add("discord-unreadable", 1)
		return nil, false
	}
	m := &Message{Ref: ref, At: at.UTC(), Pinned: d.IsPinned, ThreadRoot: root}
	if root == ref {
		m.ThreadRoot = 0
	}
	if ValidRef(d.Author.ID) && a.people[d.Author.ID] != "" {
		m.Author = d.Author.ID
	} else if d.Author.Name != "" {
		m.Name = d.Author.Name
	}
	if d.TimestampEdited != nil {
		if e, err := time.Parse(time.RFC3339Nano, *d.TimestampEdited); err == nil {
			e = e.UTC()
			m.EditedAt = &e
		}
	}
	if d.Type == "Reply" && d.Reference != nil {
		m.ReplyTo = snowflake(d.Reference.MessageID)
	}
	var body []string
	if d.Type == "ThreadCreated" {
		body = append(body, "🧵 "+firstOf(d.Content, "a thread"))
	} else if strings.TrimSpace(d.Content) != "" {
		body = append(body, DiscordText(d.Content, names, func(id string) string { return a.emojiOf[id] }))
	}
	for i, e := range d.Embeds {
		if i >= 10 {
			break
		}
		var lines []string
		if t := strings.TrimSpace(e.Title); t != "" {
			if e.URL != "" {
				t += " " + e.URL
			}
			lines = append(lines, "**"+t+"**")
		} else if e.URL != "" {
			lines = append(lines, e.URL)
		}
		if t := strings.TrimSpace(e.Description); t != "" {
			lines = append(lines, t)
		}
		for j, f := range e.Fields {
			if j >= 25 {
				break
			}
			lines = append(lines, strings.TrimSpace(f.Name)+": "+strings.TrimSpace(f.Value))
		}
		if len(lines) > 0 {
			body = append(body, "> "+strings.ReplaceAll(strings.Join(lines, "\n"), "\n", "\n> "))
		}
	}
	for _, s := range d.Stickers {
		body = append(body, "["+firstOf(s.Name, "a sticker")+"]")
	}
	for _, f := range d.Attachments {
		name := firstOf(f.FileName, "a file")
		entry := a.local(c, f.URL)
		if entry == "" {
			body = append(body, "📎 "+name+" (not in the export: it was made without --media)")
			a.skips.add("discord-files", 1)
			continue
		}
		a.nfiles++
		fref := "f" + strconv.Itoa(a.nfiles)
		a.files[fref] = entry
		m.Files = append(m.Files, File{Ref: fref, Name: name, Bytes: a.z.Size(entry)})
	}
	m.Body = strings.Join(body, "\n")
	if strings.TrimSpace(m.Body) == "" && len(m.Files) == 0 {
		a.skips.add("messages-empty", 1)
		return nil, false
	}
	for _, r := range d.Reactions {
		glyph := ""
		if r.Emoji.ID == "" {
			glyph = strings.TrimSpace(r.Emoji.Name)
		} else if name := a.emojiOf[r.Emoji.ID]; name != "" {
			glyph = ":" + name + ":"
		}
		var people []string
		for _, u := range r.Users {
			if ValidRef(u.ID) && a.people[u.ID] != "" {
				people = append(people, u.ID)
			}
		}
		if glyph == "" || len(people) == 0 {
			a.skips.add("discord-reactions", 1)
			continue
		}
		if r.Count > len(people) {
			a.skips.add("discord-reaction-people", r.Count-len(people))
		}
		m.Reactions = append(m.Reactions, Reaction{Emoji: glyph, People: people})
	}
	return m, true
}
