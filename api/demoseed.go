package api

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"github.com/LuigiDavideMicca/borgo"
	"net/http"
	"strings"
	"time"
)

// What the demo is filled with: a week of a small made-up company, Cobble
// Lane, a ceramics workshop that sells online. Seven people, two bots, five
// rooms, a thread or three, a question with votes, pictures and files, the
// workspace's own emoji, a pinned message and links at the top of a room.
// Nobody in it is a real person, and nothing in it names a real brand: the
// addresses are example.com's, which the standard keeps for examples.
//
// Everything is written relative to the moment it is made, so that the
// demo always reads as this week's.

type castMember struct {
	key, name, role, bio, tz string
	// the colour of their face: a picture made here, demopictures.go
	face [3]uint8
}

var demoCast = []castMember{
	{"maya", "Maya Lindqvist", "owner", "Founder. Throws pots, answers the email nobody else wants.", "Europe/Stockholm", [3]uint8{0xe8, 0xb4, 0x9a}},
	{"tomas", "Tomás Ferreira", "admin", "Studio lead. Ask me about the kilns.", "Europe/Lisbon", [3]uint8{0x9c, 0xc5, 0xb0}},
	{"aiko", "Aiko Tanabe", "member", "Design and photography.", "Europe/Amsterdam", [3]uint8{0xb9, 0xa7, 0xe0}},
	{"kwame", "Kwame Boateng", "member", "Builds the shop. Breaks it on Fridays.", "Europe/London", [3]uint8{0x8f, 0xb8, 0xde}},
	{"lucia", "Lucia Marchetti", "member", "Customer care: if you wrote to us, you wrote to me.", "Europe/Rome", [3]uint8{0xf0, 0xc8, 0x7a}},
	{"priya", "Priya Raman", "member", "Operations and shipping.", "Europe/Berlin", [3]uint8{0xe5, 0x9f, 0xb6}},
	{"jonas", "Jonas Weber", "member", "Glazes, clay bodies and too many test tiles.", "Europe/Berlin", [3]uint8{0xa8, 0xc9, 0x86}},
}

var demoBots = []struct{ key, name string }{
	{"kiln", "Kiln Monitor"},
	{"orders", "Order Bell"},
}

type demoRoom struct {
	slug, topic string
}

var demoRooms = []demoRoom{
	{"general", "Everything Cobble Lane. The big news is pinned."},
	{"studio", "Throwing, glazing, firing."},
	{"website", "The new shop goes live on the 14th."},
	{"orders", "Every order, as it comes in."},
	{"random", "Coffee, cats and the weather."},
}

// one line of the demo. who is a key of the cast or of a bot; ago is how
// long before the making it was said; {key} in a body is that person's @name
type demoLine struct {
	room, who string
	ago       time.Duration
	body      string
	// the line it answers, in a thread: a ref given to an earlier line
	ref, thread string
	// reactions: emoji -> who
	reactions map[string][]string
	pinned    bool
	file      string
	// a question: its choices, and who chose each
	poll  []string
	votes [][]string
	// what it said before it was edited
	before string
}

const (
	demoHour = time.Hour
	demoDay  = 24 * time.Hour
)

