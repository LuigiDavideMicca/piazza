package api

import (
	"context"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// A question with choices, asked in a room: a message like any other, with
// its choices under it and who chose what. Open votes, as a show of hands
// in a room is.

type PollOption struct {
	ID      int64   `json:"id"`
	Label   string  `json:"label"`
	UserIDs []int64 `json:"userIds"`
}

type Poll struct {
	Multiple bool         `json:"multiple"`
	Closed   bool         `json:"closed"`
	Options  []PollOption `json:"options"`
}

type NewPoll struct {
	Question string   `json:"question"`
	Options  []string `json:"options"`
	Multiple bool     `json:"multiple"`
}

type Vote struct {
	OptionID int64 `json:"optionId"`
	On       bool  `json:"on"`
}

const (
	maxPollOptions = 10
	maxPollLabel   = 120
)

// pollsFor hangs each poll on its message: two queries for a page
func pollsFor(ctx context.Context, at map[int64]*Message, ids []int64) error {
	rows, err := db.DB.QueryContext(ctx,
		`select p.message_id, p.multiple, p.closed_at is not null, o.id, o.label
		   from polls p join poll_options o on o.message_id = p.message_id
		  where p.message_id = any($1) order by p.message_id, o.position`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	option := map[int64]*PollOption{}
	var optionIDs []int64
	for rows.Next() {
		var mid int64
		var o PollOption
		var multiple, closed bool
		if err := rows.Scan(&mid, &multiple, &closed, &o.ID, &o.Label); err != nil {
			return err
		}
		m := at[mid]
		if m.Poll == nil {
			m.Poll = &Poll{Multiple: multiple, Closed: closed, Options: []PollOption{}}
		}
		o.UserIDs = []int64{}
		m.Poll.Options = append(m.Poll.Options, o)
		optionIDs = append(optionIDs, o.ID)
	}
	if err := rows.Err(); err != nil || len(optionIDs) == 0 {
		return err
	}
	// the slices may have grown: point at the options where they ended up
	for _, m := range at {
		if m.Poll != nil {
			for i := range m.Poll.Options {
				option[m.Poll.Options[i].ID] = &m.Poll.Options[i]
			}
		}
	}
	votes, err := db.DB.QueryContext(ctx, `select option_id, user_id from poll_votes where option_id = any($1) order by user_id`, optionIDs)
	if err != nil {
		return err
	}
	defer votes.Close()
	for votes.Next() {
		var oid, uid int64
		if err := votes.Scan(&oid, &uid); err != nil {
			return err
		}
		option[oid].UserIDs = append(option[oid].UserIDs, uid)
	}
	return votes.Err()
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/polls
func createPoll(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Archived {
		fail(w, http.StatusForbidden, "this channel is archived")
		return
	}
	if why := mayNotWrite(r.Context(), c, m); why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	if !throttleUser(w, me.UserID, "poll", 20, time.Hour, "that is a lot of questions for one hour") {
		return
	}
	in, err := borgo.Bind[NewPoll](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	question := strings.TrimSpace(in.Question)
	if question == "" || utf8.RuneCountInString(question) > 500 {
		failField(w, http.StatusBadRequest, "question", "a question is 1 to 500 characters")
		return
	}
	var options []string
	seen := map[string]bool{}
	for _, raw := range in.Options {
		label := strings.TrimSpace(raw)
		if label == "" {
			continue
		}
		if utf8.RuneCountInString(label) > maxPollLabel {
			failField(w, http.StatusBadRequest, "options", "a choice is up to 120 characters")
			return
		}
		if seen[strings.ToLower(label)] {
			failField(w, http.StatusBadRequest, "options", "the same choice is there twice")
			return
		}
		seen[strings.ToLower(label)] = true
		options = append(options, label)
	}
	if len(options) < 2 || len(options) > maxPollOptions {
		failField(w, http.StatusBadRequest, "options", "a question has 2 to 10 choices")
		return
	}
	msg, no := say(r.Context(), c, r.PathValue("workspace"), me, m.Role, saying{Body: question, Poll: &pollDraft{options: options, multiple: in.Multiple}})
	if no != nil {
		refuse(w, no.status, ErrorBody{Error: no.message, Field: no.field})
		return
	}
	borgo.JSON(w, http.StatusCreated, msg)
}

type pollDraft struct {
	options  []string
	multiple bool
}

// told to everyone in the room, as an edit of the message is
func pollChanged(ctx context.Context, c Channel, messageID int64) (Message, bool) {
	msg, err := loadMessage(ctx, c.ID, messageID)
	if err != nil {
		return Message{}, false
	}
	pushEdited(c, msg)
	return msg, true
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/vote
func votePoll(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "vote", 120, time.Minute, "slow down a little") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	if msg.Poll == nil {
		fail(w, http.StatusNotFound, "that message asks nothing")
		return
	}
	if msg.Poll.Closed || c.Archived {
		fail(w, http.StatusForbidden, "this question is closed")
		return
	}
	if !takesPart(w, c) {
		return
	}
	in, err := borgo.Bind[Vote](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	mine := false
	for _, o := range msg.Poll.Options {
		if o.ID == in.OptionID {
			mine = true
		}
	}
	if !mine {
		failField(w, http.StatusBadRequest, "optionId", "that is not one of its choices")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not count the choice")
		return
	}
	defer tx.Rollback()
	// one row locked, so two choices made at once by one person are counted
	// one after the other and a question with one answer keeps one
	if _, err := tx.ExecContext(r.Context(), `select 1 from polls where message_id = $1 for update`, msg.ID); err != nil {
		fail(w, http.StatusInternalServerError, "could not count the choice")
		return
	}
	if !in.On {
		_, err = tx.ExecContext(r.Context(), `delete from poll_votes where option_id = $1 and user_id = $2`, in.OptionID, me.UserID)
	} else {
		if !msg.Poll.Multiple {
			_, err = tx.ExecContext(r.Context(),
				`delete from poll_votes where user_id = $1 and option_id in (select id from poll_options where message_id = $2)`, me.UserID, msg.ID)
		}
		if err == nil {
			_, err = tx.ExecContext(r.Context(),
				`insert into poll_votes (option_id, user_id) values ($1, $2) on conflict do nothing`, in.OptionID, me.UserID)
		}
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not count the choice")
		return
	}
	updated, ok := pollChanged(r.Context(), c, msg.ID)
	if !ok {
		fail(w, http.StatusInternalServerError, "counted, but could not be read back")
		return
	}
	borgo.JSON(w, http.StatusOK, updated)
}

// whoever asked closes it, or whoever keeps the room
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/close
func closePoll(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	if msg.Poll == nil {
		fail(w, http.StatusNotFound, "that message asks nothing")
		return
	}
	if msg.UserID != me.UserID && !moderates(r.Context(), m, c) {
		fail(w, http.StatusForbidden, "whoever asked the question closes it")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update polls set closed_at = coalesce(closed_at, now()) where message_id = $1`, msg.ID); err != nil {
		fail(w, http.StatusInternalServerError, "could not close the question")
		return
	}
	// an admin closing somebody else's question is written down, like an
	// admin deleting somebody else's message
	if msg.UserID != me.UserID {
		audit(r, Event{Kind: "poll.closed", Workspace: m.WorkspaceID, Subject: msg.UserID, Target: roomLabel(c)})
	}
	updated, ok := pollChanged(r.Context(), c, msg.ID)
	if !ok {
		fail(w, http.StatusInternalServerError, "closed, but could not be read back")
		return
	}
	borgo.JSON(w, http.StatusOK, updated)
}
