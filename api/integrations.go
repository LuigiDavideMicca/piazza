package api

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/access"
	"piazza/db"
	"piazza/env"
	"piazza/linkpreview"
	"piazza/sealed"
	"piazza/slackhook"
)

// What is not a person and still speaks in a room.
//
// A bot is an account of one workspace that nobody signs in to. A script
// speaks as it with a token (api/middleware.go); an address writes into one
// room as it when something is posted there (an incoming webhook); and
// piazza posts to an address when something is said in a room, and says in
// the bot's name what comes back (an outgoing one).

const maxIntegrations = 50

type Bot struct {
	ID       int64      `json:"id"`
	Name     string     `json:"name"`
	Username string     `json:"username"`
	LastUsed *time.Time `json:"lastUsed"`
	// whether the reader may give it a new key: only someone who reads
	// every private room and conversation it is in (attack round A17)
	Rekey bool `json:"rekey"`
}

type Webhook struct {
	ID        int64  `json:"id"`
	Name      string `json:"name"`
	ChannelID int64  `json:"channelId"`
	// "" for a private room the reader is not in: its name is not theirs to
	// read here either (attack round A13)
	ChannelName string     `json:"channelName"`
	LastUsed    *time.Time `json:"lastUsed"`
	// who made it, "" for an account gone; and stopped because they can no
	// longer read its room
	Maker   string `json:"maker"`
	Stopped bool   `json:"stopped"`
}

type Outgoing struct {
	ID          int64      `json:"id"`
	Name        string     `json:"name"`
	ChannelID   int64      `json:"channelId"`
	ChannelName string     `json:"channelName"`
	URL         string     `json:"url"`
	Trigger     string     `json:"trigger"`
	LastStatus  int        `json:"lastStatus"`
	LastAt      *time.Time `json:"lastAt"`
	// stopped after too many deliveries in a row that failed, or because
	// whoever made it can no longer read its room: "failures" or "maker"
	Stopped        bool   `json:"stopped"`
	StoppedBecause string `json:"stoppedBecause"`
	Maker          string `json:"maker"`
}

type Integrations struct {
	Bots     []Bot      `json:"bots"`
	Webhooks []Webhook  `json:"webhooks"`
	Outgoing []Outgoing `json:"outgoing"`
	// where piazza may post to: "public" addresses only, "any", or "off"
	OutgoingTo string `json:"outgoingTo"`
}

// shown once, when it is made: a token or a webhook's address is kept only
// as its hash, and what an outgoing webhook signs with is kept sealed
type Secret struct {
	ID     int64  `json:"id"`
	Name   string `json:"name"`
	Secret string `json:"secret"`
	// for a webhook: the whole address to post to
	URL string `json:"url"`
}

type NewBot struct {
	Name string `json:"name"`
}

type NewWebhook struct {
	Name      string `json:"name"`
	ChannelID int64  `json:"channelId"`
}

type NewOutgoing struct {
	Name      string `json:"name"`
	ChannelID int64  `json:"channelId"`
	URL       string `json:"url"`
	Trigger   string `json:"trigger"`
}

var botSlug = regexp.MustCompile(`[^a-z0-9]+`)

