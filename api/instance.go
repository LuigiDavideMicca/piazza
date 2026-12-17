package api

import (
	"context"
	"log"
	"net/http"
	"os"
	"sort"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
	"piazza/policy"
	"piazza/sealed"
	"piazza/secondstep"
)

// Version is what this build calls itself: the admin page and /api/instance
// say it. The image is built with the tag it was built from, so the two
// cannot disagree; a build from a checkout says so.
var Version = func() string {
	if v := strings.TrimPrefix(strings.TrimSpace(os.Getenv("PIAZZA_VERSION")), "v"); v != "" {
		return v
	}
	return "0.9.0-dev"
}()

// What whoever runs this instance decided, read once. The same image serves
// a closed family server and a public one: the difference is all here
type instanceConfig struct {
	publicURL       string
	admins          map[string]bool
	operatorName    string
	operatorEmail   string
	operatorCountry string
	hosted          bool
	rateLimits      bool
	// who must have a second step at sign-in, and whose it is for somebody
	// the identity provider signed in
	requireTwoStep secondstep.Require
	ssoSecondStep  secondstep.AfterProvider
	// what opens the door, how long a browser stays signed in, and the
	// fewest characters of a new password: api/policy.go
	signin   policy.Signin
	sessions policy.Sessions
	// PASSKEYS: whether a passkey signs somebody in by itself, or is only
	// ever the second step after a password (api/passkeys.go)
	passkeys    policy.Passkeys
	passwordMin int
	// the most a notification may say, on this instance: api/telling.go.
	// Decided in .env alone, not from the admin page: it is the least
	// privacy the operator promises, and a page must not be able to lower it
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
		publicURL:       strings.TrimRight(deref(e.PUBLIC_URL), "/"),
		admins:          map[string]bool{},
		operatorName:    deref(e.OPERATOR_NAME),
		operatorEmail:   deref(e.OPERATOR_EMAIL),
		operatorCountry: deref(e.OPERATOR_COUNTRY),
		hosted:          e.HOSTED,
		rateLimits:      e.RATE_LIMITS,
		notifyDetail:    strings.ToLower(strings.TrimSpace(e.NOTIFY_DETAIL_MAX)),
	}
	if !isDetail(c.notifyDetail) {
		log.Fatalf("piazza: NOTIFY_DETAIL_MAX: expected full, sender or hidden, got %q", e.NOTIFY_DETAIL_MAX)
	}
	// what may also be decided from the admin page: api/settings.go has the
	// rule for each, and refuses a malformed one by name, here as there - a
	// typo in SIGNUPS must not read as "open"
	number := func(n float64) string { return strconv.FormatFloat(n, 'f', -1, 64) }
	liveNow.Store(settingsFromEnv(map[string]string{
		"SIGNUPS":                 e.SIGNUPS,
		"WORKSPACE_CREATION":      e.WORKSPACE_CREATION,
		"WORKSPACE_IMPORT":        e.WORKSPACE_IMPORT,
		"MAX_UPLOAD_MB":           number(e.MAX_UPLOAD_MB),
		"MAX_STORAGE_MB":          number(e.MAX_STORAGE_MB),
		"MAX_UPLOAD_DAY_MB":       number(e.MAX_UPLOAD_DAY_MB),
		"MAX_WORKSPACES_PER_USER": number(e.MAX_WORKSPACES_PER_USER),
		"MAX_MEMBERS":             number(e.MAX_MEMBERS),
		"IMPORT_MAX_MB":           number(e.IMPORT_MAX_MB),
		"VOICE_MESSAGES":          e.VOICE_MESSAGES,
		"VOICE_MESSAGE_SECONDS":   number(e.VOICE_MESSAGE_SECONDS),
		"FILE_SEARCH":             e.FILE_SEARCH,
		"PERSONAL_TOKENS":         e.PERSONAL_TOKENS,
		"MESSAGE_REPORTS":         e.MESSAGE_REPORTS,
		"SECURITY_LOG_DAYS":       number(e.SECURITY_LOG_DAYS),
		"DRAFT_DAYS":              number(e.DRAFT_DAYS),
		"STATS_MIN_COUNT":         number(e.STATS_MIN_COUNT),
		"RETENTION_DEFAULT_DAYS":  number(e.RETENTION_DEFAULT_DAYS),
		"REPORT_CONTACT":          deref(e.REPORT_CONTACT),
		"ACCESSIBILITY_STATUS":    e.ACCESSIBILITY_STATUS,
		"ACCESSIBILITY_NOTES":     deref(e.ACCESSIBILITY_NOTES),
	}))
	var err error
	// "everyone" misread as "off" would leave the doors as they were, with
	// nobody the wiser: these two are refused the same way
	if c.requireTwoStep, err = secondstep.ParseRequire(e.REQUIRE_TWO_STEP); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.ssoSecondStep, err = secondstep.ParseAfterProvider(e.SSO_SECOND_STEP); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	// and so are these: a lifetime misread as the default would keep people
	// signed in for longer than whoever runs the server said
	if c.signin, err = policy.ParseSignin(e.SIGNIN); err != nil {
		log.Fatalf("piazza: %v", err)
	}
	if c.passkeys, err = policy.ParsePasskeys(e.PASSKEYS); err != nil {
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
	// the name of the SAML identity provider people may sign in through,
	// and of the directory whose accounts sign in here (LDAP), "" for none:
	// the sign-in page offers each
	SAML string `json:"saml"`
	LDAP string `json:"ldap"`
	// a provider says which of its groups somebody is in (OIDC_GROUPS_CLAIM,
	// LDAP_GROUP_*, SAML_GROUPS_ATTRIBUTE), and a workspace may hear of its
	// people over SCIM: the privacy page says so
	SSOGroups bool `json:"ssoGroups"`
	SCIM      bool `json:"scim"`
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
	// passkeys can be made here: PUBLIC_URL names the host they are for
	Passkeys bool `json:"passkeys"`
	// and one signs its person in by itself (PASSKEYS=sign-in), rather than
	// only after the password: the sign-in page offers it, and fills it in
	// as the name is typed, only where this says so
	PasskeySignIn bool `json:"passkeySignIn"`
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
	// a message may be reported to its workspace's admins, and where anybody
	// writes about something here that is against the law: an address or a
	// page, "" when the operator named neither
	Reports       bool   `json:"reports"`
	ReportContact string `json:"reportContact"`
	// a member may cut a token of their own
	PersonalTokens bool `json:"personalTokens"`
	// days a new workspace keeps what is said until its owner decides, 0 for good
	RetentionDefaultDays int `json:"retentionDefaultDays"`
	// what the operator says of this server's accessibility: "unassessed",
	// "partial" or "full", and what is known not to work yet
	AccessibilityStatus string `json:"accessibilityStatus"`
	AccessibilityNotes  string `json:"accessibilityNotes"`
	// files are sealed where they are kept: the privacy page says so, and
	// says what that does not hide
	FilesSealed bool `json:"filesSealed"`
	// DEMO=on: the landing offers "Try the demo" (api/demo.go)
	Demo bool `json:"demo"`
}

