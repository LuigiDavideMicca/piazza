package api

import (
	"context"
	"strings"

	"piazza/db"
	"piazza/lang"
)

// What piazza writes to somebody who is not looking at a page - a letter, a
// note to a closed browser - is written in their language: the one they
// chose in settings, else the one their browser asked for when last heard,
// else English. The words are the pages' own tables (package lang), with
// English as the key. Each letter is put together here, from words alone, so
// that a test can read it in every language without a database or a relay.

// tongueOf is the SQL for a person's language, for a row of users named as
// alias: the same choice lang.Pick makes
func tongueOf(alias string) string {
	return "coalesce(nullif(" + alias + ".language, ''), nullif(" + alias + ".browser_language, ''), 'en')"
}

// a letter: what its subject says, and its text
type letter struct{ Subject, Body string }

func paragraphs(parts ...string) string { return strings.Join(parts, "\n\n") }

func resetLetter(code, name, url string) letter {
	return letter{
		Subject: lang.T(code, "Reset your piazza password"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "somebody, hopefully you, asked to reset the password of your piazza account. Choose a new one here:"),
			url,
			lang.T(code, "The link works once, for an hour. If it was not you, ignore this letter: the password stays as it is."),
		),
	}
}

func verifyLetter(code, name, url string) letter {
	return letter{
		Subject: lang.T(code, "Confirm your address on piazza"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "confirm that this address is yours by opening this link:"),
			url,
			lang.T(code, "It works for three days. If you did not create an account on piazza, ignore this letter: nothing happens without the link."),
		),
	}
}

func inviteLetterIn(code, by, workspace string, i Invite, url string) letter {
	role := lang.T(code, string(i.Role))
	invites := lang.T(code, "{by} invites you to join {workspace}, a workspace on piazza, as {role}.", "by", by, "workspace", workspace, "role", role)
	if i.Until != nil {
		invites = lang.T(code, "{by} invites you to join {workspace}, a workspace on piazza, as {role} until {date}.",
			"by", by, "workspace", workspace, "role", role, "date", lang.Date(code, *i.Until))
	}
	return letter{
		Subject: lang.T(code, "{by} invites you to {workspace} on piazza", "by", by, "workspace", workspace),
		Body: paragraphs(
			invites,
			lang.T(code, "Walk in through this link:"),
			url,
			lang.T(code, "It opens the door once, until {date}. If you do not know {by}, ignore this letter.", "date", lang.Date(code, i.ExpiresAt), "by", by),
		),
	}
}

// what was said, as a letter or a note quotes it: a few words, or that it
// was a file
func saidOrFile(code, said string) string {
	if said == "" {
		return lang.T(code, "(a file)")
	}
	return said
}

func mentionLetter(code, author, room string, dm bool, workspace, said, url string) letter {
	subject := lang.T(code, "{name} mentioned you in #{room}", "name", author, "room", room)
	where := lang.T(code, "{name}, in #{room}:", "name", author, "room", room)
	if dm {
		subject = lang.T(code, "{name} wrote to you", "name", author)
		where = lang.T(code, "{name}, in a conversation with you:", "name", author)
	}
	return letter{
		Subject: subject + " · " + workspace,
		Body: paragraphs(
			where,
			"    "+saidOrFile(code, said),
			lang.T(code, "Read it and answer:")+"\n"+url,
			lang.T(code, "You are getting this because you were not around when it was said. One letter per room every quarter of an hour, at most.")+"\n"+
				lang.T(code, "To stop them: {link}", "link", link("/settings")),
		),
	}
}

// a room in the day's letter: where, and how much waits there
type waiting struct {
	Workspace, Room, URL string
	DM                   bool
	Count                int
}

func digestLetter(code string, rooms []waiting) letter {
	total := 0
	lines := make([]string, 0, len(rooms))
	for _, w := range rooms {
		total += w.Count
		where := "#" + w.Room
		if w.DM {
			where = lang.T(code, "a conversation with you")
		}
		lines = append(lines, "  "+w.Workspace+" · "+where+": "+lang.Number(code, w.Count)+"\n    "+w.URL)
	}
	return letter{
		Subject: lang.Count(code, total, "1 message is waiting for you", "{n} messages are waiting for you"),
		Body: paragraphs(
			lang.T(code, "Since the last letter, in the rooms you read:"),
			strings.Join(lines, "\n"),
			lang.T(code, "One letter a day at most, and none when nothing waits. To stop them: {link}", "link", link("/settings")),
		),
	}
}

// what a closed browser is told about a message
func messageNote(code, author, room string, dm bool, said string) (title, body string) {
	title = lang.T(code, "{name} in #{room}", "name", author, "room", room)
	if dm {
		title = lang.T(code, "{name} wrote to you", "name", author)
	}
	return title, saidOrFile(code, said)
}

// ... about a call ringing for them
func callNote(code, caller string) (title, body string) {
	return lang.T(code, "{name} is calling you", "name", caller), lang.T(code, "Open piazza to answer")
}

// ... about a reminder that is due: their own words, when they left some
func reminderNote(code, words string) (title, body string) {
	if strings.TrimSpace(words) == "" {
		words = lang.T(code, "About a message you asked to be reminded of")
	}
	return lang.T(code, "Reminder"), excerpt(words)
}

// tongueOfUser is the language to write to one person in
func tongueOfUser(ctx context.Context, userID int64) string {
	var code string
	if err := db.DB.QueryRowContext(ctx, `select `+tongueOf("u")+` from users u where u.id = $1`, userID).Scan(&code); err != nil {
		return "en"
	}
	return code
}

// a language piazza speaks, or "" for anything else a client sends
func spokenOrNone(code string) string {
	if code != "" && lang.Spoken(code) {
		return code
	}
	return ""
}
