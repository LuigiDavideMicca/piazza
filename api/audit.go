package api

import (
	"context"
	"database/sql"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	logrule "piazza/audit"
	"piazza/db"
)

// The security log: who signed in, from which network and with which browser,
// who failed to and why, and what was done to accounts, keys and workspaces.
// The workspace record (api/record.go) and the admin page's log (api/admin.go)
// stay what they are - what a workspace's admins and an instance's admins did,
// in words for them. This is a separate table because it is read by other
// people: each person reads their own sign-ins, a workspace's owners read
// what touched its keys and its people, the instance's admins read it all;
// because it names the network and the browser, which those two never did;
// and because it is kept for SECURITY_LOG_DAYS and outlives the workspace it
// names, where the record goes with its workspace.
//
// What may be written is piazza/audit's rule: no secret, nothing anybody
// said, no whole address. A handler hands over names and fixed words, and
// logrule.Clean takes out whatever has the shape of a secret all the same.

// Event is one line of the log, as a handler hands it over: only Kind is
// needed. Everything else has a sensible default, so that a line costs one
// line where something happens:
//
//	audit(r, Event{Kind: "member.removed", Workspace: m.WorkspaceID, Subject: id})
type Event struct {
	// what happened: a word and a detail, "signin.password", "token.used".
	// The pages say each in words (components/SecurityLog.tsx)
	Kind string
	// it was tried and did not happen: a wrong password, a wrong code
	Failed bool
	// why, in a few fixed words; never what was typed
	Reason string
	// who did it. 0, and it is whoever is signed in on the request
	Actor     int64
	ActorName string
	// nobody is signed in to have done it: a sign-in that failed, a reset
	// link opened
	Nobody bool
	// whose account it was about. 0, on an event of no workspace, is the
	// actor's own account
	Subject     int64
	SubjectName string
	// the workspace it belongs to; 0 for an account's or the instance's own
	Workspace int64
	// what it was done to, by name: "#general", "deploy bot", "/w/acme"
	Target string
}

// audit writes one line of the log, with the address cut to its network and
// the browser named by its family. A line that cannot be written is said in
// the server's own log and undoes nothing: what happened, happened.
func audit(r *http.Request, e Event) {
	// what a visitor of the demo does is no event of the real instance: the
	// demo goes every night, and its doors would bury the log's
	if me, ok := borgo.GetSession[Me](r); ok && me.Demo {
		return
	}
	writeEvent(context.WithoutCancel(r.Context()), r, e)
}

// auditFrom writes a line for what happened away from any request - a job,
// the sweeper: no network and no browser, and an actor only if named
func auditFrom(ctx context.Context, e Event) {
	if e.Actor == 0 && e.ActorName == "" {
		e.Nobody = true
	}
	writeEvent(ctx, nil, e)
}

