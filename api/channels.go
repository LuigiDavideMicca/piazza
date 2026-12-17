package api

import (
	"context"
	"log"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/access"
	"piazza/db"
)

type Workspace struct {
	ID   int64  `json:"id"`
	Slug string `json:"slug"`
	Name string `json:"name"`
	Role Role   `json:"role"`
}

// Unread, Mentions and the peer are the reader's own: filled where a channel
// is listed for somebody, zero where it is only named
type Channel struct {
	ID          int64  `json:"id"`
	WorkspaceID int64  `json:"workspaceId"`
	Slug        string `json:"slug"`
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	Topic       string `json:"topic"`
	Archived    bool   `json:"archived"`
	Unread      int    `json:"unread"`
	Mentions    int    `json:"mentions"`
	Muted       bool   `json:"muted"`
	PeerID      int64  `json:"peerId"`
	PeerName    string `json:"peerName"`
	PeerAvatar  string `json:"peerAvatar"`
	// a conversation of more than two: PeerName is then everybody else's
	// names, and there is no one peer
	Group bool `json:"group"`
	// "everyone", or "admins" for a room of announcements
	Posting string `json:"posting"`
	// "everyone" the workspace lets call the room with @channel and @here,
	// or "admins" whatever the workspace lets
	Calling string `json:"calling"`
	// a public room a newcomer starts in
	Default bool `json:"default"`
	// this reader's own: they walked out of this public room. They read it
	// still; it is off their list and tells them nothing
	Left bool `json:"left"`
	// this reader's own: kept at the top, and how loudly it rings -
	// "all", "mentions" or "nothing"
	Starred bool   `json:"starred"`
	Notify  string `json:"notify"`
}

type Person struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Role        Role   `json:"role"`
	Avatar      string `json:"avatar"`
	StatusEmoji string `json:"statusEmoji"`
	StatusText  string `json:"statusText"`
	Bio         string `json:"bio"`
	// where they are, for the hour it is there: "" when they did not say
	Timezone string `json:"timezone"`
	// an integration's account: nobody signs in to it
	Bot bool `json:"bot"`
	// for a guest: their last day in the workspace
	Until *time.Time `json:"until"`
}

// a status that has run out is no status: read that way, never swept
const personColumns = `u.id, u.username, u.display_name, m.role, coalesce(u.avatar, ''),
       case when u.status_until is null or u.status_until > now() then u.status_emoji else '' end,
       case when u.status_until is null or u.status_until > now() then u.status_text else '' end, u.bio, u.timezone, u.bot_of is not null, m.until`

func scanPerson(row interface{ Scan(...any) error }, p *Person) error {
	var avatar string
	if err := row.Scan(&p.ID, &p.Username, &p.DisplayName, &p.Role, &avatar, &p.StatusEmoji, &p.StatusText, &p.Bio, &p.Timezone, &p.Bot, &p.Until); err != nil {
		return err
	}
	p.Avatar = avatarURL(avatar)
	return nil
}

// CanCreate is whether this person may open another workspace here, and
// Why says what stands in the way when they may not
type WorkspaceList struct {
	Workspaces []Workspace `json:"workspaces"`
	CanCreate  bool        `json:"canCreate"`
	Why        string      `json:"why"`
}

type ChannelList struct {
	Channels []Channel `json:"channels"`
}

// everything the frame around a workspace page shows, in one answer
type WorkspaceView struct {
	Workspace Workspace `json:"workspace"`
	Channels  []Channel `json:"channels"`
	Members   []Person  `json:"members"`
	Online    []int64   `json:"online"`
	// who of those has not touched piazza for a while
	Away []int64 `json:"away"`
	// what a notification about this workspace says to this person: the
	// least of their choice, the workspace's and the instance's
	NotifyDetail string `json:"notifyDetail"`
	// the names that call several people at once
	Groups []UserGroup `json:"groups"`
	// megabytes one file may weigh on this instance: the composer says so
	MaxUploadMB int `json:"maxUploadMb"`
	// the workspace's own emoji, by the name typed between two colons
	Emoji []CustomEmoji `json:"emoji"`
	// what the workspace lets this person do
	Can Can `json:"can"`
	// the workspace's own roles, each with whoever of the people above holds it
	Roles []CustomRole `json:"roles"`
	// the rooms this person was named a moderator of
	Moderates []int64 `json:"moderates"`
	// where this person was named and has not read yet, in public rooms
	// they left: those are in no list, and their names still reach them
	NamedElsewhere int `json:"namedElsewhere"`
	// whether people may talk aloud on this instance, how many one call
	// holds, and whether a call that cannot connect directly has a relay
	Voice      bool `json:"voice"`
	VoiceMax   int  `json:"voiceMax"`
	VoiceRelay bool `json:"voiceRelay"`
	// whether a message may be said into the microphone here, and for how
	// many seconds at most
	VoiceMessages       bool `json:"voiceMessages"`
	VoiceMessageSeconds int  `json:"voiceMessageSeconds"`
	// search finds a file by the words inside it
	FileSearch bool `json:"fileSearch"`
	// what waits for the reader in the threads they follow: counted beside
	// the rooms, not in them
	Threads ThreadCounts `json:"threads"`
	// who of the workspace is away from it for now: what they wrote stays,
	// under their name, with a mark that says so
	Deactivated []int64 `json:"deactivated"`
	// this person's own sections of the sidebar, in their order
	Sections []SidebarSection `json:"sections"`
	// this person keeps what they half write on the device only
	DraftsLocal bool `json:"draftsLocal"`
	// a message may be reported to the admins here; for an admin, how many
	// reports wait; and where to write about what is against the law
	Reports       bool   `json:"reports"`
	ReportsOpen   int    `json:"reportsOpen"`
	ReportContact string `json:"reportContact"`
	// a member may cut a token of their own
	PersonalTokens bool `json:"personalTokens"`
}

