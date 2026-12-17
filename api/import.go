package api

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/LuigiDavideMicca/borgo"
	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/access"
	"piazza/archive"
	"piazza/db"
	"piazza/slackhook"
)

// An import reads an archive - piazza's own, Slack's export, Mattermost's
// bulk export or DiscordChatExporter's JSON of a Discord server - and makes a
// new workspace of it, in one transaction: it is all there, or none of it is
// and the files it had stored are taken away again. Nothing in the archive is
// believed: every name is a name and never a path, every role, kind and
// length is checked as the routes that write the same rows check it, and
// what is too big for this server - a file over MAX_UPLOAD_MB, the files past
// MAX_STORAGE_MB, the people past MAX_MEMBERS - is left out and counted.
//
// People. The one importing is themselves wherever the archive names their
// address. An instance admin's import finds everybody else by address among
// this server's accounts. Whoever is not found - and, in an import by
// somebody who is not an instance admin, everybody else - is given a
// placeholder: an account nobody signs in to, away from the workspace, that
// keeps what they wrote under their name until an invite written for it
// hands it to whoever accepts that invite. An import that could put a
// stranger's existing account into a workspace, or make it seem to have said
// what it never said, would be an import nobody should be allowed to run.

// the limits of what an archive may be made of
func archiveLimits() archive.Limits {
	return archive.Limits{
		Entries: 500_000,
		Total:   10 * live().importMaxBytes,
		Entry:   max(live().maxUploadBytes, 256<<20),
	}
}

func runImport(ctx context.Context, j jobs.Job) error {
	var p transferJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if !transferIDRe.MatchString(p.ID) {
		return jobs.Permanent(errors.New("not a transfer"))
	}
	var t importTask
	err := db.DB.QueryRowContext(ctx,
		`update transfers set state = 'running', progress = '{}', updated_at = now()
		  where id = $1 and kind <> 'export' and state in ('waiting', 'running') and expires_at > now()
		 returning id, kind, user_id, address, name, team`, p.ID).Scan(&t.id, &t.kind, &t.userID, &t.address, &t.name, &t.team)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	path := transferPath(t.id)
	report, err := t.run(ctx, path)
	if ctx.Err() != nil && err != nil {
		// stopped by a shutdown: the queue gives it back, and it begins
		// again from the start on the next run
		return err
	}
	if err != nil {
		var said refusal
		why := "the import could not be finished: nothing of it was kept"
		if errors.As(err, &said) {
			why = said.words
		} else {
			borgo.LogContext(ctx).Error(fmt.Sprintf("import %s", t.id), "err", err)
		}
		transferFailed(t.id, why)
		removeQuietly(path)
		return nil
	}
	raw, _ := json.Marshal(report)
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx),
		`update transfers set state = 'done', report = $2, workspace_id = (select id from workspaces where slug = $3), updated_at = now() where id = $1`,
		t.id, raw, report.Workspace); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("import %s", t.id), "err", err)
	}
	removeQuietly(path)
	return nil
}

// refusal is a reason an import stops that its page says in words: the
// archive is not one, or is not what it says
type refusal struct{ words string }

func (r refusal) Error() string { return r.words }

func refused(words string) error { return refusal{words} }

type importTask struct {
	id, kind, address, name string
	// the Mattermost team or Discord server named, "" for the reader's choice
	team   string
	userID int64
}

// what each kind of import is brought in from, as the record says it
var importSources = map[string]string{"import": "piazza", "slack": "Slack", "mattermost": "Mattermost", "discord": "Discord"}

