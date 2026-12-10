package api

import (
	"strings"
	"testing"

	"piazza/db"
)

// An admin sees a reported message, and around it only what they could
// read already: of a private room or a conversation they are not in, the
// message and what kind of place it was said in - no name, no way in, no
// line of what was said around it.
func TestAReportOpensNothing(t *testing.T) {
	k := newKeptWorld(t)
	admin := k.user("Ada", false)
	k.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, k.ws, admin)
	k.exec(`insert into channel_members (channel_id, user_id) values ($1, $2), ($1, $3), ($4, $2), ($4, $3)`, k.vault, k.owner, k.member, k.dm)
	m := Membership{WorkspaceID: k.ws, UserID: admin, Role: RoleAdmin}

	report := func(room int64, body string) Report {
		k.said(room, k.owner, "said just before, by somebody else", 0)
		id := k.said(room, k.member, body, 0)
		k.said(room, k.owner, "said just after", 0)
		p := Report{ChannelID: room, MessageID: id, Body: body, Author: "@marco"}
		db.DB.QueryRowContext(k.ctx, `select name, kind from channels where id = $1`, room).Scan(&p.Room, &p.RoomKind)
		shownTo(k.ctx, m, &p)
		return p
	}

	open := report(k.general, "reported in a public room")
	if open.Room != "general" || !open.Readable || len(open.Context) != 3 || !open.Context[1].Reported {
		t.Errorf("in a room the admin reads: %+v", open)
	}
	for name, room := range map[string]int64{"private": k.vault, "dm": k.dm} {
		p := report(room, "reported where the admin is not")
		if p.Room != "" || p.ChannelID != 0 || p.MessageID != 0 || p.Readable || len(p.Context) != 0 || p.RoomKind != name {
			t.Errorf("in a %s place the admin is not in, the report shows %+v", name, p)
		}
		if p.Body != "reported where the admin is not" {
			t.Errorf("the reported message itself is not shown: %q", p.Body)
		}
	}
	// let into the private room, the same report shows the room
	k.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, k.vault, admin)
	inside := report(k.vault, "reported once the admin is in")
	if inside.Room != "vault" || len(inside.Context) < 3 || len(inside.Context) > 5 {
		t.Errorf("in a private room the admin is in: %+v", inside)
	}
	for _, l := range inside.Context {
		if strings.Contains(l.Body, "where the admin is not") {
			t.Error("the lines around a report reach past its own two neighbours")
		}
	}
}

// What the reporter is told says what was done and never by whom.
func TestTheAnswerToAReportNamesNobody(t *testing.T) {
	for _, removed := range []bool{true, false} {
		for _, status := range []string{"resolved", "dismissed"} {
			l := reportLetter("en", detailSender, "Grace", "Acme", status, removed, "https://chat.example/w/acme/reports")
			if !strings.Contains(l.Subject, "Acme") || !strings.Contains(l.Body, "https://chat.example/w/acme/reports") || strings.Contains(l.Body, "@") {
				t.Errorf("%s %v: %s\n%s", status, removed, l.Subject, l.Body)
			}
			// told to say only that something waits, the letter and the note name no
			// workspace, and do not say that this is about a report or what was decided
			hidden := reportLetter("en", detailHidden, "Grace", "Acme", status, removed, "https://chat.example/w/acme/reports")
			title, body := reportAnswer("en", detailHidden, "Acme", status, removed)
			for _, said := range []string{hidden.Subject, hidden.Body, title, body} {
				low := strings.ToLower(said)
				if strings.Contains(low, "acme") || strings.Contains(low, "report") || strings.Contains(low, "removed") {
					t.Errorf("hidden, %s %v, says too much: %q", status, removed, said)
				}
			}
		}
	}
}