type ChannelDetail struct {
	Channel   Channel  `json:"channel"`
	Members   []Person `json:"members"`
	CanManage bool     `json:"canManage"`
	// whether this person may call the room with @channel and @here, and pin
	CanCall bool `json:"canCall"`
	CanPin  bool `json:"canPin"`
	// the links kept at the top of the room, in their order (api/roomlinks.go)
	Links []RoomLink `json:"links"`
	// keeps the room in order: somebody else's message, its topic, who is in it
	CanModerate bool `json:"canModerate"`
	// names and removes its moderators: its admins and owners
	CanNameModerators bool `json:"canNameModerators"`
	// who was named its moderators
	Moderators []int64 `json:"moderators"`
}

type Changed struct {
	Workspace string `json:"workspace"`
}

var slugRe = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,38}$`)

func topicOf(prefix string, id int64) string { return prefix + strconv.FormatInt(id, 10) }

// the frame of everyone in the workspace is out of date: a public room
// opened, somebody joined, a role moved
func workspaceChanged(id int64, slug string) {
	//borgo:topic workspace:{id}
	if err := borgo.Push(topicOf("workspace:", id), "changed", Changed{Workspace: slug}); err != nil {
		log.Printf("push workspace changed: %v", err)
	}
}

// the same, for one person: something only they can see moved
func userChanged(userID int64, slug string) {
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", userID), "changed", Changed{Workspace: slug}); err != nil {
		log.Printf("push user changed: %v", err)
	}
}

func channelChanged(ctx context.Context, c Channel, slug string) {
	if c.Kind == "public" {
		workspaceChanged(c.WorkspaceID, slug)
		return
	}
	people, err := readers(ctx, c)
	if err != nil {
		borgo.LogContext(ctx).Error("channel readers", "err", err)
		return
	}
	for id := range people {
		userChanged(id, slug)
	}
}

// what an unread count counts to: shown as 99+
const unreadCap = 100

func revalidateStats() {
	// the about page counts these: the copy everyone shares stops being
	// true the moment the row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		log.Printf("revalidate stats: %v", err)
	}
}

type NewWorkspace struct {
	Slug string `json:"slug"`
	Name string `json:"name"`
}

// addresses that would read as a page of the app, or as the app speaking
var reservedSlugs = map[string]bool{"admin": true, "api": true, "app": true, "piazza": true, "settings": true, "support": true, "help": true}

// why this person may not open a workspace, or "" when they may: the
// instance's policy, its cap, and an address nobody has confirmed
func cannotCreate(ctx context.Context, userID int64) (string, error) {
	var verified bool
	var owned int
	if err := db.DB.QueryRowContext(ctx,
		`select email_verified_at is not null,
		        (select count(*) from memberships where user_id = $1 and role = 'owner')
		   from users where id = $1`, userID).Scan(&verified, &owned); err != nil {
		return "", err
	}
	admin := isInstanceAdmin(ctx, userID)
	switch {
	case live().workspaceCreation == "admins" && !admin:
		return "on this server workspaces are opened by its admins: ask one of them, or follow an invite link", nil
	case mailEnabled() && !verified && !admin:
		return "confirm your email address first: the link is in the letter this server sent you", nil
	case live().maxWorkspaces > 0 && owned >= live().maxWorkspaces && !admin:
		return "you own " + strconv.Itoa(owned) + " workspaces, which is as many as one account may here", nil
	}
	return "", nil
}

//borgo:route POST /api/workspaces
func createWorkspace(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	in, err := borgo.Bind[NewWorkspace](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if why, err := cannotCreate(r.Context(), me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "could not create the workspace")
		return
	} else if why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	if !throttleUser(w, me.UserID, "workspace", 5, 24*time.Hour, "that is a lot of workspaces for one day") {
		return
	}
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	in.Name = strings.TrimSpace(in.Name)
	if !slugRe.MatchString(in.Slug) || reservedSlugs[in.Slug] {
		failField(w, http.StatusBadRequest, "slug", "2-39 characters: lowercase letters, digits and dashes")
		return
	}
	if in.Name == "" || len(in.Name) > 80 {
		failField(w, http.StatusBadRequest, "name", "a name is required, up to 80 characters")
		return
	}

	const broke = "could not create the workspace"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()

	var ws Workspace
	if err := tx.QueryRowContext(r.Context(),
		// a new workspace keeps what is said for as long as the instance says
		// one does until its owner decides: RETENTION_DEFAULT_DAYS, 0 for good
		`insert into workspaces (slug, name, retention_days) values ($1, $2, nullif($3, 0)) returning id, slug, name`,
		in.Slug, in.Name, live().retentionDefaultDays,
	).Scan(&ws.ID, &ws.Slug, &ws.Name); err != nil {
		if isUnique(err, "workspaces_slug_key") {
			failField(w, http.StatusConflict, "slug", "that address is taken")
			return
		}
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	// the creator owns it, and a general channel exists from minute one
	if _, err := tx.ExecContext(r.Context(),
		`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'owner')`,
		ws.ID, me.UserID,
	); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if _, err := tx.ExecContext(r.Context(),
		`insert into channels (workspace_id, slug, name, kind, topic, created_by)
		 values ($1, 'general', 'general', 'public', 'Where everybody crosses paths', $2)`,
		ws.ID, me.UserID,
	); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if err := tx.Commit(); err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	ws.Role = RoleOwner
	revalidateStats()
	borgo.JSON(w, http.StatusCreated, ws)
}

//borgo:route GET /api/workspaces
func listWorkspaces(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select w.id, w.slug, w.name, m.role
		   from workspaces w join memberships m on m.workspace_id = w.id
		  where m.user_id = $1 and `+present("m")+` order by w.name`, me.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read your workspaces")
		return
	}
	defer rows.Close()
	out := WorkspaceList{Workspaces: []Workspace{}}
	for rows.Next() {
		var ws Workspace
		if err := rows.Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.Role); err != nil {
			fail(w, http.StatusInternalServerError, "could not read your workspaces")
			return
		}
		out.Workspaces = append(out.Workspaces, ws)
	}
	if why, err := cannotCreate(r.Context(), me.UserID); err == nil {
		out.CanCreate, out.Why = why == "", why
	}
	borgo.JSON(w, http.StatusOK, out)
}

