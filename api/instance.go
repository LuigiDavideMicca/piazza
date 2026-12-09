package api

import (
	"context"
	"log"
	"net/http"
	"os"
	"sort"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
	"piazza/policy"
	"piazza/secondstep"
)

// Version is what this build calls itself: the admin page and /api/instance
// say it. The image is built with the tag it was built from, so the two
// cannot disagree; a build from a checkout says so.
var Version = func() string {
	if v := strings.TrimPrefix(strings.TrimSpace(os.Getenv("PIAZZA_VERSION")), "v"); v != "" {
		return v
	}
	return "0.7.0-dev"
}()

// What whoever runs this instance decided, read once. The same image serves
// a closed family server and a public one: the difference is all here
type instanceConfig struct {
	publicURL         string
	signups           string
	workspaceCreation string
	admins            map[string]bool
	operatorName      string
	operatorEmail     string
	operatorCountry   string
	hosted            bool
	maxUploadBytes    int64
	maxStorageBytes   int64
	maxWorkspaces     int
	maxMembers        int
	rateLimits        bool
	// who must have a second step at sign-in, and whose it is for somebody
	// the identity provider signed in
	requireTwoStep secondstep.Require
	ssoSecondStep  secondstep.AfterProvider
	// days a line of the security log is kept, 0 for good
	securityLogDays int
	// what opens the door, how long a browser stays signed in, and the
	// fewest characters of a new password: api/policy.go
	signin      policy.Signin
	sessions    policy.Sessions
	passwordMin int
	// who may bring a workspace in from an archive, "admins" or
	// "creators", and the bytes the archive may weigh
	workspaceImport string
	importMaxBytes  int64
	// a message said into the microphone: whether one may be sent, and
	// the longest one may be, in seconds
	voiceMessages       bool
	voiceMessageSeconds int
	// the words inside files are read, for search to find them by
	fileSearch bool
	// days a draft kept on the server lasts untouched
	draftDays int
	// the smallest count the statistics show as it is
	statsMinCount int
	// the most a notification may say, on this instance: api/telling.go
	notifyDetail string
}

var instance = readInstance(env.Must())

func deref(s *string) string {
	if s == nil {
		return ""
	}
	return strings.TrimSpace(*s)
}

func megabytes(n float64) int64 {
	if n <= 0 {
		return 0
	}
	return int64(n * (1 << 20))
}

