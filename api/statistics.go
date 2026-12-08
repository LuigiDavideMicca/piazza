package api

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"sort"
	"strconv"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	logrule "piazza/audit"
	"piazza/db"
)

// Statistics of a workspace for its owners and admins, and of the whole
// instance for whoever runs it: how much was written, by how many people,
// the files and the room they take, calls and voice messages, and how many
// people there are. Aggregates only. No count is ever of one person, no
// list says who wrote most, and no word of a message is read: what is
// counted is rows, by day and by week (db/migrations/0048_statistics.sql).
//
// Small numbers are held back. A day, a week or a room where fewer than
// STATS_MIN_COUNT people wrote shows nothing of what they wrote - not the
// messages, not the files - because a count of two people's messages is
// nearly a count of one's. Calls and voice messages are held back the same
// way below the threshold of their own count.

const (
	// how far back the first count reaches, and the longest range read at once
	statsBackfillDays = 730
	statsMostDays     = 731
	// any number, as long as every piazza on this database uses the same one
	statsLock = 7142091
)

// the room a row is counted under: a public room by itself, every private
// room together, every conversation together
const statsRoomKey = `(case c.kind when 'public' then c.id when 'private' then -1 else -2 end)`

// rollUpStats counts what the last run had not finished: the bucket that was
// still going then, and every one after it. The first run reaches back two
// years. Two processes on one database: the second finds the lock taken
// and leaves it to the first.
func rollUpStats(ctx context.Context) {
	for _, period := range []string{"day", "week"} {
		if err := rollUp(ctx, period, time.Now()); err != nil {
			log.Printf("statistics: %s: %v", period, err)
		}
	}
}

func bucketOf(period string, t time.Time) time.Time {
	t = t.UTC()
	day := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
	if period == "week" {
		// date_trunc's week: from Monday
		back := (int(day.Weekday()) + 6) % 7
		day = day.AddDate(0, 0, -back)
	}
	return day
}

func nextBucket(period string, t time.Time) time.Time {
	if period == "week" {
		return t.AddDate(0, 0, 7)
	}
	return t.AddDate(0, 0, 1)
}

