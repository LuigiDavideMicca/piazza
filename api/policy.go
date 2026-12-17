package api

import (
	"context"
	"database/sql"
	"log"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/policy"
)

// What whoever runs the instance decides about the door, kept: SIGNIN says
// whether a password opens it at all, SESSION_LIFETIME and SESSION_IDLE how
// long a browser stays signed in, PASSWORD_MIN_LENGTH and a list of the
// most common passwords which new passwords are refused. A workspace's
// owner may ask for shorter sessions for the people in it, never longer.
// The deciding is in piazza/policy, where it needs no database to be
// tested; what is here asks the database and answers.

func init() {
	// read after the provider was: package variables are all set before
	// any init runs
	if instance.signin == policy.Provider {
		if !anyProvider() {
			log.Fatalf(`piazza: SIGNIN is "provider" and no identity provider is set: OIDC (OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET), SAML (SAML_IDP_METADATA_URL or _FILE) or LDAP (LDAP_URL), or nobody could sign in`)
		}
		// an invite makes an account with a password, which this refuses: the
		// two together would let nobody new in, and say nothing about it
		if live().signups == "invite" {
			log.Fatalf(`piazza: SIGNUPS is "invite" and SIGNIN is "provider": an invite makes an account with a password, which SIGNIN refuses. Use SIGNUPS=open with SIGNUP_DOMAINS, or closed`)
		}
		if len(instance.admins) == 0 {
			log.Printf(`piazza: SIGNIN is "provider" and INSTANCE_ADMINS names nobody: on a day the provider is down, nobody signs in at all`)
		} else {
			log.Printf(`piazza: SIGNIN is "provider": a password signs in only the %d account(s) named in INSTANCE_ADMINS`, len(instance.admins))
		}
	}
}

// providerOnly says whether a password opens nothing here but the way in
// kept for the instance admins named in .env.
func providerOnly() bool { return instance.signin == policy.Provider }

// breakGlass says whether an account may still sign in with its password
// where SIGNIN is "provider": only one INSTANCE_ADMINS names. Not an admin
// made from /admin: whoever holds .env holds this door, and nobody else.
func breakGlass(username string) bool {
	return instance.admins[strings.ToLower(strings.TrimSpace(username))]
}

const providerOnlyWords = "this server signs people in through its identity provider only"

// passwordRefused answers 400 and returns true when a new password breaks
// the instance's rules, under the name of the form's field.
func passwordRefused(w http.ResponseWriter, field, password, username, email string) bool {
	why := policy.Refusal(password, instance.passwordMin, username, email)
	if why == "" {
		return false
	}
	failField(w, http.StatusBadRequest, field, why)
	return true
}

// ---------------------------------------------------------------------------
// how long a browser stays signed in

// sessionsOf is the instance's sessions held to the strictest the
// workspaces of one person ask, in minutes, as the database reads them.
func sessionsOf(lifetime, idle sql.NullInt64) policy.Sessions {
	return instance.sessions.Within(lifetime.Int64, idle.Int64)
}

// what the workspaces of one person ask of their sessions, at the
// strictest: a lateral join on users u, read by CheckSession on every
// request and by the sweep below
const workspaceSessions = `left join lateral (
	select min(w.session_lifetime_minutes) lifetime, min(w.session_idle_minutes) idle
	  from memberships m join workspaces w on w.id = m.workspace_id
	 where m.user_id = u.id and (w.session_lifetime_minutes is not null or w.session_idle_minutes is not null)) p on true`

// the heartbeat a page sends while it is on the screen, to say somebody is
// online: it is the page, not the person, and it does not count as a use
func automatic(r *http.Request) bool {
	return r.Method == http.MethodPost && strings.HasSuffix(r.URL.Path, "/presence")
}

// A socket is judged at its handshake and lives long after it: one whose
// browser has run out of time would go on hearing what is said until its tab
// closed. Every so often, the sessions whose time is over are marked ended,
// and their sockets are sent back to dial again: the handshake asks again,
// and CheckSession now says nobody. On the schedule: api/schedule.go.

// often enough that a socket outlives its session by little: a quarter of a
// minute, or a twelfth of an idle limit where that is shorter
func sweepEvery() time.Duration {
	every := 15 * time.Second
	if s := instance.sessions.SeenEvery(); s < every {
		every = s
	}
	return every
}

var sweeping sync.Mutex

func sweepSessions(ctx context.Context) {
	if !sweeping.TryLock() {
		return
	}
	defer sweeping.Unlock()
	// the shortest anybody is held to, so that the database hands over only
	// the rows that could be over, and policy.Over decides each
	var shortest, idlest sql.NullInt64
	if err := db.DB.QueryRowContext(ctx,
		`select min(session_lifetime_minutes), min(session_idle_minutes) from workspaces
		  where session_lifetime_minutes is not null or session_idle_minutes is not null`).Scan(&shortest, &idlest); err != nil {
		borgo.LogContext(ctx).Error("sessions", "err", err)
		return
	}
	least := sessionsOf(shortest, idlest)
	idle := least.Idle
	if idle == 0 {
		// no idle limit anywhere: a lifetime long, nothing is idle
		idle = least.Lifetime
	}
	rows, err := db.DB.QueryContext(ctx,
		`select s.id, s.created_at, s.last_seen_at, p.lifetime, p.idle
		   from sessions s join users u on u.id = s.user_id `+workspaceSessions+`
		  where s.revoked_at is null
		    and (s.created_at < now() - $1::interval or s.last_seen_at < now() - $2::interval)
		  limit 5000`, least.Lifetime.String(), idle.String())
	if err != nil {
		borgo.LogContext(ctx).Error("sessions", "err", err)
		return
	}
	now := time.Now()
	var over []string
	for rows.Next() {
		var id string
		var began, seen time.Time
		var lifetime, idle sql.NullInt64
		if err := rows.Scan(&id, &began, &seen, &lifetime, &idle); err != nil {
			borgo.LogContext(ctx).Error("sessions", "err", err)
			rows.Close()
			return
		}
		if sessionsOf(lifetime, idle).Over(began, seen, now) {
			over = append(over, id)
		}
	}
	rows.Close()
	if len(over) == 0 {
		return
	}
	// ended as a browser closed from another is: listed nowhere, and nobody's
	if _, err := db.DB.ExecContext(ctx, `update sessions set revoked_at = now() where id = any($1) and revoked_at is null`, over); err != nil {
		borgo.LogContext(ctx).Error("sessions", "err", err)
		return
	}
	ended := make(map[string]bool, len(over))
	for _, id := range over {
		ended[id] = true
	}
	borgo.Disconnect(func(me Me, _ []string) bool { return me.SID != "" && ended[me.SID] })
}

