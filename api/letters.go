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

// sent when a second step is turned on: the one way back in for an owner
// who did not turn it on and so has neither the phone nor the codes
func rescueLetter(code, name, url string) letter {
	return letter{
		Subject: lang.T(code, "A second step was turned on for your piazza account"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "a second step at sign-in was just turned on for your piazza account: from now on a code, or a passkey, is asked after the password. If it was you, there is nothing to do."),
			lang.T(code, "If it was not you, somebody else has your password. This link takes that second step away, signs every browser out and lets you choose a new password:"),
			url,
			lang.T(code, "It works once, for three days."),
		),
	}
}

// sent when wrong second-step codes held the account's sign-in back
func codesLetter(code, name, url string) letter {
	return letter{
		Subject: lang.T(code, "Wrong codes were tried at your piazza sign-in"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "the right password of your piazza account was typed, followed by many wrong codes in a row: for a while no code is taken, the right one included."),
			lang.T(code, "If it was not you, somebody else has your password. Choose a new one here; it also ends the wait:"),
			url,
		),
	}
}

// sent when an instance admin did something to the account: what, and who
func adminDidLetter(code, name, admin, what string) letter {
	return letter{
		Subject: lang.T(code, "An admin of piazza changed your account"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "{admin}, an admin of this piazza, {what}.", "admin", admin, "what", what),
			lang.T(code, "If you did not ask for it, write to whoever runs this server."),
		),
	}
}

// sent to a new address an account asked to move to: the move happens
// when the link is opened
func changeLetter(code, name, url string) letter {
	return letter{
		Subject: lang.T(code, "Move your piazza account to this address"),
		Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "your piazza account asked to have this address from now on. It moves here when you open this link:"),
			url,
			lang.T(code, "It works for three days. If you did not ask for it, ignore this letter: the account keeps the address it has."),
		),
	}
}

// sent to an address somebody tried to sign up with, or to move another
// account to, when it has an account already: its owner is told, and the
// form that asked says nothing of it
func addressTakenLetter(code, url string) letter {
	return letter{
		Subject: lang.T(code, "Somebody tried to use your address on piazza"),
		Body: paragraphs(
			lang.T(code, "Ciao,"),
			lang.T(code, "somebody tried to make a piazza account with this address, or to move another account to it. This address has an account already, and nothing changed."),
			lang.T(code, "If it was you, sign in with the account you have. If you have lost its password, choose a new one here:"),
			url,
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

func mentionLetter(code, detail, author, room string, dm bool, workspace, said, url string) letter {
	foot := lang.T(code, "You are getting this because you were not around when it was said. One letter per room every quarter of an hour, at most.") + "\n" +
		lang.T(code, "To stop them: {link}", "link", link("/settings"))
	// that something waits, and nothing of who, where or what: the way in
	// is the list of workspaces, which names none of them
	if detail == detailHidden {
		return letter{
			Subject: lang.T(code, "Something new is waiting for you on piazza"),
			Body: paragraphs(
				lang.T(code, "Somebody wrote to you or named you. This letter does not say who, where or what: it was asked to say nothing."),
				lang.T(code, "Read it and answer:")+"\n"+link("/app"),
				foot,
			),
		}
	}
	subject := lang.T(code, "{name} mentioned you in #{room}", "name", author, "room", room)
	where := lang.T(code, "{name}, in #{room}:", "name", author, "room", room)
	if dm {
		subject = lang.T(code, "{name} wrote to you", "name", author)
		where = lang.T(code, "{name}, in a conversation with you:", "name", author)
	}
	if detail == detailSender {
		where = lang.T(code, "{name} mentioned you in #{room}. What was said is not in this letter.", "name", author, "room", room)
		if dm {
			where = lang.T(code, "{name} wrote to you. What was said is not in this letter.", "name", author)
		}
		return letter{
			Subject: subject + " · " + workspace,
			Body:    paragraphs(where, lang.T(code, "Read it and answer:")+"\n"+url, foot),
		}
	}
	return letter{
		Subject: subject + " · " + workspace,
		Body: paragraphs(
			where,
			"    "+saidOrFile(code, said),
			lang.T(code, "Read it and answer:")+"\n"+url,
			foot,
		),
	}
}

// a room in the day's letter: where, and how much waits there
type waiting struct {
	Workspace, Room, URL string
	DM                   bool
	Count                int
	// the letter may say how much waits here, and not where
	Hidden bool
}

func digestLetter(code string, rooms []waiting) letter {
	total, unnamed := 0, 0
	lines := make([]string, 0, len(rooms))
	for _, w := range rooms {
		total += w.Count
		// a room this letter may not name is counted, and that is all
		if w.Hidden {
			unnamed += w.Count
			continue
		}
		where := "#" + w.Room
		if w.DM {
			where = lang.T(code, "a conversation with you")
		}
		lines = append(lines, "  "+w.Workspace+" · "+where+": "+lang.Number(code, w.Count)+"\n    "+w.URL)
	}
	if unnamed > 0 {
		lines = append(lines, "  "+lang.T(code, "In rooms this letter does not name: {n}", "n", lang.Number(code, unnamed))+"\n    "+link("/app"))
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

// what a closed browser is told about a message: who and where and the
// first words, or who and where, or that something waits
func messageNote(code, detail, author, room string, dm bool, said string) (title, body string) {
	if detail == detailHidden {
		return "piazza", lang.T(code, "Something new is waiting for you")
	}
	title = lang.T(code, "{name} in #{room}", "name", author, "room", room)
	if dm {
		title = lang.T(code, "{name} wrote to you", "name", author)
	}
	if detail == detailSender {
		return title, lang.T(code, "Open piazza to read it")
	}
	return title, saidOrFile(code, said)
}

// ... about a call ringing for them
func callNote(code, detail, caller string) (title, body string) {
	if detail == detailHidden {
		return lang.T(code, "Somebody is calling you"), lang.T(code, "Open piazza to answer")
	}
	return lang.T(code, "{name} is calling you", "name", caller), lang.T(code, "Open piazza to answer")
}

// ... about a reminder that is due: their own words, when they left some
// and a notification may say them
func reminderNote(code, detail, words string) (title, body string) {
	if strings.TrimSpace(words) == "" || detail != detailFull {
		words = lang.T(code, "About a message you asked to be reminded of")
	}
	if detail == detailHidden {
		words = lang.T(code, "Open piazza to read it")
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
