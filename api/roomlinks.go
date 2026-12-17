package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/lang"
)

// The links at the top of a room: a few named addresses the room keeps at
// hand - the board, the document everybody edits, the calendar - and,
// beside them, a message of the room itself. Whoever may pin in a room
// adds them, names them, puts them in order and takes them away: the same
// gate as pinning (access.Pin), and never from outside the room or in an
// archived one.
//
// They are addresses and nothing more. piazza fetches none of them - no
// preview, no title read off the page, no icon: a room's link tells no
// other server who is reading the room, or when. Only http and https are
// taken, without a name and a password in them, and each is shown with the
// domain it really goes to, in the letters a browser sends it (an address
// written in another alphabet is shown as its xn-- form), so that a link
// named "the bank" that goes somewhere else says so.

// at most this many links at the top of one room: a bar, not a directory
const maxRoomLinks = 10

const (
	maxLinkTitle = 80
	maxLinkURL   = 2048
)

// RoomLink is one link at the top of a room: an address, or a message of
// the room (MessageID, with URL empty)
type RoomLink struct {
	ID    int64  `json:"id"`
	Title string `json:"title"`
	URL   string `json:"url"`
	// the domain the address goes to, as a browser sends it: what the bar
	// shows beside the name. Empty for a message
	Host      string `json:"host"`
	MessageID int64  `json:"messageId"`
}

type RoomLinkList struct {
	Links []RoomLink `json:"links"`
}

// RoomLinkInput is a link as it is written: a name, and an address or a
// message of the room
type RoomLinkInput struct {
	Title     string `json:"title"`
	URL       string `json:"url"`
	MessageID int64  `json:"messageId"`
}

// RoomLinksChange is the whole bar, in its order: what is not in it is taken away
type RoomLinksChange struct {
	Links []RoomLinkInput `json:"links"`
}

// linkError is a link refused, with the words that say why
type linkError struct{ words string }

func (e linkError) Error() string { return e.words }

// linkURL is the address a link may go to, cleaned, with the domain it is
// shown with; or why it may not be one
func linkURL(raw string) (string, string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", "", linkError{"give the link an address"}
	}
	if len(raw) > maxLinkURL {
		return "", "", linkError{lang.Say("an address is at most {n} characters", "n", maxLinkURL)}
	}
	for _, r := range raw {
		if r < 0x21 || r == 0x7f || unicode.IsSpace(r) || (r >= 0x80 && r < 0xa0) || unicode.Is(unicode.Cf, r) || r == '\\' {
			return "", "", linkError{"an address has no spaces and no hidden characters in it"}
		}
	}
	u, err := url.Parse(raw)
	if err != nil || u.Opaque != "" {
		return "", "", linkError{"that is not an address piazza can open"}
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", "", linkError{"a link starts with https:// or http://"}
	}
	if u.User != nil {
		return "", "", linkError{"an address with a name or a password in it is not taken: it can hide where it goes"}
	}
	host, err := asciiHost(u.Hostname())
	if err != nil || host == "" {
		return "", "", linkError{"that address has no domain piazza can show"}
	}
	// kept with the domain as it is shown: where the link goes is what it says
	port := u.Port()
	u.Scheme = scheme
	u.Host = host
	if strings.Contains(host, ":") {
		u.Host = "[" + host + "]"
	}
	if port != "" {
		u.Host += ":" + port
	}
	return u.String(), host, nil
}

// linkTitle is a link's name, tidied: one line, no hidden characters
func linkTitle(raw string) (string, error) {
	var b strings.Builder
	for _, r := range strings.TrimSpace(raw) {
		switch {
		case r == '\n' || r == '\r' || r == '\t':
			b.WriteRune(' ')
		case unicode.IsControl(r) || unicode.Is(unicode.Cf, r) && r != '\u200d':
			// a direction mark or a zero-width letter could make the name
			// read as something it is not; a joiner is part of an emoji
		default:
			b.WriteRune(r)
		}
	}
	title := strings.Join(strings.Fields(b.String()), " ")
	if title == "" {
		return "", linkError{"give the link a name"}
	}
	if utf8.RuneCountInString(title) > maxLinkTitle {
		return "", linkError{lang.Say("a link's name is at most {n} characters", "n", maxLinkTitle)}
	}
	return title, nil
}