var demoLines = []demoLine{
	// #general
	{room: "general", who: "maya", ago: 3*demoDay + 2*demoHour, ref: "welcome", pinned: true,
		body:      "**Welcome to Cobble Lane on piazza.** A few things to know:\n- #studio is for production, #website for the new shop, and #orders is where every order lands\n- Ask in a thread, so that the room stays readable\n- Holidays go in the shared calendar, not here 🙂",
		reactions: map[string][]string{"👍": {"tomas", "aiko", "kwame", "lucia", "priya", "jonas"}}},
	{room: "general", who: "maya", ago: 3 * demoDay,
		body:      "Good morning everyone! Reminder: the photographer comes on Thursday at 10:00 for the new catalogue. Please keep the shelves by the window clear 🙏",
		reactions: map[string][]string{"👍": {"tomas", "aiko", "priya"}, ":pot:": {"jonas"}}},
	{room: "general", who: "lucia", ago: 2*demoDay + 3*demoHour,
		body:      "We got a lovely email from a customer in Lyon: she sent a photo of our speckled mugs on her breakfast table. I'll pass it on to {kwame} for the reviews page!",
		before:    "We got a lovely email from a customer in Lyon: she sent a photo of our mugs on her breakfast table.",
		reactions: map[string][]string{"❤️": {"maya", "aiko", "priya", "jonas"}}},
	{room: "general", who: "priya", ago: demoDay + 4*demoHour,
		body:  "Team lunch on Friday: where shall we go?",
		poll:  []string{"The noodle bar on Mill Street", "Pizza in the studio", "The bakery café"},
		votes: [][]string{{"maya", "kwame", "jonas"}, {"tomas", "lucia"}, {"aiko"}}},
	{room: "general", who: "kwame", ago: 5 * demoHour,
		body:      "Heads-up: the shop goes into maintenance tonight from 22:00 to 22:30 for the payment update.",
		reactions: map[string][]string{"👍": {"maya", "lucia"}}},
	{room: "general", who: "maya", ago: 40 * time.Minute,
		body: "{tomas} could you share the glaze tests here when they're out of the kiln? Everyone's curious 😄"},

	// #studio
	{room: "studio", who: "tomas", ago: 2*demoDay + 5*demoHour, ref: "firing",
		body: "Firing schedule for next week 🔥 Answers in the thread, please."},
	{room: "studio", who: "jonas", ago: 2*demoDay + 4*demoHour, thread: "firing",
		body: "Bisque on Monday, glaze firing on Wednesday night. Kiln 2 still runs a bit hot on the top shelf, so I'll put the test tiles up there."},
	{room: "studio", who: "priya", ago: 2*demoDay + 3*demoHour, thread: "firing",
		body: "Can we squeeze the 40 café mugs into Wednesday? That order ships on Friday."},
	{room: "studio", who: "tomas", ago: 2*demoDay + 2*demoHour, thread: "firing",
		body: "Yes, I'll load them first thing on Wednesday. {priya} could you book the courier for Friday morning?"},
	{room: "studio", who: "priya", ago: 2*demoDay + demoHour, thread: "firing",
		body:      "Booked ✅ pickup between 9 and 11.",
		reactions: map[string][]string{"🙌": {"tomas"}}},
	{room: "studio", who: "kiln", ago: demoDay + 6*demoHour,
		body: "Kiln 2 reached cone 6 (1222 °C) at 04:12 and is cooling. Safe to open from about 14:00."},
	{room: "studio", who: "jonas", ago: 20 * demoHour, file: "glaze-tests.png",
		body:      "Glaze tests from last night. The celadon on tile 3 is exactly what we wanted; tile 5 crawled again, I'll thin it next time.",
		reactions: map[string][]string{"😍": {"aiko", "maya"}, ":kiln:": {"tomas"}}},
	{room: "studio", who: "aiko", ago: 19 * demoHour,
		body: "Tile 3 would look great on the new espresso cups. Could we try it on the matte body too?"},
	{room: "studio", who: "tomas", ago: 2 * demoHour, file: "new-mugs.png",
		body:      "The new mugs are out of the kiln! For the catalogue folder.",
		reactions: map[string][]string{"🎉": {"maya", "aiko", "lucia", "kwame"}}},
	{room: "studio", who: "kiln", ago: demoHour,
		body: "Kiln 1 started a bisque firing at 08:30. Peak expected around 15:00."},

	// #website
	{room: "website", who: "kwame", ago: 2*demoDay + 6*demoHour, ref: "checklist", file: "launch-checklist.md",
		body: "The launch checklist for the new shop. Shout if anything is missing."},
	{room: "website", who: "aiko", ago: demoDay + 5*demoHour,
		body:      "The new product photos are in. I went with the warm background for the mugs and the cool one for the plates. Thoughts?",
		reactions: map[string][]string{"👀": {"kwame", "maya"}}},
	{room: "website", who: "lucia", ago: demoDay + 4*demoHour,
		body: "Warm looks so much better on a phone. Also: can we put the care instructions under every product? It's the question I get most."},
	{room: "website", who: "kwame", ago: 22 * demoHour, file: "prices-2027.csv",
		body: "Good idea, I'll add a Care tab. Here's the new price list for the product pages."},
	{room: "website", who: "maya", ago: 6 * demoHour, file: "sales-week.png",
		body:      "Sales from the soft launch this week, for the curious 📈",
		reactions: map[string][]string{"🚀": {"kwame", "priya", "lucia"}}},
	{room: "website", who: "kwame", ago: 3 * demoHour, ref: "staging",
		body: "Staging is up at https://example.com/shop-preview: please click around and tell me anything odd, in the thread of this message."},
	{room: "website", who: "lucia", ago: 2 * demoHour, thread: "staging",
		body: "The basket forgets the gift note when you change the quantity."},
	{room: "website", who: "kwame", ago: 90 * time.Minute, thread: "staging",
		body:      "Good catch, fixed on staging.",
		reactions: map[string][]string{"🙏": {"lucia"}}},

	// #orders
	{room: "orders", who: "orders", ago: demoDay + 2*demoHour,
		body: "New order #1042 · 2 × Speckled mug, 1 × Serving bowl · Lyon, FR"},
	{room: "orders", who: "orders", ago: 20 * demoHour, ref: "cafe",
		body:      "New order #1043 · 40 × Café mug (wholesale) · Ghent, BE",
		reactions: map[string][]string{"🎉": {"priya", "maya"}}},
	{room: "orders", who: "priya", ago: 19 * demoHour, thread: "cafe",
		body: "That's the café order: it goes into Wednesday's firing, and the courier comes on Friday."},
	{room: "orders", who: "orders", ago: 3 * demoHour,
		body: "New order #1044 · 1 × Large vase, sage · Bristol, UK"},

	// #random
	{room: "random", who: "jonas", ago: demoDay + 3*demoHour,
		body:      "Whoever brought the cinnamon buns: thank you, you're a hero.",
		reactions: map[string][]string{"🙌": {"aiko", "priya", "tomas"}}},
	{room: "random", who: "aiko", ago: 9 * demoHour, file: "sunset.png",
		body:      "The sunset from the studio roof yesterday",
		reactions: map[string][]string{"😍": {"lucia", "maya", "jonas"}}},
	{room: "random", who: "lucia", ago: 4 * demoHour, ref: "fair",
		body: "Is anyone else going to the craft fair on Saturday? I could use a hand at the stall for an hour or two."},
	{room: "random", who: "priya", ago: 3 * demoHour, thread: "fair",
		body: "I can do 11 to 1!"},
	{room: "random", who: "maya", ago: 2 * demoHour, thread: "fair",
		body: "I'll bring the card reader and the float."},
}

