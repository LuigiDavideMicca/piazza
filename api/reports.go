package api

import (
	"context"
	"database/sql"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
	"piazza/lang"
)

// A message reported. Anybody who may read a message says what is wrong
// with it - a kind and, in their own words, why - and the admins and owners
// of the workspace find it in a list: what was reported, as it was then, by
// whom, and why. They resolve it, taking the message away or not, or they
// dismiss it, and the reporter is told which.
//
// A report opens nothing. An admin reads the reported message, because
// somebody who could read it handed it over; what was said around it is
// shown only where the admin may read the room already, and a private room
// or a conversation they are not in is named as that and nothing more.
//
// For what is against the law there is, beside the admins, whoever runs the
// server: REPORT_CONTACT, shown where a message is reported and on the
// terms page. A hosted instance owes the people it hosts a place to send
// such a notice; this is that place.

const (
	maxReportReason = 1000
	maxReportNote   = 500
	reportsPage     = 30
	// days a handled report is kept: long enough to answer whoever asks
	// what became of it, not for good
	reportDays = 180
)

var reportCategories = map[string]bool{"spam": true, "abuse": true, "illegal": true, "other": true}

type NewReport struct {
	// "spam", "abuse", "illegal" or "other"
	Category string `json:"category"`
	Reason   string `json:"reason"`
}

type Report struct {
	ID       int64     `json:"id"`
	At       time.Time `json:"at"`
	Reporter string    `json:"reporter"`
	Category string    `json:"category"`
	Reason   string    `json:"reason"`
	// the message as it was when it was reported
	Author string    `json:"author"`
	Body   string    `json:"body"`
	Files  string    `json:"files"`
	SaidAt time.Time `json:"saidAt"`
	// where: the room's name where this reader may read it, and otherwise
	// only what kind of place it is - "private" or "dm"
	Room      string `json:"room"`
	RoomKind  string `json:"roomKind"`
	ChannelID int64  `json:"channelId"`
	MessageID int64  `json:"messageId"`
	// the reader may open the room, and the message is still in it
	Readable bool `json:"readable"`
	// what was said just before and after, where the reader may read the room
	Context []ReportLine `json:"context"`
	// the message is gone since: deleted, or taken away through a report
	Gone bool `json:"gone"`
	// "open", "resolved" or "dismissed", and for the last two by whom
	Status    string     `json:"status"`
	Removed   bool       `json:"removed"`
	HandledBy string     `json:"handledBy"`
	HandledAt *time.Time `json:"handledAt"`
	Note      string     `json:"note"`
}

type ReportLine struct {
	ID     int64     `json:"id"`
	Author string    `json:"author"`
	Body   string    `json:"body"`
	At     time.Time `json:"at"`
	// the reported message itself, as it reads now
	Reported bool `json:"reported"`
}

type ReportList struct {
	Reports []Report `json:"reports"`
	HasMore bool     `json:"hasMore"`
	// how many wait
	Open int `json:"open"`
}

// what a reporter sees of their own: no more than they wrote, and the answer
type OwnReport struct {
	ID        int64      `json:"id"`
	At        time.Time  `json:"at"`
	Category  string     `json:"category"`
	Reason    string     `json:"reason"`
	Status    string     `json:"status"`
	Removed   bool       `json:"removed"`
	HandledAt *time.Time `json:"handledAt"`
	Note      string     `json:"note"`
}

type OwnReports struct {
	Reports []OwnReport `json:"reports"`
}

type ReportDecision struct {
	// "resolved" or "dismissed"
	Status string `json:"status"`
	// with "resolved": take the message away
	Remove bool `json:"remove"`
	// a few words for the reporter, if any
	Note string `json:"note"`
}