func writeEvent(ctx context.Context, r *http.Request, e Event) {
	var network, agent string
	if r != nil {
		network, agent = logrule.Network(borgo.ClientIP(r)), logrule.Agent(r.UserAgent())
		if e.Actor == 0 && e.ActorName == "" && !e.Nobody {
			if me, ok := borgo.GetSession[Me](r); ok {
				e.Actor, e.ActorName = me.UserID, "@"+me.Username
			}
		}
	}
	if e.Nobody {
		e.Actor, e.ActorName = 0, ""
	}
	if e.Subject == 0 && e.Workspace == 0 && !e.Nobody {
		e.Subject, e.SubjectName = e.Actor, e.ActorName
	}
	if e.ActorName == "" && e.Actor != 0 {
		e.ActorName = nameOf(ctx, e.Actor)
	}
	if e.SubjectName == "" && e.Subject != 0 {
		e.SubjectName = nameOf(ctx, e.Subject)
	}
	outcome := "ok"
	if e.Failed {
		outcome = "failed"
	}
	if _, err := db.DB.ExecContext(ctx,
		`insert into security_events (kind, outcome, reason, actor_id, actor_name, subject_id, subject_name, workspace_id, target, network, agent)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
		logrule.Clean(e.Kind, 40), outcome, logrule.Clean(e.Reason, 100), nullID(e.Actor), logrule.Clean(e.ActorName, 100),
		nullID(e.Subject), logrule.Clean(e.SubjectName, 100), nullID(e.Workspace), logrule.Clean(e.Target, 300), network, agent); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("security log: %s was not written", e.Kind), "err", err)
	}
}

// the family of the browser a session was, for the line that says it was closed
func agentOfSession(ctx context.Context, id string) string {
	var ua string
	if err := db.DB.QueryRowContext(ctx, `select user_agent from sessions where id = $1`, id).Scan(&ua); err != nil {
		return ""
	}
	return logrule.Agent(ua)
}

func nullID(id int64) any {
	if id == 0 {
		return nil
	}
	return id
}

// ---------------------------------------------------------------------------
// reading it

type SecurityEvent struct {
	ID      int64     `json:"id"`
	At      time.Time `json:"at"`
	Kind    string    `json:"kind"`
	Outcome string    `json:"outcome"`
	Reason  string    `json:"reason"`
	Actor   string    `json:"actor"`
	Subject string    `json:"subject"`
	// the workspace's address, "" for none or one that was closed since
	Workspace string `json:"workspace"`
	Target    string `json:"target"`
	Network   string `json:"network"`
	Agent     string `json:"agent"`
	// on a person's own list: somebody else did it - an instance admin - and
	// where they did it from is theirs, not shown
	ByOther bool `json:"byOther"`
}

type SecurityEvents struct {
	Events []SecurityEvent `json:"events"`
	// older ones exist: ask again with before=<the last id>
	HasMore bool `json:"hasMore"`
}

const (
	eventsPage = 50
	// an export is the log of a period, not all of it at once: a bigger one is
	// asked for in parts, by date
	eventsExportMost = 100_000
	// a person's own list is what they would look at to see whether it was
	// them: the last weeks, not a year
	ownEventsPage = 30
)

var kindFilter = regexp.MustCompile(`^[a-z-]{1,20}(\.[a-z-]{1,30})?$`)

// whose lines a reader may read: a clause and its one argument
type eventScope struct {
	where string
	arg   any
}

// the filters a list and an export share: ?kind= a word ("signin") or a
// word and its detail ("signin.password"), ?from= and ?to= days
// (2026-01-31, both included, counted in UTC). false having answered 400
func eventFilters(w http.ResponseWriter, r *http.Request, scope eventScope) (string, []any, bool) {
	q := r.URL.Query()
	where := ` where ` + scope.where
	args := []any{scope.arg}
	if kind := strings.TrimSpace(q.Get("kind")); kind != "" {
		if !kindFilter.MatchString(kind) {
			failField(w, http.StatusBadRequest, "kind", "a kind of event, like signin or token.used")
			return "", nil, false
		}
		args = append(args, kind)
		where += ` and (e.kind = $` + strconv.Itoa(len(args)) + ` or e.kind like $` + strconv.Itoa(len(args)) + ` || '.%')`
	}
	for _, bound := range []string{"from", "to"} {
		raw := strings.TrimSpace(q.Get(bound))
		if raw == "" {
			continue
		}
		day, err := time.Parse(time.DateOnly, raw)
		if err != nil {
			failField(w, http.StatusBadRequest, bound, "a day, written 2026-01-31")
			return "", nil, false
		}
		if bound == "from" {
			args = append(args, day)
			where += ` and e.at >= $` + strconv.Itoa(len(args))
		} else {
			args = append(args, day.AddDate(0, 0, 1))
			where += ` and e.at < $` + strconv.Itoa(len(args))
		}
	}
	return where, args, true
}

const eventColumns = `e.id, e.at, e.kind, e.outcome, e.reason, e.actor_name, e.subject_name, coalesce(w.slug, ''), e.target, e.network, e.agent,
	coalesce(e.actor_id is distinct from e.subject_id and e.subject_id is not null and e.actor_id is not null, false)`

const eventsFrom = ` from security_events e left join workspaces w on w.id = e.workspace_id`

func scanEvents(rows *sql.Rows, own bool) ([]SecurityEvent, error) {
	defer rows.Close()
	out := []SecurityEvent{}
	for rows.Next() {
		var e SecurityEvent
		if err := rows.Scan(&e.ID, &e.At, &e.Kind, &e.Outcome, &e.Reason, &e.Actor, &e.Subject, &e.Workspace, &e.Target, &e.Network, &e.Agent, &e.ByOther); err != nil {
			return nil, err
		}
		if own && e.ByOther {
			// an admin's own address and browser are the admin's
			e.Actor, e.Network, e.Agent = "", "", ""
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

func listEvents(w http.ResponseWriter, r *http.Request, scope eventScope, page int, own bool) {
	where, args, ok := eventFilters(w, r, scope)
	if !ok {
		return
	}
	before, _, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be an id")
		return
	}
	if before > 0 {
		args = append(args, before)
		where += ` and e.id < $` + strconv.Itoa(len(args))
	}
	args = append(args, page+1)
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+eventColumns+eventsFrom+where+` order by e.id desc limit $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		borgo.Log(r).Error("security log", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the log")
		return
	}
	events, err := scanEvents(rows, own)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the log")
		return
	}
	out := SecurityEvents{Events: events}
	if len(out.Events) > page {
		out.Events, out.HasMore = out.Events[:page], true
	}
	borgo.JSON(w, http.StatusOK, out)
}

