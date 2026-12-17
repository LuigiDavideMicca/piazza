package api

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// A token of a person's own. A bot is an account nobody signs in to; this is
// a key to a person's own account, in one workspace, for a script they run
// as themselves: it reads what they read and writes as them, and nothing
// else - api/tokenroutes.go is the whole list of what any token may call.
//
// It is named, it says whether it reads, writes or both, and it runs out on
// a day chosen when it is made, a year away at most. It is shown once: only
// its hash is kept, as with a bot's, so nothing in the database opens
// anything. Its person lists and withdraws their own; an owner lists and
// withdraws everybody's. Making one, withdrawing one and its first use each
// day are lines of the security log. A guest has none, and neither has an
// account that is itself a token.

const (
	maxPersonalTokens = 10
	maxTokenDays      = 365
)

type PersonalToken struct {
	ID     int64    `json:"id"`
	Name   string   `json:"name"`
	Scopes []string `json:"scopes"`
	// whose it is: the reader's own unless an owner asked for everybody's
	UserID    int64      `json:"userId"`
	Username  string     `json:"username"`
	CreatedAt time.Time  `json:"createdAt"`
	ExpiresAt time.Time  `json:"expiresAt"`
	LastUsed  *time.Time `json:"lastUsed"`
	// its day has passed: it opens nothing, and is listed until it is swept
	Expired bool `json:"expired"`
}

type PersonalTokens struct {
	Tokens []PersonalToken `json:"tokens"`
	// false where the instance switched them off: the ones listed open nothing
	On bool `json:"on"`
	// the most days one may last
	MaxDays int `json:"maxDays"`
}

type NewPersonalToken struct {
	Name string `json:"name"`
	// "read", "write", or both
	Scopes []string `json:"scopes"`
	// days until it runs out, 1 to 365
	Days int `json:"days"`
}

// the token itself, shown this once
type PersonalTokenMade struct {
	Token  PersonalToken `json:"token"`
	Secret string        `json:"secret"`
}

// what the security log calls one: the bot's are named by the bot
func personalTokenLabel(name string) string { return "personal token " + name }

// a personal token begins as a bot's does, so that what hides one in a log
// hides the other, with a letter no hex has: which kind it is can be told
func newPersonalToken() string { return tokenPrefix + "p" + randomHex(24) }

// no key cuts another key, and none reads the list of them
func notByToken(w http.ResponseWriter, me Me) bool {
	if me.Script {
		fail(w, http.StatusForbidden, "a token speaks in rooms: this is for the people who keep the workspace")
		return false
	}
	return true
}