// the links at the top of #website: a message of the room, and addresses
var demoLinks = []struct{ title, url, ref string }{
	{"Launch checklist", "", "checklist"},
	{"Design board", "https://example.com/design-board", ""},
	{"Shop preview", "https://example.com/shop-preview", ""},
}

// demoWelcome is what the demo's host writes to every visitor, in a
// conversation of their own
func demoWelcome(name string) string {
	return "Hi " + name + ", welcome to Cobble Lane! 👋 This is a demo of piazza: look around, write in any room, answer a thread, vote in #general. " +
		"Everything here is wiped every night, so please don't write anything private."
}

// seeded is what one making of the demo put where: the files, kept before
// the transaction is committed, are taken back if it is not
type seeded struct {
	workspace                      int64
	people, rooms, messages, files int
	uploads, faces, emoji          []string
	pictures, words                []string
}

// forget takes back the files of a making that did not land
func (s *seeded) forget() {
	removeAttachments(s.uploads)
	for _, key := range s.faces {
		avatars.Remove(key)
	}
	for _, key := range s.emoji {
		emojiFiles.Remove(key)
	}
}

// finish asks for what is made after: the small copies of the pictures and
// the words of the files, for search
func (s *seeded) finish(ctx context.Context) {
	for _, id := range s.pictures {
		thumbsLater(ctx, id)
	}
	for _, id := range s.words {
		wordsLater(ctx, id)
	}
}