// exportEvents answers the lines a scope reads, filtered as a list is, as
// CSV or JSON, oldest first. The export is itself a line of the log.
func exportEvents(w http.ResponseWriter, r *http.Request, me Me, scope eventScope, workspaceID int64, name string) {
	format := r.URL.Query().Get("format")
	if format != "csv" && format != "json" {
		failField(w, http.StatusBadRequest, "format", "csv or json")
		return
	}
	where, args, ok := eventFilters(w, r, scope)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "log-export", 30, time.Hour, "that is a lot of exports") {
		return
	}
	args = append(args, eventsExportMost)
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+eventColumns+eventsFrom+where+` order by e.id limit $`+strconv.Itoa(len(args)), args...)
	if err != nil {
		borgo.Log(r).Error("security log export", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the log")
		return
	}
	events, err := scanEvents(rows, false)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the log")
		return
	}
	audit(r, Event{Kind: "export.log", Workspace: workspaceID, Target: format})
	filename := "piazza-security-" + name + "-" + time.Now().UTC().Format("2006-01-02")
	if format == "json" {
		download(w, filename+".json", events)
		return
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`.csv"`)
	w.Header().Set("Cache-Control", "no-store")
	out := logrule.NewCSV(w)
	out.Row("at", "kind", "outcome", "reason", "actor", "subject", "workspace", "target", "network", "agent")
	for _, e := range events {
		out.Row(e.At.UTC().Format(time.RFC3339), e.Kind, e.Outcome, e.Reason, e.Actor, e.Subject, e.Workspace, e.Target, e.Network, e.Agent)
	}
	if err := out.Flush(); err != nil {
		borgo.Log(r).Error("security log export", "err", err)
	}
}

// Everything, for the people who run the instance.
//
//borgo:route GET /api/admin/security
func adminSecurityLog(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	listEvents(w, r, eventScope{`$1::bool`, true}, eventsPage, false)
}

//borgo:route GET /api/admin/security/export
func adminSecurityExport(w http.ResponseWriter, r *http.Request) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return
	}
	exportEvents(w, r, me, eventScope{`$1::bool`, true}, 0, "instance")
}

// A workspace's own lines, for its owners: what touched its keys, its people
// and its settings. Never another workspace's, and never what happened to an
// account away from it - a sign-in is its person's and the instance's.
//
//borgo:route GET /api/w/{workspace}/security
func workspaceSecurityLog(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	listEvents(w, r, eventScope{`e.workspace_id = $1`, m.WorkspaceID}, eventsPage, false)
}

//borgo:route GET /api/w/{workspace}/security/export
func workspaceSecurityExport(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	exportEvents(w, r, me, eventScope{`e.workspace_id = $1`, m.WorkspaceID}, m.WorkspaceID, r.PathValue("workspace"))
}

// A person's own: their sign-ins, failed ones included, the browsers they
// closed, what changed on their account, and what an admin did to it.
//
//borgo:route GET /api/profile/activity
func ownActivity(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	listEvents(w, r, eventScope{`e.subject_id = $1 and e.workspace_id is null`, me.UserID}, ownEventsPage, true)
}

// ---------------------------------------------------------------------------
// how long it is kept

// sweepSecurityLog takes away the lines older than SECURITY_LOG_DAYS, five
// thousand at a time: a log a year deep that was just set to a month empties
// over a few passes, without holding the table while it does
func sweepSecurityLog(ctx context.Context) {
	days := live().securityLogDays
	if days <= 0 {
		return
	}
	for range 100 {
		res, err := db.DB.ExecContext(ctx,
			`delete from security_events where id in (
			   select id from security_events where at < now() - make_interval(days => $1) order by at limit 5000)`, days)
		if err != nil {
			borgo.LogContext(ctx).Error("security log: sweep", "err", err)
			return
		}
		if n, _ := res.RowsAffected(); n < 5000 {
			return
		}
	}
}