// the channels one member is in, each with what they have not read. A row in
// channel_members holds the last read; without one, a public channel counts
// from the day they joined the workspace. A public room they left is not
// here, and so counts nothing: roomsLeft lists those.
//
// Each count stops at unreadCap: the pages say 99+ past 99, and a room
// nobody opened in a year would otherwise be counted whole on every load of
// the sidebar, for every room of it. The index of 0220 holds exactly the
// messages a room shows, newest last, so the count reads at most the cap's
// worth of it
func channelsFor(ctx context.Context, m Membership) ([]Channel, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select `+channelColumns+`,
		        (select count(*) from (select 1 from messages msg
		          where msg.channel_id = c.id and msg.deleted_at is null
		            and msg.user_id is distinct from $2
		            and (msg.thread_root is null or msg.also_in_room)
		            and msg.created_at > coalesce(cm.last_read_at, mem.created_at) limit $3) unread),
		        (select count(*) from (select 1 from mentions mt join messages msg on msg.id = mt.message_id
		          where mt.user_id = $2 and msg.channel_id = c.id and msg.deleted_at is null
		            and (msg.thread_root is null or msg.also_in_room)
		            and msg.created_at > coalesce(cm.last_read_at, mem.created_at) limit $3) named),
		        case when peer.n = 1 then peer.id else 0 end, coalesce(peer.names, ''),
		        case when peer.n = 1 then coalesce(peer.avatar, '') else '' end,
		        coalesce(cm.muted, false), coalesce(peer.n, 0), coalesce(cm.starred, false), coalesce(cm.notify, 'all')
		   from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = $2
		   left join lateral (
		        select count(*) n, min(u.id) id, min(u.avatar) avatar,
		               string_agg(u.display_name, ', ' order by u.display_name) names
		          from channel_members o join users u on u.id = o.user_id
		         where c.kind = 'dm' and o.channel_id = c.id and o.user_id <> $2
		   ) peer on true
		  where c.workspace_id = $1 and `+access.InSQL+`
		  order by c.archived_at is not null, c.name`,
		m.WorkspaceID, m.UserID, unreadCap)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Channel{}
	for rows.Next() {
		var c Channel
		var others int
		if err := scanChannel(rows, &c, &c.Unread, &c.Mentions, &c.PeerID, &c.PeerName, &c.PeerAvatar, &c.Muted, &others, &c.Starred, &c.Notify); err != nil {
			return nil, err
		}
		c.PeerAvatar = avatarURL(c.PeerAvatar)
		c.Group = others > 1
		if c.Kind == "dm" && others == 0 {
			// the other half of the conversation deleted their account
			c.PeerName = gonePeer
		}
		out = append(out, c)
	}
	return out, rows.Err()
}

// a guest sees the people they share a room with and nobody else: whoever
// was added to the same channels, and every member once the guest is in a
// public one, since every member reads it
func peopleFor(ctx context.Context, m Membership) ([]Person, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select `+personColumns+`
		   from memberships m join users u on u.id = m.user_id
		  where m.workspace_id = $1
		    and ($3 <> 'guest' or u.id = $2 or exists (
		          select 1 from channel_members mine
		            join channel_members theirs on theirs.channel_id = mine.channel_id
		            join channels c on c.id = mine.channel_id
		           where mine.user_id = $2 and theirs.user_id = u.id and c.workspace_id = $1)
		      or (m.role <> 'guest' and exists (
		          select 1 from channel_members mine join channels c on c.id = mine.channel_id
		           where mine.user_id = $2 and c.workspace_id = $1 and c.kind = 'public')))
		  order by u.display_name, u.id`,
		m.WorkspaceID, m.UserID, string(m.Role))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Person{}
	for rows.Next() {
		var p Person
		if err := scanPerson(rows, &p); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

//borgo:route GET /api/w/{workspace}
func viewWorkspace(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	view := WorkspaceView{Workspace: Workspace{ID: m.WorkspaceID, Slug: r.PathValue("workspace"), Role: m.Role}, MaxUploadMB: int(live().maxUploadBytes >> 20),
		Voice: voiceConfig.On, VoiceMax: voiceConfig.Max, VoiceRelay: voiceConfig.Relay(),
		VoiceMessages: live().voiceMessages, VoiceMessageSeconds: live().voiceMessageSeconds, FileSearch: live().fileSearch,
		Reports: live().reports, ReportsOpen: reportsWaiting(r.Context(), m), ReportContact: reportContact(), PersonalTokens: live().personalTokens}
	// a visitor of the demo is offered no call and no token: api/demoroutes.go closes both
	if me.Demo {
		view.Voice, view.PersonalTokens = false, false
	}
	err := db.DB.QueryRowContext(r.Context(), `select name from workspaces where id = $1`, m.WorkspaceID).Scan(&view.Workspace.Name)
	if err == nil {
		view.Channels, err = channelsFor(r.Context(), m)
	}
	if err == nil {
		view.Members, err = peopleFor(r.Context(), m)
	}
	if err == nil {
		view.Emoji, err = emojiFor(r.Context(), m.WorkspaceID)
	}
	if err == nil {
		view.Groups, err = groupsFor(r.Context(), m.WorkspaceID)
	}
	// a guest knows only the people they share a room with: of the groups,
	// only those people, and only the groups that have any (attack round
	// A12). The rest of the workspace's directory is not theirs to read
	if err == nil && m.Role == RoleGuest {
		view.Groups = groupsSeenBy(view.Groups, view.Members)
	}
	if err == nil {
		var f access.Facts
		if f, err = factsOf(r.Context(), db.DB, m, nil); err == nil {
			view.Can = canOf(f)
		}
	}
	if err == nil {
		view.Roles, view.Moderates, err = rolesFor(r.Context(), m, view.Members)
	}
	if err == nil {
		err = db.DB.QueryRowContext(r.Context(),
			`select count(*) from mentions mt join messages m on m.id = mt.message_id`+readableJoin+`
			  where mt.user_id = $2 and`+readableWhere+` and not `+access.InSQL+`
			    and `+inRoom+`
			    and m.created_at > coalesce(cm.last_read_at, mem.created_at)`, m.WorkspaceID, m.UserID).Scan(&view.NamedElsewhere)
	}
	if err == nil {
		view.Threads, err = threadCounts(r.Context(), m)
	}
	if err == nil {
		view.Deactivated, err = awayFrom(r.Context(), m.WorkspaceID)
	}
	if err == nil {
		view.Sections, err = sectionsFor(r.Context(), m, view.Channels)
	}
	if err == nil {
		view.DraftsLocal, err = draftsLocal(r.Context(), m.UserID)
	}
	if err != nil {
		borgo.Log(r).Error("workspace view", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the workspace")
		return
	}
	visible := map[int64]bool{}
	for _, p := range view.Members {
		visible[p.ID] = true
	}
	view.Online, view.Away = []int64{}, []int64{}
	for _, id := range presence.online(m.WorkspaceID) {
		if visible[id] {
			view.Online = append(view.Online, id)
		}
	}
	for _, id := range presence.away(m.WorkspaceID) {
		if visible[id] {
			view.Away = append(view.Away, id)
		}
	}
	view.NotifyDetail = detailFor(r.Context(), m.WorkspaceID, m.UserID)
	borgo.JSON(w, http.StatusOK, view)
}

type WorkspacePatch struct {
	Name string `json:"name"`
}

//borgo:route PATCH /api/w/{workspace}
func renameWorkspace(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[WorkspacePatch](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" || len(name) > 80 {
		failField(w, http.StatusBadRequest, "name", "a name is required, up to 80 characters")
		return
	}
	if _, err := db.DB.ExecContext(r.Context(), `update workspaces set name = $1 where id = $2`, name, m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not rename the workspace")
		return
	}
	workspaceChanged(m.WorkspaceID, r.PathValue("workspace"))
	noted(r, m.WorkspaceID, "renamed", name)
	audit(r, Event{Kind: "workspace.renamed", Workspace: m.WorkspaceID, Target: name})
	borgo.JSON(w, http.StatusOK, Workspace{ID: m.WorkspaceID, Slug: r.PathValue("workspace"), Name: name, Role: m.Role})
}

//borgo:route GET /api/w/{workspace}/channels
func listChannels(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	channels, err := channelsFor(r.Context(), m)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channels")
		return
	}
	borgo.JSON(w, http.StatusOK, ChannelList{Channels: channels})
}

type NewChannel struct {
	Slug  string `json:"slug"`
	Name  string `json:"name"`
	Kind  string `json:"kind"`
	Topic string `json:"topic"`
}

//borgo:route POST /api/w/{workspace}/channels
func createChannel(w http.ResponseWriter, r *http.Request) {
	// a guest opens nothing; who of the others opens a public room, and who a
	// private one, is the workspace's to say
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "channel", 30, time.Hour, "that is a lot of rooms for one hour") {
		return
	}
	in, err := borgo.Bind[NewChannel](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	in.Slug = strings.ToLower(strings.TrimSpace(in.Slug))
	in.Name = strings.TrimSpace(in.Name)
	in.Topic = strings.TrimSpace(in.Topic)
	if in.Kind == "" {
		in.Kind = "public"
	}
	if in.Kind != "public" && in.Kind != "private" {
		failField(w, http.StatusBadRequest, "kind", `kind must be "public" or "private"`)
		return
	}
	opening := access.OpenPublicRoom
	if in.Kind == "private" {
		opening = access.OpenPrivateRoom
	}
	if !permit(w, r, m, opening, nil) {
		return
	}
	// dm-<id>-<id> is how a direct conversation is addressed
	if !slugRe.MatchString(in.Slug) || strings.HasPrefix(in.Slug, "dm-") {
		failField(w, http.StatusBadRequest, "slug", "2-39 characters: lowercase letters, digits and dashes")
		return
	}
	if len(in.Topic) > 200 {
		failField(w, http.StatusBadRequest, "topic", "a topic is up to 200 characters")
		return
	}
	if in.Name == "" {
		in.Name = in.Slug
	}

	var c Channel
	err = scanChannel(db.DB.QueryRowContext(r.Context(),
		`insert into channels as c (workspace_id, slug, name, kind, topic, created_by)
		 values ($1, $2, $3, $4, $5, $6)
		 returning `+channelColumns,
		m.WorkspaceID, in.Slug, in.Name, in.Kind, in.Topic, me.UserID,
	), &c)
	if err != nil {
		if isUnique(err, "channels_workspace_id_slug_key") {
			failField(w, http.StatusConflict, "slug", "a channel with that address already exists")
			return
		}
		fail(w, http.StatusInternalServerError, "could not create the channel")
		return
	}
	// the opener is a member of what they opened, private or not
	if err := joinChannel(r.Context(), c.ID, me.UserID); err != nil {
		fail(w, http.StatusInternalServerError, "channel created, but you were not added to it")
		return
	}
	revalidateStats()
	channelChanged(r.Context(), c, r.PathValue("workspace"))
	notedIn(r, m.WorkspaceID, "room-opened", "#"+c.Name+" ("+c.Kind+")", unnamedRoom+" ("+c.Kind+")", c)
	borgo.JSON(w, http.StatusCreated, c)
}

// joining reads from now: what was said before is history, not a backlog
func joinChannel(ctx context.Context, channelID, userID int64) error {
	_, err := db.DB.ExecContext(ctx,
		`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now())
		 on conflict do nothing`, channelID, userID)
	return err
}

func memberOf(ctx context.Context, workspaceID, userID int64) (Person, error) {
	var p Person
	err := scanPerson(db.DB.QueryRowContext(ctx,
		`select `+personColumns+`
		   from memberships m join users u on u.id = m.user_id
		  where m.workspace_id = $1 and u.id = $2`, workspaceID, userID), &p)
	return p, err
}

type NewDM struct {
	UserID int64 `json:"userId"`
	// more than one makes a conversation of several, up to maxGroup others
	UserIDs []int64 `json:"userIds"`
}

const maxGroup = 8

// namePeers says who a conversation is with, as one of its people sees it
func namePeers(c *Channel, people []Person, me int64) {
	var names []string
	c.PeerID, c.PeerName, c.PeerAvatar = 0, gonePeer, ""
	for _, p := range people {
		if p.ID == me {
			continue
		}
		names = append(names, p.DisplayName)
		c.PeerID, c.PeerAvatar = p.ID, p.Avatar
	}
	if len(names) > 0 {
		sort.Strings(names)
		c.PeerName = strings.Join(names, ", ")
	}
	if c.Group = len(names) > 1; c.Group {
		c.PeerID, c.PeerAvatar = 0, ""
	}
}

// a direct conversation is a channel of its people, found again by its
// address: the same people always open the same one
//
//borgo:route POST /api/w/{workspace}/dms
func openDM(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleMember)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "dm", 60, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.Bind[NewDM](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	// one list, whichever field it came in: each person once, without me
	seen := map[int64]bool{me.UserID: true}
	var others []int64
	for _, id := range append([]int64{in.UserID}, in.UserIDs...) {
		if id == 0 || seen[id] {
			continue
		}
		seen[id] = true
		others = append(others, id)
	}
	if len(others) == 0 {
		failField(w, http.StatusBadRequest, "userId", "that is you")
		return
	}
	if len(others) > maxGroup {
		failField(w, http.StatusBadRequest, "userIds", "a conversation holds up to nine people: open a private room for more")
		return
	}
	people := []Person{}
	for _, id := range others {
		p, err := memberOf(r.Context(), m.WorkspaceID, id)
		if err != nil {
			failField(w, http.StatusNotFound, "userId", "no such member")
			return
		}
		people = append(people, p)
	}
	ids := append([]int64{me.UserID}, others...)
	sort.Slice(ids, func(i, j int) bool { return ids[i] < ids[j] })
	slug := "dm"
	for _, id := range ids {
		slug += "-" + strconv.FormatInt(id, 10)
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channels (workspace_id, slug, name, kind, created_by) values ($1, $2, $2, 'dm', $3)
		 on conflict (workspace_id, slug) do nothing`, m.WorkspaceID, slug, me.UserID,
	); err != nil {
		fail(w, http.StatusInternalServerError, "could not open the conversation")
		return
	}
	var c Channel
	if err := scanChannel(db.DB.QueryRowContext(r.Context(),
		`select `+channelColumns+` from channels c where c.workspace_id = $1 and c.slug = $2`,
		m.WorkspaceID, slug), &c); err != nil {
		fail(w, http.StatusInternalServerError, "could not open the conversation")
		return
	}
	for _, id := range ids {
		if err := joinChannel(r.Context(), c.ID, id); err != nil {
			fail(w, http.StatusInternalServerError, "could not open the conversation")
			return
		}
		userChanged(id, r.PathValue("workspace"))
	}
	namePeers(&c, people, me.UserID)
	borgo.JSON(w, http.StatusOK, c)
}

// who is in a room because somebody let them in. In a public one that is
// its guests: a member's row there only remembers what they have read
func channelPeople(ctx context.Context, c Channel) ([]Person, error) {
	rows, err := db.DB.QueryContext(ctx,
		`select `+personColumns+`
		   from channel_members cm
		   join users u on u.id = cm.user_id
		   join memberships m on m.user_id = u.id and m.workspace_id = $2
		  where cm.channel_id = $1 and ($3 <> 'public' or m.role = 'guest')
		  order by u.display_name, u.id`, c.ID, c.WorkspaceID, c.Kind)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Person{}
	for rows.Next() {
		var p Person
		if err := scanPerson(rows, &p); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// roomLabel is a room as the record and the security log name it: by its
// name, and a conversation by what it is - its name is the people in it
func roomLabel(c Channel) string {
	if c.Kind == "dm" {
		return "a conversation"
	}
	return "#" + c.Name
}

// canManage is everything about a room: its name, whether it is public,
// archived or deleted, where newcomers start. Its admins and owners'.
// Keeping it in order - moderating - is asked of may (access.Moderate).
func canManage(m Membership, c Channel) bool {
	return c.Kind != "dm" && m.Role.atLeast(RoleAdmin)
}

// moderates is may(Moderate) for a handler that only needs the answer:
// what could not be read is no.
func moderates(ctx context.Context, m Membership, c Channel) bool {
	ok, err := may(ctx, m, access.Moderate, &c)
	return err == nil && ok
}

//borgo:route GET /api/w/{workspace}/channels/{channel}
func viewChannel(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	people, err := channelPeople(r.Context(), c)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channel")
		return
	}
	f, err := factsOf(r.Context(), db.DB, m, &c)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channel")
		return
	}
	moderators, err := moderatorsOf(r.Context(), c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channel")
		return
	}
	if c.Kind == "dm" {
		namePeers(&c, people, me.UserID)
	}
	if err := db.DB.QueryRowContext(r.Context(),
		`select coalesce(max(muted::int), 0) = 1, coalesce(max(starred::int), 0) = 1, coalesce(max(notify), 'all')
		   from channel_members where channel_id = $1 and user_id = $2`,
		c.ID, me.UserID).Scan(&c.Muted, &c.Starred, &c.Notify); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channel")
		return
	}
	links, err := roomLinks(r.Context(), db.DB, c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channel")
		return
	}
	borgo.JSON(w, http.StatusOK, ChannelDetail{Channel: c, Members: people, CanManage: canManage(m, c), Links: links,
		// from outside a room nothing is added to it, whatever the role
		CanCall:           !c.Left && access.Decide(f, access.CallRoom),
		CanPin:            !c.Left && !c.Archived && access.Decide(f, access.Pin),
		CanModerate:       access.Decide(f, access.Moderate),
		CanNameModerators: c.Kind != "dm" && access.MayName(string(m.Role)),
		Moderators:        moderators})
}

type ChannelPatch struct {
	Name     *string `json:"name"`
	Topic    *string `json:"topic"`
	Archived *bool   `json:"archived"`
	// "everyone" or "admins"
	Posting *string `json:"posting"`
	// "public" or "private": a room is opened to the workspace, or closed
	// to whoever has been in it
	Kind *string `json:"kind"`
	// "everyone" or "admins": who calls the room with @channel and @here,
	// among those the workspace lets
	Calling *string `json:"calling"`
	// a public room a newcomer starts in
	Default *bool `json:"default"`
}

//borgo:route PATCH /api/w/{workspace}/channels/{channel}
func patchChannel(w http.ResponseWriter, r *http.Request) {
	_, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	keeper := canManage(m, c)
	if !keeper && !moderates(r.Context(), m, c) {
		fail(w, http.StatusForbidden, "only an admin can change a channel")
		return
	}
	in, err := borgo.Bind[ChannelPatch](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	// a moderator keeps the room's topic and who writes and calls in it;
	// what it is called, who reads it and whether it goes on are its admins'
	if !keeper && (in.Name != nil || in.Archived != nil || in.Kind != nil || in.Default != nil) {
		fail(w, http.StatusForbidden, "a moderator changes a room's topic, who may write in it and who may use @channel and @here in it: the rest is for the workspace's admins")
		return
	}
	if in.Name != nil {
		c.Name = strings.TrimSpace(*in.Name)
		if c.Name == "" || len(c.Name) > 80 {
			failField(w, http.StatusBadRequest, "name", "a name is required, up to 80 characters")
			return
		}
	}
	if in.Topic != nil {
		c.Topic = strings.TrimSpace(*in.Topic)
		if len(c.Topic) > 200 {
			failField(w, http.StatusBadRequest, "topic", "a topic is up to 200 characters")
			return
		}
	}
	if in.Archived != nil {
		c.Archived = *in.Archived
	}
	if in.Posting != nil {
		if *in.Posting != "everyone" && *in.Posting != "admins" {
			failField(w, http.StatusBadRequest, "posting", `"everyone" or "admins"`)
			return
		}
		c.Posting = *in.Posting
	}
	if in.Calling != nil {
		if *in.Calling != "everyone" && *in.Calling != "admins" {
			failField(w, http.StatusBadRequest, "calling", `"everyone" or "admins"`)
			return
		}
		c.Calling = *in.Calling
	}
	was, wasDefault := c.Kind, c.Default
	if in.Kind != nil && *in.Kind != c.Kind {
		if (*in.Kind != "public" && *in.Kind != "private") || c.Kind == "dm" {
			failField(w, http.StatusBadRequest, "kind", `a room is "public" or "private"`)
			return
		}
		if c.Slug == "general" {
			failField(w, http.StatusConflict, "kind", "the room everybody starts in stays open to everybody")
			return
		}
		c.Kind = *in.Kind
	}
	if in.Default != nil {
		c.Default = *in.Default
	}
	// a newcomer starts in rooms that are open, to everybody and for talking
	if c.Default && (c.Kind != "public" || c.Archived) {
		if in.Default != nil && *in.Default {
			failField(w, http.StatusConflict, "default", "a room newcomers start in is a public one, and not archived")
			return
		}
		c.Default = false
	}
	const broke = "could not change the channel"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	if was != c.Kind && c.Kind == "private" {
		// A row in channel_members was, for a member of a public room, only
		// what they had read; from here it is the key. Whoever walked out
		// keeps none: before the door closes, so that there is no moment in
		// which a private room is read by somebody who had left it.
		if _, err := tx.ExecContext(r.Context(),
			`delete from channel_members cm using channel_left gone
			  where gone.channel_id = cm.channel_id and gone.user_id = cm.user_id and cm.channel_id = $1`, c.ID); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
		if _, err := tx.ExecContext(r.Context(), `delete from channel_left where channel_id = $1`, c.ID); err != nil {
			fail(w, http.StatusInternalServerError, broke)
			return
		}
	}
	if _, err := tx.ExecContext(r.Context(),
		`update channels set name = $1, topic = $2,
		        archived_at = case when $3 then coalesce(archived_at, now()) end,
		        posting = $5, kind = $6, calling = $7, is_default = $8
		  where id = $4`, c.Name, c.Topic, c.Archived, c.ID, c.Posting, c.Kind, c.Calling, c.Default,
	); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	if was != c.Kind && c.Kind == "private" {
		// whoever closes a room is in it: an admin who had never opened it
		// would otherwise have locked the door from outside (found by
		// probes/record.ts)
		if me, ok := borgo.GetSession[Me](r); ok {
			if err := joinChannel(r.Context(), c.ID, me.UserID); err != nil {
				borgo.Log(r).Error("close room: its closer was not let in", "err", err)
			}
		}
	}
	if c.Archived {
		// nothing more is said in an archived room, aloud either
		recheckVoiceTopic(topicOf("channel:", c.ID))
	}
	if was != c.Kind {
		// closed: whoever was listening and is not among its people is sent
		// to ask again, and is refused. Opened or closed, every frame of
		// the workspace lists it differently
		recheckTopic(topicOf("channel:", c.ID))
		workspaceChanged(c.WorkspaceID, r.PathValue("workspace"))
	}
	channelChanged(r.Context(), c, r.PathValue("workspace"))
	notedIn(r, m.WorkspaceID, "room-changed", "#"+c.Name+changed(in, was, wasDefault, c), unnamedRoom, c)
	// what changes who reads a room, or whether anything more is said in it,
	// is the security log's too: a private room opened to everybody shows
	// them all that was said in it
	if was != c.Kind || in.Archived != nil || in.Posting != nil {
		audit(r, Event{Kind: "room.changed", Workspace: m.WorkspaceID, Target: "#" + c.Name + changed(ChannelPatch{Archived: in.Archived, Posting: in.Posting}, was, c.Default, c)})
	}
	borgo.JSON(w, http.StatusOK, c)
}

// A room is archived before it is deleted: archiving stops what is said in
// it and can be undone, deleting takes away everything that was said, and
// the files with it, and cannot. Two steps, so the second is never the
// slip of a hand. A conversation between two people is nobody's to delete
// but theirs, message by message.
//
//borgo:route DELETE /api/w/{workspace}/channels/{channel}
func deleteChannel(w http.ResponseWriter, r *http.Request) {
	_, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if c.Kind == "dm" || !m.Role.atLeast(RoleAdmin) {
		fail(w, http.StatusForbidden, "only an admin can delete a room")
		return
	}
	if !c.Archived {
		fail(w, http.StatusConflict, "archive the room first: a room can be deleted only once it is archived")
		return
	}
	// a room under a hold, or one somebody under a hold wrote in, stays
	if kept, err := roomHeld(r.Context(), c); err != nil || kept {
		fail(w, http.StatusConflict, "a legal hold covers what was said in this room: an owner releases it before the room is deleted")
		return
	}
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not delete the room")
		return
	}
	defer tx.Rollback()
	var files []string
	rows, err := tx.QueryContext(r.Context(), `select id from attachments where channel_id = $1`, c.ID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not delete the room")
		return
	}
	for rows.Next() {
		var id string
		if rows.Scan(&id) == nil {
			files = append(files, id)
		}
	}
	rows.Close()
	// archived still, under the delete itself: reopened meanwhile, it stays
	res, err := tx.ExecContext(r.Context(), `delete from channels where id = $1 and archived_at is not null`, c.ID)
	if err != nil || rows.Err() != nil {
		fail(w, http.StatusInternalServerError, "could not delete the room")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		fail(w, http.StatusConflict, "archive the room first: a room can be deleted only once it is archived")
		return
	}
	if tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not delete the room")
		return
	}
	// a room of many files in a bucket is many requests: not the answer's to wait for
	go removeAttachments(files)
	revalidateStats()
	workspaceChanged(c.WorkspaceID, r.PathValue("workspace"))
	// whoever had it open is holding the topic of a room that is gone
	recheckTopic(topicOf("channel:", c.ID))
	notedIn(r, m.WorkspaceID, "room-deleted", "#"+c.Name, unnamedRoom, c)
	audit(r, Event{Kind: "room.deleted", Workspace: m.WorkspaceID, Target: "#" + c.Name})
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type ChannelInvite struct {
	UserID int64 `json:"userId"`
}

// how a private room gains a member, and how a guest gains a room at all
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/members
func addChannelMember(w http.ResponseWriter, r *http.Request) {
	_, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !moderates(r.Context(), m, c) {
		fail(w, http.StatusForbidden, "only an admin or a moderator of the room can add people to it")
		return
	}
	in, err := borgo.Bind[ChannelInvite](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	person, err := memberOf(r.Context(), m.WorkspaceID, in.UserID)
	if err != nil {
		failField(w, http.StatusNotFound, "userId", "no such member")
		return
	}
	// let in by a role that still stands when the door opens
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not add them")
		return
	}
	defer tx.Rollback()
	if err := lockRoles(r.Context(), tx, m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not add them")
		return
	}
	if ok, err := mayUnderLock(r.Context(), tx, m, access.Moderate, &c); err != nil || !ok {
		fail(w, http.StatusForbidden, "only an admin or a moderator of the room can add people to it")
		return
	}
	_, err = tx.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id, last_read_at)
		 select $1, $2, now() where exists (select 1 from memberships where workspace_id = $3 and user_id = $2)
		 on conflict do nothing`, c.ID, person.ID, m.WorkspaceID)
	if err == nil {
		// brought back into a public room they had walked out of
		_, err = tx.ExecContext(r.Context(), `delete from channel_left where channel_id = $1 and user_id = $2`, c.ID, person.ID)
	}
	if err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, "could not add them")
		return
	}
	channelChanged(r.Context(), c, r.PathValue("workspace"))
	userChanged(person.ID, r.PathValue("workspace"))
	notedIn(r, m.WorkspaceID, "room-let-in", "@"+person.Username+" into #"+c.Name, "@"+person.Username+" into "+unnamedRoom, c)
	// let into a private room, somebody reads everything said in it so far
	if c.Kind != "public" {
		audit(r, Event{Kind: "room.member-added", Workspace: m.WorkspaceID, Subject: person.ID, Target: "#" + c.Name})
	}
	borgo.JSON(w, http.StatusOK, person)
}

