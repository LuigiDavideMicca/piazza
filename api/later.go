package api

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What is said later, and what somebody asked to be told again. Both are
// rows with a time on them, and one clock that looks every few seconds for
// the ones whose time has come.

const (
	maxScheduled = 50
	maxReminders = 100
	laterHorizon = 366 * 24 * time.Hour
	laterTick    = 15 * time.Second
)

type Scheduled struct {
	ID          int64     `json:"id"`
	ChannelID   int64     `json:"channelId"`
	ChannelName string    `json:"channelName"`
	ChannelKind string    `json:"channelKind"`
	Body        string    `json:"body"`
	SendAt      time.Time `json:"sendAt"`
	// why it was not sent, when it could not be
	Failed string `json:"failed"`
}

type ScheduledList struct {
	Items []Scheduled `json:"items"`
}

type NewScheduled struct {
	Body   string    `json:"body"`
	SendAt time.Time `json:"sendAt"`
}

// a time somebody may ask for: ahead of now, and within a year
func laterTime(at time.Time) bool {
	now := time.Now()
	return at.After(now.Add(5*time.Second)) && at.Before(now.Add(laterHorizon))
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/scheduled
func scheduleMessage(w http.ResponseWriter, r *http.Request) {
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
	if !throttleUser(w, me.UserID, "schedule", 60, time.Hour, "that is a lot to plan in one hour") {
		return
	}
	in, err := borgo.Bind[NewScheduled](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	body := strings.TrimSpace(in.Body)
	if body == "" || utf8.RuneCountInString(body) > maxBody {
		failField(w, http.StatusBadRequest, "body", "a message is 1 to 8000 characters")
		return
	}
	if !laterTime(in.SendAt) {
		failField(w, http.StatusBadRequest, "sendAt", "a time ahead of now, and within a year")
		return
	}
	out := Scheduled{ChannelID: c.ID, ChannelName: c.Name, ChannelKind: c.Kind, Body: body, SendAt: in.SendAt.UTC()}
	// the count and the row in one statement: fifty waiting is the most
	err = db.DB.QueryRowContext(r.Context(),
		`insert into scheduled (channel_id, user_id, body, send_at)
		 select $1, $2, $3, $4
		  where (select count(*) from scheduled where user_id = $2 and sent_at is null and failed = '') < $5
		 returning id`, c.ID, me.UserID, body, out.SendAt, maxScheduled).Scan(&out.ID)
	if err == sql.ErrNoRows {
		fail(w, http.StatusConflict, "fifty messages are waiting for their time already: let one go first")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not keep the message for later")
		return
	}
	borgo.JSON(w, http.StatusCreated, out)
}

//borgo:route GET /api/w/{workspace}/scheduled
func listScheduled(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select s.id, s.channel_id, c.name, c.kind, s.body, s.send_at, s.failed
		   from scheduled s join channels c on c.id = s.channel_id
		  where s.user_id = $1 and c.workspace_id = $2 and s.sent_at is null
		  order by s.send_at`, me.UserID, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read what is waiting to be sent")
		return
	}
	defer rows.Close()
	out := ScheduledList{Items: []Scheduled{}}
	for rows.Next() {
		var s Scheduled
		if err := rows.Scan(&s.ID, &s.ChannelID, &s.ChannelName, &s.ChannelKind, &s.Body, &s.SendAt, &s.Failed); err != nil {
			fail(w, http.StatusInternalServerError, "could not read what is waiting to be sent")
			return
		}
		out.Items = append(out.Items, s)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route DELETE /api/w/{workspace}/scheduled/{id}
func cancelScheduled(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	res, err := db.DB.ExecContext(r.Context(),
		`delete from scheduled s using channels c
		  where s.id = $1 and s.user_id = $2 and s.sent_at is null and c.id = s.channel_id and c.workspace_id = $3`,
		id, me.UserID, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not let it go")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "nothing of yours waits under that number")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// sendDue says what has come due. Each row is claimed in its own
// transaction with the row locked, so two instances looking at the same
// moment say it once; and whether its author may still write in that room
// is asked now, not when it was written.
func sendDue(ctx context.Context) {
	for range 200 {
		tx, err := db.DB.BeginTx(ctx, nil)
		if err != nil {
			return
		}
		var id, channelID, userID int64
		var body string
		err = tx.QueryRowContext(ctx,
			`select id, channel_id, user_id, body from scheduled
			  where sent_at is null and failed = '' and send_at <= now()
			  order by send_at limit 1 for update skip locked`).Scan(&id, &channelID, &userID, &body)
		if err != nil {
			tx.Rollback()
			if err != sql.ErrNoRows {
				log.Printf("scheduled: %v", err)
			}
			return
		}
		why := sayLater(ctx, channelID, userID, body)
		if why == "" {
			_, err = tx.ExecContext(ctx, `update scheduled set sent_at = now() where id = $1`, id)
		} else {
			_, err = tx.ExecContext(ctx, `update scheduled set failed = $2 where id = $1`, id, why)
		}
		if err != nil || tx.Commit() != nil {
			tx.Rollback()
			log.Printf("scheduled %d: said, and not marked: %v", id, err)
			return
		}
	}
}

// sayLater posts in somebody's name with nobody at the keyboard: everything
// a request would have been asked is asked of the database. "" when said.
func sayLater(ctx context.Context, channelID, userID int64, body string) string {
	var me Me
	var m Membership
	var slug string
	var suspended bool
	err := db.DB.QueryRowContext(ctx,
		`select u.id, u.username, u.display_name, u.suspended_at is not null, mem.workspace_id, mem.role, w.slug
		   from channels c
		   join workspaces w on w.id = c.workspace_id
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2
		   join users u on u.id = mem.user_id
		  where c.id = $1 and `+present("mem"), channelID, userID).Scan(&me.UserID, &me.Username, &me.DisplayName, &suspended, &m.WorkspaceID, &m.Role, &slug)
	if err != nil {
		return "you are no longer in that workspace"
	}
	if suspended {
		return "your account is suspended"
	}
	m.UserID = userID
	c, err := readableChannel(ctx, channelID, m)
	if err != nil {
		return "you can no longer read that room"
	}
	if c.Archived {
		return "that room is archived"
	}
	if why := mayNotWrite(ctx, c, m); why != "" {
		return why
	}
	if _, no := say(ctx, c, slug, me, m.Role, saying{Body: body}); no != nil {
		return no.message
	}
	return ""
}

// ---------------------------------------------------------------------------

type Reminder struct {
	ID        int64     `json:"id"`
	Note      string    `json:"note"`
	RemindAt  time.Time `json:"remindAt"`
	Rang      bool      `json:"rang"`
	MessageID int64     `json:"messageId"`
	ChannelID int64     `json:"channelId"`
	// what the message says, when it can still be read by this person
	Excerpt string `json:"excerpt"`
}

type ReminderList struct {
	Items []Reminder `json:"items"`
}

type NewReminder struct {
	Note      string    `json:"note"`
	RemindAt  time.Time `json:"remindAt"`
	MessageID int64     `json:"messageId"`
	ChannelID int64     `json:"channelId"`
}

// what a bell tells a person's open tabs
type Rang struct {
	Workspace string `json:"workspace"`
	ID        int64  `json:"id"`
	Note      string `json:"note"`
}

//borgo:route POST /api/w/{workspace}/reminders
func addReminder(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "remind", 60, time.Hour, "that is a lot to be reminded of") {
		return
	}
	in, err := borgo.Bind[NewReminder](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > 500 {
		failField(w, http.StatusBadRequest, "note", "a note is up to 500 characters")
		return
	}
	if !laterTime(in.RemindAt) {
		failField(w, http.StatusBadRequest, "remindAt", "a time ahead of now, and within a year")
		return
	}
	var messageID *int64
	if in.MessageID != 0 {
		// about a message this person can read, or about nothing
		c, err := readableChannel(r.Context(), in.ChannelID, m)
		if err == nil {
			_, err = loadMessage(r.Context(), c.ID, in.MessageID)
		}
		if err != nil {
			failField(w, http.StatusNotFound, "messageId", "no such message")
			return
		}
		messageID = &in.MessageID
	} else if note == "" {
		failField(w, http.StatusBadRequest, "note", "a reminder is about a message, or says what it is about")
		return
	}
	out := Reminder{Note: note, RemindAt: in.RemindAt.UTC(), MessageID: in.MessageID, ChannelID: in.ChannelID}
	err = db.DB.QueryRowContext(r.Context(),
		`insert into reminders (user_id, workspace_id, message_id, note, remind_at)
		 select $1, $2, $3, $4, $5
		  where (select count(*) from reminders where user_id = $1 and workspace_id = $2) < $6
		 returning id`, me.UserID, m.WorkspaceID, messageID, note, out.RemindAt, maxReminders).Scan(&out.ID)
	if err == sql.ErrNoRows {
		fail(w, http.StatusConflict, "a hundred reminders are kept already: put some away first")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not keep the reminder")
		return
	}
	borgo.JSON(w, http.StatusCreated, out)
}

//borgo:route GET /api/w/{workspace}/reminders
func listReminders(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	// the message's words only while this person can still read its room
	rows, err := db.DB.QueryContext(r.Context(),
		`select rm.id, rm.note, rm.remind_at, rm.rang_at is not null, coalesce(msg.id, 0), coalesce(msg.channel_id, 0),
		        coalesce(left(msg.body, 200), '')
		   from reminders rm
		   left join lateral (
		        select m.id, m.channel_id, m.body from messages m`+readableJoin+`
		         where m.id = rm.message_id and`+readableWhere+`
		   ) msg on true
		  where rm.user_id = $2 and rm.workspace_id = $1
		  order by rm.rang_at is null, rm.remind_at`, m.WorkspaceID, me.UserID)
	if err != nil {
		log.Printf("reminders: %v", err)
		fail(w, http.StatusInternalServerError, "could not read the reminders")
		return
	}
	defer rows.Close()
	out := ReminderList{Items: []Reminder{}}
	for rows.Next() {
		var rm Reminder
		if err := rows.Scan(&rm.ID, &rm.Note, &rm.RemindAt, &rm.Rang, &rm.MessageID, &rm.ChannelID, &rm.Excerpt); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the reminders")
			return
		}
		out.Items = append(out.Items, rm)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route DELETE /api/w/{workspace}/reminders/{id}
func removeReminder(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	res, err := db.DB.ExecContext(r.Context(),
		`delete from reminders where id = $1 and user_id = $2 and workspace_id = $3`, id, me.UserID, m.WorkspaceID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not put it away")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusNotFound, "no reminder of yours under that number")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// / ringDue marks what has come due and tells its person's open tabs; from
// then it waits in their list until they put it away. A person with no tab
// open in that workspace is told on their closed browsers, unless they
// asked for quiet now - the reminder then waits in the list, as a call
// they missed would. The push is written with the mark: a restart between
// the two loses neither.
func ringDue(ctx context.Context) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		log.Printf("reminders due: %v", err)
		return
	}
	defer tx.Rollback()
	rows, err := tx.QueryContext(ctx,
		`update reminders rm set rang_at = now()
		   from workspaces w
		  where w.id = rm.workspace_id and rm.rang_at is null and rm.remind_at <= now()
		 returning rm.id, rm.user_id, rm.note, w.slug, w.id`)
	if err != nil {
		log.Printf("reminders due: %v", err)
		return
	}
	type due struct {
		Rang
		userID, workspaceID int64
	}
	var rang []due
	for rows.Next() {
		var d due
		if err := rows.Scan(&d.ID, &d.userID, &d.Note, &d.Workspace, &d.workspaceID); err != nil {
			rows.Close()
			log.Printf("reminders due: %v", err)
			return
		}
		rang = append(rang, d)
	}
	rows.Close()
	if len(rang) == 0 {
		return
	}
	ids := make([]int64, len(rang))
	for i, d := range rang {
		ids[i] = d.userID
	}
	quiet := quietAmong(ctx, ids)
	here := map[int64]map[int64]bool{}
	for _, d := range rang {
		if quiet[d.userID] {
			continue
		}
		if here[d.workspaceID] == nil {
			here[d.workspaceID] = map[int64]bool{}
			for _, id := range presence.online(d.workspaceID) {
				here[d.workspaceID][id] = true
			}
		}
		if here[d.workspaceID][d.userID] {
			continue
		}
		words := d.Note
		if strings.TrimSpace(words) == "" {
			words = "About a message you asked to be reminded of"
		}
		pushNoteTo(ctx, tx, 0, []int64{d.userID}, "reminder:"+itoa(d.ID), pushNote{
			Title: "Reminder", Body: excerpt(words), URL: "/w/" + d.Workspace + "/later", Tag: "piazza-reminder-" + itoa(d.ID),
		}, 12*time.Hour)
	}
	if err := tx.Commit(); err != nil {
		log.Printf("reminders due: %v", err)
		return
	}
	wakeWork()
	for _, d := range rang {
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", d.userID), "reminder", d.Rang); err != nil {
			log.Printf("push reminder: %v", err)
		}
	}
}

// StartClock is called once the database is open
func StartClock() {
	go func() {
		for {
			time.Sleep(laterTick)
			sendDue(context.Background())
			sweepGuests(context.Background())
			ringDue(context.Background())
			sendDigests(context.Background())
		}
	}()
}