// newBot makes the account a token or a webhook speaks as, in a workspace
func newBot(ctx context.Context, tx *sql.Tx, workspaceID int64, name string) (Me, error) {
	base := strings.Trim(botSlug.ReplaceAllString(strings.ToLower(name), "-"), "-")
	if len(base) < 2 {
		base = "bot"
	}
	if len(base) > 18 {
		base = base[:18]
	}
	me := Me{DisplayName: name}
	for try := 0; try < 20; try++ {
		username := base + "-bot-" + randomHex(2)
		err := tx.QueryRowContext(ctx,
			`insert into users (email, username, display_name, hash, bot_of, email_verified_at)
			 values ($1, $2, $3, '!', $4, now()) on conflict (username) do nothing returning id, username`,
			username+"@bots.invalid", username, name, workspaceID).Scan(&me.UserID, &me.Username)
		if err == sql.ErrNoRows {
			continue
		}
		if err != nil {
			return Me{}, err
		}
		_, err = tx.ExecContext(ctx, `insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, workspaceID, me.UserID)
		return me, err
	}
	return Me{}, sql.ErrNoRows
}

func integrationName(w http.ResponseWriter, raw string) (string, bool) {
	name := strings.TrimSpace(raw)
	if name == "" || utf8.RuneCountInString(name) > 40 {
		failField(w, http.StatusBadRequest, "name", "a name is required, up to 40 characters")
		return "", false
	}
	return name, true
}

// fifty of everything together is more than a workspace wires up by hand
func integrationsFull(ctx context.Context, workspaceID int64) bool {
	var n int
	if err := db.DB.QueryRowContext(ctx, `select count(*) from users where bot_of = $1`, workspaceID).Scan(&n); err != nil {
		return true
	}
	return n >= maxIntegrations
}

// A hook acts with the rights of whoever made it: an outgoing one reads its
// room for them, an incoming one writes in it. Before 0.9 a hook outlived
// its maker's access, and somebody taken out of a private room, or out of
// the workspace, went on reading it at an address of theirs (attack round
// A6). A hook whose maker can no longer read its room - out of it, out of
// the workspace, suspended, deleted - is stopped: it posts nothing, takes
// nothing, and stays stopped until an admin removes it. Asked where the
// hook acts, and swept wherever somebody loses a workspace.
func hookMakerReads(alias string) string {
	return `exists (select 1 from channels c
	   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = ` + alias + `.created_by
	   join users maker on maker.id = mem.user_id and maker.suspended_at is null
	   left join channel_members cm on cm.channel_id = c.id and cm.user_id = mem.user_id
	  where c.id = ` + alias + `.channel_id and ` + presentMem + ` and ` + access.ReadableSQL + `)`
}

// stopOrphanHooks stops the hooks whose makers can no longer read their
// rooms: of one room, or (room 0) of a whole workspace
func stopOrphanHooks(ctx context.Context, q interface {
	QueryContext(context.Context, string, ...any) (*sql.Rows, error)
}, workspaceID, roomID int64) {
	for _, table := range []struct{ name, kind string }{{"outgoing_hooks", "outgoing.stopped"}, {"webhooks", "webhook.stopped"}} {
		rows, err := q.QueryContext(ctx,
			`update `+table.name+` o set stopped_at = now()
			  where o.workspace_id = $1 and ($2 = 0 or o.channel_id = $2) and o.stopped_at is null and not `+hookMakerReads("o")+`
			  returning o.id, o.channel_id`, workspaceID, roomID)
		if err != nil {
			borgo.LogContext(ctx).Error("hooks: not stopped", "err", err)
			continue
		}
		var stopped [][2]int64
		for rows.Next() {
			var id, room int64
			if rows.Scan(&id, &room) == nil {
				stopped = append(stopped, [2]int64{id, room})
			}
		}
		rows.Close()
		for _, h := range stopped {
			borgo.LogContext(ctx).Warn(fmt.Sprintf("hooks: %s %d of room %d stopped: whoever made it can no longer read its room", table.name, h[0], h[1]))
			auditFrom(ctx, Event{Kind: table.kind, Workspace: workspaceID, Target: "hook " + itoa(h[0]), Reason: "its maker can no longer read its room"})
		}
	}
}

//borgo:route GET /api/w/{workspace}/integrations
func listIntegrations(w http.ResponseWriter, r *http.Request) {
	_, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	stopOrphanHooks(r.Context(), db.DB, m.WorkspaceID, 0)
	// the name of a private room is said only to whoever is in it
	const roomName = `case when c.kind = 'public' or exists (select 1 from channel_members x where x.channel_id = c.id and x.user_id = $2) then c.name else '' end`
	out := Integrations{Bots: []Bot{}, Webhooks: []Webhook{}, Outgoing: []Outgoing{}, OutgoingTo: outgoingTo()}
	const broke = "could not list the integrations"
	// rekey is reachesBeyond's question turned round, for each bot at once
	bots, err := db.DB.QueryContext(r.Context(),
		`select u.id, u.display_name, u.username, t.last_used_at,
		        not exists (select 1 from channel_members cm join channels c on c.id = cm.channel_id
		                     where cm.user_id = u.id and c.workspace_id = $1 and c.kind <> 'public'
		                       and not exists (select 1 from channel_members mine where mine.channel_id = c.id and mine.user_id = $2))
		   from api_tokens t join users u on u.id = t.user_id where t.workspace_id = $1 order by u.display_name`, m.WorkspaceID, m.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer bots.Close()
	for bots.Next() {
		var b Bot
		if err := bots.Scan(&b.ID, &b.Name, &b.Username, &b.LastUsed, &b.Rekey); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		out.Bots = append(out.Bots, b)
	}
	hooks, err := db.DB.QueryContext(r.Context(),
		`select h.id, u.display_name, h.channel_id, `+roomName+`, h.last_used_at, coalesce(mk.display_name, ''), h.stopped_at is not null
		   from webhooks h join users u on u.id = h.user_id join channels c on c.id = h.channel_id left join users mk on mk.id = h.created_by
		  where h.workspace_id = $1 order by u.display_name`, m.WorkspaceID, m.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer hooks.Close()
	for hooks.Next() {
		var h Webhook
		if err := hooks.Scan(&h.ID, &h.Name, &h.ChannelID, &h.ChannelName, &h.LastUsed, &h.Maker, &h.Stopped); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		out.Webhooks = append(out.Webhooks, h)
	}
	outs, err := db.DB.QueryContext(r.Context(),
		`select o.id, u.display_name, o.channel_id, `+strings.ReplaceAll(roomName, "$2", "$3")+`, o.url, o.trigger, o.last_status, o.last_at,
		        case when o.stopped_at is not null then 'maker' when o.failures >= $2 then 'failures' else '' end, coalesce(mk.display_name, '')
		   from outgoing_hooks o join users u on u.id = o.user_id join channels c on c.id = o.channel_id left join users mk on mk.id = o.created_by
		  where o.workspace_id = $1 order by u.display_name`, m.WorkspaceID, outgoingGiveUp, m.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer outs.Close()
	for outs.Next() {
		var o Outgoing
		if err := outs.Scan(&o.ID, &o.Name, &o.ChannelID, &o.ChannelName, &o.URL, &o.Trigger, &o.LastStatus, &o.LastAt, &o.StoppedBecause, &o.Maker); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		o.Stopped = o.StoppedBecause != ""
		out.Outgoing = append(out.Outgoing, o)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route POST /api/w/{workspace}/bots
func createBot(w http.ResponseWriter, r *http.Request) {
	me, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	in, err := borgo.Bind[NewBot](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, ok := integrationName(w, in.Name)
	if !ok {
		return
	}
	if integrationsFull(r.Context(), m.WorkspaceID) {
		fail(w, http.StatusConflict, "fifty integrations is the most a workspace keeps: remove one first")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not make the bot")
		return
	}
	defer tx.Rollback()
	bot, err := newBot(r.Context(), tx, m.WorkspaceID, name)
	token := newToken()
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`insert into api_tokens (user_id, workspace_id, token_hash, created_by) values ($1, $2, $3, $4)`, bot.UserID, m.WorkspaceID, tokenHash(token), me.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not make the bot")
		return
	}
	noted(r, m.WorkspaceID, "bot-made", name)
	audit(r, Event{Kind: "token.created", Workspace: m.WorkspaceID, Target: name})
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusCreated, Secret{ID: bot.UserID, Name: name, Secret: token})
}

// a new key for a bot: the one before it opens nothing from now
//
//borgo:route POST /api/w/{workspace}/bots/{id}/token
func rollBotToken(w http.ResponseWriter, r *http.Request) {
	_, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	// a new key is the bot's rooms in the hand that takes it, so it is given
	// only to someone who reads every private room and conversation the bot
	// is in: not through a role, and not as an admin or an owner either
	// (attack round A17). Nobody gains a private room they are not in this
	// way; an owner who must read one has the export, which every owner
	// reads in the log
	if reachesBeyond(r.Context(), m, id) {
		var name string
		db.DB.QueryRowContext(r.Context(), `select display_name from users where id = $1 and bot_of = $2`, id, m.WorkspaceID).Scan(&name)
		if name != "" {
			audit(r, Event{Kind: "token.rotated", Failed: true, Workspace: m.WorkspaceID, Target: name, Reason: "the bot is in a private room they do not read"})
		}
		// a role holder is told nothing of the bot, as before; an admin or
		// an owner sees it listed, and is told why
		if !m.Role.atLeast(RoleAdmin) {
			fail(w, http.StatusNotFound, "no such bot")
			return
		}
		fail(w, http.StatusForbidden, "this bot is in a private room or a conversation you are not in: only someone who reads all of them may give it a new key")
		return
	}
	token := newToken()
	var name string
	err := db.DB.QueryRowContext(r.Context(),
		`update api_tokens t set token_hash = $1, last_used_at = null, used_on = null from users u
		  where u.id = t.user_id and t.user_id = $2 and t.workspace_id = $3 returning u.display_name`, tokenHash(token), id, m.WorkspaceID).Scan(&name)
	if err != nil {
		fail(w, http.StatusNotFound, "no such bot")
		return
	}
	recheckStreams(id)
	noted(r, m.WorkspaceID, "bot-rekeyed", name)
	audit(r, Event{Kind: "token.rotated", Workspace: m.WorkspaceID, Target: name})
	borgo.JSON(w, http.StatusOK, Secret{ID: id, Name: name, Secret: token})
}

// what the security log calls taking each away: a bot's token stops opening anything
var removedKind = map[string]string{"bot": "token.revoked", "webhook": "webhook.removed", "outgoing-hook": "outgoing.removed"}

// removeBot takes away the account an integration spoke as, and with it
// whatever was hung on it. What it said stays, as said by somebody gone.
func removeBot(w http.ResponseWriter, r *http.Request, query, what string) {
	_, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	// a role of the workspace's own acts in the rooms its holder reads, and
	// takes nothing out of the others
	if !m.Role.atLeast(RoleAdmin) && integrationBeyond(r.Context(), m, what, id) {
		fail(w, http.StatusNotFound, map[string]string{"bot": "no such bot", "webhook": "no such webhook", "outgoing-hook": "no such outgoing-hook"}[what])
		return
	}
	var name string
	if err := db.DB.QueryRowContext(r.Context(), query, id, m.WorkspaceID).Scan(&name); err != nil {
		fail(w, http.StatusNotFound, map[string]string{"bot": "no such bot", "webhook": "no such webhook", "outgoing-hook": "no such outgoing-hook"}[what])
		return
	}
	recheckStreams(id)
	noted(r, m.WorkspaceID, what+"-removed", name)
	audit(r, Event{Kind: removedKind[what], Workspace: m.WorkspaceID, Target: name})
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route DELETE /api/w/{workspace}/bots/{id}
func deleteBot(w http.ResponseWriter, r *http.Request) {
	removeBot(w, r, `delete from users u using api_tokens t
	                  where t.user_id = u.id and u.id = $1 and u.bot_of = $2 returning u.display_name`, "bot")
}

//borgo:route DELETE /api/w/{workspace}/webhooks/{id}
func deleteWebhook(w http.ResponseWriter, r *http.Request) {
	removeBot(w, r, `delete from users u using webhooks h
	                  where h.user_id = u.id and h.id = $1 and u.bot_of = $2 returning u.display_name`, "webhook")
}

//borgo:route DELETE /api/w/{workspace}/outgoing/{id}
func deleteOutgoing(w http.ResponseWriter, r *http.Request) {
	removeBot(w, r, `delete from users u using outgoing_hooks o
	                  where o.user_id = u.id and o.id = $1 and u.bot_of = $2 returning u.display_name`, "outgoing-hook")
}

// the room an integration is tied to: one of this workspace, not archived,
// and not a conversation between people
func integrationRoom(w http.ResponseWriter, r *http.Request, m Membership, channelID int64) (Channel, bool) {
	var c Channel
	err := scanChannel(db.DB.QueryRowContext(r.Context(),
		`select `+channelColumns+` from channels c where c.id = $1 and c.workspace_id = $2 and c.kind <> 'dm'`, channelID, m.WorkspaceID), &c)
	if err != nil {
		failField(w, http.StatusNotFound, "channelId", "no such room")
		return c, false
	}
	// an admin ties things to rooms they are in themselves
	if _, err := readableChannel(r.Context(), c.ID, m); err != nil {
		failField(w, http.StatusNotFound, "channelId", "no such room")
		return c, false
	}
	return c, true
}

//borgo:route POST /api/w/{workspace}/webhooks
func createWebhook(w http.ResponseWriter, r *http.Request) {
	me, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	in, err := borgo.Bind[NewWebhook](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, ok := integrationName(w, in.Name)
	if !ok {
		return
	}
	c, ok := integrationRoom(w, r, m, in.ChannelID)
	if !ok {
		return
	}
	if integrationsFull(r.Context(), m.WorkspaceID) {
		fail(w, http.StatusConflict, "fifty integrations is the most a workspace keeps: remove one first")
		return
	}
	const broke = "could not make the webhook"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	bot, err := newBot(r.Context(), tx, m.WorkspaceID, name)
	token := randomHex(24)
	var id int64
	if err == nil {
		// in the room it writes in, as its people are
		_, err = tx.ExecContext(r.Context(),
			`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now()) on conflict do nothing`, c.ID, bot.UserID)
	}
	if err == nil {
		err = tx.QueryRowContext(r.Context(),
			`insert into webhooks (workspace_id, channel_id, user_id, token_hash, created_by) values ($1, $2, $3, $4, $5) returning id`,
			m.WorkspaceID, c.ID, bot.UserID, tokenHash(token), me.UserID).Scan(&id)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	notedIn(r, m.WorkspaceID, "webhook-made", name+" into #"+c.Name, name+" into "+unnamedRoom, c)
	audit(r, Event{Kind: "webhook.created", Workspace: m.WorkspaceID, Target: name + " into #" + c.Name})
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusCreated, Secret{ID: id, Name: name, Secret: token, URL: instance.publicURL + "/api/hooks/" + token})
}

// what a webhook is posted: text is the word other services use for it
type HookPost struct {
	Text string `json:"text"`
	Body string `json:"body"`
	// a message of the room the address writes in: the text is an answer
	// in its thread, and stays there unless alsoInRoom says otherwise
	Thread     int64 `json:"thread"`
	AlsoInRoom bool  `json:"alsoInRoom"`
}

type HookDone struct {
	OK bool  `json:"ok"`
	ID int64 `json:"id"`
}

// Anybody who holds the address writes in its room, as its bot: the address
// is the key, so it is long, random, and kept as a hash. It writes where an
// admin pointed it, a room of announcements included - that is what most of
// them are for.
//
//borgo:route POST /api/hooks/{token}
func postWebhook(w http.ResponseWriter, r *http.Request) {
	token := r.PathValue("token")
	// before the database: an address somebody is guessing at is refused cheaply
	if !throttleIP(w, r, "hook", 120, time.Minute, "too many posts") {
		return
	}
	var bot Me
	var c Channel
	var hookID int64
	var slug string
	var reads bool
	err := scanChannel(db.DB.QueryRowContext(r.Context(),
		`select `+channelColumns+`, h.id, u.id, u.username, u.display_name, w.slug, h.stopped_at is null and `+hookMakerReads("h")+`
		   from webhooks h join channels c on c.id = h.channel_id join users u on u.id = h.user_id join workspaces w on w.id = h.workspace_id
		  where h.token_hash = $1`, tokenHash(token)), &c, &hookID, &bot.UserID, &bot.Username, &bot.DisplayName, &slug, &reads)
	if err != nil {
		fail(w, http.StatusNotFound, "no such webhook")
		return
	}
	if !reads {
		stopOrphanHooks(r.Context(), db.DB, c.WorkspaceID, c.ID)
		fail(w, http.StatusForbidden, "this webhook is stopped: whoever made it can no longer read its room")
		return
	}
	if ok, wait := limits.allow("hook|"+strconv.FormatInt(hookID, 10), 60, time.Minute); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		fail(w, http.StatusTooManyRequests, "that is a lot for one minute")
		return
	}
	if c.Archived {
		fail(w, http.StatusConflict, "the room this writes in is archived")
		return
	}
	text, slack, ok := slackSaid(w, r, bot.DisplayName)
	if !ok {
		return
	}
	var thread int64
	var alsoInRoom bool
	if !slack {
		in, err := borgo.Bind[HookPost](r)
		if err != nil {
			borgo.BindError(w, err)
			return
		}
		if text = in.Text; text == "" {
			text = in.Body
		}
		thread, alsoInRoom = in.Thread, in.AlsoInRoom
	}
	// no address a payload in Slack's format names is called, for a preview
	// of its page either: such a payload is written by a monitor about the
	// machines beside it
	msg, no := say(r.Context(), c, slug, bot, RoleMember, saying{Body: text, ReplyTo: thread, AlsoInRoom: alsoInRoom, FromBot: true, NoPreview: slack})
	if no != nil {
		if slack {
			slackAnswer(w, no.status, no.message)
			return
		}
		refuse(w, no.status, ErrorBody{Error: no.message, Field: no.field})
		return
	}
	db.DB.ExecContext(r.Context(), `update webhooks set last_used_at = now() where id = $1`, hookID)
	if slack {
		// what Slack answers, for the tools that read it
		slackAnswer(w, http.StatusOK, "ok")
		return
	}
	borgo.JSON(w, http.StatusCreated, HookDone{OK: true, ID: msg.ID})
}

// The same address with /slack after it reads everything posted to it as
// Slack's format. Without it a body is Slack's when it carries one of the
// fields only Slack has, or comes as a form; one with nothing but "text" is
// piazza's own, in piazza's formatting, and a tool that sends only that in
// Slack's mrkdwn is given this address.
//
//borgo:route POST /api/hooks/{token}/slack
func postSlackWebhook(w http.ResponseWriter, r *http.Request) {
	postWebhook(w, r.WithContext(context.WithValue(r.Context(), slackAddress{}, true)))
}

type slackAddress struct{}

// as much as borgo.Bind reads of a body
const hookBody = 1 << 20

// slackSaid reads a post in the format of Slack's incoming webhooks, which
// is what nearly every tool that can notify a chat sends, and answers what
// it says in piazza's formatting (slackhook). A post that is not in that
// format is left unread, for the caller to bind as piazza's own; one that
// is and cannot be said has been answered, and ok is false.
//
// The room a payload asks for is not looked at: a webhook writes where an
// admin pointed it. Nothing it writes calls anybody, the room included.
func slackSaid(w http.ResponseWriter, r *http.Request, own string) (text string, slack, ok bool) {
	forced := r.Context().Value(slackAddress{}) != nil
	kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	form := kind == "application/x-www-form-urlencoded"
	if !forced && !form && kind != "application/json" {
		return "", false, true
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, hookBody))
	if err != nil {
		var tooLarge *http.MaxBytesError
		switch {
		case !errors.As(err, &tooLarge):
			fail(w, http.StatusBadRequest, "the body could not be read")
		case forced || form:
			slackAnswer(w, http.StatusRequestEntityTooLarge, "invalid_payload: larger than a megabyte")
		default:
			fail(w, http.StatusRequestEntityTooLarge, "the body is larger than a megabyte")
		}
		return "", false, false
	}
	if !forced && !form && !slackhook.Shaped(raw) {
		r.Body = io.NopCloser(bytes.NewReader(raw))
		return "", false, true
	}
	if form {
		if raw, err = slackhook.FromForm(raw); err != nil {
			slackAnswer(w, http.StatusBadRequest, err.Error())
			return "", true, false
		}
	}
	text, err = slackhook.Render(raw, maxBody, own)
	if err != nil {
		slackAnswer(w, http.StatusBadRequest, err.Error())
		return "", true, false
	}
	return text, true, true
}

// Slack answers in plain words, and tools compare them
func slackAnswer(w http.ResponseWriter, status int, text string) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	io.WriteString(w, text)
}

// ---------------------------------------------------------------------------
// what piazza posts to somebody else's address

const (
	outgoingGiveUp  = 20
	outgoingTimeout = 6 * time.Second
	outgoingReply   = 16 << 10
)

// OUTGOING_HOOKS: "public" lets an admin point one at the open internet and
// nowhere else, which is the safe answer for a server its admins do not
// run; "any" also at private addresses, for a server that belongs to the
// organisation whose services it calls; "off" at nothing
func outgoingTo() string { return outgoingMode }

// read once, and a value nobody recognises is refused by name at boot: a
// typo must not read as the open answer, nor as the closed one
var outgoingMode = func() string {
	switch v := strings.ToLower(strings.TrimSpace(env.Must().OUTGOING_HOOKS)); v {
	case "public", "any", "off":
		return v
	default:
		log.Fatalf(`piazza: OUTGOING_HOOKS: expected "public", "any" or "off", got %q`, env.Must().OUTGOING_HOOKS)
		return ""
	}
}()

var outgoingClient = func() *http.Client {
	f := &linkpreview.Fetcher{Timeout: outgoingTimeout}
	if outgoingTo() == "any" {
		f.Allow = func(net.IP) bool { return true }
	}
	c := f.Client()
	// what is posted is said to one address: a redirect is not followed
	c.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return c
}()

//borgo:route POST /api/w/{workspace}/outgoing
func createOutgoing(w http.ResponseWriter, r *http.Request) {
	me, m, ok := requireTo(w, r, access.ManageIntegrations)
	if !ok {
		return
	}
	if outgoingTo() == "off" {
		fail(w, http.StatusForbidden, "this server posts to nobody: its operator turned outgoing webhooks off")
		return
	}
	in, err := borgo.Bind[NewOutgoing](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name, ok := integrationName(w, in.Name)
	if !ok {
		return
	}
	target, err := url.Parse(strings.TrimSpace(in.URL))
	if err != nil || (target.Scheme != "https" && target.Scheme != "http") || target.Hostname() == "" || target.User != nil || len(in.URL) > 500 {
		failField(w, http.StatusBadRequest, "url", "an http or https address, without a name and password in it")
		return
	}
	trigger := strings.TrimSpace(in.Trigger)
	if utf8.RuneCountInString(trigger) > 40 || strings.ContainsAny(trigger, " \t\n") {
		failField(w, http.StatusBadRequest, "trigger", "one word a message begins with, like /deploy, or nothing for every message")
		return
	}
	c, ok := integrationRoom(w, r, m, in.ChannelID)
	if !ok {
		return
	}
	if integrationsFull(r.Context(), m.WorkspaceID) {
		fail(w, http.StatusConflict, "fifty integrations is the most a workspace keeps: remove one first")
		return
	}
	const broke = "could not make the webhook"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	bot, err := newBot(r.Context(), tx, m.WorkspaceID, name)
	secret := randomHex(24)
	var id int64
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now()) on conflict do nothing`, c.ID, bot.UserID)
	}
	// the row's number is taken first: what it signs with is sealed for
	// that row, and has to know it
	if err == nil {
		err = tx.QueryRowContext(r.Context(), `select nextval(pg_get_serial_sequence('outgoing_hooks', 'id'))`).Scan(&id)
	}
	var kept string
	if err == nil {
		if kept, err = sealed.Seal(sealFor(sealHook, id), secret); err != nil {
			borgo.Log(r).Error("outgoing hook: its secret was not sealed, and the hook not made", "err", err)
		}
	}
	if err == nil {
		_, err = tx.ExecContext(r.Context(),
			`insert into outgoing_hooks (id, workspace_id, channel_id, user_id, url, secret, trigger, created_by) values ($1, $2, $3, $4, $5, $6, $7, $8)`,
			id, m.WorkspaceID, c.ID, bot.UserID, target.String(), kept, trigger, me.UserID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	notedIn(r, m.WorkspaceID, "outgoing-hook-made", name+" from #"+c.Name+" to "+target.Host, name+" from "+unnamedRoom+" to "+target.Host, c)
	audit(r, Event{Kind: "outgoing.created", Workspace: m.WorkspaceID, Target: name + " from #" + c.Name + " to " + target.Host})
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	borgo.JSON(w, http.StatusCreated, Secret{ID: id, Name: name, Secret: secret})
}

// what is posted
type hookEvent struct {
	Workspace string `json:"workspace"`
	Channel   struct {
		ID   int64  `json:"id"`
		Name string `json:"name"`
	} `json:"channel"`
	Message struct {
		ID   int64  `json:"id"`
		Body string `json:"body"`
		// on an answer: the message its thread hangs under, and whether it
		// was said in the room as well. 0 on a message that answers nothing
		ThreadRoot int64     `json:"threadRoot"`
		AlsoInRoom bool      `json:"alsoInRoom"`
		CreatedAt  time.Time `json:"createdAt"`
		User       struct {
			Username    string `json:"username"`
			DisplayName string `json:"displayName"`
		} `json:"user"`
	} `json:"message"`
	// the word that woke this hook, "" when it hears everything
	Trigger string `json:"trigger"`
	// what was said after the word
	Text string `json:"text"`
}

// / queueHooks is called inside the transaction that writes what a person
// said in a room: a post for each hook of the room that hears it is kept
// with the message, or neither is. What a bot says wakes nobody: two hooks
// answering each other would never stop. The caller wakes the queue after
// the commit.
func queueHooks(ctx context.Context, tx *sql.Tx, c Channel, slug string, messageID int64, body string) error {
	if outgoingTo() == "off" {
		return nil
	}
	// a hook whose maker can no longer read the room hears nothing of it
	stopOrphanHooks(ctx, tx, c.WorkspaceID, c.ID)
	rows, err := tx.QueryContext(ctx,
		`select id, trigger from outgoing_hooks where channel_id = $1 and failures < $2 and stopped_at is null`, c.ID, outgoingGiveUp)
	if err != nil {
		return err
	}
	type hook struct {
		id      int64
		trigger string
	}
	var hears []hook
	for rows.Next() {
		var h hook
		if err := rows.Scan(&h.id, &h.trigger); err != nil {
			rows.Close()
			return err
		}
		if h.trigger != "" {
			if first, _, _ := strings.Cut(strings.TrimSpace(body), " "); !strings.EqualFold(first, h.trigger) {
				continue
			}
		}
		hears = append(hears, h)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	for _, h := range hears {
		if err := enqueue(ctx, tx, "webhook", itoa(h.id)+":"+itoa(messageID), hookJob{Hook: h.id, Channel: c.ID, Message: messageID, Workspace: slug}); err != nil {
			return err
		}
	}
	return nil
}

// what a post carries: rows by number. The message, the hook and its
// secret are read when it is sent, so a message deleted or a hook removed
// in the meantime posts nothing
type hookJob struct {
	Hook      int64  `json:"hook"`
	Channel   int64  `json:"channel"`
	Message   int64  `json:"message"`
	Workspace string `json:"workspace"`
}

func runWebhook(ctx context.Context, j jobs.Job) error {
	var p hookJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if outgoingTo() == "off" {
		return nil
	}
	var h struct {
		url, secret, trigger string
		failures             int
		bot                  Me
		reads                bool
	}
	err := db.DB.QueryRowContext(ctx,
		`select o.url, o.secret, o.trigger, o.failures, u.id, u.username, u.display_name,
		        o.stopped_at is null and `+hookMakerReads("o")+`
		   from outgoing_hooks o join users u on u.id = o.user_id where o.id = $1`, p.Hook,
	).Scan(&h.url, &h.secret, &h.trigger, &h.failures, &h.bot.UserID, &h.bot.Username, &h.bot.DisplayName, &h.reads)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && h.failures >= outgoingGiveUp) {
		// removed, or stopped after too many deliveries that failed
		return nil
	}
	if err == nil && !h.reads {
		// its maker lost the room between the message and the post
		var workspaceID int64
		db.DB.QueryRowContext(ctx, `select workspace_id from outgoing_hooks where id = $1`, p.Hook).Scan(&workspaceID)
		stopOrphanHooks(ctx, db.DB, workspaceID, p.Channel)
		return nil
	}
	if err != nil {
		return err
	}
	// a hook whose secret does not open posts nothing: what it sent could
	// not be told from anybody's. Said in the log, and the hook is left as
	// it is for the day the key is back
	id := strconv.FormatInt(p.Hook, 10)
	var ok bool
	if h.secret, ok = openOr(sealHook, id, id, h.secret); !ok || h.secret == "" {
		return nil
	}
	c, err := readableChannelByID(ctx, p.Channel)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	msg, err := loadMessage(ctx, c.ID, p.Message)
	if errors.Is(err, sql.ErrNoRows) {
		// deleted before it was posted: nothing is posted about it
		return nil
	}
	if err != nil {
		return err
	}
	text := msg.Body
	if h.trigger != "" {
		_, rest, _ := strings.Cut(strings.TrimSpace(msg.Body), " ")
		text = strings.TrimSpace(rest)
	}
	var ev hookEvent
	ev.Workspace, ev.Channel.ID, ev.Channel.Name = p.Workspace, c.ID, c.Name
	ev.Message.ID, ev.Message.Body, ev.Message.CreatedAt = msg.ID, msg.Body, msg.CreatedAt
	ev.Message.ThreadRoot, ev.Message.AlsoInRoom = msg.ThreadRoot, msg.AlsoInRoom
	ev.Message.User.Username, ev.Message.User.DisplayName = msg.Username, msg.DisplayName
	ev.Trigger, ev.Text = h.trigger, text

	status, reply, err := deliver(ctx, h.url, h.secret, j.Key, ev)
	if err == nil && (status < 200 || status >= 300) {
		err = fmt.Errorf("the address answered %d", status)
	}
	// an answer that says the post will never be taken - a 4xx other than a
	// timeout or too many, or a redirect, which is not followed - is not
	// asked again; nor is an address this server may not post to
	lasting := err != nil && (errors.Is(err, linkpreview.ErrRefused) ||
		status >= 300 && status < 500 && status != http.StatusRequestTimeout && status != http.StatusTooManyRequests)
	// a delivery has failed when it has failed for good: the hook stops
	// after twenty of those in a row, not after twenty tries of one post
	given := err != nil && (lasting || j.Final)
	if _, uerr := db.DB.ExecContext(context.WithoutCancel(ctx),
		`update outgoing_hooks set last_status = $2, last_at = now(),
		        failures = case when $3 then failures + 1 when $4 then 0 else failures end where id = $1`,
		p.Hook, status, given, err == nil); uerr != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("outgoing hook %d", p.Hook), "err", uerr)
	}
	if lasting {
		return jobs.Permanent(err)
	}
	if err != nil {
		return err
	}
	if strings.TrimSpace(reply) == "" {
		return nil
	}
	// what came back is said where the question was, in the hook's own
	// name: an answer in its thread, and in the room as well when the room
	// is where it was asked
	if c.Archived {
		return nil
	}
	inRoom := msg.ThreadRoot == 0 || msg.AlsoInRoom
	if _, no := say(ctx, c, p.Workspace, h.bot, RoleMember, saying{Body: reply, ReplyTo: msg.ID, AlsoInRoom: inRoom, FromBot: true}); no != nil {
		borgo.LogContext(ctx).Warn(fmt.Sprintf("outgoing hook %d: its answer was not said: %s", p.Hook, no.message))
	}
	return nil
}