func (t *importTask) run(ctx context.Context, path string) (*TransferReport, error) {
	// a token given for Slack's files is taken first, whatever happens next:
	// it is never held past the job that was started with it
	token, _ := takeSlackToken(t.id)
	z, err := archive.Open(path, archiveLimits())
	switch {
	case errors.Is(err, archive.ErrNotZip):
		return nil, refused("the file is not a zip archive")
	case errors.Is(err, archive.ErrUnsafe):
		return nil, refused("the archive names files outside itself: it is not one this server opens")
	case errors.Is(err, archive.ErrTooBig):
		return nil, refused("the archive unpacks to more than this server takes")
	case err != nil:
		return nil, err
	}
	defer z.Close()
	var src archive.Source
	switch t.kind {
	case "import":
		if !archive.IsPiazza(z) {
			return nil, refused("this is not a workspace exported from piazza")
		}
		src, err = archive.ReadPiazza(z)
	case "mattermost":
		if !archive.IsMattermost(z) {
			return nil, refused("this is not Mattermost's bulk export: it has no import.jsonl")
		}
		// a spool left by a run a restart cut off is that run's, and goes
		spool := filepath.Join(transferDir(), t.id+".scratch-posts")
		os.Remove(spool)
		src, err = archive.ReadMattermost(z, t.team, spool)
	case "discord":
		if !archive.IsDiscord(z) {
			return nil, refused("this is not a DiscordChatExporter export: no file in it is a channel exported as JSON")
		}
		src, err = archive.ReadDiscord(z, t.team)
	default:
		if !archive.IsSlack(z) {
			return nil, refused("this is not a workspace exported from Slack: it has no users.json and channels.json")
		}
		src, err = archive.ReadSlack(z)
	}
	if err != nil {
		return nil, archiveError(err)
	}
	if c, ok := src.(io.Closer); ok {
		defer c.Close()
	}
	var who struct {
		email string
		admin bool
	}
	if err := db.DB.QueryRowContext(ctx, `select email from users where id = $1 and suspended_at is null`, t.userID).Scan(&who.email); err != nil {
		return nil, refused("the account that began this import is no longer here")
	}
	who.admin = isInstanceAdmin(ctx, t.userID)
	// asked again when it runs: an admin may have stopped being one
	if why, err := cannotImport(ctx, t.userID); err != nil || why != "" {
		return nil, refused("you may no longer bring a workspace in on this server")
	}

	// Slack's files are fetched before the transaction begins: no
	// connection of the pool waits on Slack's servers
	var early skipList
	if f, ok := src.(archive.Fetchable); ok && t.kind == "slack" {
		if token != "" {
			fetched, err := t.fetchSlackFiles(ctx, f, token, func(code string, n int) { early.add(code, n) })
			if err != nil {
				return nil, err
			}
			if fetched != nil {
				defer fetched.remove()
				f.UseFetched(fetched)
			}
		}
	}
	token = ""

	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	in := &importer{ctx: ctx, tx: tx, src: src, m: src.Manifest(), task: t, myEmail: strings.ToLower(who.email), admin: who.admin,
		people: map[string]int64{}, usernames: map[string]string{}, rooms: map[string]int64{}, slugs: map[string]string{},
		named: map[string]int64{}, takenSlugs: map[string]bool{}}
	in.report.Skipped = []archive.Skip{}
	in.skipped = early
	ok := false
	defer func() {
		if !ok {
			tx.Rollback()
			for _, key := range in.saved {
				uploads.Remove(key)
			}
			for _, key := range in.savedEmoji {
				emojiFiles.Remove(key)
			}
		}
	}()
	if err := in.fill(); err != nil {
		return nil, archiveError(err)
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	ok = true
	// the small copies of the pictures, as for any upload
	for _, key := range in.pictures {
		thumbsLater(ctx, key)
	}
	// and the words of the files that have some, for search
	for _, key := range in.readable {
		wordsLater(ctx, key)
	}
	for _, s := range src.Skipped() {
		in.skip(s.Code, s.Count)
	}
	in.report.Skipped = in.skipped.list()
	revalidateStats()
	userChanged(t.userID, in.report.Workspace)
	auditFrom(context.WithoutCancel(ctx), Event{Kind: "import.workspace", Actor: t.userID, ActorName: "@" + nameOf(ctx, t.userID),
		Workspace: in.ws, Target: "/w/" + in.report.Workspace + " from " + importSources[t.kind]})
	return &in.report, nil
}

// what went wrong with an archive, said as its page says it
func archiveError(err error) error {
	var r refusal
	var format archive.FormatError
	switch {
	case errors.As(err, &r):
		return err
	case errors.As(err, &format):
		return refused(format.Words)
	case errors.Is(err, archive.ErrTooBig):
		return refused("the archive unpacks to more than this server takes")
	case errors.Is(err, archive.ErrUnsafe):
		return refused("the archive names files outside itself: it is not one this server opens")
	case errors.Is(err, archive.ErrMissing):
		return refused("the archive is missing a file it needs")
	}
	// the readers' own words for a file that does not read as what it is
	if strings.Contains(err.Error(), "is not what it should be") {
		return refused("a file in the archive is not what it should be")
	}
	return err
}

type importer struct {
	ctx  context.Context
	tx   *sql.Tx
	src  archive.Source
	m    *archive.Manifest
	task *importTask
	// the one importing: their address, and whether they run this server
	myEmail string
	admin   bool
	ws      int64
	// what the archive's refs are here
	people    map[string]int64
	usernames map[string]string
	rooms     map[string]int64
	slugs     map[string]string
	// the workspace's own roles, by name
	roles map[string]int64
	// a placeholder for whoever the archive has only a name for
	named      map[string]int64
	takenSlugs map[string]bool
	// people inside now, against MAX_MEMBERS
	inside int
	// bytes of files kept, against MAX_STORAGE_MB
	stored     int64
	saved      []string
	pictures   []string
	readable   []string
	savedEmoji []string
	// the names of the emoji brought: a reaction may be one of them
	emojiNames map[string]bool
	// the sections made of Discord's categories, by their name in lower
	// case, and how many rooms each holds so far
	sections     map[string]int64
	sectionRooms map[int64]int
	report       TransferReport
	skipped      skipList
	progress     TransferProgress
}

// what was left out, by the word the page says it with
type skipList struct {
	order []string
	n     map[string]int
}

func (s *skipList) add(code string, n int) {
	if n <= 0 {
		return
	}
	if s.n == nil {
		s.n = map[string]int{}
	}
	if _, seen := s.n[code]; !seen {
		s.order = append(s.order, code)
	}
	s.n[code] += n
}

func (s *skipList) list() []archive.Skip {
	out := []archive.Skip{}
	for _, code := range s.order {
		out = append(out, archive.Skip{Code: code, Count: s.n[code]})
	}
	return out
}

func (in *importer) skip(code string, n int) { in.skipped.add(code, n) }

// the names the archive's refs have here, for a Slack message's mentions
func (in *importer) Person(ref string) string { return in.usernames[ref] }
func (in *importer) Room(ref string) string   { return in.slugs[ref] }

func (in *importer) exec(query string, args ...any) error {
	_, err := in.tx.ExecContext(in.ctx, query, args...)
	return err
}

func (in *importer) fill() error {
	ctx, tx := in.ctx, in.tx
	if len(in.m.Rooms) > 20_000 || len(in.m.People) > 100_000 || len(in.m.Groups) > 2_000 {
		return refused("the archive holds more rooms or people than one workspace here does")
	}
	err := tx.QueryRowContext(ctx,
		`insert into workspaces (slug, name) values ($1, $2) returning id`, in.task.address, in.task.name).Scan(&in.ws)
	if isUnique(err, "workspaces_slug_key") {
		return refused("that address was taken while the archive was on its way: begin again with another")
	}
	if err != nil {
		return err
	}
	in.report.Workspace = in.task.address
	if err := in.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`, in.ws, in.task.userID); err != nil {
		return err
	}
	in.inside = 1
	if d := in.m.RetentionDays; d >= 1 && d <= 3650 {
		if err := in.exec(`update workspaces set retention_days = $2 where id = $1`, in.ws, d); err != nil {
			return err
		}
	}
	// the rules beside it, each taken only if it is one piazza would set
	if !validDays(in.m.RetentionDMDays, 0) {
		in.m.RetentionDMDays = nil
	}
	if !validDays(in.m.RetentionFileDays, 1) {
		in.m.RetentionFileDays = nil
	}
	if !validDays(in.m.RetentionVoiceDays, 1) {
		in.m.RetentionVoiceDays = nil
	}
	if err := in.exec(`update workspaces set retention_dm_days = $2, retention_file_days = $3, retention_voice_days = $4 where id = $1`,
		in.ws, in.m.RetentionDMDays, in.m.RetentionFileDays, in.m.RetentionVoiceDays); err != nil {
		return err
	}
	for perm, level := range in.m.Permissions {
		known := false
		for _, p := range access.All {
			known = known || string(p) == perm
		}
		if !known || (level != "members" && level != "admins") {
			continue
		}
		if err := in.exec(`insert into workspace_permissions (workspace_id, permission, level) values ($1, $2, $3) on conflict do nothing`, in.ws, perm, level); err != nil {
			return err
		}
	}
	if err := in.bringPeople(); err != nil {
		return err
	}
	if err := in.bringGroups(); err != nil {
		return err
	}
	if err := in.bringEmoji(); err != nil {
		return err
	}
	if err := in.bringRooms(); err != nil {
		return err
	}
	if err := in.bringRoles(); err != nil {
		return err
	}
	if err := in.bringDirectory(); err != nil {
		return err
	}
	for i := range in.m.Rooms {
		if err := in.bringMessages(&in.m.Rooms[i]); err != nil {
			return err
		}
		in.progress.RoomsDone++
		progressed(in.task.id, in.progress)
	}
	return nil
}

// ---------------------------------------------------------------------------
// people

func (in *importer) bringPeople() error {
	seen := map[string]bool{}
	for i := range in.m.People {
		p := &in.m.People[i]
		if !archive.ValidRef(p.Ref) || seen[p.Ref] {
			continue
		}
		seen[p.Ref] = true
		in.report.People++
		role := Role(p.Role)
		if _, known := roleRank[role]; !known {
			role = RoleMember
		}
		until := p.Until
		if role != RoleGuest {
			until = nil
		}
		away := p.Away
		if until != nil && !until.After(time.Now()) {
			away = "expired"
		}
		email := strings.ToLower(strings.TrimSpace(p.Email))
		if !emailRe.MatchString(email) || len(email) > 254 {
			email = ""
		}

		// the one importing is themselves, and owns what they import
		if email != "" && email == in.myEmail {
			in.people[p.Ref] = in.task.userID
			in.usernames[p.Ref] = nameOf(in.ctx, in.task.userID)
			in.report.Matched++
			continue
		}
		// an instance admin's import finds the accounts this server has
		if in.admin && email != "" && !p.Bot {
			var id int64
			var username string
			err := in.tx.QueryRowContext(in.ctx,
				`select id, username from users where email = $1 and not placeholder and bot_of is null`, email).Scan(&id, &username)
			if err == nil {
				in.people[p.Ref], in.usernames[p.Ref] = id, username
				in.report.Matched++
				if err := in.seat(id, role, until, away); err != nil {
					return err
				}
				continue
			}
			if !errors.Is(err, sql.ErrNoRows) {
				return err
			}
		}
		id, username, err := in.placeholder(p.Username, p.DisplayName, email, p.Bio, p.Timezone)
		if err != nil {
			return err
		}
		in.people[p.Ref], in.usernames[p.Ref] = id, username
		in.report.Placeholders++
		if err := in.awayAs(id, role, until, "unclaimed"); err != nil {
			return err
		}
	}
	return nil
}

// seat puts an account that exists into the workspace: inside, unless the
// archive says it was away or the workspace is full
func (in *importer) seat(userID int64, role Role, until *time.Time, away string) error {
	if away == "" || away == "unclaimed" || away == "left" {
		if away == "left" {
			// they had left: what they wrote is theirs, the workspace is not
			return nil
		}
		if live().maxMembers > 0 && in.inside >= live().maxMembers {
			in.skip("members-full", 1)
			return in.awayAs(userID, role, until, "deactivated")
		}
		in.inside++
		return in.exec(`insert into memberships (workspace_id, user_id, role, until) values ($1, $2, $3, $4) on conflict do nothing`,
			in.ws, userID, string(role), until)
	}
	// put away by the identity provider: the directory brought with the
	// workspace may bring them back, as it would have where it was
	if away != "expired" && !(away == "directory" && in.m.Directory != nil) {
		away = "deactivated"
	}
	return in.awayAs(userID, role, until, away)
}

func (in *importer) awayAs(userID int64, role Role, until *time.Time, why string) error {
	return in.exec(`insert into memberships_away (workspace_id, user_id, role, created_at, until, why)
	                values ($1, $2, $3, now(), $4, $5) on conflict do nothing`, in.ws, userID, string(role), until, why)
}

var usernameChars = regexp.MustCompile(`[^a-z0-9._-]+`)

// placeholder makes the account of somebody the archive names and this
// server does not know, under the username they had, or one near it
func (in *importer) placeholder(username, display, email, bio, timezone string) (int64, string, error) {
	base := strings.Trim(usernameChars.ReplaceAllString(strings.ToLower(clean(username)), "-"), "-._")
	if len(base) > 24 {
		base = base[:24]
	}
	if len(base) < 2 {
		base = "someone"
	}
	display = archive.Clip(clean(display), 60)
	if display == "" {
		display = base
	}
	bio = archive.Clip(clean(bio), 300)
	timezone = archive.Clip(clean(timezone), 64)
	if _, err := time.LoadLocation(timezone); err != nil {
		timezone = ""
	}
	for try := 0; try < 30; try++ {
		name := base
		if try > 0 {
			name = base + "-" + strconv.Itoa(try+1)
			if try > 10 {
				name = base + "-" + randomHex(3)
			}
		}
		if !usernameRe.MatchString(name) {
			continue
		}
		var id int64
		err := in.tx.QueryRowContext(in.ctx,
			`insert into users (email, username, display_name, hash, bio, timezone, placeholder, claim_email, suspended_at)
			 values ($1, $2, $3, '!', $4, $5, true, $6, now())
			 on conflict do nothing returning id`,
			"unclaimed-"+randomHex(12)+"@placeholder.invalid", name, display, bio, timezone, email).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			continue
		}
		return id, name, err
	}
	return 0, "", errors.New("no username was free for a placeholder")
}

// somebody the archive has a name for and nothing else - a bot of Slack's
// that posted as "deploys" - is one placeholder per name
func (in *importer) byName(name string) (int64, error) {
	name = archive.Clip(clean(name), 60)
	if name == "" {
		return 0, nil
	}
	if id, ok := in.named[name]; ok {
		return id, nil
	}
	id, _, err := in.placeholder(name, name, "", "", "")
	if err != nil {
		return 0, err
	}
	in.named[name] = id
	in.report.Placeholders++
	if err := in.awayAs(id, RoleMember, nil, "unclaimed"); err != nil {
		return 0, err
	}
	return id, nil
}

// clean is a text with nothing in it a database or a page would trip on: a
// NUL, or bytes that are not UTF-8
func clean(s string) string {
	if !utf8.ValidString(s) {
		s = strings.ToValidUTF8(s, "�")
	}
	return strings.ReplaceAll(s, "\x00", "")
}

// ---------------------------------------------------------------------------
// the identity provider's

// a SCIM id as piazza makes them (scimID): 32 hex digits
var scimIDRe = regexp.MustCompile(`^[a-f0-9]{32}$`)

// bringDirectory takes what the identity provider decided where the
// workspace was: the rules, with their rooms and writers as they are here;
// the owner's word; what the directory gave whom; and the people and groups
// it holds over SCIM, under the ids the provider knows, so that once an
// owner makes a SCIM token here and the provider is pointed at it, it goes
// on where it was. Each is taken only as piazza would have made it, and
// what is not is passed over and counted. No token comes with it: the
// report says how many the workspace had, to be made again.
// bringRoles brings the roles the workspace named for itself, each with the
// capabilities piazza knows of, given to whoever came in as a member or an
// admin; and the moderators of each room, among its readers. A guest holds
// none of either.
func (in *importer) bringRoles() error {
	in.roles = map[string]int64{}
	for _, role := range in.m.Roles {
		name := strings.TrimSpace(role.Name)
		if len(in.roles) >= maxRoles || name == "" || utf8.RuneCountInString(name) > maxRoleNameLen || strings.ContainsFunc(name, unicode.IsControl) {
			in.skip("roles", 1)
			continue
		}
		if _, dupe := in.roles[strings.ToLower(name)]; dupe {
			in.skip("roles", 1)
			continue
		}
		var id int64
		if err := in.tx.QueryRowContext(in.ctx,
			`insert into workspace_roles (workspace_id, name, capabilities) values ($1, $2, $3) returning id`,
			in.ws, name, orderedCapabilities(role.Capabilities)).Scan(&id); err != nil {
			return err
		}
		in.roles[strings.ToLower(name)] = id
		for _, h := range role.People {
			user, ok := in.people[h.Person]
			if !ok {
				continue
			}
			source := "hand"
			if h.Source == "directory" {
				source = "directory"
			}
			if err := in.exec(
				`insert into member_roles (workspace_id, user_id, role_id, source)
				 select $1, $2, $3, $4 where exists (
				   select 1 from memberships where workspace_id = $1 and user_id = $2 and role <> 'guest'
				   union all select 1 from memberships_away where workspace_id = $1 and user_id = $2 and role <> 'guest')
				 on conflict do nothing`, in.ws, user, id, source); err != nil {
				return err
			}
		}
	}
	for _, r := range in.m.Rooms {
		room, ok := in.rooms[r.Ref]
		if !ok || r.Kind == "dm" {
			continue
		}
		for _, ref := range r.Moderators {
			user, ok := in.people[ref]
			if !ok {
				continue
			}
			if err := in.exec(
				`insert into channel_moderators (channel_id, user_id, named_by)
				 select c.id, $2, $3 from channels c join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2
				  where c.id = $1 and mem.role <> 'guest'
				    and (c.kind = 'public' or exists (select 1 from channel_members cm where cm.channel_id = c.id and cm.user_id = $2))
				 on conflict do nothing`, room, user, in.task.userID); err != nil {
				return err
			}
		}
	}
	return nil
}

func (in *importer) bringDirectory() error {
	d := in.m.Directory
	if d == nil {
		return nil
	}
	if d.Tokens > 0 {
		in.skip("scim-tokens", min(d.Tokens, maxSCIMTokens))
	}
	if d.Decides {
		if err := in.exec(`update workspaces set directory_decides = true where id = $1`, in.ws); err != nil {
			return err
		}
	}
	rules := 0
	for _, r := range d.Rules {
		group := strings.TrimSpace(r.Group)
		role := Role(r.Role)
		if rules >= maxRules || group == "" || len(group) > maxGroupName || strings.ContainsFunc(group, unicode.IsControl) ||
			(role != "" && role != RoleAdmin && role != RoleMember && role != RoleGuest) {
			in.skip("directory", 1)
			continue
		}
		rooms := []int64{}
		for _, ref := range r.Rooms {
			if id, ok := in.rooms[ref]; ok && !slices.Contains(rooms, id) && len(rooms) < maxInviteRooms {
				rooms = append(rooms, id)
			}
		}
		// the rooms are checked by the hand that wrote the rule when it is
		// applied: its writer, where the archive names them, or the owner
		// who brings the workspace in
		by := in.task.userID
		if id, ok := in.people[r.CreatedBy]; ok {
			by = id
		}
		// the roles of the workspace's own it gives, as far as they came too
		roles := []int64{}
		for _, name := range r.Roles {
			if id, ok := in.roles[strings.ToLower(name)]; ok && !slices.Contains(roles, id) {
				roles = append(roles, id)
			}
		}
		var id int64
		err := in.tx.QueryRowContext(in.ctx,
			`insert into directory_rules (workspace_id, group_name, role, rooms, created_by, custom_roles) values ($1, $2, nullif($3, ''), $4, $5, $6)
			 on conflict (workspace_id, lower(group_name)) do nothing returning id`, in.ws, group, string(role), rooms, by, roles).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			in.skip("directory", 1)
			continue
		}
		if err != nil {
			return err
		}
		rules++
	}
	for _, g := range d.Granted {
		user, ok := in.people[g.Person]
		if !ok || (g.Role != "admin" && g.Role != "member" && g.Role != "guest") {
			continue
		}
		if err := in.exec(`insert into directory_roles (workspace_id, user_id, role) values ($1, $2, $3) on conflict do nothing`, in.ws, user, g.Role); err != nil {
			return err
		}
	}
	for _, r := range d.Rooms {
		room, okRoom := in.rooms[r.Room]
		user, okUser := in.people[r.Person]
		if !okRoom || !okUser {
			continue
		}
		if err := in.exec(`insert into directory_rooms (channel_id, user_id) values ($1, $2) on conflict do nothing`, room, user); err != nil {
			return err
		}
	}
	// what the provider holds: under its own ids, each person once and each
	// name once, as the tables keep them
	fits := func(s string, least int) bool { return len(s) >= least && len(s) <= 256 }
	for _, p := range d.People {
		user, ok := in.people[p.Person]
		if !ok || !scimIDRe.MatchString(p.ID) || !fits(p.UserName, 1) || !fits(p.ExternalID, 0) || !fits(p.Email, 0) ||
			!fits(p.GivenName, 0) || !fits(p.FamilyName, 0) || !fits(p.DisplayName, 0) {
			in.skip("directory", 1)
			continue
		}
		var kept bool
		if err := in.tx.QueryRowContext(in.ctx,
			`with kept as (
			   insert into scim_users (workspace_id, id, user_id, external_id, user_name, email, given_name, family_name, display_name, active, made)
			   values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) on conflict do nothing returning 1)
			 select exists (select 1 from kept)`,
			in.ws, p.ID, user, p.ExternalID, p.UserName, p.Email, p.GivenName, p.FamilyName, p.DisplayName, p.Active, p.Made).Scan(&kept); err != nil {
			return err
		}
		if !kept {
			in.skip("directory", 1)
		}
	}
	for _, g := range d.Groups {
		if !scimIDRe.MatchString(g.ID) || !fits(g.DisplayName, 1) || !fits(g.ExternalID, 0) {
			in.skip("directory", 1)
			continue
		}
		var kept bool
		if err := in.tx.QueryRowContext(in.ctx,
			`with kept as (
			   insert into scim_groups (workspace_id, id, group_id, external_id, display_name)
			   select $1, $2, g.id, $4, $5 from user_groups g where g.workspace_id = $1 and g.handle = $3
			   on conflict do nothing returning 1)
			 select exists (select 1 from kept)`, in.ws, g.ID, strings.ToLower(strings.TrimSpace(g.Group)), g.ExternalID, g.DisplayName).Scan(&kept); err != nil {
			return err
		}
		if !kept {
			in.skip("directory", 1)
		}
	}
	return nil
}

// ---------------------------------------------------------------------------
// groups and emoji

func (in *importer) bringGroups() error {
	for _, g := range in.m.Groups {
		handle := strings.ToLower(strings.TrimSpace(g.Handle))
		name := archive.Clip(clean(g.Name), 60)
		if !handleRe.MatchString(handle) || handle == "channel" || handle == "here" || name == "" {
			in.skip("groups", 1)
			continue
		}
		var id int64
		err := in.tx.QueryRowContext(in.ctx,
			`insert into user_groups (workspace_id, handle, name, created_by) values ($1, $2, $3, $4)
			 on conflict do nothing returning id`, in.ws, handle, name, in.task.userID).Scan(&id)
		if errors.Is(err, sql.ErrNoRows) {
			in.skip("groups", 1)
			continue
		}
		if err != nil {
			return err
		}
		for _, ref := range g.Members {
			if user, ok := in.people[ref]; ok {
				if err := in.exec(`insert into user_group_members (group_id, user_id) values ($1, $2) on conflict do nothing`, id, user); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func (in *importer) bringEmoji() error {
	n := 0
	for i := range in.m.Emoji {
		e := &in.m.Emoji[i]
		if !emojiNameRe.MatchString(e.Name) || n >= maxEmoji {
			in.skip("emoji", 1)
			continue
		}
		rc, _, err := in.src.Emoji(e)
		if err != nil {
			in.skip("emoji", 1)
			continue
		}
		stored, err := emojiFiles.SaveReaderContext(in.ctx, e.Name, rc, maxEmojiBytes)
		rc.Close()
		if err != nil {
			in.skip("emoji", 1)
			continue
		}
		in.savedEmoji = append(in.savedEmoji, stored.Key)
		if err := in.exec(`insert into custom_emoji (workspace_id, name, key, type, created_by) values ($1, $2, $3, $4, $5) on conflict do nothing`,
			in.ws, e.Name, stored.Key, stored.Type, in.task.userID); err != nil {
			return err
		}
		if in.emojiNames == nil {
			in.emojiNames = map[string]bool{}
		}
		in.emojiNames[e.Name] = true
		n++
	}
	return nil
}

// ---------------------------------------------------------------------------
// rooms

var slugChars = regexp.MustCompile(`[^a-z0-9-]+`)

// an address for a room: what it had, made into one this server takes,
// and not one another room of the import already holds
func (in *importer) roomSlug(wanted string) string {
	base := strings.Trim(slugChars.ReplaceAllString(strings.ToLower(clean(wanted)), "-"), "-")
	if len(base) > 32 {
		base = strings.Trim(base[:32], "-")
	}
	if strings.HasPrefix(base, "dm-") {
		base = "room-" + base[3:]
	}
	if len(base) < 2 {
		base = "room"
	}
	for n := 1; ; n++ {
		slug := base
		if n > 1 {
			slug = base + "-" + strconv.Itoa(n)
		}
		if slugRe.MatchString(slug) && !in.takenSlugs[slug] {
			in.takenSlugs[slug] = true
			return slug
		}
	}
}

func (in *importer) bringRooms() error {
	general := false
	kept := in.m.Rooms[:0]
	seen := map[string]bool{}
	// general first: the one room every workspace has keeps its address
	sort.SliceStable(in.m.Rooms, func(i, j int) bool {
		return in.m.Rooms[i].Address == access.Commons && in.m.Rooms[j].Address != access.Commons
	})
	for _, r := range in.m.Rooms {
		if !archive.ValidRef(r.Ref) || seen[r.Ref] {
			continue
		}
		seen[r.Ref] = true
		kind := r.Kind
		var members []int64
		dupe := map[int64]bool{}
		for _, ref := range r.Members {
			if id, ok := in.people[ref]; ok && !dupe[id] {
				dupe[id] = true
				members = append(members, id)
			}
		}
		var slug, name string
		switch kind {
		case "public", "private":
			slug = in.roomSlug(r.Address)
			name = archive.Clip(clean(r.Name), 80)
			if name == "" {
				name = slug
			}
		case "dm":
			// a conversation is addressed by its people, as openDM does: one
			// whose people are not all here, or are too many, is a private room
			sort.Slice(members, func(i, j int) bool { return members[i] < members[j] })
			slug = "dm"
			for _, id := range members {
				slug += "-" + strconv.FormatInt(id, 10)
			}
			if len(members) < 2 || len(members) > maxGroup+1 || len(members) != len(r.Members) || in.takenSlugs[slug] || len(slug) > 200 {
				kind = "private"
				slug = in.roomSlug("conversation")
				name = "conversation"
			} else {
				in.takenSlugs[slug] = true
				name = slug
			}
		default:
			in.skip("rooms", 1)
			continue
		}
		if slug == access.Commons {
			general = true
		}
		posting, calling := r.Posting, r.Calling
		if posting != "admins" {
			posting = "everyone"
		}
		if calling != "admins" {
			calling = "everyone"
		}
		topic := archive.Clip(clean(slackhook.Plain(r.Topic)), 200)
		if in.task.kind == "import" {
			topic = archive.Clip(clean(r.Topic), 200)
		}
		created := r.CreatedAt
		if created.IsZero() || created.After(time.Now()) {
			created = time.Now()
		}
		var archived *time.Time
		if r.Archived {
			now := time.Now()
			archived = &now
		}
		var by *int64
		if id, ok := in.people[r.CreatedBy]; ok {
			by = &id
		}
		keep := r.RetentionDays
		if !validDays(keep, 0) || kind == "dm" {
			keep = nil
		}
		var id int64
		if err := in.tx.QueryRowContext(in.ctx,
			`insert into channels (workspace_id, slug, name, kind, topic, created_by, archived_at, created_at, posting, calling, is_default, retention_days)
			 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id`,
			in.ws, slug, name, kind, topic, by, archived, created, posting, calling, r.Default && kind == "public", keep).Scan(&id); err != nil {
			return err
		}
		in.rooms[r.Ref], in.slugs[r.Ref] = id, slug
		for _, user := range members {
			if err := in.exec(`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now()) on conflict do nothing`, id, user); err != nil {
				return err
			}
		}
		if r.Section != "" && kind == "public" {
			if err := in.section(r.Section, id); err != nil {
				return err
			}
		}
		in.report.Rooms++
		r.Kind = kind
		kept = append(kept, r)
	}
	in.m.Rooms = kept
	// every workspace has its general: an archive without one is given it
	if !general {
		var id int64
		if err := in.tx.QueryRowContext(in.ctx,
			`insert into channels (workspace_id, slug, name, kind, topic, created_by)
			 values ($1, 'general', 'general', 'public', 'Where everybody crosses paths', $2) returning id`, in.ws, in.task.userID).Scan(&id); err != nil {
			return err
		}
	}
	in.progress.Rooms = len(in.m.Rooms)
	progressed(in.task.id, in.progress)
	return nil
}

// section puts a room in a section of the sidebar of whoever brings the
// workspace in, by the name of the category it was under (Discord's): the
// sidebar is each person's, and everybody else arranges theirs
func (in *importer) section(name string, channelID int64) error {
	name = archive.Clip(clean(name), 40)
	if name == "" {
		return nil
	}
	if in.sections == nil {
		in.sections, in.sectionRooms = map[string]int64{}, map[int64]int{}
	}
	key := strings.ToLower(name)
	id, ok := in.sections[key]
	if !ok {
		if len(in.sections) >= maxSections {
			in.skip("sections", 1)
			return nil
		}
		if err := in.tx.QueryRowContext(in.ctx,
			`insert into sidebar_sections (workspace_id, user_id, name, position) values ($1, $2, $3, $4) returning id`,
			in.ws, in.task.userID, name, len(in.sections)).Scan(&id); err != nil {
			return err
		}
		in.sections[key] = id
	}
	in.sectionRooms[id]++
	return in.exec(`insert into sidebar_rooms (user_id, channel_id, section_id, position) values ($1, $2, $3, $4) on conflict do nothing`,
		in.task.userID, channelID, id, in.sectionRooms[id])
}

// ---------------------------------------------------------------------------
// messages

func (in *importer) bringMessages(r *archive.Room) error {
	channelID := in.rooms[r.Ref]
	if channelID == 0 {
		return nil
	}
	// what the archive's refs are here, for this room's threads and quotes
	ids := map[int64]int64{}
	roots := map[int64]bool{}
	err := in.src.Messages(r, in, func(m *archive.Message) error {
		if err := in.ctx.Err(); err != nil {
			return err
		}
		id, ok, err := in.message(channelID, m, ids, roots)
		if err != nil || !ok {
			return err
		}
		ids[m.Ref] = id
		if in.progress.Messages++; in.progress.Messages%1000 == 0 {
			progressed(in.task.id, in.progress)
		}
		return nil
	})
	if err != nil {
		return err
	}
	if err := in.bringLinks(channelID, r.Links, ids); err != nil {
		return err
	}
	// whoever started a thread, and whoever answered in it, follows it -
	// with everything in it already read
	return in.exec(`insert into thread_follows (root_id, user_id, read_upto)
	                select distinct t.root, t.user_id, (select coalesce(max(id), 0) from messages where channel_id = $1)
	                  from (select coalesce(thread_root, id) as root, user_id from messages
	                         where channel_id = $1 and user_id is not null
	                           and (thread_root is not null or exists (select 1 from messages a where a.thread_root = messages.id))) t
	                on conflict do nothing`, channelID)
}

// bringLinks puts the links at the top of a room back, in their order: each
// taken as the bar would take it (api/roomlinks.go), a message's only when
// the message came in, the rest left out and counted
func (in *importer) bringLinks(channelID int64, links []archive.RoomLink, ids map[int64]int64) error {
	position := 0
	seen := map[string]bool{}
	for _, l := range links {
		title, err := linkTitle(clean(l.Title))
		if err != nil || position >= maxRoomLinks || (l.URL == "") == (l.Message == 0) {
			in.skip("links", 1)
			continue
		}
		var message *int64
		key, address := "", ""
		if l.Message != 0 {
			id, ok := ids[l.Message]
			if !ok {
				in.skip("links", 1)
				continue
			}
			message, key = &id, "m"+strconv.FormatInt(id, 10)
		} else {
			if address, _, err = linkURL(clean(l.URL)); err != nil {
				in.skip("links", 1)
				continue
			}
			key = address
		}
		if seen[key] {
			in.skip("links", 1)
			continue
		}
		seen[key] = true
		if err := in.exec(`insert into room_links (channel_id, position, title, url, message_id, created_by) values ($1, $2, $3, $4, $5, $6)`,
			channelID, position, title, address, message, in.task.userID); err != nil {
			return err
		}
		position++
	}
	return nil
}

// message writes one message and what hangs from it; false when there is
// nothing of it to keep
func (in *importer) message(channelID int64, m *archive.Message, ids map[int64]int64, roots map[int64]bool) (int64, bool, error) {
	if m.Ref <= 0 {
		in.skip("messages", 1)
		return 0, false, nil
	}
	if _, twice := ids[m.Ref]; twice {
		in.skip("messages", 1)
		return 0, false, nil
	}
	body := slackhook.Clip(clean(m.Body), maxBody)
	var author *int64
	if id, ok := in.people[m.Author]; ok {
		author = &id
	} else if m.Author == "" && m.Name != "" {
		id, err := in.byName(m.Name)
		if err != nil {
			return 0, false, err
		}
		if id != 0 {
			author = &id
		}
	}
	files := m.Files
	if len(files) > maxAttachments {
		in.skip("files-many", len(files)-maxAttachments)
		files = files[:maxAttachments]
	}
	var fwd archive.Forward
	if m.Forward != nil {
		fwd = archive.Forward{Author: archive.Clip(clean(m.Forward.Author), 60), Body: slackhook.Clip(clean(m.Forward.Body), maxBody), Room: archive.Clip(clean(m.Forward.Room), 80)}
	}
	if strings.TrimSpace(body) == "" && len(files) == 0 && fwd.Body == "" && m.Poll == nil {
		in.skip("messages-empty", 1)
		return 0, false, nil
	}
	at := m.At
	if at.IsZero() || at.After(time.Now().Add(time.Hour)) {
		at = time.Now()
	}
	var root, replyTo *int64
	alsoInRoom := false
	if m.ThreadRoot != 0 {
		if id, ok := ids[m.ThreadRoot]; ok && roots[m.ThreadRoot] {
			root, alsoInRoom = &id, m.AlsoInRoom
		} else {
			// what it answered is not in the archive: it stands in the room
			in.skip("thread-missing", 1)
		}
	}
	if m.ReplyTo != 0 {
		if id, ok := ids[m.ReplyTo]; ok {
			replyTo = &id
		}
	}
	var pinnedAt *time.Time
	var pinnedBy *int64
	if m.Pinned {
		pinnedAt = &at
		if id, ok := in.people[m.PinnedBy]; ok {
			pinnedBy = &id
		}
	}
	editedAt := m.EditedAt
	if editedAt != nil && (editedAt.Before(at) || editedAt.After(time.Now().Add(time.Hour))) {
		editedAt = &at
	}
	var id int64
	if err := in.tx.QueryRowContext(in.ctx,
		`insert into messages (channel_id, user_id, body, created_at, edited_at, reply_to, thread_root, also_in_room, pinned_at, pinned_by,
		                       fwd_author, fwd_body, fwd_room)
		 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) returning id`,
		channelID, author, body, at, editedAt, replyTo, root, alsoInRoom, pinnedAt, pinnedBy, fwd.Author, fwd.Body, fwd.Room).Scan(&id); err != nil {
		return 0, false, err
	}
	in.report.Messages++
	// a message that is itself an answer is not a thread's root: a thread is one level deep
	roots[m.Ref] = root == nil

	for i, e := range m.Edits {
		if i >= 50 {
			in.skip("edits", len(m.Edits)-50)
			break
		}
		when := e.At
		if when.IsZero() || when.After(time.Now()) {
			when = at
		}
		if err := in.exec(`insert into message_edits (message_id, body, replaced_at) values ($1, $2, $3)`, id, slackhook.Clip(clean(e.Body), maxBody), when); err != nil {
			return 0, false, err
		}
	}
	for _, r := range m.Reactions {
		name, own := ownEmojiName(r.Emoji)
		if !isEmoji(r.Emoji) && !(own && in.emojiNames[name]) {
			in.skip("reactions", 1)
			continue
		}
		for _, ref := range r.People {
			if user, ok := in.people[ref]; ok {
				if err := in.exec(`insert into reactions (message_id, user_id, emoji, created_at) values ($1, $2, $3, $4) on conflict do nothing`, id, user, r.Emoji, at); err != nil {
					return 0, false, err
				}
			}
		}
	}
	if m.Poll != nil {
		if err := in.poll(id, m.Poll); err != nil {
			return 0, false, err
		}
	}
	for i := range files {
		if err := in.file(id, channelID, author, &files[i]); err != nil {
			return 0, false, err
		}
	}
	return id, true, nil
}

func (in *importer) poll(messageID int64, p *archive.Poll) error {
	options := p.Options
	if len(options) < 2 || len(options) > maxPollOptions {
		in.skip("polls", 1)
		return nil
	}
	var closed *time.Time
	if p.Closed {
		now := time.Now()
		closed = &now
	}
	if err := in.exec(`insert into polls (message_id, multiple, closed_at) values ($1, $2, $3)`, messageID, p.Multiple, closed); err != nil {
		return err
	}
	for i, o := range options {
		label := archive.Clip(clean(o.Label), maxPollLabel)
		if label == "" {
			label = "—"
		}
		var option int64
		if err := in.tx.QueryRowContext(in.ctx,
			`insert into poll_options (message_id, position, label) values ($1, $2, $3) returning id`, messageID, i, label).Scan(&option); err != nil {
			return err
		}
		for _, ref := range o.Votes {
			if user, ok := in.people[ref]; ok {
				if err := in.exec(`insert into poll_votes (option_id, user_id) values ($1, $2) on conflict do nothing`, option, user); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

// file stores one file a message carries, within what this server lets
// a file weigh and a workspace keep
func (in *importer) file(messageID, channelID int64, author *int64, f *archive.File) error {
	if f.Bytes > live().maxUploadBytes {
		in.skip("files-too-big", 1)
		return nil
	}
	if live().maxStorageBytes > 0 && in.stored+max(f.Bytes, 0) > live().maxStorageBytes {
		in.skip("storage-full", 1)
		return nil
	}
	rc, _, err := in.src.File(f)
	if errors.Is(err, archive.ErrMissing) {
		in.skip("files-missing", 1)
		return nil
	}
	if err != nil {
		return err
	}
	name := archive.Clip(clean(f.Name), 200)
	if name == "" {
		name = "file"
	}
	stored, err := uploads.SaveReaderContext(in.ctx, name, rc, live().maxUploadBytes)
	rc.Close()
	if errors.Is(err, borgo.ErrUploadTooLarge) {
		in.skip("files-too-big", 1)
		return nil
	}
	if err != nil {
		return fmt.Errorf("a file: %w", err)
	}
	in.saved = append(in.saved, stored.Key)
	if strings.HasPrefix(stored.Type, "image/") {
		in.pictures = append(in.pictures, stored.Key)
	}
	if live().maxStorageBytes > 0 && in.stored+stored.Size > live().maxStorageBytes {
		uploads.Remove(stored.Key)
		in.saved = in.saved[:len(in.saved)-1]
		in.skip("storage-full", 1)
		return nil
	}
	in.stored += stored.Size
	// a voice message stays one when what the archive says of it agrees
	// with its bytes, and is played as the sound it is
	var voiceMs, wave any
	if f.VoiceMs > 0 {
		var kind string
		if kind, voiceMs, wave = importedVoice(f.Mime, stored.Type, f.VoiceMs, f.Wave); kind != "" {
			stored.Type = kind
		}
	}
	words := wordsState(stored.Name, stored.Type)
	if words == "" {
		in.readable = append(in.readable, stored.Key)
	}
	if err := in.exec(`insert into attachments (id, message_id, channel_id, user_id, filename, mime, bytes, voice_ms, wave, words) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
		stored.Key, messageID, channelID, author, stored.Name, stored.Type, stored.Size, voiceMs, wave, words); err != nil {
		return err
	}
	in.report.Files++
	if in.progress.Files++; in.progress.Files%100 == 0 {
		progressed(in.task.id, in.progress)
	}
	return nil
}

func removeQuietly(path string) {
	if err := os.Remove(path); err != nil && !errors.Is(err, os.ErrNotExist) {
		log.Printf("import: %v", err)
	}
}