// seedDemo makes the demo inside tx: the caller commits it, or calls forget
func seedDemo(ctx context.Context, tx *sql.Tx) (*seeded, error) {
	out := &seeded{}
	now := time.Now().Truncate(time.Minute)
	var taken bool
	if err := tx.QueryRowContext(ctx, `select exists (select 1 from workspaces where slug = $1)`, demoSlug).Scan(&taken); err != nil {
		return out, err
	}
	if taken {
		return out, errors.New("a workspace of this server is at /w/" + demoSlug + ": the demo needs that address")
	}
	if err := tx.QueryRowContext(ctx,
		`insert into workspaces (slug, name, demo, created_at) values ($1, 'Cobble Lane', true, $2) returning id`,
		demoSlug, now.Add(-30*demoDay)).Scan(&out.workspace); err != nil {
		return out, err
	}
	ws := out.workspace
	// what a visitor would change for the next one is the admins' here,
	// which a visitor never is: the page then offers them none of it
	if _, err := tx.ExecContext(ctx,
		`insert into workspace_permissions (workspace_id, permission, level)
		 select $1, p, 'admins' from unnest($2::text[]) p`,
		ws, "{open-public-room,open-private-room,invite,call-room,pin,add-emoji}"); err != nil {
		return out, err
	}

	people := map[string]int64{}
	names := map[string]string{}
	for i, p := range demoCast {
		face, err := putPNG(ctx, avatars, &out.faces, "face.png", drawFace(p.face, i))
		if err != nil {
			return out, err
		}
		id, username, err := castAccount(ctx, tx, p.key, p.name, p.bio, p.tz, face, 0)
		if err != nil {
			return out, err
		}
		people[p.key], names[p.key] = id, username
		if _, err := tx.ExecContext(ctx, `insert into memberships (workspace_id, user_id, role, created_at) values ($1, $2, $3, $4)`,
			ws, id, p.role, now.Add(-30*demoDay)); err != nil {
			return out, err
		}
		out.people++
	}
	for _, b := range demoBots {
		id, username, err := castAccount(ctx, tx, b.key+"-bot", b.name, "", "", "", ws)
		if err != nil {
			return out, err
		}
		people[b.key], names[b.key] = id, username
		if _, err := tx.ExecContext(ctx, `insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, ws, id); err != nil {
			return out, err
		}
	}

	// a group to call at once, and the workspace's own emoji
	var group int64
	if err := tx.QueryRowContext(ctx,
		`insert into user_groups (workspace_id, handle, name, created_by) values ($1, 'studio', 'Studio team', $2) returning id`,
		ws, people["tomas"]).Scan(&group); err != nil {
		return out, err
	}
	for _, key := range []string{"tomas", "jonas", "priya"} {
		if _, err := tx.ExecContext(ctx, `insert into user_group_members (group_id, user_id) values ($1, $2)`, group, people[key]); err != nil {
			return out, err
		}
	}
	for name, picture := range map[string][]byte{"pot": drawPot(), "kiln": drawFlame()} {
		key, err := putPNG(ctx, emojiFiles, &out.emoji, "emoji.png", picture)
		if err != nil {
			return out, err
		}
		if _, err := tx.ExecContext(ctx,
			`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, $2, $3, 'image/png', $4)`,
			ws, name, key, people["jonas"]); err != nil {
			return out, err
		}
	}

	rooms := map[string]int64{}
	for _, room := range demoRooms {
		var id int64
		if err := tx.QueryRowContext(ctx,
			`insert into channels (workspace_id, slug, name, kind, created_by, topic, created_at) values ($1, $2, $2, 'public', $3, $4, $5) returning id`,
			ws, room.slug, people["maya"], room.topic, now.Add(-30*demoDay)).Scan(&id); err != nil {
			return out, err
		}
		rooms[room.slug] = id
		out.rooms++
	}
	// the cast have read everything; nobody is behind
	if _, err := tx.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at)
		 select c.id, m.user_id, now() from channels c join memberships m on m.workspace_id = c.workspace_id
		  where c.workspace_id = $1`, ws); err != nil {
		return out, err
	}

	refs := map[string]int64{}
	for _, line := range demoLines {
		id, err := sayDemoLine(ctx, tx, out, line, now, rooms, people, names, refs)
		if err != nil {
			return out, err
		}
		if line.ref != "" {
			refs[line.ref] = id
		}
		out.messages++
	}
	for i, link := range demoLinks {
		var message any
		if link.ref != "" {
			message = refs[link.ref]
		}
		if _, err := tx.ExecContext(ctx,
			`insert into room_links (channel_id, position, title, url, message_id, created_by) values ($1, $2, $3, $4, $5, $6)`,
			rooms["website"], i, link.title, link.url, message, people["kwame"]); err != nil {
			return out, err
		}
	}
	return out, nil
}