func rollUp(ctx context.Context, period string, now time.Time) error {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var mine bool
	if err := tx.QueryRowContext(ctx, `select pg_try_advisory_xact_lock($1)`, statsLock).Scan(&mine); err != nil || !mine {
		return err
	}
	var last sql.NullTime
	if err := tx.QueryRowContext(ctx, `select max(starts)::timestamp from instance_stats where period = $1`, period).Scan(&last); err != nil {
		return err
	}
	var from time.Time
	if last.Valid {
		from = bucketOf(period, last.Time)
	} else {
		var first sql.NullTime
		if err := tx.QueryRowContext(ctx,
			`select least((select min(created_at) from users), (select min(created_at) from workspaces))`).Scan(&first); err != nil {
			return err
		}
		from = now.AddDate(0, 0, -statsBackfillDays)
		if first.Valid && first.Time.After(from) {
			from = first.Time
		}
		from = bucketOf(period, from)
	}
	to := nextBucket(period, bucketOf(period, now))
	args := []any{from.Format(time.DateOnly), to.Format(time.DateOnly), period}

	for _, q := range []string{
		`delete from workspace_stats where period = $3 and starts >= $1::date and starts < $2::date`,
		`delete from instance_stats where period = $3 and starts >= $1::date and starts < $2::date`,
		// what was written, sent and called, in each room and in the workspace
		`insert into workspace_stats (workspace_id, period, starts, room, messages, active, files, file_bytes, voice_messages, calls)
		 select ws, $3, b::date, case when grouping(room) = 1 then 0 else room end,
		        count(*) filter (where k = 'm'), count(distinct who) filter (where k = 'm'),
		        count(*) filter (where k = 'f'), coalesce(sum(bytes) filter (where k in ('f', 'v')), 0),
		        count(*) filter (where k = 'v'), count(*) filter (where k = 'c')
		   from (
		     select c.workspace_id ws, date_trunc($3, m.created_at at time zone 'UTC') b, ` + statsRoomKey + ` room,
		            'm' k, m.user_id who, 0::bigint bytes
		       from messages m join channels c on c.id = m.channel_id join users u on u.id = m.user_id
		      where m.created_at >= ($1::date::timestamp at time zone 'UTC') and m.created_at < ($2::date::timestamp at time zone 'UTC')
		        and u.bot_of is null
		     union all
		     select c.workspace_id, date_trunc($3, a.created_at at time zone 'UTC'), ` + statsRoomKey + `,
		            case when a.voice_ms is null then 'f' else 'v' end, null, a.bytes
		       from attachments a join channels c on c.id = a.channel_id
		      where a.message_id is not null
		        and a.created_at >= ($1::date::timestamp at time zone 'UTC') and a.created_at < ($2::date::timestamp at time zone 'UTC')
		     union all
		     select c.workspace_id, date_trunc($3, v.started_at at time zone 'UTC'), ` + statsRoomKey + `, 'c', null, 0
		       from voice_sessions v join channels c on c.id = v.channel_id
		      where v.started_at >= ($1::date::timestamp at time zone 'UTC') and v.started_at < ($2::date::timestamp at time zone 'UTC')
		   ) src
		  group by grouping sets ((ws, b), (ws, b, room))`,
		// how many people, how many came, and what the files weigh: a running
		// sum over the whole history, kept for the buckets of this run
		`with mem_by as (
		   select m.workspace_id ws, date_trunc($3, m.created_at at time zone 'UTC') b, count(*) n
		     from memberships m join users u on u.id = m.user_id
		    where u.bot_of is null and not u.placeholder group by 1, 2),
		 files_by as (
		   select c.workspace_id ws, date_trunc($3, a.created_at at time zone 'UTC') b, sum(a.bytes) n
		     from attachments a join channels c on c.id = a.channel_id
		    where a.message_id is not null group by 1, 2),
		 buckets as (
		   select w.id ws, g.b
		     from workspaces w
		    cross join generate_series($1::date::timestamp, $2::date::timestamp - ('1 ' || $3)::interval, ('1 ' || $3)::interval) g(b)
		    where g.b >= date_trunc($3, w.created_at at time zone 'UTC')),
		 grid as (select ws, b from buckets union select ws, b from mem_by union select ws, b from files_by),
		 running as (
		   select g.ws, g.b, coalesce(mb.n, 0) joined,
		          sum(coalesce(mb.n, 0)) over w members, sum(coalesce(fb.n, 0)) over w storage
		     from grid g
		     left join mem_by mb on mb.ws = g.ws and mb.b = g.b
		     left join files_by fb on fb.ws = g.ws and fb.b = g.b
		   window w as (partition by g.ws order by g.b))
		 insert into workspace_stats (workspace_id, period, starts, room, members, joined, storage_bytes)
		 select r.ws, $3, r.b::date, 0, r.members, r.joined, r.storage
		   from running r join buckets k on k.ws = r.ws and k.b = r.b
		 on conflict (workspace_id, period, starts, room)
		 do update set members = excluded.members, joined = excluded.joined, storage_bytes = excluded.storage_bytes`,
		// the instance: different people who wrote anywhere, and its accounts
		`with acc_by as (
		   select date_trunc($3, created_at at time zone 'UTC') b, count(*) n
		     from users where bot_of is null and not placeholder group by 1),
		 buckets as (
		   select g.b from generate_series($1::date::timestamp, $2::date::timestamp - ('1 ' || $3)::interval, ('1 ' || $3)::interval) g(b)),
		 grid as (select b from buckets union select b from acc_by),
		 running as (
		   select g.b, coalesce(a.n, 0) signups, sum(coalesce(a.n, 0)) over (order by g.b) accounts
		     from grid g left join acc_by a on a.b = g.b),
		 act as (
		   select date_trunc($3, m.created_at at time zone 'UTC') b, count(distinct m.user_id) n
		     from messages m join users u on u.id = m.user_id
		    where u.bot_of is null
		      and m.created_at >= ($1::date::timestamp at time zone 'UTC') and m.created_at < ($2::date::timestamp at time zone 'UTC')
		    group by 1)
		 insert into instance_stats (period, starts, active, accounts, signups)
		 select $3, r.b::date, coalesce(act.n, 0), r.accounts, r.signups
		   from running r join buckets k on k.b = r.b left join act on act.b = r.b`,
	} {
		if _, err := tx.ExecContext(ctx, q, args...); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// ---------------------------------------------------------------------------
// read

type StatsPoint struct {
	// the day, or the Monday of the week: YYYY-MM-DD, in UTC
	Starts string `json:"starts"`
	// null: held back, fewer than minCount
	Messages      *int   `json:"messages"`
	Active        *int   `json:"active"`
	Files         *int   `json:"files"`
	FileBytes     *int64 `json:"fileBytes"`
	VoiceMessages *int   `json:"voiceMessages"`
	Calls         *int   `json:"calls"`
	// in a workspace: its members at the end of the period, who joined in
	// it, and the bytes of its files by then. On the instance: its accounts,
	// the new ones, and the bytes of every workspace's files
	Members      int   `json:"members"`
	Joined       int   `json:"joined"`
	StorageBytes int64 `json:"storageBytes"`
}

type StatsRoom struct {
	// a public room's id; -1 every private room together, -2 every
	// conversation together; on the instance, a workspace's id
	ID   int64  `json:"id"`
	Name string `json:"name"`
	// "public", "private", "dm", or "workspace" on the instance
	Kind     string `json:"kind"`
	Messages *int   `json:"messages"`
	Files    *int   `json:"files"`
}

type StatsTotals struct {
	Messages      *int   `json:"messages"`
	Files         *int   `json:"files"`
	FileBytes     *int64 `json:"fileBytes"`
	VoiceMessages *int   `json:"voiceMessages"`
	Calls         *int   `json:"calls"`
}

type Statistics struct {
	From string `json:"from"`
	To   string `json:"to"`
	// "day" or "week"
	By string `json:"by"`
	// below this, a count is held back
	MinCount int          `json:"minCount"`
	Points   []StatsPoint `json:"points"`
	Rooms    []StatsRoom  `json:"rooms"`
	Totals   StatsTotals  `json:"totals"`
}

// the range asked, within bounds: the last thirty days by day unless said
func statsRange(w http.ResponseWriter, r *http.Request) (from, to time.Time, by string, ok bool) {
	q := r.URL.Query()
	by = q.Get("by")
	if by == "" {
		by = "day"
	}
	if by != "day" && by != "week" {
		failField(w, http.StatusBadRequest, "by", `"day" or "week"`)
		return
	}
	today := bucketOf("day", time.Now())
	to, from = today, today.AddDate(0, 0, -29)
	var err error
	if s := q.Get("to"); s != "" {
		if to, err = time.Parse(time.DateOnly, s); err != nil {
			failField(w, http.StatusBadRequest, "to", "a day written as 2026-12-31")
			return
		}
	}
	if s := q.Get("from"); s != "" {
		if from, err = time.Parse(time.DateOnly, s); err != nil {
			failField(w, http.StatusBadRequest, "from", "a day written as 2026-12-31")
			return
		}
	}
	if to.After(today) {
		to = today
	}
	if from.After(to) || to.Sub(from) > statsMostDays*24*time.Hour {
		failField(w, http.StatusBadRequest, "from", "a range of up to two years, its first day before its last")
		return
	}
	return bucketOf(by, from), to, by, true
}

// held is a count as it may be shown: none is none, and anything else
// below the threshold, or among fewer people than it, is held back
func held(n, people, least int) *int {
	if n == 0 {
		return &n
	}
	if n < least || people < least {
		return nil
	}
	return &n
}

func heldBytes(n int64, count, people, least int) *int64 {
	if held(count, people, least) == nil {
		return nil
	}
	return &n
}

type statsRow struct {
	starts                                     time.Time
	room                                       int64
	messages, active, files, voice, calls, mem int
	joined                                     int
	fileBytes, storage                         int64
}

func readStatsRows(ctx context.Context, q string, args ...any) ([]statsRow, error) {
	rows, err := db.DB.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []statsRow
	for rows.Next() {
		var s statsRow
		if err := rows.Scan(&s.starts, &s.room, &s.messages, &s.active, &s.files, &s.fileBytes, &s.voice, &s.calls, &s.mem, &s.joined, &s.storage); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

const statsColumns = `starts::timestamp, room, messages, active, files, file_bytes, voice_messages, calls, members, joined, storage_bytes`

// statistics reads a workspace's counts, or with workspaceID 0 the whole
// instance's
func statistics(ctx context.Context, workspaceID int64, from, to time.Time, by string) (Statistics, error) {
	least := instance.statsMinCount
	out := Statistics{From: from.Format(time.DateOnly), To: to.Format(time.DateOnly), By: by, MinCount: least, Points: []StatsPoint{}, Rooms: []StatsRoom{}}
	end := to.AddDate(0, 0, 1)
	var points []statsRow
	var err error
	if workspaceID != 0 {
		points, err = readStatsRows(ctx,
			`select `+statsColumns+` from workspace_stats
			  where workspace_id = $1 and period = $2 and room = 0 and starts >= $3::date and starts < $4::date order by starts`,
			workspaceID, by, out.From, end.Format(time.DateOnly))
	} else {
		// every workspace's rows summed; who wrote and the accounts are the
		// instance's own, since one person writes in many workspaces
		points, err = readStatsRows(ctx,
			`select i.starts::timestamp, 0::bigint, coalesce(sum(s.messages), 0)::int, i.active, coalesce(sum(s.files), 0)::int,
			        coalesce(sum(s.file_bytes), 0)::bigint, coalesce(sum(s.voice_messages), 0)::int, coalesce(sum(s.calls), 0)::int,
			        i.accounts, i.signups, coalesce(sum(s.storage_bytes), 0)::bigint
			   from instance_stats i
			   left join workspace_stats s on s.period = i.period and s.starts = i.starts and s.room = 0
			  where i.period = $1 and i.starts >= $2::date and i.starts < $3::date
			  group by i.starts, i.active, i.accounts, i.signups order by i.starts`,
			by, out.From, end.Format(time.DateOnly))
	}
	if err != nil {
		return out, err
	}
	var totals statsRow
	peak := 0
	for _, p := range points {
		out.Points = append(out.Points, StatsPoint{
			Starts:        p.starts.Format(time.DateOnly),
			Messages:      held(p.messages, p.active, least),
			Active:        held(p.active, p.active, least),
			Files:         held(p.files, p.active, least),
			FileBytes:     heldBytes(p.fileBytes, p.files+p.voice, p.active, least),
			VoiceMessages: held(p.voice, p.active, least),
			Calls:         held(p.calls, p.calls, least),
			Members:       p.mem,
			Joined:        p.joined,
			StorageBytes:  p.storage,
		})
		totals.messages += p.messages
		totals.files += p.files
		totals.fileBytes += p.fileBytes
		totals.voice += p.voice
		totals.calls += p.calls
		peak = max(peak, p.active)
	}
	// the totals of a range where never as many people wrote in one week
	// as the threshold are held back as a whole: the weeks are what is read,
	// since more people write in a week than on any of its days
	if weekly, err := peakActive(ctx, workspaceID, 0, from, end); err == nil {
		peak = max(peak, weekly)
	}
	out.Totals = StatsTotals{
		Messages:      held(totals.messages, peak, least),
		Files:         held(totals.files, peak, least),
		FileBytes:     heldBytes(totals.fileBytes, totals.files+totals.voice, peak, least),
		VoiceMessages: held(totals.voice, peak, least),
		Calls:         held(totals.calls, totals.calls, least),
	}
	out.Rooms, err = statsRooms(ctx, workspaceID, from, end, least)
	return out, err
}

// the most different people who wrote in one week of the range, in the
// workspace (room 0) or in one room; on the instance, in any workspace
func peakActive(ctx context.Context, workspaceID, room int64, from, end time.Time) (int, error) {
	var n int
	var err error
	if workspaceID == 0 {
		err = db.DB.QueryRowContext(ctx,
			`select coalesce(max(active), 0) from instance_stats where period = 'week' and starts >= $1::date - 6 and starts < $2::date`,
			from.Format(time.DateOnly), end.Format(time.DateOnly)).Scan(&n)
	} else {
		err = db.DB.QueryRowContext(ctx,
			`select coalesce(max(active), 0) from workspace_stats
			  where workspace_id = $1 and period = 'week' and room = $2 and starts >= $3::date - 6 and starts < $4::date`,
			workspaceID, room, from.Format(time.DateOnly), end.Format(time.DateOnly)).Scan(&n)
	}
	return n, err
}

// The rooms of a workspace over the range, the busiest first: each public
// room by its name, the private rooms together, the conversations
// together. A room public once and private now is counted with the private
// ones: its name is no longer everybody's. On the instance, the workspaces.
// A room where never as many people wrote in a week as the threshold says
// nothing of what was written in it.
func statsRooms(ctx context.Context, workspaceID int64, from, end time.Time, least int) ([]StatsRoom, error) {
	var q string
	args := []any{from.Format(time.DateOnly), end.Format(time.DateOnly)}
	if workspaceID != 0 {
		q = `with days as (
		       select case when s.room > 0 and c.kind = 'public' then s.room when s.room = -2 or c.kind = 'dm' then -2 else -1 end room,
		              sum(s.messages)::int messages, sum(s.files + s.voice_messages)::int files
		         from workspace_stats s left join channels c on c.id = s.room
		        where s.workspace_id = $3 and s.period = 'day' and s.room <> 0 and s.starts >= $1::date and s.starts < $2::date
		        group by 1),
		     weeks as (
		       select case when s.room > 0 and c.kind = 'public' then s.room when s.room = -2 or c.kind = 'dm' then -2 else -1 end room,
		              max(s.active) peak
		         from workspace_stats s left join channels c on c.id = s.room
		        where s.workspace_id = $3 and s.period = 'week' and s.room <> 0 and s.starts >= $1::date - 6 and s.starts < $2::date
		        group by 1)
		     select d.room, coalesce(c.name, ''), case when d.room = -1 then 'private' when d.room = -2 then 'dm' else 'public' end,
		            d.messages, d.files, coalesce(w.peak, 0)
		       from days d left join weeks w on w.room = d.room left join channels c on c.id = d.room and d.room > 0`
		args = append(args, workspaceID)
	} else {
		q = `with days as (
		       select workspace_id room, sum(messages)::int messages, sum(files + voice_messages)::int files
		         from workspace_stats where period = 'day' and room = 0 and starts >= $1::date and starts < $2::date group by 1),
		     weeks as (
		       select workspace_id room, max(active) peak
		         from workspace_stats where period = 'week' and room = 0 and starts >= $1::date - 6 and starts < $2::date group by 1)
		     select d.room, w2.name, 'workspace', d.messages, d.files, coalesce(w.peak, 0)
		       from days d join workspaces w2 on w2.id = d.room left join weeks w on w.room = d.room`
	}
	rows, err := db.DB.QueryContext(ctx, q, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	type counted struct {
		StatsRoom
		messages int
	}
	var found []counted
	for rows.Next() {
		var c counted
		var messages, files, peak int
		if err := rows.Scan(&c.ID, &c.Name, &c.Kind, &messages, &files, &peak); err != nil {
			return nil, err
		}
		if messages == 0 && files == 0 {
			continue
		}
		c.Messages, c.Files = held(messages, peak, least), held(files, peak, least)
		// held back rooms are listed after the others, and not by their size
		if c.Messages != nil {
			c.messages = messages
		}
		found = append(found, c)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	sort.SliceStable(found, func(i, j int) bool {
		if found[i].messages != found[j].messages {
			return found[i].messages > found[j].messages
		}
		return found[i].Name < found[j].Name
	})
	out := make([]StatsRoom, 0, len(found))
	for _, c := range found {
		out = append(out, c.StatsRoom)
	}
	return out, nil
}

//borgo:route GET /api/w/{workspace}/statistics
func workspaceStatistics(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	from, to, by, ok := statsRange(w, r)
	if !ok {
		return
	}
	out, err := statistics(r.Context(), m.WorkspaceID, from, to, by)
	if err != nil {
		log.Printf("statistics: %v", err)
		fail(w, http.StatusInternalServerError, "could not read the statistics")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route GET /api/w/{workspace}/statistics/export
func workspaceStatisticsExport(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	exportStatistics(w, r, me, m.WorkspaceID, r.PathValue("workspace"))
}

//borgo:route GET /api/admin/statistics
func instanceStatistics(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	from, to, by, ok := statsRange(w, r)
	if !ok {
		return
	}
	out, err := statistics(r.Context(), 0, from, to, by)
	if err != nil {
		log.Printf("statistics: %v", err)
		fail(w, http.StatusInternalServerError, "could not read the statistics")
		return
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route GET /api/admin/statistics/export
func instanceStatisticsExport(w http.ResponseWriter, r *http.Request) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return
	}
	exportStatistics(w, r, me, 0, "instance")
}

func cell(n *int) string {
	if n == nil {
		return "held back"
	}
	return strconv.Itoa(*n)
}

func cellBytes(n *int64) string {
	if n == nil {
		return "held back"
	}
	return strconv.FormatInt(*n, 10)
}

// The same numbers as CSV, as the page shows them: what is held back there
// is held back here. ?table=rooms for the rooms instead of the periods.
func exportStatistics(w http.ResponseWriter, r *http.Request, me Me, workspaceID int64, name string) {
	from, to, by, ok := statsRange(w, r)
	if !ok {
		return
	}
	table := r.URL.Query().Get("table")
	if table != "" && table != "periods" && table != "rooms" {
		failField(w, http.StatusBadRequest, "table", `"periods" or "rooms"`)
		return
	}
	if !throttleUser(w, me.UserID, "stats-export", 60, time.Hour, "that is a lot of exports") {
		return
	}
	s, err := statistics(r.Context(), workspaceID, from, to, by)
	if err != nil {
		log.Printf("statistics export: %v", err)
		fail(w, http.StatusInternalServerError, "could not read the statistics")
		return
	}
	filename := "piazza-statistics-" + name + "-" + s.From + "-" + s.To
	if table == "rooms" {
		filename += "-rooms"
	}
	w.Header().Set("Content-Type", "text/csv; charset=utf-8")
	w.Header().Set("Content-Disposition", `attachment; filename="`+filename+`.csv"`)
	w.Header().Set("Cache-Control", "no-store")
	out := logrule.NewCSV(w)
	if table == "rooms" {
		out.Row("id", "name", "kind", "messages", "files")
		for _, room := range s.Rooms {
			out.Row(strconv.FormatInt(room.ID, 10), room.Name, room.Kind, cell(room.Messages), cell(room.Files))
		}
	} else {
		people, joined := "members", "joined"
		if workspaceID == 0 {
			people, joined = "accounts", "signups"
		}
		out.Row(by, "messages", "active_people", "files", "file_bytes", "voice_messages", "calls", people, joined, "storage_bytes")
		for _, p := range s.Points {
			out.Row(p.Starts, cell(p.Messages), cell(p.Active), cell(p.Files), cellBytes(p.FileBytes), cell(p.VoiceMessages), cell(p.Calls),
				strconv.Itoa(p.Members), strconv.Itoa(p.Joined), strconv.FormatInt(p.StorageBytes, 10))
		}
	}
	if err := out.Flush(); err != nil {
		log.Printf("statistics export: %v", err)
	}
}