// Mine, or with ?all=1 and as an owner, everybody's.
//
//borgo:route GET /api/w/{workspace}/tokens
func listPersonalTokens(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok || !notByToken(w, me) {
		return
	}
	all := r.URL.Query().Get("all") == "1"
	if all && !m.Role.atLeast(RoleOwner) {
		fail(w, http.StatusForbidden, "your role in this workspace does not allow that")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select t.id, t.name, array_to_string(t.scopes, ','), u.id, u.username, t.created_at, t.expires_at, t.last_used_at, t.expires_at <= now()
		   from api_tokens t join users u on u.id = t.user_id
		  where t.workspace_id = $1 and t.personal and ($2 or t.user_id = $3)
		  order by t.created_at desc, t.id desc`, m.WorkspaceID, all, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not list the tokens")
		return
	}
	defer rows.Close()
	out := PersonalTokens{Tokens: []PersonalToken{}, On: live().personalTokens, MaxDays: maxTokenDays}
	for rows.Next() {
		var t PersonalToken
		var scopes string
		if err := rows.Scan(&t.ID, &t.Name, &scopes, &t.UserID, &t.Username, &t.CreatedAt, &t.ExpiresAt, &t.LastUsed, &t.Expired); err != nil {
			fail(w, http.StatusInternalServerError, "could not list the tokens")
			return
		}
		t.Scopes = strings.Split(scopes, ",")
		out.Tokens = append(out.Tokens, t)
	}
	borgo.JSON(w, http.StatusOK, out)
}

// read, write or both, once each and in that order; nil for anything else
func cleanScopes(in []string) []string {
	seen := map[string]bool{}
	for _, s := range in {
		if s != scopeRead && s != scopeWrite {
			return nil
		}
		seen[s] = true
	}
	out := make([]string, 0, len(seen))
	for s := range seen {
		out = append(out, s)
	}
	sort.Strings(out)
	return out
}

//borgo:route POST /api/w/{workspace}/tokens
func createPersonalToken(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok || !notByToken(w, me) {
		return
	}
	if !live().personalTokens {
		fail(w, http.StatusForbidden, "personal tokens are switched off on this server")
		return
	}
	if !throttleUser(w, me.UserID, "token-made", 10, time.Hour, "that is a lot of tokens") {
		return
	}
	in, err := borgo.Bind[NewPersonalToken](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name := strings.Join(strings.Fields(in.Name), " ")
	if n := utf8.RuneCountInString(name); n < 1 || n > 60 {
		failField(w, http.StatusBadRequest, "name", "a token needs a name of 1 to 60 characters: what it is for")
		return
	}
	scopes := cleanScopes(in.Scopes)
	if len(scopes) == 0 {
		failField(w, http.StatusBadRequest, "scopes", "say what the token may do: read, write, or both")
		return
	}
	if in.Days < 1 || in.Days > maxTokenDays {
		failField(w, http.StatusBadRequest, "days", lang.Say("a token lasts from 1 to {n} days", "n", maxTokenDays))
		return
	}
	token := newPersonalToken()
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not make the token")
		return
	}
	defer tx.Rollback()
	// counted under the membership's own row, so that two requests at once
	// do not each find room for the tenth
	var held int
	if err := tx.QueryRowContext(r.Context(),
		`select 1 from memberships where workspace_id = $1 and user_id = $2 for update`, m.WorkspaceID, me.UserID).Scan(&held); err == nil {
		err = tx.QueryRowContext(r.Context(),
			`select count(*) from api_tokens where workspace_id = $1 and user_id = $2 and personal`, m.WorkspaceID, me.UserID).Scan(&held)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not make the token")
		return
	}
	if held >= maxPersonalTokens {
		fail(w, http.StatusConflict, lang.Say("{n} tokens is the most one person keeps in a workspace: withdraw one first", "n", maxPersonalTokens))
		return
	}
	out := PersonalTokenMade{Secret: token, Token: PersonalToken{Name: name, Scopes: scopes, UserID: me.UserID, Username: me.Username}}
	err = tx.QueryRowContext(r.Context(),
		`insert into api_tokens (user_id, workspace_id, token_hash, created_by, personal, name, scopes, expires_at)
		 values ($1, $2, $3, $1, true, $4, string_to_array($5, ','), now() + make_interval(days => $6))
		 returning id, created_at, expires_at`,
		me.UserID, m.WorkspaceID, tokenHash(token), name, strings.Join(scopes, ","), in.Days).Scan(&out.Token.ID, &out.Token.CreatedAt, &out.Token.ExpiresAt)
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not make the token")
		return
	}
	audit(r, Event{Kind: "token.personal-created", Workspace: m.WorkspaceID, Subject: me.UserID,
		Target: personalTokenLabel(name) + " (" + strings.Join(scopes, ", ") + ") until " + out.Token.ExpiresAt.UTC().Format(time.DateOnly)})
	borgo.JSON(w, http.StatusCreated, out)
}

// Withdrawn: it opens nothing from now. One's own, or as an owner anybody's.
//
//borgo:route DELETE /api/w/{workspace}/tokens/{id}
func revokePersonalToken(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok || !notByToken(w, me) {
		return
	}
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var name string
	var whose int64
	err := db.DB.QueryRowContext(r.Context(),
		`delete from api_tokens where id = $1 and workspace_id = $2 and personal and ($3 or user_id = $4)
		 returning name, user_id`, id, m.WorkspaceID, m.Role.atLeast(RoleOwner), me.UserID).Scan(&name, &whose)
	if err != nil {
		// somebody else's answers like one that is not there
		fail(w, http.StatusNotFound, "no such token")
		return
	}
	audit(r, Event{Kind: "token.personal-revoked", Workspace: m.WorkspaceID, Subject: whose, Target: personalTokenLabel(name)})
	recheckStreams(whose)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// sweepTokens takes away the tokens that ran out a month ago - listed until
// then, so that their person sees why a script stopped - and the ones whose
// person is in the workspace no longer
func sweepTokens(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx,
		`delete from api_tokens t where t.personal and (t.expires_at < now() - interval '30 days'
		    or not exists (select 1 from memberships m where m.workspace_id = t.workspace_id and m.user_id = t.user_id))`); err != nil {
		borgo.LogContext(ctx).Error("tokens: sweep", "err", err)
	}
	recheckStreams()
}

// dropEveryPersonalToken withdraws every token somebody has, in every workspace: for a password
// changed and for "sign out everywhere else", which is what somebody does
// when another hand may have been on their account - and a token cut by
// that hand would otherwise go on reading for up to a year
func dropEveryPersonalToken(r *http.Request, userID int64) {
	rows, err := db.DB.QueryContext(r.Context(),
		`with gone as (delete from api_tokens where user_id = $1 and personal returning workspace_id)
		 select workspace_id, count(*) from gone group by workspace_id`, userID)
	if err != nil {
		borgo.Log(r).Error("tokens: not withdrawn", "err", err)
		return
	}
	defer rows.Close()
	defer recheckStreams(userID)
	for rows.Next() {
		var workspaceID, n int64
		if rows.Scan(&workspaceID, &n) == nil {
			audit(r, Event{Kind: "token.personal-revoked", Workspace: workspaceID, Subject: userID, Target: strconv.FormatInt(n, 10) + " personal tokens"})
		}
	}
}

// dropPersonalTokens withdraws every token somebody has in a workspace, when
// they leave it, are shown out of it or are made a guest in it: put away, a
// membership may come back, and the keys cut before must not come back with it
func dropPersonalTokens(r *http.Request, workspaceID, userID int64) {
	res, err := db.DB.ExecContext(r.Context(),
		`delete from api_tokens where workspace_id = $1 and user_id = $2 and personal`, workspaceID, userID)
	if err != nil {
		return
	}
	recheckStreams(userID)
	if n, _ := res.RowsAffected(); n > 0 {
		audit(r, Event{Kind: "token.personal-revoked", Workspace: workspaceID, Subject: userID, Target: strconv.FormatInt(n, 10) + " personal tokens"})
	}
	// the hooks they made act no more where they no longer read (api/integrations.go)
	stopOrphanHooks(r.Context(), db.DB, workspaceID, 0)
}