func readableChannelByID(ctx context.Context, id int64) (Channel, error) {
	var c Channel
	err := scanChannel(db.DB.QueryRowContext(ctx, `select `+channelColumns+` from channels c where c.id = $1`, id), &c)
	return c, err
}

// deliver posts one event, signed with the hook's secret so that whoever
// receives it can tell it is piazza's, and reads the few words of an
// answer. X-Piazza-Delivery is the same on every try of one post: whoever
// receives a post twice, because the answer to the first was lost, can
// tell it is one
func deliver(ctx context.Context, address, secret, delivery string, ev hookEvent) (int, string, error) {
	body, err := json.Marshal(ev)
	if err != nil {
		return 0, "", jobs.Permanent(err)
	}
	ctx, cancel := context.WithTimeout(ctx, outgoingTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, address, bytes.NewReader(body))
	if err != nil {
		return 0, "", jobs.Permanent(err)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "piazza-webhook/1")
	req.Header.Set("X-Piazza-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	req.Header.Set("X-Piazza-Delivery", delivery)
	res, err := outgoingClient.Do(req)
	if err != nil {
		return 0, "", err
	}
	defer res.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(res.Body, outgoingReply))
	if res.StatusCode < 200 || res.StatusCode >= 300 || !strings.HasPrefix(strings.ToLower(res.Header.Get("Content-Type")), "application/json") {
		return res.StatusCode, "", nil
	}
	var reply struct {
		Text string `json:"text"`
	}
	if json.Unmarshal(raw, &reply) != nil {
		return res.StatusCode, "", nil
	}
	return res.StatusCode, reply.Text, nil
}

