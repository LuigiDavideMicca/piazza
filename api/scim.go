package api

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/LuigiDavideMicca/borgo"
	"io"
	"log"
	"mime"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"piazza/db"
	"piazza/scim"
)

// ---------------------------------------------------------------------------
// SCIM 2.0: the identity provider telling a workspace who is in it
//
// RFC 7643 and 7644, as Okta, Microsoft Entra and Authentik speak them: the
// provider makes, changes, deactivates and deletes the people and the
// groups of one workspace, with a bearer token one of its owners cut
// (api/directory.go). The base address is PUBLIC_URL/api/scim/v2; the token
// says which workspace. The shapes, filters and patches are piazza/scim's.
//
// What the provider may do here, and what it may not:
//
//   - A person it makes is an account of this server. Where nobody has the
//     address, a new one, with no password: its person signs in through the
//     provider, or sets a password from "Forgot your password?" - which
//     proves the address. Where somebody already has it, and is in this
//     workspace or away from it, that account. Where somebody has it and is
//     not in the workspace, nothing: a workspace's directory does not pull
//     an account of this server into it. An admin invites them, and once
//     they are in, the directory finds them.
//   - It never changes an account's address, password or second step: only
//     what it holds of its own (the userName, the names, the address as it
//     sent them, read back to it), and the shown name of an account it made.
//   - active false, or a DELETE, puts somebody away as an admin deactivates
//     them, and a group is a group of the workspace's (@handle) that a rule
//     may name. Who is in, and with which role and rooms, is then the
//     directory's rules: piazza/directory.

const (
	scimBase = "/api/scim/v2"
	// what one request may send, and the most a page lists
	scimMaxBody  = 1 << 20
	scimPage     = 100
	scimMostPage = 200
	// the most people and groups one workspace holds over SCIM
	scimMostGroups  = 1000
	scimMostMembers = 10000
)

type scimCaller struct {
	workspace int64
	slug      string
}