func readInstance(e env.Server) instanceConfig {
	c := instanceConfig{
		publicURL:         strings.TrimRight(deref(e.PUBLIC_URL), "/"),
		signups:           strings.ToLower(strings.TrimSpace(e.SIGNUPS)),
		workspaceCreation: strings.ToLower(strings.TrimSpace(e.WORKSPACE_CREATION)),
		admins:            map[string]bool{},
		operatorName:      deref(e.OPERATOR_NAME),
		operatorEmail:     deref(e.OPERATOR_EMAIL),
		operatorCountry:   deref(e.OPERATOR_COUNTRY),
		hosted:            e.HOSTED,
		maxUploadBytes:    megabytes(e.MAX_UPLOAD_MB),
		maxStorageBytes:   megabytes(e.MAX_STORAGE_MB),
		maxWorkspaces:     max(0, int(e.MAX_WORKSPACES_PER_USER)),
		maxMembers:        max(0, int(e.MAX_MEMBERS)),
		rateLimits:        e.RATE_LIMITS,
		securityLogDays:   int(e.SECURITY_LOG_DAYS),
		workspaceImport:   strings.ToLower(strings.TrimSpace(e.WORKSPACE_IMPORT)),
		importMaxBytes:    megabytes(e.IMPORT_MAX_MB),
		draftDays:         int(e.DRAFT_DAYS),
		statsMinCount:     int(e.STATS_MIN_COUNT),
		notifyDetail:      strings.ToLower(strings.TrimSpace(e.NOTIFY_DETAIL_MAX)),
	}
	if !isDetail(c.notifyDetail) {
		log.Fatalf("piazza: NOTIFY_DETAIL_MAX: expected full, sender or hidden, got %q", e.NOTIFY_DETAIL_MAX)
	}
	if e.DRAFT_DAYS != float64(c.draftDays) || c.draftDays < 1 || c.draftDays > 365 {
		log.Fatalf("piazza: DRAFT_DAYS: expected a whole number of days from 1 to 365, got %v", e.DRAFT_DAYS)
	}
	// below three, a count on a day can be one person's
	if e.STATS_MIN_COUNT != float64(c.statsMinCount) || c.statsMinCount < 3 || c.statsMinCount > 100 {
		log.Fatalf("piazza: STATS_MIN_COUNT: expected a whole number from 3 to 100, got %v", e.STATS_MIN_COUNT)
	}
	// a value nobody recognises is refused by name at boot, like every other
	// malformed variable: a typo in SIGNUPS must not read as "open"
	switch c.signups {
	case "open", "invite", "closed":
	default:
		log.Fatalf(`piazza: SIGNUPS: expected "open", "invite" or "closed", got %q`, e.SIGNUPS)
	}
	switch c.workspaceCreation {
	case "anyone", "admins":
	default:
		log.Fatalf(`piazza: WORKSPACE_CREATION: expected "anyone" or "admins", got %q`, e.WORKSPACE_CREATION)
	}
	switch c.workspaceImport {
	case "admins", "creators":
	default:
		log.Fatalf(`piazza: WORKSPACE_IMPORT: expected "admins" or "creators", got %q`, e.WORKSPACE_IMPORT)
	}
	if c.importMaxBytes == 0 {
		log.Fatalf("piazza: IMPORT_MAX_MB: an archive needs a size limit, got %v", e.IMPORT_MAX_MB)
	}
	// "everyone" misread as "off" would leave the doors as they were, with
	// nobody the wiser: these two are refused the same way
	var err error
	if c.requireTwoStep, err = secondstep.ParseRequire(e.REQUIRE_TWO_STEP); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.ssoSecondStep, err = secondstep.ParseAfterProvider(e.SSO_SECOND_STEP); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	// a fraction or a negative is a typo, and a typo must not empty the log
	if e.SECURITY_LOG_DAYS != float64(c.securityLogDays) || c.securityLogDays < 0 || c.securityLogDays > 3650 {
		log.Fatalf("piazza: SECURITY_LOG_DAYS: expected a whole number of days from 1 to 3650, or 0 to keep every line, got %v", e.SECURITY_LOG_DAYS)
	}
	// and so are these: a lifetime misread as the default would keep people
	// signed in for longer than whoever runs the server said
	if c.signin, err = policy.ParseSignin(e.SIGNIN); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.sessions.Lifetime, err = policy.ParseLength("SESSION_LIFETIME", e.SESSION_LIFETIME, false); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.sessions.Idle, err = policy.ParseLength("SESSION_IDLE", e.SESSION_IDLE, true); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if err := c.sessions.Check(); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	c.passwordMin = int(e.PASSWORD_MIN_LENGTH)
	if float64(c.passwordMin) != e.PASSWORD_MIN_LENGTH || c.passwordMin < policy.MinPasswordFloor || c.passwordMin > policy.MaxPasswordFloor {
		log.Fatalf("piazza: PASSWORD_MIN_LENGTH: a whole number from 8 to 128, got %v", e.PASSWORD_MIN_LENGTH)
	}
	switch strings.ToLower(strings.TrimSpace(e.VOICE_MESSAGES)) {
	case "on":
		c.voiceMessages = true
	case "off":
	default:
		log.Fatalf(`piazza: VOICE_MESSAGES: expected "on" or "off", got %q`, e.VOICE_MESSAGES)
	}
	switch strings.ToLower(strings.TrimSpace(e.FILE_SEARCH)) {
	case "on":
		c.fileSearch = true
	case "off":
	default:
		log.Fatalf(`piazza: FILE_SEARCH: expected "on" or "off", got %q`, e.FILE_SEARCH)
	}
	c.voiceMessageSeconds = int(e.VOICE_MESSAGE_SECONDS)
	if float64(c.voiceMessageSeconds) != e.VOICE_MESSAGE_SECONDS || c.voiceMessageSeconds < 10 || c.voiceMessageSeconds > 1800 {
		log.Fatalf("piazza: VOICE_MESSAGE_SECONDS: a whole number of seconds from 10 to 1800, got %v", e.VOICE_MESSAGE_SECONDS)
	}
	if c.maxUploadBytes == 0 {
		log.Fatalf("piazza: MAX_UPLOAD_MB: a file needs a size limit, got %v", e.MAX_UPLOAD_MB)
	}
	for _, name := range strings.Split(deref(e.INSTANCE_ADMINS), ",") {
		if name = strings.ToLower(strings.TrimSpace(name)); name != "" {
			c.admins[name] = true
		}
	}
	return c
}