// castAccount makes one of the demo's own accounts, under the name wanted
// or one near it: a real account may hold the name already
func castAccount(ctx context.Context, tx *sql.Tx, key, name, bio, tz, face string, botOf int64) (int64, string, error) {
	base := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(name, " ", "."), "á", "a"))
	if botOf != 0 {
		base = key
	}
	var bot any
	if botOf != 0 {
		bot = botOf
	}
	var avatar, kind any
	if face != "" {
		avatar, kind = face, "image/png"
	}
	for try := 0; try < 20; try++ {
		username := base
		if try > 0 {
			username = base + "-" + randomHex(2)
		}
		var id int64
		err := tx.QueryRowContext(ctx,
			`insert into users (email, username, display_name, hash, email_verified_at, notify_email, bio, timezone, avatar, avatar_type, bot_of, demo)
			 values ($1, $2, $3, '!', now(), false, $4, $5, $6, coalesce($7, ''), $8, 'cast')
			 on conflict do nothing returning id`,
			username+"@demo.invalid", username, name, bio, tz, avatar, kind, bot).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		return id, username, err
	}
	return 0, "", errors.New("demo: no username was free for " + name)
}

func sayDemoLine(ctx context.Context, tx *sql.Tx, out *seeded, line demoLine, now time.Time, rooms, people map[string]int64, names map[string]string, refs map[string]int64) (int64, error) {
	body := line.body
	for key, username := range names {
		body = strings.ReplaceAll(body, "{"+key+"}", "@"+username)
	}
	at := now.Add(-line.ago)
	room, who := rooms[line.room], people[line.who]
	var root any
	if line.thread != "" {
		root = refs[line.thread]
	}
	var pinnedAt, pinnedBy, editedAt any
	if line.pinned {
		pinnedAt, pinnedBy = at, who
	}
	if line.before != "" {
		editedAt = at.Add(10 * time.Minute)
	}
	var id int64
	if err := tx.QueryRowContext(ctx,
		`insert into messages (channel_id, user_id, body, created_at, edited_at, reply_to, thread_root, pinned_at, pinned_by)
		 values ($1, $2, $3, $4, $5, $6, $6, $7, $8) returning id`,
		room, who, body, at, editedAt, root, pinnedAt, pinnedBy).Scan(&id); err != nil {
		return 0, err
	}
	if line.before != "" {
		if _, err := tx.ExecContext(ctx, `insert into message_edits (message_id, body, replaced_at) values ($1, $2, $3)`, id, line.before, editedAt); err != nil {
			return 0, err
		}
	}
	// whoever wrote in a thread follows it, and so does whoever began it
	if line.thread != "" {
		for _, follower := range []int64{who, people[authorOf(line.thread)]} {
			if _, err := tx.ExecContext(ctx,
				`insert into thread_follows (root_id, user_id, read_upto) values ($1, $2, $3)
				 on conflict (root_id, user_id) do update set read_upto = excluded.read_upto`, root, follower, id); err != nil {
				return 0, err
			}
		}
	}
	for emoji, by := range line.reactions {
		for _, key := range by {
			if _, err := tx.ExecContext(ctx, `insert into reactions (message_id, user_id, emoji, created_at) values ($1, $2, $3, $4)`,
				id, people[key], emoji, at.Add(5*time.Minute)); err != nil {
				return 0, err
			}
		}
	}
	if len(line.poll) > 0 {
		if _, err := tx.ExecContext(ctx, `insert into polls (message_id) values ($1)`, id); err != nil {
			return 0, err
		}
		for i, label := range line.poll {
			var option int64
			if err := tx.QueryRowContext(ctx, `insert into poll_options (message_id, position, label) values ($1, $2, $3) returning id`, id, i, label).Scan(&option); err != nil {
				return 0, err
			}
			for _, key := range line.votes[i] {
				if _, err := tx.ExecContext(ctx, `insert into poll_votes (option_id, user_id) values ($1, $2)`, option, people[key]); err != nil {
					return 0, err
				}
			}
		}
	}
	if line.file != "" {
		if err := attachDemoFile(ctx, tx, out, line.file, id, room, who, at); err != nil {
			return 0, err
		}
	}
	return id, nil
}