func scimSend(w http.ResponseWriter, status int, body any) {
	raw, err := json.Marshal(body)
	if err != nil {
		http.Error(w, "internal error", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", scim.ContentType)
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	// not w.Write, which borgogen records as a 200 (FRICTION.md F43)
	bytes.NewReader(raw).WriteTo(w)
}

func scimFail(w http.ResponseWriter, err error) {
	var e *scim.Error
	if errors.As(err, &e) {
		scimSend(w, e.Status, e.Body())
		return
	}
	log.Printf("scim: %v", err)
	scimSend(w, http.StatusInternalServerError, (&scim.Error{Status: 500, Detail: "that did not work"}).Body())
}

func scimRefuse(w http.ResponseWriter, status int, kind, detail string) {
	scimFail(w, &scim.Error{Status: status, Type: kind, Detail: detail})
}

// scimIn is the door of every SCIM route: the token, its workspace, and
// what one token may ask for in a minute. A cookie opens nothing here.
func scimIn(w http.ResponseWriter, r *http.Request) (scimCaller, bool) {
	if !directoryConf.scim {
		scimRefuse(w, http.StatusNotFound, "", "SCIM is switched off on this server")
		return scimCaller{}, false
	}
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	token = strings.TrimSpace(token)
	var c scimCaller
	var id int64
	var seen *time.Time
	if ok && strings.HasPrefix(token, scimPrefix) && len(token) < 200 {
		err := db.DB.QueryRowContext(r.Context(),
			`select t.id, t.workspace_id, w.slug, t.last_used_at from scim_tokens t join workspaces w on w.id = t.workspace_id
			  where t.token_hash = $1`, tokenHash(token)).Scan(&id, &c.workspace, &c.slug, &seen)
		ok = err == nil
	} else {
		ok = false
	}
	if !ok {
		// a guesser is counted by address: thirty a minute
		if instance.rateLimits {
			if allowed, wait := limits.allow("scim-miss|ip|"+clientIP(r), 30, time.Minute); !allowed {
				w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
				scimRefuse(w, http.StatusTooManyRequests, "", "too many tries with a token that opens nothing")
				return c, false
			}
		}
		w.Header().Set("WWW-Authenticate", `Bearer realm="piazza SCIM"`)
		scimRefuse(w, http.StatusUnauthorized, "", "that token opens nothing here")
		return c, false
	}
	// a provider's first run sends a request for every person: twenty a second
	if allowed, wait := limits.allow("scim|"+strconv.FormatInt(id, 10), 1200, time.Minute); !allowed {
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		scimRefuse(w, http.StatusTooManyRequests, "", "that is a lot for one minute")
		return c, false
	}
	if seen == nil || time.Since(*seen) > 5*time.Minute {
		db.DB.ExecContext(r.Context(), `update scim_tokens set last_used_at = now() where id = $1`, id)
	}
	return c, true
}

// scimBody reads a JSON body, as application/scim+json or application/json
// and nothing a form could send
func scimBody(r *http.Request, into any) error {
	ct, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if ct != scim.ContentType && ct != "application/json" {
		return &scim.Error{Status: 400, Type: "invalidSyntax", Detail: "the body is application/scim+json"}
	}
	raw, err := io.ReadAll(http.MaxBytesReader(nil, r.Body, scimMaxBody))
	if err != nil {
		var big *http.MaxBytesError
		if errors.As(err, &big) {
			return &scim.Error{Status: 413, Detail: "the body is larger than a megabyte"}
		}
		return &scim.Error{Status: 400, Type: "invalidSyntax", Detail: "the body is not a SCIM resource"}
	}
	// a NUL is no text Postgres keeps: refused as the provider's mistake,
	// not failed as the server's (I10 of the attack round)
	if escapedNUL(raw) {
		return &scim.Error{Status: 400, Type: "invalidValue", Detail: "a NUL character is not text"}
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	if err := dec.Decode(into); err != nil {
		var e *scim.Error
		if errors.As(err, &e) {
			return e
		}
		return &scim.Error{Status: 400, Type: "invalidSyntax", Detail: "the body is not a SCIM resource"}
	}
	return nil
}

// escapedNUL says whether JSON holds \u0000 in a string: the escape itself,
// not a backslash that escapes the backslash before a "u0000"
func escapedNUL(raw []byte) bool {
	for i := 0; i+5 < len(raw); i++ {
		if raw[i] != '\\' {
			continue
		}
		if raw[i+1] == 'u' && string(raw[i+2:i+6]) == "0000" {
			return true
		}
		// whatever follows a backslash is the escape's, and is skipped
		i++
	}
	return false
}

func scimTime(t time.Time) string { return t.UTC().Format(time.RFC3339) }

// a SCIM id: random, and nothing of the account's own number
func scimID() string { return randomHex(16) }

// ---------------------------------------------------------------------------
// what the provider asks of the server first

// GET /ServiceProviderConfig: what this server does of the standard
//
//borgo:route GET /api/scim/v2/ServiceProviderConfig
func scimConfig(w http.ResponseWriter, r *http.Request) {
	if _, ok := scimIn(w, r); !ok {
		return
	}
	no := map[string]bool{"supported": false}
	scimSend(w, http.StatusOK, map[string]any{
		"schemas":          []string{scim.SchemaConfig},
		"documentationUri": "https://github.com/LuigiDavideMicca/piazza/blob/main/docs/directory.md",
		"patch":            map[string]bool{"supported": true},
		"bulk":             map[string]any{"supported": false, "maxOperations": 0, "maxPayloadSize": 0},
		"filter":           map[string]any{"supported": true, "maxResults": scimMostPage},
		"changePassword":   no,
		"sort":             no,
		"etag":             no,
		"authenticationSchemes": []map[string]any{{
			"type": "oauthbearertoken", "name": "Bearer token", "primary": true,
			"description": "A token an owner of the workspace cuts on its directory page",
		}},
		"meta": map[string]string{"resourceType": "ServiceProviderConfig", "location": link(scimBase + "/ServiceProviderConfig")},
	})
}

//borgo:route GET /api/scim/v2/ResourceTypes
func scimResourceTypes(w http.ResponseWriter, r *http.Request) {
	if _, ok := scimIn(w, r); !ok {
		return
	}
	types := []any{
		map[string]any{"schemas": []string{scim.SchemaType}, "id": "User", "name": "User", "endpoint": "/Users", "schema": scim.SchemaUser,
			"schemaExtensions": []map[string]any{{"schema": scim.SchemaEnterprise, "required": false}},
			"meta":             map[string]string{"resourceType": "ResourceType", "location": link(scimBase + "/ResourceTypes/User")}},
		map[string]any{"schemas": []string{scim.SchemaType}, "id": "Group", "name": "Group", "endpoint": "/Groups", "schema": scim.SchemaGroup,
			"meta": map[string]string{"resourceType": "ResourceType", "location": link(scimBase + "/ResourceTypes/Group")}},
	}
	scimSend(w, http.StatusOK, scim.List{Schemas: []string{scim.SchemaList}, TotalResults: len(types), StartIndex: 1, ItemsPerPage: len(types), Resources: types})
}

// the attributes piazza keeps, as RFC 7643 section 7 describes one
func scimAttr(name, kind string, multi, required bool, uniqueness string, sub ...map[string]any) map[string]any {
	a := map[string]any{"name": name, "type": kind, "multiValued": multi, "required": required, "caseExact": false,
		"mutability": "readWrite", "returned": "default", "uniqueness": uniqueness}
	if len(sub) > 0 {
		a["subAttributes"] = sub
	}
	return a
}

//borgo:route GET /api/scim/v2/Schemas
func scimSchemas(w http.ResponseWriter, r *http.Request) {
	if _, ok := scimIn(w, r); !ok {
		return
	}
	str := func(name string) map[string]any { return scimAttr(name, "string", false, false, "none") }
	member := []map[string]any{str("value"), str("display")}
	schemas := []any{
		map[string]any{"schemas": []string{scim.SchemaSchema}, "id": scim.SchemaUser, "name": "User", "description": "A person of the workspace",
			"attributes": []any{
				scimAttr("userName", "string", false, true, "server"),
				str("externalId"),
				scimAttr("name", "complex", false, false, "none", str("formatted"), str("givenName"), str("familyName")),
				str("displayName"),
				scimAttr("emails", "complex", true, false, "none", str("value"), str("type"), scimAttr("primary", "boolean", false, false, "none")),
				scimAttr("active", "boolean", false, false, "none"),
				scimAttr("groups", "complex", true, false, "none", member...),
			},
			"meta": map[string]string{"resourceType": "Schema", "location": link(scimBase + "/Schemas/" + scim.SchemaUser)}},
		map[string]any{"schemas": []string{scim.SchemaSchema}, "id": scim.SchemaGroup, "name": "Group", "description": "A group of the workspace",
			"attributes": []any{
				scimAttr("displayName", "string", false, true, "server"),
				str("externalId"),
				scimAttr("members", "complex", true, false, "none", member...),
			},
			"meta": map[string]string{"resourceType": "Schema", "location": link(scimBase + "/Schemas/" + scim.SchemaGroup)}},
	}
	scimSend(w, http.StatusOK, scim.List{Schemas: []string{scim.SchemaList}, TotalResults: len(schemas), StartIndex: 1, ItemsPerPage: len(schemas), Resources: schemas})
}

// ---------------------------------------------------------------------------
// people

type scimPerson struct {
	id      string
	userID  int64
	p       scim.Person
	made    bool
	created time.Time
	updated time.Time
}

const scimPersonColumns = `s.id, s.user_id, s.external_id, s.user_name, s.email, s.given_name, s.family_name, s.display_name, s.active, s.made, s.created_at, s.updated_at`

type scanner interface{ Scan(dest ...any) error }

func scanSCIMPerson(row scanner) (scimPerson, error) {
	var s scimPerson
	err := row.Scan(&s.id, &s.userID, &s.p.ExternalID, &s.p.UserName, &s.p.Email, &s.p.GivenName, &s.p.FamilyName, &s.p.DisplayName,
		&s.p.Active, &s.made, &s.created, &s.updated)
	return s, err
}

func personByID(ctx context.Context, q querier, workspaceID int64, id string) (scimPerson, error) {
	s, err := scanSCIMPerson(q.QueryRowContext(ctx, `select `+scimPersonColumns+` from scim_users s where s.workspace_id = $1 and s.id = $2`, workspaceID, id))
	if errors.Is(err, sql.ErrNoRows) {
		return s, &scim.Error{Status: 404, Detail: "no such person here"}
	}
	return s, err
}

// the resource, as it is read back; with the groups they are in where it
// is one person asked for, not a page of them
func personJSON(ctx context.Context, workspaceID int64, s scimPerson, groups bool) (scim.User, error) {
	active := scim.Bool(s.p.Active)
	u := scim.User{
		Schemas: []string{scim.SchemaUser}, ID: s.id, ExternalID: s.p.ExternalID, UserName: s.p.UserName, DisplayName: s.p.DisplayName,
		Active: &active,
		Meta:   &scim.Meta{ResourceType: "User", Created: scimTime(s.created), LastModified: scimTime(s.updated), Location: link(scimBase + "/Users/" + s.id)},
	}
	if s.p.GivenName != "" || s.p.FamilyName != "" {
		u.Name = &scim.Name{GivenName: s.p.GivenName, FamilyName: s.p.FamilyName, Formatted: strings.TrimSpace(s.p.GivenName + " " + s.p.FamilyName)}
	}
	if s.p.Email != "" {
		u.Emails = []scim.Email{{Value: s.p.Email, Type: "work", Primary: true}}
	}
	if !groups {
		return u, nil
	}
	rows, err := db.DB.QueryContext(ctx,
		`select g.id, g.display_name from scim_groups g join user_group_members m on m.group_id = g.group_id
		  where g.workspace_id = $1 and m.user_id = $2 order by g.display_name`, workspaceID, s.userID)
	if err != nil {
		return u, err
	}
	defer rows.Close()
	for rows.Next() {
		var m scim.Member
		if err := rows.Scan(&m.Value, &m.Display); err != nil {
			return u, err
		}
		m.Ref = link(scimBase + "/Groups/" + m.Value)
		u.Groups = append(u.Groups, m)
	}
	return u, rows.Err()
}

// a filter's comparison, of what is kept of a person
func personMatches(c scim.Cond, s scimPerson) bool {
	switch c.Attr {
	case "username":
		return c.Matches(s.p.UserName)
	case "externalid":
		return c.Matches(s.p.ExternalID)
	case "id":
		return c.Matches(s.id)
	case "emails", "emails.value":
		return c.Matches(s.p.Email)
	case "displayname":
		return c.Matches(s.p.DisplayName)
	case "name.givenname":
		return c.Matches(s.p.GivenName)
	case "name.familyname":
		return c.Matches(s.p.FamilyName)
	case "active":
		return c.Matches(strconv.FormatBool(s.p.Active))
	}
	// an attribute piazza keeps nothing of is had by nobody
	return false
}

// the columns an eq on an attribute is asked of the database by
var scimEqColumns = map[string]string{
	"username": "s.user_name", "externalid": "s.external_id", "id": "s.id", "emails": "s.email", "emails.value": "s.email",
}

//borgo:route GET /api/scim/v2/Users
func scimListUsers(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	filter, err := scim.ParseFilter(q.Get("filter"))
	if err != nil {
		scimFail(w, err)
		return
	}
	start, count, err := scim.Paging(q.Get("startIndex"), q.Get("count"), scimPage, scimMostPage)
	if err != nil {
		scimFail(w, err)
		return
	}
	found, err := people(r.Context(), c, filter)
	if err == nil && len(found) == 0 {
		// somebody already in the workspace, whom the provider names for the
		// first time: theirs from now on, found as a provider looks before it
		// makes anybody
		found, err = adopt(r.Context(), c, filter)
	}
	if err != nil {
		scimFail(w, err)
		return
	}
	out := scim.List{Schemas: []string{scim.SchemaList}, TotalResults: len(found), StartIndex: start, Resources: []any{}}
	for i := start - 1; i < len(found) && len(out.Resources) < count; i++ {
		u, err := personJSON(r.Context(), c.workspace, found[i], false)
		if err != nil {
			scimFail(w, err)
			return
		}
		out.Resources = append(out.Resources, u)
	}
	out.ItemsPerPage = len(out.Resources)
	scimSend(w, http.StatusOK, out)
}

// people is everybody the filter finds: the eq comparisons the database
// can answer are asked of it, the rest compared here
func people(ctx context.Context, c scimCaller, filter scim.Filter) ([]scimPerson, error) {
	where := `s.workspace_id = $1`
	args := []any{c.workspace}
	var rest scim.Filter
	for _, cond := range filter {
		if col, ok := scimEqColumns[cond.Attr]; ok && cond.Op == "eq" {
			args = append(args, cond.Value)
			where += ` and lower(` + col + `) = lower($` + strconv.Itoa(len(args)) + `)`
			continue
		}
		rest = append(rest, cond)
	}
	rows, err := db.DB.QueryContext(ctx, `select `+scimPersonColumns+` from scim_users s where `+where+` order by s.created_at, s.id limit $`+strconv.Itoa(len(args)+1),
		append(args, scimMostMembers)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []scimPerson{}
	for rows.Next() {
		s, err := scanSCIMPerson(rows)
		if err != nil {
			return nil, err
		}
		keep := true
		for _, cond := range rest {
			keep = keep && personMatches(cond, s)
		}
		if keep {
			out = append(out, s)
		}
	}
	return out, rows.Err()
}

// adopt answers a filter that names an address - userName eq, emails eq -
// with somebody of the workspace who has it, inside or away, and whom no
// SCIM person here stands for yet. Active while inside.
func adopt(ctx context.Context, c scimCaller, filter scim.Filter) ([]scimPerson, error) {
	if len(filter) != 1 || filter[0].Op != "eq" {
		return nil, nil
	}
	cond := filter[0]
	address := strings.ToLower(strings.TrimSpace(cond.Value))
	if (cond.Attr != "username" && cond.Attr != "emails" && cond.Attr != "emails.value") || !emailRe.MatchString(address) || len(address) > 254 {
		return nil, nil
	}
	s, err := scanSCIMPerson(db.DB.QueryRowContext(ctx,
		`with found as (
		     select u.id, u.display_name, exists (select 1 from memberships m where m.workspace_id = $1 and m.user_id = u.id) as inside
		       from users u
		      where u.email = $2 and u.bot_of is null and not u.placeholder
		        and u.email_verified_at is not null
		        and (exists (select 1 from memberships m where m.workspace_id = $1 and m.user_id = u.id)
		             or exists (select 1 from memberships_away a where a.workspace_id = $1 and a.user_id = u.id and a.why <> 'unclaimed'))
		        and not exists (select 1 from scim_users x where x.workspace_id = $1 and x.user_id = u.id))
		 insert into scim_users as s (workspace_id, id, user_id, user_name, email, active)
		 select $1, $3, id, $4, $2, inside from found
		 on conflict do nothing
		 returning `+scimPersonColumns, c.workspace, address, scimID(), cond.Value))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	auditFrom(ctx, Event{Kind: "directory.linked", Workspace: c.workspace, Subject: s.userID, Target: "SCIM"})
	return []scimPerson{s}, nil
}

//borgo:route GET /api/scim/v2/Users/{id}
func scimReadUser(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	s, err := personByID(r.Context(), db.DB, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	u, err := personJSON(r.Context(), c.workspace, s, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	scimSend(w, http.StatusOK, u)
}

var scimUsername = regexp.MustCompile(`[^a-z0-9._-]+`)

// an account for somebody the provider names and nobody here has: no
// password, an address not yet verified, a username from the address
func scimAccount(ctx context.Context, tx *sql.Tx, address, shown string) (int64, error) {
	local := address[:strings.IndexByte(address, '@')]
	base := strings.Trim(scimUsername.ReplaceAllString(strings.ToLower(local), "-"), "-._")
	if len(base) < 2 {
		base = "member"
	}
	if len(base) > 24 {
		base = base[:24]
	}
	if shown == "" {
		shown = local
	}
	shown = clipRunes(shown, 60)
	for try := 0; try < 20; try++ {
		username := base
		if try > 0 {
			username = base + randomHex(2)
		}
		var id int64
		err := tx.QueryRowContext(ctx,
			`insert into users (email, username, display_name, hash) values ($1, $2, $3, '!')
			 on conflict (username) do nothing returning id`, address, username, shown).Scan(&id)
		if err == nil {
			return id, nil
		}
		if !errors.Is(err, sql.ErrNoRows) {
			return 0, err
		}
	}
	return 0, errors.New("no free username")
}

func clipRunes(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n])
}

const scimAddressTaken = "that address cannot be given to somebody new here: if they have an account on this server, invite them, and once they are in, the directory finds them"

// scimRoomFor is how many more people the workspace may hold, counting the
// ones its directory holds outside it - inactive, or not yet let in - as
// held: MAX_MEMBERS where it is set, scimMostMembers where it is not
func scimRoomFor(ctx context.Context, tx *sql.Tx, workspaceID int64) (int, error) {
	most := live().maxMembers
	if most == 0 {
		most = scimMostMembers
	}
	var n int
	err := tx.QueryRowContext(ctx,
		`select (select count(*) from memberships where workspace_id = $1)
		      + (select count(*) from scim_users s where s.workspace_id = $1
		          and not exists (select 1 from memberships m where m.workspace_id = $1 and m.user_id = s.user_id))`, workspaceID).Scan(&n)
	return max(most-n, 0), err
}

//borgo:route POST /api/scim/v2/Users
func scimCreateUser(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.User
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	p, err := scim.PersonOf(in)
	if err != nil {
		scimFail(w, err)
		return
	}
	address := p.Address()
	if !emailRe.MatchString(address) || len(address) > 254 {
		scimRefuse(w, http.StatusBadRequest, "invalidValue", "a person here has an address: in emails, or as the userName")
		return
	}
	ctx := r.Context()
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		scimFail(w, err)
		return
	}
	defer tx.Rollback()
	if err := lockRoles(ctx, tx, c.workspace); err != nil {
		scimFail(w, err)
		return
	}
	var taken bool
	if err := tx.QueryRowContext(ctx,
		`select exists (select 1 from scim_users where workspace_id = $1 and lower(user_name) = lower($2))`, c.workspace, p.UserName).Scan(&taken); err != nil {
		scimFail(w, err)
		return
	}
	if taken {
		scimRefuse(w, http.StatusConflict, "uniqueness", "somebody here has that userName already")
		return
	}
	var userID int64
	var other, inside, away, linked, confirmed bool
	err = tx.QueryRowContext(ctx,
		`select u.id, u.bot_of is not null or u.placeholder,
		        exists (select 1 from memberships m where m.workspace_id = $1 and m.user_id = u.id),
		        exists (select 1 from memberships_away a where a.workspace_id = $1 and a.user_id = u.id and a.why <> 'unclaimed'),
		        exists (select 1 from scim_users x where x.workspace_id = $1 and x.user_id = u.id),
		        u.email_verified_at is not null
		   from users u where u.email = $2`, c.workspace, address).Scan(&userID, &other, &inside, &away, &linked, &confirmed)
	made := false
	switch {
	case errors.Is(err, sql.ErrNoRows):
		if live().signups == "closed" && !instanceEmpty(ctx) {
			scimRefuse(w, http.StatusForbidden, "", "this server makes no new accounts (SIGNUPS is closed)")
			return
		}
		if !domainAllowed(address) {
			scimRefuse(w, http.StatusForbidden, "", "this server takes no accounts at that address's domain (SIGNUP_DOMAINS)")
			return
		}
		if userID, err = scimAccount(ctx, tx, address, p.Shown()); err != nil {
			scimFail(w, err)
			return
		}
		made = true
	case err != nil:
		scimFail(w, err)
		return
	case other || linked || !inside && !away:
		// an account of this server outside the workspace is not the
		// workspace's directory's to pull in; and the answer is the one for
		// an address the workspace holds already, so that a directory does
		// not learn who has an account on the server (attack round A14)
		scimRefuse(w, http.StatusConflict, "uniqueness", scimAddressTaken)
		return
	case !confirmed:
		// whoever typed the address into a form here may not be its owner:
		// the directory speaks for its owner only once they have confirmed
		// it (attack round A1)
		scimRefuse(w, http.StatusConflict, "uniqueness",
			"that address has an account in this workspace whose owner has not confirmed it yet: once they have, send it again")
		return
	}
	// everybody the directory holds and is not inside counts against the
	// workspace's room, an inactive person included: a directory does not
	// make accounts past what the workspace may hold (attack round A9)
	if !inside {
		if room, err := scimRoomFor(ctx, tx, c.workspace); err != nil {
			scimFail(w, err)
			return
		} else if room == 0 {
			scimRefuse(w, http.StatusConflict, "", "the workspace is full: it holds as many people as one may on this server")
			return
		}
	}
	s, err := scanSCIMPerson(tx.QueryRowContext(ctx,
		`insert into scim_users as s (workspace_id, id, user_id, external_id, user_name, email, given_name, family_name, display_name, active, made)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) returning `+scimPersonColumns,
		c.workspace, scimID(), userID, p.ExternalID, p.UserName, p.Email, p.GivenName, p.FamilyName, p.DisplayName, p.Active, made))
	if err != nil {
		scimFail(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		scimFail(w, err)
		return
	}
	if made {
		revalidateStats()
		auditFrom(ctx, Event{Kind: "directory.account", Workspace: c.workspace, Subject: userID, Target: "SCIM"})
	} else {
		auditFrom(ctx, Event{Kind: "directory.linked", Workspace: c.workspace, Subject: userID, Target: "SCIM"})
	}
	if _, err := settle(ctx, c.workspace, userID, false); err != nil && !errors.Is(err, errFull) {
		borgo.LogContext(ctx).Error("scim", "err", err)
	}
	u, err := personJSON(ctx, c.workspace, s, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	w.Header().Set("Location", u.Meta.Location)
	scimSend(w, http.StatusCreated, u)
}

// change writes what is kept of a person, and the shown name of an account
// the directory made, then applies the word to them
func (c scimCaller) change(ctx context.Context, s scimPerson, p scim.Person) (scimPerson, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return s, err
	}
	defer tx.Rollback()
	if !strings.EqualFold(p.UserName, s.p.UserName) {
		var taken bool
		if err := tx.QueryRowContext(ctx,
			`select exists (select 1 from scim_users where workspace_id = $1 and lower(user_name) = lower($2) and id <> $3)`,
			c.workspace, p.UserName, s.id).Scan(&taken); err != nil {
			return s, err
		}
		if taken {
			return s, &scim.Error{Status: 409, Type: "uniqueness", Detail: "somebody here has that userName already"}
		}
	}
	out, err := scanSCIMPerson(tx.QueryRowContext(ctx,
		`update scim_users s set external_id = $3, user_name = $4, email = $5, given_name = $6, family_name = $7, display_name = $8,
		        active = $9, updated_at = now()
		  where s.workspace_id = $1 and s.id = $2 returning `+scimPersonColumns,
		c.workspace, s.id, p.ExternalID, p.UserName, p.Email, p.GivenName, p.FamilyName, p.DisplayName, p.Active))
	if err != nil {
		return s, err
	}
	// the shown name of an account somebody had before is theirs; and of
	// one the directory made, only until its person has used it - signed
	// in, or confirmed the address: from then on the name is theirs too,
	// and shows in every workspace they are in (attack round A9)
	if shown := clipRunes(p.Shown(), 60); s.made && shown != "" {
		if _, err := tx.ExecContext(ctx,
			`update users set display_name = $2 where id = $1 and display_name <> $2
			    and email_verified_at is null
			    and not exists (select 1 from sessions where user_id = $1)
			    and not exists (select 1 from user_identities where user_id = $1)`, s.userID, shown); err != nil {
			return s, err
		}
	}
	if err := tx.Commit(); err != nil {
		return s, err
	}
	if _, err := settle(ctx, c.workspace, s.userID, false); err != nil && !errors.Is(err, errFull) {
		borgo.LogContext(ctx).Error("scim", "err", err)
	}
	return out, nil
}

//borgo:route PUT /api/scim/v2/Users/{id}
func scimReplaceUser(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.User
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	p, err := scim.PersonOf(in)
	if err != nil {
		scimFail(w, err)
		return
	}
	s, err := personByID(r.Context(), db.DB, c.workspace, r.PathValue("id"))
	if err == nil {
		s, err = c.change(r.Context(), s, p)
	}
	if err != nil {
		scimFail(w, err)
		return
	}
	u, err := personJSON(r.Context(), c.workspace, s, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	scimSend(w, http.StatusOK, u)
}

//borgo:route PATCH /api/scim/v2/Users/{id}
func scimPatchUser(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.Patch
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	ops, err := in.Ops()
	if err != nil {
		scimFail(w, err)
		return
	}
	s, err := personByID(r.Context(), db.DB, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	p, err := scim.ApplyToPerson(s.p, ops)
	if err == nil {
		s, err = c.change(r.Context(), s, p)
	}
	if err != nil {
		scimFail(w, err)
		return
	}
	u, err := personJSON(r.Context(), c.workspace, s, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	scimSend(w, http.StatusOK, u)
}

// A person deleted is put away, as one made inactive is, and is no SCIM
// person here any more: what they wrote stays, and the account with it.
//
//borgo:route DELETE /api/scim/v2/Users/{id}
func scimDeleteUser(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	s, err := personByID(ctx, db.DB, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	if _, err := db.DB.ExecContext(ctx, `update scim_users set active = false, updated_at = now() where workspace_id = $1 and id = $2`, c.workspace, s.id); err != nil {
		scimFail(w, err)
		return
	}
	if _, err := settle(ctx, c.workspace, s.userID, false); err != nil {
		scimFail(w, err)
		return
	}
	if _, err := db.DB.ExecContext(ctx, `delete from scim_users where workspace_id = $1 and id = $2`, c.workspace, s.id); err != nil {
		scimFail(w, err)
		return
	}
	// out of the workspace's groups the directory keeps, as the provider
	// takes them out of its own
	if _, err := db.DB.ExecContext(ctx,
		`delete from user_group_members m using scim_groups g where g.group_id = m.group_id and g.workspace_id = $1 and m.user_id = $2`,
		c.workspace, s.userID); err != nil {
		borgo.LogContext(ctx).Error("scim", "err", err)
	}
	auditFrom(ctx, Event{Kind: "directory.deleted", Workspace: c.workspace, Subject: s.userID, Target: "SCIM"})
	w.WriteHeader(http.StatusNoContent)
}

// ---------------------------------------------------------------------------
// groups

type scimGroupRow struct {
	id         string
	groupID    int64
	externalID string
	name       string
	created    time.Time
	updated    time.Time
}

const scimGroupColumns = `g.id, g.group_id, g.external_id, g.display_name, g.created_at, g.updated_at`

func scanGroup(row scanner) (scimGroupRow, error) {
	var g scimGroupRow
	err := row.Scan(&g.id, &g.groupID, &g.externalID, &g.name, &g.created, &g.updated)
	return g, err
}

func groupByID(ctx context.Context, q querier, workspaceID int64, id string) (scimGroupRow, error) {
	g, err := scanGroup(q.QueryRowContext(ctx, `select `+scimGroupColumns+` from scim_groups g where g.workspace_id = $1 and g.id = $2`, workspaceID, id))
	if errors.Is(err, sql.ErrNoRows) {
		return g, &scim.Error{Status: 404, Detail: "no such group here"}
	}
	return g, err
}

func groupJSON(ctx context.Context, workspaceID int64, g scimGroupRow, members bool) (scim.Group, error) {
	out := scim.Group{
		Schemas: []string{scim.SchemaGroup}, ID: g.id, ExternalID: g.externalID, DisplayName: g.name,
		Meta: &scim.Meta{ResourceType: "Group", Created: scimTime(g.created), LastModified: scimTime(g.updated), Location: link(scimBase + "/Groups/" + g.id)},
	}
	if !members {
		return out, nil
	}
	rows, err := db.DB.QueryContext(ctx,
		`select s.id, coalesce(nullif(s.display_name, ''), s.user_name) from user_group_members m
		   join scim_users s on s.user_id = m.user_id and s.workspace_id = $1
		  where m.group_id = $2 order by s.created_at, s.id`, workspaceID, g.groupID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	out.Members = []scim.Member{}
	for rows.Next() {
		var m scim.Member
		if err := rows.Scan(&m.Value, &m.Display); err != nil {
			return out, err
		}
		m.Ref = link(scimBase + "/Users/" + m.Value)
		out.Members = append(out.Members, m)
	}
	return out, rows.Err()
}

// whether a list asked to leave the members out, as Entra does
func withoutMembers(r *http.Request) bool {
	for _, a := range strings.Split(r.URL.Query().Get("excludedAttributes"), ",") {
		if strings.EqualFold(strings.TrimSpace(a), "members") {
			return true
		}
	}
	return false
}

//borgo:route GET /api/scim/v2/Groups
func scimListGroups(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	q := r.URL.Query()
	filter, err := scim.ParseFilter(q.Get("filter"))
	if err != nil {
		scimFail(w, err)
		return
	}
	start, count, err := scim.Paging(q.Get("startIndex"), q.Get("count"), scimPage, scimMostPage)
	if err != nil {
		scimFail(w, err)
		return
	}
	where := `g.workspace_id = $1`
	args := []any{c.workspace}
	for _, cond := range filter {
		args = append(args, cond.Value)
		n := `$` + strconv.Itoa(len(args))
		col := map[string]string{"displayname": "g.display_name", "externalid": "g.external_id", "id": "g.id"}[cond.Attr]
		switch {
		case col != "" && cond.Op == "eq":
			where += ` and lower(` + col + `) = lower(` + n + `)`
		case cond.Attr == "members" || cond.Attr == "members.value":
			// is this person in the group: how Entra asks before it adds them
			if cond.Op != "eq" {
				scimRefuse(w, http.StatusBadRequest, "invalidFilter", "members is compared with eq")
				return
			}
			where += ` and exists (select 1 from user_group_members m join scim_users s on s.user_id = m.user_id and s.workspace_id = g.workspace_id
			                        where m.group_id = g.group_id and s.id = ` + n + `)`
		case col != "" && (cond.Op == "sw" || cond.Op == "co" || cond.Op == "ew"):
			pattern := map[string]string{"sw": n + ` || '%'`, "co": `'%' || ` + n + ` || '%'`, "ew": `'%' || ` + n}[cond.Op]
			where += ` and lower(` + col + `) like lower(` + pattern + `)`
			args[len(args)-1] = likeEscape(cond.Value)
		default:
			scimRefuse(w, http.StatusBadRequest, "invalidFilter", "a group is found by displayName, externalId, id or members")
			return
		}
	}
	rows, err := db.DB.QueryContext(r.Context(), `select `+scimGroupColumns+` from scim_groups g where `+where+` order by g.created_at, g.id`, args...)
	if err != nil {
		scimFail(w, err)
		return
	}
	var all []scimGroupRow
	for rows.Next() {
		g, err := scanGroup(rows)
		if err != nil {
			rows.Close()
			scimFail(w, err)
			return
		}
		all = append(all, g)
	}
	rows.Close()
	out := scim.List{Schemas: []string{scim.SchemaList}, TotalResults: len(all), StartIndex: start, Resources: []any{}}
	members := !withoutMembers(r)
	for i := start - 1; i < len(all) && len(out.Resources) < count; i++ {
		g, err := groupJSON(r.Context(), c.workspace, all[i], members)
		if err != nil {
			scimFail(w, err)
			return
		}
		out.Resources = append(out.Resources, g)
	}
	out.ItemsPerPage = len(out.Resources)
	scimSend(w, http.StatusOK, out)
}

// a value said in a LIKE pattern as itself
func likeEscape(s string) string {
	return strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`).Replace(s)
}

//borgo:route GET /api/scim/v2/Groups/{id}
func scimReadGroup(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	g, err := groupByID(r.Context(), db.DB, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	out, err := groupJSON(r.Context(), c.workspace, g, !withoutMembers(r))
	if err != nil {
		scimFail(w, err)
		return
	}
	scimSend(w, http.StatusOK, out)
}

// a group's name, checked
func groupName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len(name) > maxGroupName || strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 || r == 0x7f }) {
		return "", &scim.Error{Status: 400, Type: "invalidValue", Detail: "displayName is 1 to 256 characters"}
	}
	return name, nil
}

var notHandle = regexp.MustCompile(`[^a-z0-9._-]+`)

// the handle a group of the provider's is called by after @: from its
// name, and another where that one is somebody's or another group's
func groupHandle(ctx context.Context, tx *sql.Tx, workspaceID int64, name string) (string, error) {
	base := strings.Trim(notHandle.ReplaceAllString(strings.ToLower(name), "-"), "-._")
	if len(base) > 26 {
		base = strings.Trim(base[:26], "-._")
	}
	if len(base) < 2 || base == "channel" || base == "here" {
		base = "group-" + base
	}
	for try := 0; try < 30; try++ {
		handle := base
		if try > 0 {
			handle = base + "-" + strconv.Itoa(try+1)
			if try > 10 {
				handle = base + "-" + randomHex(2)
			}
		}
		if !handleRe.MatchString(handle) {
			continue
		}
		var taken bool
		if err := tx.QueryRowContext(ctx,
			`select exists (select 1 from user_groups where workspace_id = $1 and handle = $2)
			     or exists (select 1 from users u join memberships m on m.user_id = u.id where m.workspace_id = $1 and u.username = $2)`,
			workspaceID, handle).Scan(&taken); err != nil {
			return "", err
		}
		if !taken {
			return handle, nil
		}
	}
	return "", errors.New("no free handle for the group")
}

// the accounts of the SCIM people these ids name in the workspace; an id
// that names nobody here is let go, as Okta may name somebody it has not
// pushed yet
func membersOf(ctx context.Context, q querier, workspaceID int64, ids []string) ([]int64, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if len(ids) > scimMostMembers {
		return nil, &scim.Error{Status: 400, Type: "tooMany", Detail: "that is more people than a group here holds"}
	}
	rows, err := q.QueryContext(ctx, `select user_id from scim_users where workspace_id = $1 and id = any($2)`, workspaceID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []int64
	for rows.Next() {
		var id int64
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out = append(out, id)
	}
	return out, rows.Err()
}

// regroup applies a change to a group's people and name, and hands back
// whose groups changed
func regroup(ctx context.Context, tx *sql.Tx, workspaceID int64, g scimGroupRow, ch scim.GroupChange) ([]int64, error) {
	touched := map[int64]bool{}
	note := func(rows *sql.Rows, err error) error {
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				return err
			}
			touched[id] = true
		}
		return rows.Err()
	}
	if ch.DisplayName != nil {
		name, err := groupName(*ch.DisplayName)
		if err != nil {
			return nil, err
		}
		var taken bool
		if err := tx.QueryRowContext(ctx,
			`select exists (select 1 from scim_groups where workspace_id = $1 and lower(display_name) = lower($2) and id <> $3)`,
			workspaceID, name, g.id).Scan(&taken); err != nil {
			return nil, err
		}
		if taken {
			return nil, &scim.Error{Status: 409, Type: "uniqueness", Detail: "a group here has that displayName already"}
		}
		if _, err := tx.ExecContext(ctx, `update scim_groups set display_name = $3 where workspace_id = $1 and id = $2`, workspaceID, g.id, name); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, `update user_groups set name = $2 where id = $1`, g.groupID, clipRunes(name, 60)); err != nil {
			return nil, err
		}
		// a rule that names the group by its name names it no more: whoever
		// is in it is settled again
		if err := note(tx.QueryContext(ctx, `select user_id from user_group_members where group_id = $1`, g.groupID)); err != nil {
			return nil, err
		}
	}
	if ch.ExternalID != nil {
		if len(*ch.ExternalID) > 256 {
			return nil, &scim.Error{Status: 400, Type: "invalidValue", Detail: "externalId is 256 characters at most"}
		}
		if _, err := tx.ExecContext(ctx, `update scim_groups set external_id = $3 where workspace_id = $1 and id = $2`, workspaceID, g.id, *ch.ExternalID); err != nil {
			return nil, err
		}
	}
	if ch.RemoveAll || ch.Members != nil {
		if err := note(tx.QueryContext(ctx, `delete from user_group_members where group_id = $1 returning user_id`, g.groupID)); err != nil {
			return nil, err
		}
	}
	add := ch.Add
	if ch.Members != nil {
		add = append(add, *ch.Members...)
	}
	in, err := membersOf(ctx, tx, workspaceID, add)
	if err != nil {
		return nil, err
	}
	if len(in) > 0 {
		if err := note(tx.QueryContext(ctx,
			`insert into user_group_members (group_id, user_id) select $1, unnest($2::bigint[]) on conflict do nothing returning user_id`, g.groupID, in)); err != nil {
			return nil, err
		}
	}
	out, err := membersOf(ctx, tx, workspaceID, ch.Remove)
	if err != nil {
		return nil, err
	}
	if len(out) > 0 {
		if err := note(tx.QueryContext(ctx,
			`delete from user_group_members where group_id = $1 and user_id = any($2) returning user_id`, g.groupID, out)); err != nil {
			return nil, err
		}
	}
	var n int
	if err := tx.QueryRowContext(ctx, `select count(*) from user_group_members where group_id = $1`, g.groupID).Scan(&n); err != nil {
		return nil, err
	}
	if n > scimMostMembers {
		return nil, &scim.Error{Status: 400, Type: "tooMany", Detail: "that is more people than a group here holds"}
	}
	if _, err := tx.ExecContext(ctx, `update scim_groups set updated_at = now() where workspace_id = $1 and id = $2`, workspaceID, g.id); err != nil {
		return nil, err
	}
	people := make([]int64, 0, len(touched))
	for id := range touched {
		people = append(people, id)
	}
	return people, nil
}

// regrouped tells the workspace its groups moved, and - where it has rules,
// which may name the group - settles whoever moved, after the answer
func regrouped(c scimCaller, people []int64) {
	workspaceChanged(c.workspace, c.slug)
	if len(people) == 0 {
		return
	}
	var rules bool
	if err := db.DB.QueryRow(`select exists (select 1 from directory_rules where workspace_id = $1)`, c.workspace).Scan(&rules); err != nil || !rules {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
		defer cancel()
		for _, id := range people {
			if _, err := settle(ctx, c.workspace, id, false); err != nil && !errors.Is(err, errFull) {
				borgo.LogContext(ctx).Error("scim", "err", err)
			}
		}
	}()
}

//borgo:route POST /api/scim/v2/Groups
func scimCreateGroup(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.Group
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	name, err := groupName(in.DisplayName)
	if err != nil {
		scimFail(w, err)
		return
	}
	if len(in.ExternalID) > 256 {
		scimRefuse(w, http.StatusBadRequest, "invalidValue", "externalId is 256 characters at most")
		return
	}
	ctx := r.Context()
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		scimFail(w, err)
		return
	}
	defer tx.Rollback()
	// the groups of a workspace are made one at a time, and counted
	if err := lockRoles(ctx, tx, c.workspace); err != nil {
		scimFail(w, err)
		return
	}
	var taken bool
	var n int
	if err := tx.QueryRowContext(ctx,
		`select exists (select 1 from scim_groups where workspace_id = $1 and lower(display_name) = lower($2)),
		        (select count(*) from scim_groups where workspace_id = $1)`, c.workspace, name).Scan(&taken, &n); err != nil {
		scimFail(w, err)
		return
	}
	if taken {
		scimRefuse(w, http.StatusConflict, "uniqueness", "a group here has that displayName already")
		return
	}
	if n >= scimMostGroups {
		scimRefuse(w, http.StatusConflict, "tooMany", "a workspace holds "+strconv.Itoa(scimMostGroups)+" groups of its directory at most")
		return
	}
	handle, err := groupHandle(ctx, tx, c.workspace, name)
	if err != nil {
		scimFail(w, err)
		return
	}
	var groupID int64
	if err := tx.QueryRowContext(ctx,
		`insert into user_groups (workspace_id, handle, name) values ($1, $2, $3) returning id`, c.workspace, handle, clipRunes(name, 60)).Scan(&groupID); err != nil {
		scimFail(w, err)
		return
	}
	g, err := scanGroup(tx.QueryRowContext(ctx,
		`insert into scim_groups as g (workspace_id, id, group_id, external_id, display_name) values ($1, $2, $3, $4, $5) returning `+scimGroupColumns,
		c.workspace, scimID(), groupID, strings.TrimSpace(in.ExternalID), name))
	if err != nil {
		scimFail(w, err)
		return
	}
	ids := make([]string, 0, len(in.Members))
	for _, m := range in.Members {
		ids = append(ids, strings.TrimSpace(m.Value))
	}
	people, err := regroup(ctx, tx, c.workspace, g, scim.GroupChange{Add: ids})
	if err != nil {
		scimFail(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		scimFail(w, err)
		return
	}
	auditFrom(ctx, Event{Kind: "directory.group-made", Workspace: c.workspace, Target: "@" + handle})
	regrouped(c, people)
	out, err := groupJSON(ctx, c.workspace, g, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	w.Header().Set("Location", out.Meta.Location)
	scimSend(w, http.StatusCreated, out)
}

// changeGroup applies a change to one group, and answers with it
func (c scimCaller) changeGroup(w http.ResponseWriter, r *http.Request, ch scim.GroupChange) {
	ctx := r.Context()
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		scimFail(w, err)
		return
	}
	defer tx.Rollback()
	g, err := groupByID(ctx, tx, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	// one change of a group at a time
	if _, err := tx.ExecContext(ctx, `select 1 from scim_groups where workspace_id = $1 and id = $2 for update`, c.workspace, g.id); err != nil {
		scimFail(w, err)
		return
	}
	people, err := regroup(ctx, tx, c.workspace, g, ch)
	if err != nil {
		scimFail(w, err)
		return
	}
	if err := tx.Commit(); err != nil {
		scimFail(w, err)
		return
	}
	regrouped(c, people)
	if g, err = groupByID(ctx, db.DB, c.workspace, g.id); err != nil {
		scimFail(w, err)
		return
	}
	out, err := groupJSON(ctx, c.workspace, g, true)
	if err != nil {
		scimFail(w, err)
		return
	}
	scimSend(w, http.StatusOK, out)
}

//borgo:route PUT /api/scim/v2/Groups/{id}
func scimReplaceGroup(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.Group
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	ids := make([]string, 0, len(in.Members))
	for _, m := range in.Members {
		ids = append(ids, strings.TrimSpace(m.Value))
	}
	external := strings.TrimSpace(in.ExternalID)
	c.changeGroup(w, r, scim.GroupChange{DisplayName: &in.DisplayName, ExternalID: &external, Members: &ids})
}

//borgo:route PATCH /api/scim/v2/Groups/{id}
func scimPatchGroup(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	var in scim.Patch
	if err := scimBody(r, &in); err != nil {
		scimFail(w, err)
		return
	}
	ops, err := in.Ops()
	if err != nil {
		scimFail(w, err)
		return
	}
	ch, err := scim.ApplyToGroup(ops)
	if err != nil {
		scimFail(w, err)
		return
	}
	c.changeGroup(w, r, ch)
}

// A group deleted is the workspace's group gone with it. Its people stay
// in the workspace; a rule that named it lets nobody in through it now.
//
//borgo:route DELETE /api/scim/v2/Groups/{id}
func scimDeleteGroup(w http.ResponseWriter, r *http.Request) {
	c, ok := scimIn(w, r)
	if !ok {
		return
	}
	ctx := r.Context()
	g, err := groupByID(ctx, db.DB, c.workspace, r.PathValue("id"))
	if err != nil {
		scimFail(w, err)
		return
	}
	var people []int64
	rows, err := db.DB.QueryContext(ctx, `delete from user_group_members where group_id = $1 returning user_id`, g.groupID)
	if err != nil {
		scimFail(w, err)
		return
	}
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			people = append(people, id)
		}
	}
	rows.Close()
	var handle string
	if err := db.DB.QueryRowContext(ctx, `delete from user_groups where id = $1 and workspace_id = $2 returning handle`, g.groupID, c.workspace).Scan(&handle); err != nil {
		scimFail(w, err)
		return
	}
	auditFrom(ctx, Event{Kind: "directory.group-removed", Workspace: c.workspace, Target: "@" + handle})
	regrouped(c, people)
	w.WriteHeader(http.StatusNoContent)
}