// where anybody writes about something against the law: what the operator
// set, or the operator's own address
func reportContact() string {
	if c := live().reportContact; c != "" {
		return c
	}
	return instance.operatorEmail
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/messages/{message}/report
func reportMessage(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !live().reports {
		fail(w, http.StatusNotFound, "reporting a message is switched off on this server")
		return
	}
	// one that reports for a living is a way to bury the list
	if !throttleUser(w, me.UserID, "report", 10, time.Hour, "that is a lot of reports") ||
		!throttleUser(w, me.UserID, "report-day", 30, 24*time.Hour, "that is a lot of reports") {
		return
	}
	msg, ok := messageParam(w, r, c)
	if !ok {
		return
	}
	if msg.UserID == me.UserID {
		fail(w, http.StatusBadRequest, "that message is yours: you can edit or delete it")
		return
	}
	in, err := borgo.Bind[NewReport](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !reportCategories[in.Category] {
		failField(w, http.StatusBadRequest, "category", "say what kind of thing is wrong: spam, abuse, against the law, or something else")
		return
	}
	reason := strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(reason) > maxReportReason {
		failField(w, http.StatusBadRequest, "reason", lang.Say("the reason is at most {n} characters", "n", maxReportReason))
		return
	}
	// "something else" with nothing said is a report of nothing
	if in.Category == "other" && reason == "" {
		failField(w, http.StatusBadRequest, "reason", "say in a few words what is wrong with it")
		return
	}
	names := make([]string, len(msg.Attachments))
	for i, a := range msg.Attachments {
		names[i] = a.Filename
	}
	// a workspace is not buried either: past this many waiting, the admins
	// have the ones there are to look at first
	var waiting int
	if err := db.DB.QueryRowContext(r.Context(),
		`select count(*) from message_reports where workspace_id = $1 and status = 'open'`, m.WorkspaceID).Scan(&waiting); err != nil {
		fail(w, http.StatusInternalServerError, "could not send the report")
		return
	}
	if waiting >= 500 {
		fail(w, http.StatusTooManyRequests, "the admins have many reports waiting: try again once they have looked at some")
		return
	}
	_, err = db.DB.ExecContext(r.Context(),
		`insert into message_reports (workspace_id, channel_id, message_id, reporter_id, reporter_name, author_id, author_name, category, reason, body, files, said_at)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
		m.WorkspaceID, c.ID, msg.ID, me.UserID, "@"+me.Username, nullID(msg.UserID), "@"+msg.Username, in.Category, reason,
		msg.Body, cutTo(strings.Join(names, ", "), 1000), msg.CreatedAt)
	if isUnique(err, "message_reports_once") {
		fail(w, http.StatusConflict, "you reported this message already: the admins have it")
		return
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not send the report")
		return
	}
	// the log says that somebody reported and where, never whom or what:
	// the list of reports is where that is read
	// - and a private room is not named: an owner who is not in it reads this log
	where := "a private room"
	switch c.Kind {
	case "public":
		where = "#" + c.Name
	case "dm":
		where = "a conversation"
	}
	audit(r, Event{Kind: "report.made", Workspace: m.WorkspaceID, Target: where + " (" + in.Category + ")"})
	tellAdmins(r.Context(), m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusCreated, Done{OK: true})
}

// the frames of the admins count the reports that wait
func tellAdmins(ctx context.Context, workspaceID int64, slug string) {
	rows, err := db.DB.QueryContext(ctx,
		`select m.user_id from memberships m where m.workspace_id = $1 and m.role in ('admin', 'owner') and `+present("m"), workspaceID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			userChanged(id, slug)
		}
	}
}

// notAbout keeps a report from the admin whose message it is about: they
// are not shown who reported them and why, and they do not decide it. The
// other admins and the owners do. ($N is the reader)
const notAbout = ` is distinct from `

// reportReach is which reports somebody handles: every report of the
// workspace - its admins and owners, and a role that may handle reports -
// or the reports of the rooms they moderate, or none.
type reportReach struct {
	all   bool
	rooms []int64
}

func (r reportReach) none() bool { return !r.all && len(r.rooms) == 0 }

// reachOf asks may, through q: inside a transaction under the lock of
// roles, with the role read there
func reachOf(ctx context.Context, q querier, m Membership) (reportReach, error) {
	f, err := factsOf(ctx, q, m, nil)
	if err != nil {
		return reportReach{}, err
	}
	if access.Decide(f, access.HandleReports) {
		return reportReach{all: true}, nil
	}
	if m.Role == RoleGuest {
		return reportReach{}, nil
	}
	// the rooms they read and keep: named their moderator, or every one
	// they read by a role that moderates rooms
	var ids string
	err = q.QueryRowContext(ctx,
		`select coalesce(string_agg(c.id::text, ','), '') from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = $2
		  where c.workspace_id = $1 and c.kind <> 'dm' and `+access.ReadableSQL+`
		    and ($3 or exists (select 1 from channel_moderators x where x.channel_id = c.id and x.user_id = $2))`,
		m.WorkspaceID, m.UserID, access.Decide(f, access.ModerateRooms)).Scan(&ids)
	return reportReach{rooms: idsOf(ids)}, err
}

// reached is the clause that keeps the reports of reach ($all, $rooms)
func reached(all, rooms string) string {
	return ` and (` + all + ` or p.channel_id = any(` + rooms + `))`
}

func (r reportReach) roomList() []int64 {
	if r.rooms == nil {
		return []int64{}
	}
	return r.rooms
}

// reportsWaiting is how many reports wait in a workspace, for the frame of
// whoever handles them; 0 for anybody else
func reportsWaiting(ctx context.Context, m Membership) int {
	reach, err := reachOf(ctx, db.DB, m)
	if err != nil || reach.none() {
		return 0
	}
	var n int
	db.DB.QueryRowContext(ctx, `select count(*) from message_reports p where p.workspace_id = $1 and p.status = 'open' and p.author_id`+notAbout+`$2`+reached("$3", "$4"),
		m.WorkspaceID, m.UserID, reach.all, reach.roomList()).Scan(&n)
	return n
}

// The reports of a workspace, for its admins and owners: ?status=open (the
// ones that wait, oldest first) or handled (newest first), ?before= an id.
//
//borgo:route GET /api/w/{workspace}/reports
func listReports(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	reach, err := reachOf(r.Context(), db.DB, m)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the reports")
		return
	}
	if reach.none() {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	handled := r.URL.Query().Get("status") == "handled"
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be an id")
		return
	}
	order, cursor := `p.id`, `p.id > $3`
	if handled {
		order, cursor = `p.id desc`, `p.id < $3`
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select p.id, p.created_at, p.reporter_name, p.category, p.reason, p.author_name, p.body, p.files, p.said_at,
		        coalesce(p.channel_id, 0), coalesce(p.message_id, 0), coalesce(c.name, ''), coalesce(c.kind, ''),
		        coalesce(msg.deleted_at is not null, true), p.status, p.removed, p.handled_by_name, p.handled_at, p.note
		   from message_reports p
		   left join channels c on c.id = p.channel_id
		   left join messages msg on msg.id = p.message_id
		  where p.workspace_id = $1 and (p.status = 'open') <> $2 and ($3 = 0 or `+cursor+`) and p.author_id`+notAbout+`$5`+reached("$6", "$7")+`
		  order by `+order+` limit $4`, m.WorkspaceID, handled, before, reportsPage+1, m.UserID, reach.all, reach.roomList())
	if err != nil {
		borgo.Log(r).Error("reports", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the reports")
		return
	}
	out := ReportList{Reports: []Report{}, Open: reportsWaiting(r.Context(), m)}
	for rows.Next() {
		var p Report
		if err := rows.Scan(&p.ID, &p.At, &p.Reporter, &p.Category, &p.Reason, &p.Author, &p.Body, &p.Files, &p.SaidAt,
			&p.ChannelID, &p.MessageID, &p.Room, &p.RoomKind, &p.Gone, &p.Status, &p.Removed, &p.HandledBy, &p.HandledAt, &p.Note); err != nil {
			rows.Close()
			fail(w, http.StatusInternalServerError, "could not read the reports")
			return
		}
		out.Reports = append(out.Reports, p)
	}
	rows.Close()
	if len(out.Reports) > reportsPage {
		out.Reports, out.HasMore = out.Reports[:reportsPage], true
	}
	for i := range out.Reports {
		shownTo(r.Context(), m, &out.Reports[i])
	}
	borgo.JSON(w, http.StatusOK, out)
}

// shownTo cuts a report to what this admin may see of where it happened,
// and adds what was said around it where they may read the room
func shownTo(ctx context.Context, m Membership, p *Report) {
	p.Context = []ReportLine{}
	var c Channel
	err := sql.ErrNoRows
	if p.ChannelID != 0 {
		c, err = readableChannel(ctx, p.ChannelID, m)
	}
	if err != nil {
		// a room they are not in: the reported message, and what kind of
		// place it was said in. Not its name, not who is in it, no way in
		p.Room, p.ChannelID, p.MessageID, p.Readable = "", 0, 0, false
		if p.RoomKind != "dm" {
			p.RoomKind = "private"
		}
		return
	}
	if c.Kind == "dm" {
		p.Room = ""
	}
	p.Readable = !p.Gone && p.MessageID != 0
	if p.MessageID == 0 {
		return
	}
	// two before and two after, in the room's own flow or in the thread the
	// message is in; what was deleted is not said again
	rows, err := db.DB.QueryContext(ctx,
		`with it as (select id, thread_root from messages where id = $1 and channel_id = $2),
		 near as (
		   (select m.id from messages m, it where m.channel_id = $2 and m.id < it.id and m.deleted_at is null
		       and m.thread_root is not distinct from it.thread_root order by m.id desc limit 2)
		   union all
		   (select m.id from messages m, it where m.channel_id = $2 and m.id >= it.id and m.deleted_at is null
		       and m.thread_root is not distinct from it.thread_root order by m.id limit 3))
		 select m.id, coalesce('@' || u.username, ''), m.body, m.created_at
		   from messages m left join users u on u.id = m.user_id where m.id in (select id from near) order by m.id`, p.MessageID, c.ID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var l ReportLine
		if rows.Scan(&l.ID, &l.Author, &l.Body, &l.At) == nil {
			l.Reported = l.ID == p.MessageID
			l.Body = excerpt(l.Body)
			p.Context = append(p.Context, l)
		}
	}
}

// What I reported, and what became of each.
//
//borgo:route GET /api/w/{workspace}/reports/mine
func ownReports(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select id, created_at, category, reason, status, removed, handled_at, note from message_reports
		  where workspace_id = $1 and reporter_id = $2 order by id desc limit 50`, m.WorkspaceID, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the reports")
		return
	}
	defer rows.Close()
	out := OwnReports{Reports: []OwnReport{}}
	for rows.Next() {
		var p OwnReport
		if err := rows.Scan(&p.ID, &p.At, &p.Category, &p.Reason, &p.Status, &p.Removed, &p.HandledAt, &p.Note); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the reports")
			return
		}
		out.Reports = append(out.Reports, p)
	}
	borgo.JSON(w, http.StatusOK, out)
}

// Resolved or dismissed, by an admin or an owner, once. Resolving may take
// the message away - also from a room the admin is not in: somebody who
// was in it handed the message over, and taking it away shows the admin
// nothing more of the room.
//
//borgo:route POST /api/w/{workspace}/reports/{id}
func decideReport(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "report-decided", 120, time.Hour, "slow down a little") {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	in, err := borgo.Bind[ReportDecision](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if in.Status != "resolved" && in.Status != "dismissed" {
		failField(w, http.StatusBadRequest, "status", "a report is resolved or dismissed")
		return
	}
	note := strings.TrimSpace(in.Note)
	if utf8.RuneCountInString(note) > maxReportNote {
		failField(w, http.StatusBadRequest, "note", lang.Say("the note is at most {n} characters", "n", maxReportNote))
		return
	}
	remove := in.Remove && in.Status == "resolved"
	const broke = "could not save that"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// decided by a role that still stands, as somebody else's message is deleted
	role, err := Role(""), lockRoles(r.Context(), tx, m.WorkspaceID)
	if err == nil {
		role, err = roleUnderLock(r.Context(), tx, m.WorkspaceID, me.UserID)
	}
	var reach reportReach
	if err == nil {
		m.Role = role
		reach, err = reachOf(r.Context(), tx, m)
	}
	if err != nil || reach.none() {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	var channelID, messageID, reporter, author sql.NullInt64
	err = tx.QueryRowContext(r.Context(),
		`update message_reports p set status = $3, removed = $4, handled_by = $5, handled_by_name = $6, handled_at = now(), note = $7
		  where p.id = $1 and p.workspace_id = $2 and p.status = 'open' and p.author_id`+notAbout+`$5`+reached("$8", "$9")+`
		returning p.channel_id, p.message_id, p.reporter_id, p.author_id`,
		id, m.WorkspaceID, in.Status, remove, me.UserID, "@"+me.Username, note, reach.all, reach.roomList()).Scan(&channelID, &messageID, &reporter, &author)
	if err != nil {
		fail(w, http.StatusNotFound, "no such report, or somebody decided it already")
		return
	}
	label := "a message"
	var c Channel
	var msg Message
	found := false
	if channelID.Valid && messageID.Valid {
		if err := scanChannel(tx.QueryRowContext(r.Context(),
			`select `+channelColumns+` from channels c where c.id = $1 and c.workspace_id = $2`, channelID.Int64, m.WorkspaceID), &c); err == nil {
			// named in the log only as far as this admin may know of it
			if _, err := readableChannel(r.Context(), c.ID, m); err == nil {
				label = "a message in " + roomLabel(c)
			} else if remove && !role.atLeast(RoleAdmin) {
				// a role of the workspace's own takes nothing out of a room its
				// holder does not read: the report is left as it was
				fail(w, http.StatusForbidden, "a message is taken away only from a room you read: dismiss the report, or leave it to an admin")
				return
			} else if c.Kind == "dm" {
				label = "a message in a conversation"
			} else {
				label = "a message in a private room"
			}
			if msg, err = loadMessage(r.Context(), c.ID, messageID.Int64); err == nil {
				found = !msg.Deleted
			}
		}
	}
	if remove && found {
		// unsay commits: the report and the message go together or not at all
		if err := unsay(r.Context(), tx, c, msg, "@"+me.Username); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		noted(r, m.WorkspaceID, "message-deleted", "reported, of "+nameOf(r.Context(), msg.UserID))
		audit(r, Event{Kind: "message.deleted", Workspace: m.WorkspaceID, Subject: msg.UserID, Target: label + ", reported"})
	} else if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	audit(r, Event{Kind: "report." + in.Status, Workspace: m.WorkspaceID, Target: label})
	if reporter.Valid {
		tellReporter(r.Context(), m.WorkspaceID, r.PathValue("workspace"), reporter.Int64, id, in.Status, remove && found)
	}
	tellAdmins(r.Context(), m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// what the reporter is told, in a note to a closed browser and a letter:
// that it was looked at and what was done, never by whom
func reportAnswer(code, detail, workspace, status string, removed bool) (title, body string) {
	// told to say only that something waits: not where, and not that it is about a report
	if detail == detailHidden {
		return "piazza", lang.T(code, "Something new is waiting for you")
	}
	title = lang.T(code, "Your report in {workspace} was looked at", "workspace", workspace)
	switch {
	case removed:
		body = lang.T(code, "The message you reported was removed.")
	case status == "resolved":
		body = lang.T(code, "An admin looked at the message you reported and dealt with it.")
	default:
		body = lang.T(code, "An admin looked at the message you reported and left it as it is.")
	}
	return title, body
}

func reportLetter(code, detail, name, workspace, status string, removed bool, url string) letter {
	if detail == detailHidden {
		// the way in is the list of workspaces, which names none of them
		return letter{Subject: lang.T(code, "Something new is waiting for you on piazza"), Body: paragraphs(
			lang.T(code, "Ciao {name},", "name", name),
			lang.T(code, "Open piazza to read it"),
			link("/app"),
		)}
	}
	title, body := reportAnswer(code, detail, workspace, status, removed)
	return letter{Subject: title, Body: paragraphs(
		lang.T(code, "Ciao {name},", "name", name),
		body,
		lang.T(code, "What you reported and what was answered: {link}", "link", url),
	)}
}

// tellReporter writes to whoever reported: their frame, their closed
// browsers and, where the server sends mail, a letter
func tellReporter(ctx context.Context, workspaceID int64, slug string, reporter, reportID int64, status string, removed bool) {
	ctx = context.WithoutCancel(ctx)
	userChanged(reporter, slug)
	var name, email, code, workspace string
	var verified bool
	if err := db.DB.QueryRowContext(ctx,
		`select u.display_name, u.email, u.email_verified_at is not null, `+tongueOf("u")+`, w.name
		   from users u, workspaces w where u.id = $1 and w.id = $2 and u.suspended_at is null`, reporter, workspaceID).Scan(&name, &email, &verified, &code, &workspace); err != nil {
		return
	}
	path := "/w/" + slug + "/reports"
	event := "report:" + itoa(reportID)
	// what a notification may say is the workspace's and the person's to
	// limit (api/telling.go): told to say only that something waits, the
	// note and the letter do not say what was decided
	pushNoteTo(ctx, db.DB, workspaceID, 0, []int64{reporter}, event, func(code, detail string) pushNote {
		title, body := reportAnswer(code, detail, workspace, status, removed)
		return pushNote{Title: title, Body: body, URL: path, Tag: "piazza-report-" + itoa(reportID)}
	}, 12*time.Hour)
	if verified {
		l := reportLetter(code, detailFor(ctx, workspaceID, reporter), name, workspace, status, removed, instance.publicURL+path)
		if err := sendMail(ctx, db.DB, event, email, l.Subject, l.Body); err != nil {
			borgo.LogContext(ctx).Error("report: the letter was not written", "err", err)
		}
	}
	wakeWork()
}

// sweepReports takes away the reports handled long ago, with the words they kept
func sweepReports(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx,
		`delete from message_reports where status <> 'open' and handled_at < now() - make_interval(days => $1)`, reportDays); err != nil {
		borgo.LogContext(ctx).Error("reports: sweep", "err", err)
	}
}