// asciiHost is a host as a browser sends it: lower case, and a name in
// another alphabet in its xn-- form (RFC 3492). An address of numbers is
// kept as it is
func asciiHost(host string) (string, error) {
	host = strings.TrimSuffix(strings.ToLower(host), ".")
	if host == "" || len(host) > 253 {
		return "", errors.New("no host")
	}
	if strings.HasPrefix(host, "[") || strings.Contains(host, ":") {
		// an IPv6 address: url.Hostname took its brackets off
		return host, nil
	}
	labels := strings.Split(host, ".")
	for i, label := range labels {
		if label == "" {
			return "", errors.New("an empty label")
		}
		ascii := true
		for _, r := range label {
			if r >= 0x80 {
				ascii = false
				break
			}
		}
		if !ascii {
			encoded, err := punycode(label)
			if err != nil {
				return "", err
			}
			label = "xn--" + encoded
		}
		for _, r := range label {
			if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' || r == '_') {
				return "", errors.New("a letter no domain has")
			}
		}
		if len(label) > 63 {
			return "", errors.New("a label too long")
		}
		labels[i] = label
	}
	return strings.Join(labels, "."), nil
}

// punycode is RFC 3492's encoding of one label, without its xn-- prefix
func punycode(label string) (string, error) {
	const (
		base        = 36
		tmin        = 1
		tmax        = 26
		skew        = 38
		damp        = 700
		initialBias = 72
		initialN    = 128
	)
	adapt := func(delta, points int, first bool) int {
		if first {
			delta /= damp
		} else {
			delta /= 2
		}
		delta += delta / points
		k := 0
		for delta > ((base-tmin)*tmax)/2 {
			delta /= base - tmin
			k += base
		}
		return k + (base-tmin+1)*delta/(delta+skew)
	}
	digit := func(d int) byte {
		if d < 26 {
			return byte('a' + d)
		}
		return byte('0' + d - 26)
	}
	runes := []rune(label)
	var out []byte
	for _, r := range runes {
		if r < 0x80 {
			out = append(out, byte(r))
		}
	}
	basic := len(out)
	handled := basic
	if basic > 0 {
		out = append(out, '-')
	}
	n, delta, bias := initialN, 0, initialBias
	for handled < len(runes) {
		m := int(unicode.MaxRune) + 1
		for _, r := range runes {
			if int(r) >= n && int(r) < m {
				m = int(r)
			}
		}
		if (m-n)*(handled+1) > 1<<30 {
			return "", errors.New("overflow")
		}
		delta += (m - n) * (handled + 1)
		n = m
		for _, r := range runes {
			if int(r) < n {
				delta++
			}
			if int(r) == n {
				q := delta
				for k := base; ; k += base {
					t := k - bias
					if t < tmin {
						t = tmin
					} else if t > tmax {
						t = tmax
					}
					if q < t {
						break
					}
					out = append(out, digit(t+(q-t)%(base-t)))
					q = (q - t) / (base - t)
				}
				out = append(out, digit(q))
				bias = adapt(delta, handled+1, handled == basic)
				delta = 0
				handled++
			}
		}
		delta++
		n++
	}
	return string(out), nil
}