// reachesBeyond says whether a bot is in a room - private, or a
// conversation - that this person does not read.
func reachesBeyond(ctx context.Context, m Membership, botID int64) bool {
	var beyond bool
	if err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from channel_members cm join channels c on c.id = cm.channel_id
		                 where cm.user_id = $1 and c.workspace_id = $2 and c.kind <> 'public'
		                   and not exists (select 1 from channel_members mine where mine.channel_id = c.id and mine.user_id = $3))`,
		botID, m.WorkspaceID, m.UserID).Scan(&beyond); err != nil {
		return true
	}
	return beyond
}

// integrationBeyond says whether an integration is tied to a room, or holds
// one, that this person does not read
func integrationBeyond(ctx context.Context, m Membership, what string, id int64) bool {
	switch what {
	case "webhook", "outgoing-hook":
		table := map[string]string{"webhook": "webhooks", "outgoing-hook": "outgoing_hooks"}[what]
		var room, bot int64
		if err := db.DB.QueryRowContext(ctx, `select channel_id, user_id from `+table+` where id = $1 and workspace_id = $2`, id, m.WorkspaceID).Scan(&room, &bot); err != nil {
			return false // answered as not found by the delete
		}
		if _, err := readableChannel(ctx, room, m); err != nil {
			return true
		}
		return reachesBeyond(ctx, m, bot)
	}
	return reachesBeyond(ctx, m, id)
}