// Instance is what anybody may know about this server before signing in: it
// is what the landing, the signup form and the legal pages are written from
type Instance struct {
	Version string `json:"version"`
	// PUBLIC_URL, or "" where nobody set it: what an absolute link is built on
	PublicURL         string `json:"publicUrl"`
	Signups           string `json:"signups"`
	WorkspaceCreation string `json:"workspaceCreation"`
	// an empty instance lets its first account in whatever Signups says
	Empty           bool   `json:"empty"`
	Mail            bool   `json:"mail"`
	Hosted          bool   `json:"hosted"`
	OperatorName    string `json:"operatorName"`
	OperatorEmail   string `json:"operatorEmail"`
	OperatorCountry string `json:"operatorCountry"`
	MaxUploadMB     int    `json:"maxUploadMb"`
	MaxStorageMB    int    `json:"maxStorageMb"`
	MaxWorkspaces   int    `json:"maxWorkspaces"`
	MaxMembers      int    `json:"maxMembers"`
	Gifs            bool   `json:"gifs"`
	// the name of the identity provider people may sign in through, "" for none
	SSO string `json:"sso"`
	// where an address must be for a new account, empty for anywhere
	SignupDomains []string `json:"signupDomains"`
	// who must have a second step at sign-in: "off", "admins" or "everyone".
	// The page that asks somebody to set one up says why from this
	RequireTwoStep string `json:"requireTwoStep"`
	// after the identity provider: "provider" when the second step is its
	// to ask, "piazza" when piazza asks its own too
	SSOSecondStep string `json:"ssoSecondStep"`
	// "password", or "provider" where only the identity provider signs
	// people in: the sign-in and signup pages say so
	Signin string `json:"signin"`
	// the fewest characters a new password may have, for the forms to say
	PasswordMin int `json:"passwordMin"`
	// calls between browsers: whether they are on, how many people one
	// holds, and whether the operator runs a relay or named a STUN server.
	// The privacy page says what each of those means for an address
	Voice      bool `json:"voice"`
	VoiceMax   int  `json:"voiceMax"`
	VoiceRelay bool `json:"voiceRelay"`
	VoiceStun  bool `json:"voiceStun"`
	// a message said into the microphone may be sent, and how many seconds
	// it may last
	VoiceMessages       bool `json:"voiceMessages"`
	VoiceMessageSeconds int  `json:"voiceMessageSeconds"`
	// days a draft kept on the server lasts untouched: the privacy page
	// and the settings say so
	DraftDays int `json:"draftDays"`
	// the smallest count the statistics show
	StatsMinCount int `json:"statsMinCount"`
}

func instanceEmpty(ctx context.Context) bool {
	var any bool
	if err := db.DB.QueryRowContext(ctx, `select exists (select 1 from users)`).Scan(&any); err != nil {
		return false
	}
	return !any
}

//borgo:route GET /api/instance
func readInstanceInfo(w http.ResponseWriter, r *http.Request) {
	borgo.JSON(w, http.StatusOK, Instance{
		Version:           Version,
		PublicURL:         instance.publicURL,
		Signups:           instance.signups,
		WorkspaceCreation: instance.workspaceCreation,
		Empty:             instanceEmpty(r.Context()),
		Mail:              mailEnabled(),
		Hosted:            instance.hosted,
		OperatorName:      instance.operatorName,
		OperatorEmail:     instance.operatorEmail,
		OperatorCountry:   instance.operatorCountry,
		MaxUploadMB:       int(instance.maxUploadBytes >> 20),
		MaxStorageMB:      int(instance.maxStorageBytes >> 20),
		MaxWorkspaces:     instance.maxWorkspaces,
		MaxMembers:        instance.maxMembers,
		Gifs:              env.Must().GIPHY_API_KEY != nil,
		SSO:               ssoName(),
		SignupDomains:     domainList(),
		RequireTwoStep:    string(instance.requireTwoStep),
		SSOSecondStep:     string(instance.ssoSecondStep),
		Signin:            string(instance.signin),
		PasswordMin:       instance.passwordMin,
		Voice:             voiceConfig.On,
		VoiceMax:          voiceConfig.Max,
		VoiceRelay:        voiceConfig.Relay(),
		VoiceStun:         len(voiceConfig.Stun) > 0,

		VoiceMessages:       instance.voiceMessages,
		VoiceMessageSeconds: instance.voiceMessageSeconds,
		DraftDays:           instance.draftDays,
		StatsMinCount:       instance.statsMinCount,
	})
}

// read per request, like a workspace role and for the same reason: a flag in
// a signed cookie outlives the day it was taken away
func isInstanceAdmin(ctx context.Context, userID int64) bool {
	var flagged bool
	var username string
	if err := db.DB.QueryRowContext(ctx,
		`select instance_admin, username from users where id = $1 and suspended_at is null`, userID,
	).Scan(&flagged, &username); err != nil {
		return false
	}
	return flagged || instance.admins[username]
}

// Returns false having already answered. 404, not 403: whether there is an
// admin page at all is nobody else's business
func requireAdmin(w http.ResponseWriter, r *http.Request) (Me, bool) {
	me, ok := borgo.GetSession[Me](r)
	if !ok || !isInstanceAdmin(r.Context(), me.UserID) {
		fail(w, http.StatusNotFound, "not found")
		return Me{}, false
	}
	return me, true
}

// what a workspace's files weigh, sent or still waiting in a composer
func storageUsed(ctx context.Context, workspaceID int64) (int64, error) {
	var bytes int64
	err := db.DB.QueryRowContext(ctx,
		`select coalesce(sum(a.bytes), 0) from attachments a join channels c on c.id = a.channel_id
		  where c.workspace_id = $1`, workspaceID).Scan(&bytes)
	return bytes, err
}

func ssoName() string {
	if sso == nil {
		return ""
	}
	return strings.TrimSpace(env.Must().OIDC_NAME)
}

func domainList() []string {
	out := []string{}
	for d := range signupDomains {
		out = append(out, d)
	}
	sort.Strings(out)
	return out
}