// roomLinks is the bar of a room, in its order. A link to a message that
// was deleted, or that the retention took, is not on it
func roomLinks(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, channelID int64) ([]RoomLink, error) {
	rows, err := q.QueryContext(ctx,
		`select l.id, l.title, l.url, coalesce(l.message_id, 0)
		   from room_links l left join messages m on m.id = l.message_id
		  where l.channel_id = $1 and (l.message_id is null or m.deleted_at is null)
		  order by l.position`, channelID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []RoomLink{}
	for rows.Next() {
		var l RoomLink
		if err := rows.Scan(&l.ID, &l.Title, &l.URL, &l.MessageID); err != nil {
			return nil, err
		}
		if l.URL != "" {
			// read again as it is shown: what is kept was taken by linkURL
			if _, host, err := linkURL(l.URL); err == nil {
				l.Host = host
			} else {
				continue
			}
		}
		out = append(out, l)
	}
	return out, rows.Err()
}

// checkRoomLinks is the bar as it will be kept, or why it cannot be: every
// name and address tidied, every message one of this room's
func checkRoomLinks(ctx context.Context, channelID int64, in []RoomLinkInput) ([]RoomLinkInput, error) {
	if len(in) > maxRoomLinks {
		return nil, linkError{lang.Say("a room keeps at most {n} links at its top", "n", maxRoomLinks)}
	}
	out := make([]RoomLinkInput, 0, len(in))
	seen := map[string]bool{}
	for _, l := range in {
		title, err := linkTitle(l.Title)
		if err != nil {
			return nil, err
		}
		kept := RoomLinkInput{Title: title}
		switch {
		case l.MessageID != 0 && strings.TrimSpace(l.URL) != "":
			return nil, linkError{"a link goes to an address or to a message, not to both"}
		case l.MessageID != 0:
			var ok bool
			if err := db.DB.QueryRowContext(ctx,
				`select exists (select 1 from messages where id = $1 and channel_id = $2 and deleted_at is null
				                   and (thread_root is null or also_in_room))`, l.MessageID, channelID).Scan(&ok); err != nil {
				return nil, err
			}
			if !ok {
				return nil, linkError{"that message is not in this room"}
			}
			kept.MessageID = l.MessageID
		default:
			u, _, err := linkURL(l.URL)
			if err != nil {
				return nil, err
			}
			kept.URL = u
		}
		key := kept.URL
		if kept.MessageID != 0 {
			key = "m" + strconv.FormatInt(kept.MessageID, 10)
		}
		if seen[key] {
			return nil, linkError{"that link is at the top of this room already"}
		}
		seen[key] = true
		out = append(out, kept)
	}
	return out, nil
}

// saveRoomLinks writes the bar of a room as it is now, in one go
func saveRoomLinks(ctx context.Context, channelID, by int64, links []RoomLinkInput) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	// whoever saves at the same moment waits for this one: the bar is
	// written whole, and the last to save is what it says
	if _, err := tx.ExecContext(ctx, `select id from channels where id = $1 for update`, channelID); err != nil {
		return err
	}
	if _, err := tx.ExecContext(ctx, `delete from room_links where channel_id = $1`, channelID); err != nil {
		return err
	}
	for i, l := range links {
		var message *int64
		if l.MessageID != 0 {
			message = &l.MessageID
		}
		if _, err := tx.ExecContext(ctx,
			`insert into room_links (channel_id, position, title, url, message_id, created_by) values ($1, $2, $3, $4, $5, $6)`,
			channelID, i, l.Title, l.URL, message, by); err != nil {
			return err
		}
	}
	return tx.Commit()
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/links
func listRoomLinks(w http.ResponseWriter, r *http.Request) {
	_, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	links, err := roomLinks(r.Context(), db.DB, c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the room's links")
		return
	}
	borgo.JSON(w, http.StatusOK, RoomLinkList{Links: links})
}

// the bar is written whole: added, renamed, put in order and taken away in
// one request, by whoever may pin here
//
//borgo:route PUT /api/w/{workspace}/channels/{channel}/links
func setRoomLinks(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "room-links", 30, time.Minute, "slow down a little") {
		return
	}
	if !permit(w, r, m, access.Pin, &c) {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if !takesPart(w, c) {
		return
	}
	in, err := borgo.Bind[RoomLinksChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	links, err := checkRoomLinks(r.Context(), c.ID, in.Links)
	var refused linkError
	if errors.As(err, &refused) {
		failField(w, http.StatusBadRequest, "links", refused.words)
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save the room's links")
		return
	}
	if err := saveRoomLinks(r.Context(), c.ID, me.UserID, links); err != nil {
		fail(w, http.StatusInternalServerError, "could not save the room's links")
		return
	}
	out, err := roomLinks(r.Context(), db.DB, c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the room's links")
		return
	}
	pushRoomLinks(c, out)
	borgo.JSON(w, http.StatusOK, RoomLinkList{Links: out})
}

// whoever has the room open sees the bar as it is now
func pushRoomLinks(c Channel, links []RoomLink) {
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "links", RoomLinkList{Links: links}); err != nil {
		log.Printf("push room links: %v", err)
	}
}