// Walking out of a room, or being shown out of it. From a private room and
// for a guest that takes the key away. A member in a public room keeps
// reading it - it is public - and is no longer in it: off their list, told
// nothing of it, until they join again.
//
//borgo:route DELETE /api/w/{workspace}/channels/{channel}/members/{user}
func removeChannelMember(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	target, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return
	}
	// anyone may walk out of a room; putting someone else out is for its
	// admins and its moderators
	if c.Kind == "dm" || (target != me.UserID && !moderates(r.Context(), m, c)) {
		fail(w, http.StatusForbidden, "only an admin or a moderator of the room can remove people from it")
		return
	}
	// what leaving means is decided by the role of whoever leaves, read now;
	// somebody who is not in the workspace has no row to lose either way
	role := m.Role
	if target != me.UserID {
		if err := db.DB.QueryRowContext(r.Context(),
			`select role from memberships where workspace_id = $1 and user_id = $2`, m.WorkspaceID, target).Scan(&role); err != nil {
			role = RoleGuest
		}
		// a moderator shows out neither an admin, who keeps every room, nor
		// another moderator: only an admin undoes what an admin named
		if !canManage(m, c) {
			named, err := isModerator(r.Context(), c.ID, target)
			if err != nil || named || !access.MayModerate(string(m.Role), string(role)) {
				fail(w, http.StatusForbidden, "a moderator does not show out an admin or another moderator")
				return
			}
		}
	}
	if c.Kind == "public" && role != RoleGuest {
		if c.Slug == access.Commons {
			fail(w, http.StatusConflict, "the room everybody starts in is the one room nobody leaves")
			return
		}
		_, err = db.DB.ExecContext(r.Context(),
			`insert into channel_left (channel_id, user_id) values ($1, $2) on conflict do nothing`, c.ID, target)
	} else {
		_, err = db.DB.ExecContext(r.Context(),
			`delete from channel_members where channel_id = $1 and user_id = $2`, c.ID, target)
	}
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not remove them")
		return
	}
	channelChanged(r.Context(), c, r.PathValue("workspace"))
	userChanged(target, r.PathValue("workspace"))
	recheckSockets(target)
	// and a hook they made there acts no more (api/integrations.go)
	stopOrphanHooks(r.Context(), db.DB, m.WorkspaceID, c.ID)
	if target != me.UserID {
		notedIn(r, m.WorkspaceID, "room-shown-out", nameOf(r.Context(), target)+" from #"+c.Name, nameOf(r.Context(), target)+" from "+unnamedRoom, c)
		audit(r, Event{Kind: "room.member-removed", Workspace: m.WorkspaceID, Subject: target, Target: "#" + c.Name})
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// Back into a public room one had left, or was never in. It reads from
// now: what was said meanwhile is history, not a backlog. For whoever is
// already in the room this changes nothing, and whoever may not read it
// was answered by channelScope.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/join
func joinRoom(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "room-setting", 120, time.Minute, "slow down a little") {
		return
	}
	if c.Left {
		if _, err := db.DB.ExecContext(r.Context(),
			`delete from channel_left where channel_id = $1 and user_id = $2`, c.ID, me.UserID); err != nil {
			fail(w, http.StatusInternalServerError, "could not join the room")
			return
		}
		if err := touchRead(r.Context(), c.ID, me.UserID); err != nil {
			borgo.Log(r).Error("join room", "err", err)
		}
		c.Left = false
		userChanged(me.UserID, r.PathValue("workspace"))
	}
	borgo.JSON(w, http.StatusOK, c)
}

