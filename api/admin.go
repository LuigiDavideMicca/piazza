package api

import (
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What whoever runs the instance needs and nobody else may have: who is
// here, what it weighs, and the three things to do about an account or a
// workspace that should not be. An instance admin reads no message: the
// numbers are counted, the words are never selected.

type AdminOverview struct {
	Version      string `json:"version"`
	People       int    `json:"people"`
	Suspended    int    `json:"suspended"`
	Workspaces   int    `json:"workspaces"`
	Messages     int    `json:"messages"`
	Files        int    `json:"files"`
	StorageBytes int64  `json:"storageBytes"`
	Signups      string `json:"signups"`
	Mail         bool   `json:"mail"`
	RateLimits   bool   `json:"rateLimits"`
}

type AdminUser struct {
	ID            int64     `json:"id"`
	Username      string    `json:"username"`
	DisplayName   string    `json:"displayName"`
	Email         string    `json:"email"`
	EmailVerified bool      `json:"emailVerified"`
	Admin         bool      `json:"admin"`
	Suspended     bool      `json:"suspended"`
	CreatedAt     time.Time `json:"createdAt"`
	Workspaces    int       `json:"workspaces"`
	Messages      int       `json:"messages"`
}

type AdminUsers struct {
	Users []AdminUser `json:"users"`
	Total int         `json:"total"`
}

type AdminWorkspace struct {
	ID           int64      `json:"id"`
	Slug         string     `json:"slug"`
	Name         string     `json:"name"`
	CreatedAt    time.Time  `json:"createdAt"`
	Owners       string     `json:"owners"`
	Members      int        `json:"members"`
	Messages     int        `json:"messages"`
	StorageBytes int64      `json:"storageBytes"`
	LastMessage  *time.Time `json:"lastMessage"`
}

type AdminWorkspaces struct {
	Workspaces []AdminWorkspace `json:"workspaces"`
	Total      int              `json:"total"`
}

const adminPage = 100

//borgo:route GET /api/admin/overview
func adminOverview(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	o := AdminOverview{Version: Version, Signups: instance.signups, Mail: mailEnabled(), RateLimits: instance.rateLimits}
	err := db.DB.QueryRowContext(r.Context(),
		`select (select count(*) from users), (select count(*) from users where suspended_at is not null),
		        (select count(*) from workspaces), (select count(*) from messages where deleted_at is null),
		        (select count(*) from attachments), (select coalesce(sum(bytes), 0) from attachments)`,
	).Scan(&o.People, &o.Suspended, &o.Workspaces, &o.Messages, &o.Files, &o.StorageBytes)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the instance")
		return
	}
	borgo.JSON(w, http.StatusOK, o)
}

func likeQuery(r *http.Request) string {
	q := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("q")))
	if len(q) > 100 {
		q = q[:100]
	}
	return "%" + likeEscaper.Replace(q) + "%"
}

//borgo:route GET /api/admin/users
func adminUsers(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	q := likeQuery(r)
	out := AdminUsers{Users: []AdminUser{}}
	const where = ` where (lower(u.username) like $1 escape '!' or lower(u.email) like $1 escape '!' or lower(u.display_name) like $1 escape '!')`
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from users u`+where, q).Scan(&out.Total); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the accounts")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select u.id, u.username, u.display_name, u.email, u.email_verified_at is not null, u.instance_admin,
		        u.suspended_at is not null, u.created_at,
		        (select count(*) from memberships m where m.user_id = u.id),
		        (select count(*) from messages msg where msg.user_id = u.id and msg.deleted_at is null)
		   from users u`+where+` order by u.id desc limit $2`, q, adminPage)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the accounts")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var u AdminUser
		if err := rows.Scan(&u.ID, &u.Username, &u.DisplayName, &u.Email, &u.EmailVerified, &u.Admin, &u.Suspended,
			&u.CreatedAt, &u.Workspaces, &u.Messages); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the accounts")
			return
		}
		u.Admin = u.Admin || instance.admins[u.Username]
		out.Users = append(out.Users, u)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route GET /api/admin/workspaces