// the author of the line a ref names
func authorOf(ref string) string {
	for _, line := range demoLines {
		if line.ref == ref {
			return line.who
		}
	}
	return ""
}

func attachDemoFile(ctx context.Context, tx *sql.Tx, out *seeded, name string, message, room, who int64, at time.Time) error {
	content, width, height := demoFile(name)
	key, err := demoPut(ctx, uploads, &out.uploads, name, content)
	if err != nil {
		return err
	}
	mime := http.DetectContentType(content)
	var w, h any
	if width > 0 {
		w, h = width, height
		out.pictures = append(out.pictures, key)
	}
	words := wordsState(name, mime)
	if words == "" {
		out.words = append(out.words, key)
	}
	if _, err := tx.ExecContext(ctx,
		`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, width, height, words, created_at)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		key, message, room, who, name, mime, len(content), w, h, words, at); err != nil {
		return err
	}
	out.files++
	return nil
}

func putPNG(ctx context.Context, where *borgo.Uploads, kept *[]string, name string, content []byte) (string, error) {
	return demoPut(ctx, where, kept, name, content)
}

// demoPut keeps bytes the demo made as a file sent would be kept, through
// the same borgo.Uploads - sealed where the server seals its files
func demoPut(ctx context.Context, where *borgo.Uploads, kept *[]string, name string, content []byte) (string, error) {
	stored, err := where.SaveReaderContext(ctx, name, bytes.NewReader(content), int64(len(content))+1)
	if err != nil {
		return "", err
	}
	*kept = append(*kept, stored.Key)
	return stored.Key, nil
}

// demoFile is one of the files the demo's people sent: its bytes, and its
// size when it is a picture
func demoFile(name string) ([]byte, int, int) {
	switch name {
	case "glaze-tests.png":
		return drawGlazeTests()
	case "new-mugs.png":
		return drawMugs()
	case "sales-week.png":
		return drawSales()
	case "sunset.png":
		return drawSunset()
	case "launch-checklist.md":
		return []byte(launchChecklist), 0, 0
	case "prices-2027.csv":
		return []byte(priceList), 0, 0
	}
	return []byte(name), 0, 0
}

const launchChecklist = `# New shop: launch checklist

## Before the 14th
- [x] Product photos for every piece (warm background for mugs, cool for plates)
- [x] Prices for 2027 on every product page
- [ ] Care instructions under every product (Lucia's list)
- [ ] Gift note kept when the quantity changes
- [ ] Shipping rates for the UK after the courier's new prices
- [ ] Test an order from a phone, start to finish

## On the demoDay
- Maintenance window 22:00-22:30, announced in #general
- Kwame watches the payments for the first demoHour
- Lucia answers the inbox; Priya packs

## After
- Ask the first fifty customers for a review
- Look at what people searched for and did not find
`

const priceList = `product,glaze,price_eur,stock
Speckled mug,oatmeal,28,64
Café mug (wholesale),white,14,180
Espresso cup,celadon,18,40
Serving bowl,tenmoku,62,12
Dinner plate,slate,34,48
Large vase,sage,120,5
Small vase,honey,48,18
`