// The public rooms of a workspace this person reads and is not in: where
// "All rooms" finds a room again after it left the list. A guest has none -
// a room a guest is not in is a room a guest may not read.
//
//borgo:route GET /api/w/{workspace}/rooms/left
func roomsLeft(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select `+channelColumns+`
		   from channels c
		   join memberships mem on mem.workspace_id = c.workspace_id and mem.user_id = $2
		   left join channel_members cm on cm.channel_id = c.id and cm.user_id = $2
		  where c.workspace_id = $1 and `+access.ReadableSQL+` and not `+access.InSQL+`
		  order by c.archived_at is not null, c.name`, m.WorkspaceID, m.UserID)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the channels")
		return
	}
	defer rows.Close()
	out := ChannelList{Channels: []Channel{}}
	for rows.Next() {
		var c Channel
		if err := scanChannel(rows, &c); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the channels")
			return
		}
		c.Left = true
		out.Channels = append(out.Channels, c)
	}
	borgo.JSON(w, http.StatusOK, out)
}

const gonePeer = "someone who left"

type Done struct {
	OK bool `json:"ok"`
}

// changed says what a patch did to a room, for the record
func changed(in ChannelPatch, was string, wasDefault bool, c Channel) string {
	var parts []string
	if in.Name != nil || in.Topic != nil {
		parts = append(parts, "described")
	}
	if in.Archived != nil {
		if c.Archived {
			parts = append(parts, "archived")
		} else {
			parts = append(parts, "reopened")
		}
	}
	if in.Posting != nil {
		parts = append(parts, "written in by "+c.Posting)
	}
	if was != c.Kind {
		parts = append(parts, "made "+c.Kind)
	}
	if in.Calling != nil {
		parts = append(parts, "called with @channel by "+c.Calling)
	}
	if wasDefault != c.Default {
		if c.Default {
			parts = append(parts, "made a room newcomers start in")
		} else {
			parts = append(parts, "no longer a room newcomers start in")
		}
	}
	if len(parts) == 0 {
		return ""
	}
	return ": " + strings.Join(parts, ", ")
}