func adminWorkspaces(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	q := likeQuery(r)
	out := AdminWorkspaces{Workspaces: []AdminWorkspace{}}
	const where = ` where (lower(w.slug) like $1 escape '!' or lower(w.name) like $1 escape '!')`
	if err := db.DB.QueryRowContext(r.Context(), `select count(*) from workspaces w`+where, q).Scan(&out.Total); err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspaces")
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select w.id, w.slug, w.name, w.created_at,
		        coalesce((select string_agg(u.username, ', ' order by u.username) from memberships m
		                    join users u on u.id = m.user_id where m.workspace_id = w.id and m.role = 'owner'), ''),
		        (select count(*) from memberships m where m.workspace_id = w.id),
		        (select count(*) from messages msg join channels c on c.id = msg.channel_id
		          where c.workspace_id = w.id and msg.deleted_at is null),
		        (select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id where c.workspace_id = w.id),
		        (select max(msg.created_at) from messages msg join channels c on c.id = msg.channel_id where c.workspace_id = w.id)
		   from workspaces w`+where+` order by w.id desc limit $2`, q, adminPage)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the workspaces")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var ws AdminWorkspace
		if err := rows.Scan(&ws.ID, &ws.Slug, &ws.Name, &ws.CreatedAt, &ws.Owners, &ws.Members, &ws.Messages,
			&ws.StorageBytes, &ws.LastMessage); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the workspaces")
			return
		}
		out.Workspaces = append(out.Workspaces, ws)
	}
	borgo.JSON(w, http.StatusOK, out)
}

// the account an admin route names, which is never the admin's own: nobody
// suspends, demotes or deletes themselves from this page by a slip
func adminTarget(w http.ResponseWriter, r *http.Request) (int64, bool) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return 0, false
	}
	id, err := strconv.ParseInt(r.PathValue("user"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "user id must be a number")
		return 0, false
	}
	if id == me.UserID {
		fail(w, http.StatusConflict, "that is you: this page does it to other people")
		return 0, false
	}
	var exists bool
	if err := db.DB.QueryRowContext(r.Context(), `select exists (select 1 from users where id = $1)`, id).Scan(&exists); err != nil || !exists {
		fail(w, http.StatusNotFound, "no such account")
		return 0, false
	}
	return id, true
}

type Suspension struct {
	Suspended bool `json:"suspended"`
}

// a suspended account signs in nowhere: its next request, in any browser,
// is nobody's. Its words stay where they were said
//
//borgo:route POST /api/admin/users/{user}/suspend
func adminSuspend(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[Suspension](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update users set suspended_at = case when $1 then coalesce(suspended_at, now()) end where id = $2`, in.Suspended, id); err != nil {
		fail(w, http.StatusInternalServerError, "could not change the account")
		return
	}
	if in.Suspended {
		recheckSockets(id)
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type AdminGrant struct {
	Admin bool `json:"admin"`
}

//borgo:route POST /api/admin/users/{user}/admin
func adminGrant(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok {
		return
	}
	in, err := borgo.Bind[AdminGrant](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	me, _ := borgo.GetSession[Me](r)
	const broke = "could not change the account"
	tx, err := db.DB.BeginTx(r.Context(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	defer tx.Rollback()
	// both rows, in one order: two admins taking the flag from each other at
	// once would each read the other as still an admin, and leave nobody.
	// The second to get here finds they no longer are
	locked, err := tx.QueryContext(r.Context(),
		`select id from users where id in ($1, $2) order by id for update`, me.UserID, id)
	if err != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	for locked.Next() {
	}
	locked.Close()
	var flagged bool
	var username string
	if err := tx.QueryRowContext(r.Context(),
		`select instance_admin, username from users where id = $1 and suspended_at is null`, me.UserID,
	).Scan(&flagged, &username); err != nil || !(flagged || instance.admins[username]) {
		fail(w, http.StatusNotFound, "not found")
		return
	}
	if _, err := tx.ExecContext(r.Context(), `update users set instance_admin = $1 where id = $2`, in.Admin, id); err != nil || tx.Commit() != nil {
		fail(w, http.StatusInternalServerError, broke)
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

type ResetLink struct {
	// the path of the link: the page puts its own address in front
	Path      string    `json:"path"`
	ExpiresAt time.Time `json:"expiresAt"`
}

// How somebody gets back in on a server that sends no mail: the admin
// writes the link and hands it over however they like. A day, not an hour,
// because it travels by hand
//
//borgo:route POST /api/admin/users/{user}/reset-link
func adminResetLink(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok {
		return
	}
	var email string
	if err := db.DB.QueryRowContext(r.Context(), `select email from users where id = $1`, id).Scan(&email); err != nil {
		fail(w, http.StatusNotFound, "no such account")
		return
	}
	// the token is tied to no address: opening it proves nothing about the inbox
	token, err := newEmailToken(r.Context(), id, "reset", "", 24*time.Hour)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not write the link")
		return
	}
	borgo.JSON(w, http.StatusCreated, ResetLink{Path: "/reset/" + token, ExpiresAt: time.Now().Add(24 * time.Hour)})
}

//borgo:route DELETE /api/admin/users/{user}
func adminDeleteUser(w http.ResponseWriter, r *http.Request) {
	id, ok := adminTarget(w, r)
	if !ok {
		return
	}
	held, err := deleteAccount(r.Context(), id)
	if errors.Is(err, errHoldsWorkspaces) {
		fail(w, http.StatusConflict, "they are the only owner of "+strings.Join(held, ", ")+": delete those workspaces first, or have them hand them over")
		return
	}
	if err != nil {
		log.Printf("admin delete account: %v", err)
		fail(w, http.StatusInternalServerError, "could not delete the account")
		return
	}
	recheckSockets(id)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route DELETE /api/admin/workspaces/{id}
func adminDeleteWorkspace(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		fail(w, http.StatusBadRequest, "workspace id must be a number")
		return
	}
	var exists bool
	if err := db.DB.QueryRowContext(r.Context(), `select exists (select 1 from workspaces where id = $1)`, id).Scan(&exists); err != nil || !exists {
		fail(w, http.StatusNotFound, "no such workspace")
		return
	}
	if err := deleteWorkspace(r.Context(), id); err != nil {
		log.Printf("admin delete workspace: %v", err)
		fail(w, http.StatusInternalServerError, "could not delete the workspace")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}