// ---------------------------------------------------------------------------
// a workspace's own, shorter sessions

type SessionPolicy struct {
	// how long a browser of somebody in this workspace stays signed in, in
	// minutes; 0 is the server's own
	LifetimeMinutes int `json:"lifetimeMinutes"`
	// how long it may sit unused, in minutes; 0 is the server's own
	IdleMinutes int `json:"idleMinutes"`
}

type SessionPolicyView struct {
	LifetimeMinutes int `json:"lifetimeMinutes"`
	IdleMinutes     int `json:"idleMinutes"`
	// what the server itself gives, which a workspace cannot lengthen: the
	// idle limit is 0 where the server sets none
	ServerLifetimeMinutes int `json:"serverLifetimeMinutes"`
	ServerIdleMinutes     int `json:"serverIdleMinutes"`
}

func minutes(d time.Duration) int { return int(d / time.Minute) }

//borgo:route GET /api/w/{workspace}/sessions
func readSessionPolicy(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleAdmin)
	if !ok {
		return
	}
	var lifetime, idle sql.NullInt64
	if err := db.DB.QueryRowContext(r.Context(),
		`select session_lifetime_minutes, session_idle_minutes from workspaces where id = $1`, m.WorkspaceID).Scan(&lifetime, &idle); err != nil {
		fail(w, http.StatusInternalServerError, "could not read that")
		return
	}
	borgo.JSON(w, http.StatusOK, SessionPolicyView{
		LifetimeMinutes:       int(lifetime.Int64),
		IdleMinutes:           int(idle.Int64),
		ServerLifetimeMinutes: minutes(instance.sessions.Lifetime),
		ServerIdleMinutes:     minutes(instance.sessions.Idle),
	})
}

//borgo:route PUT /api/w/{workspace}/sessions
func setSessionPolicy(w http.ResponseWriter, r *http.Request) {
	_, m, ok := require(w, r, RoleOwner)
	if !ok {
		return
	}
	in, err := borgo.Bind[SessionPolicy](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	server := instance.sessions
	lifetime := time.Duration(in.LifetimeMinutes) * time.Minute
	idle := time.Duration(in.IdleMinutes) * time.Minute
	switch {
	case in.LifetimeMinutes < 0 || (lifetime > 0 && lifetime < policy.MinLifetime):
		failField(w, http.StatusBadRequest, "lifetimeMinutes", "an hour or more, or the server's own")
		return
	case lifetime > server.Lifetime:
		// what the server gives is the most anybody gets: an owner tightens
		failField(w, http.StatusBadRequest, "lifetimeMinutes", "this server signs people out sooner than that: a workspace can only ask for less")
		return
	case in.IdleMinutes < 0 || (idle > 0 && idle < policy.MinIdle):
		failField(w, http.StatusBadRequest, "idleMinutes", "five minutes or more, or the server's own")
		return
	case idle > 0 && server.Idle > 0 && idle > server.Idle:
		failField(w, http.StatusBadRequest, "idleMinutes", "this server signs people out sooner than that: a workspace can only ask for less")
		return
	case idle > 0 && idle > server.Within(int64(in.LifetimeMinutes), 0).Lifetime:
		failField(w, http.StatusBadRequest, "idleMinutes", "longer than a browser stays signed in: it would never be reached")
		return
	}
	nullable := func(n int) *int {
		if n <= 0 {
			return nil
		}
		return &n
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`update workspaces set session_lifetime_minutes = $1, session_idle_minutes = $2 where id = $3`,
		nullable(in.LifetimeMinutes), nullable(in.IdleMinutes), m.WorkspaceID); err != nil {
		fail(w, http.StatusInternalServerError, "could not save that")
		return
	}
	held := server.Within(int64(in.LifetimeMinutes), int64(in.IdleMinutes))
	what := "browsers stay signed in " + lengthWords(held.Lifetime)
	if held.Idle > 0 {
		what += ", and are signed out after " + lengthWords(held.Idle) + " unused"
	}
	noted(r, m.WorkspaceID, "sessions", what)
	audit(r, Event{Kind: "settings.changed", Workspace: m.WorkspaceID, Target: "sessions: " + what})
	// from now, not from the next sweep: whoever it signs out is signed out
	// when the owner's page comes back
	go sweepSessions(context.Background())
	borgo.JSON(w, http.StatusOK, in)
}

// a length of time as the record says it
func lengthWords(d time.Duration) string {
	switch {
	case d%(24*time.Hour) == 0:
		return plural(int(d/(24*time.Hour)), "day")
	case d%time.Hour == 0:
		return plural(int(d/time.Hour), "hour")
	}
	return plural(int(d/time.Minute), "minute")
}

func plural(n int, unit string) string {
	if n == 1 {
		return "1 " + unit
	}
	return strconv.Itoa(n) + " " + unit + "s"
}