func instanceEmpty(ctx context.Context) bool {
	var any bool
	if err := db.DB.QueryRowContext(ctx, `select exists (select 1 from users where demo = '')`).Scan(&any); err != nil {
		return false
	}
	return !any
}

//borgo:route GET /api/instance
func readInstanceInfo(w http.ResponseWriter, r *http.Request) {
	borgo.JSON(w, http.StatusOK, Instance{
		Version:           Version,
		PublicURL:         instance.publicURL,
		Signups:           live().signups,
		WorkspaceCreation: live().workspaceCreation,
		Empty:             instanceEmpty(r.Context()),
		Mail:              mailEnabled(),
		Hosted:            instance.hosted,
		OperatorName:      instance.operatorName,
		OperatorEmail:     instance.operatorEmail,
		OperatorCountry:   instance.operatorCountry,
		MaxUploadMB:       int(live().maxUploadBytes >> 20),
		MaxStorageMB:      int(live().maxStorageBytes >> 20),
		MaxWorkspaces:     live().maxWorkspaces,
		MaxMembers:        live().maxMembers,
		Gifs:              env.Must().GIPHY_API_KEY != nil,
		SSO:               ssoName(),
		SSOGroups:         len(groupIssuers()) > 0,
		SAML:              samlName(),
		LDAP:              ldapName(),
		SCIM:              directoryConf.scim,
		SignupDomains:     domainList(),
		RequireTwoStep:    string(instance.requireTwoStep),
		Passkeys:          passkeysOn(),
		PasskeySignIn:     passkeysAlone(),
		SSOSecondStep:     string(instance.ssoSecondStep),
		Signin:            string(instance.signin),
		PasswordMin:       instance.passwordMin,
		Voice:             voiceConfig.On,
		VoiceMax:          voiceConfig.Max,
		VoiceRelay:        voiceConfig.Relay(),
		VoiceStun:         len(voiceConfig.Stun) > 0,

		VoiceMessages:       live().voiceMessages,
		VoiceMessageSeconds: live().voiceMessageSeconds,
		DraftDays:           live().draftDays,
		StatsMinCount:       live().statsMinCount,

		Reports:              live().reports,
		ReportContact:        reportContact(),
		PersonalTokens:       live().personalTokens,
		RetentionDefaultDays: live().retentionDefaultDays,
		AccessibilityStatus:  live().accessibilityStatus,
		AccessibilityNotes:   live().accessibilityNotes,
		FilesSealed:          sealed.Ring().Files().Seals(),
		Demo:                 demoOn(),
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

func samlName() string {
	if samlConf == nil {
		return ""
	}
	return samlConf.name
}

func ldapName() string {
	if ldapConf == nil {
		return ""
	}
	return ldapConf.name
}

func domainList() []string {
	out := []string{}
	for d := range signupDomains {
		out = append(out, d)
	}
	sort.Strings(out)
	return out
}
