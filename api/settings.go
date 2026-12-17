package api

import (
	"context"
	"fmt"
	"log"
	"math"
	"net/http"
	"net/mail"
	"net/url"
	"strconv"
	"strings"
	"sync/atomic"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/lang"
)

// What whoever runs this instance may turn without a restart: who may sign
// up, the limits, the switches of a feature, how long things are kept. Each
// is a variable of .env, as it always was, and from 0.8 an instance admin
// may decide it from the admin page instead: what the page decided is kept
// in the database (instance_settings) and stands before the variable; taken
// back, the variable holds again. One list, below, says which variables
// these are and what each may be: .env and the page are read by the same
// rule, so neither can hold a value the other would refuse.
//
// What is not in the list stays in .env alone, on purpose: every secret
// (SESSION_SECRET, DATA_KEY, the keys of a bucket, of the mail relay, of the
// identity provider), where the other services are, and what guards the
// door - SIGNIN, REQUIRE_TWO_STEP, SSO_SECOND_STEP, the session lengths, the
// shortest password, INSTANCE_ADMINS, RATE_LIMITS. Whoever takes over an
// admin's browser must not be able to take the guard off from a page - nor
// to shorten the security log, which the page may only keep longer.

// liveSettings is every such value as it holds now. Read through live(),
// never kept: the next request may find another.
type liveSettings struct {
	signups           string
	workspaceCreation string
	// who may bring a workspace in from an archive, "admins" or "creators"
	workspaceImport string
	maxUploadBytes  int64
	maxStorageBytes int64
	// what one account may upload in a day, across workspaces; 0 for no limit
	maxUploadDayBytes int64
	maxWorkspaces     int
	maxMembers        int
	importMaxBytes    int64
	// a message said into the microphone: whether one may be sent, and the
	// longest one may be, in seconds
	voiceMessages       bool
	voiceMessageSeconds int
	// the words inside files are read, for search to find them by
	fileSearch bool
	// a member may cut a token of their own
	personalTokens bool
	// a member may report a message to the workspace's admins
	reports bool
	// days a line of the security log is kept, 0 for good
	securityLogDays int
	// days a draft kept on the server lasts untouched
	draftDays int
	// the smallest count the statistics show as it is
	statsMinCount int
	// days a new workspace keeps what is said until its owner decides, 0 for good
	retentionDefaultDays int
	// where to write about something that is against the law: an address
	// or a page, "" for the operator's own address
	reportContact string
	// what the accessibility page says of this server: "unassessed",
	// "partial" or "full", and what the operator knows does not work yet
	accessibilityStatus string
	accessibilityNotes  string
}

var liveNow atomic.Pointer[liveSettings]

func live() *liveSettings { return liveNow.Load() }

// Setting is one of them, as the admin page shows it
type Setting struct {
	Key string `json:"key"`
	// which part of the page it is listed in: "door", "limits", "features",
	// "keeping" or "notices"
	Group string `json:"group"`
	// "choice" (one of Choices), "number" (from Min to Max, whole unless
	// Unit is "MB") or "text"
	Kind    string   `json:"kind"`
	Choices []string `json:"choices"`
	Min     float64  `json:"min"`
	Max     float64  `json:"max"`
	// "MB", "days", "seconds" or ""
	Unit string `json:"unit"`
	// what holds now, and what .env (or the default) says
	Value string `json:"value"`
	Env   string `json:"env"`
	// decided from the page: Value stands before Env, and By and At say who
	// decided and when
	Decided bool       `json:"decided"`
	By      string     `json:"by"`
	At      *time.Time `json:"at"`
}

type SettingList struct {
	Settings []Setting `json:"settings"`
}

type SettingChange struct {
	Value string `json:"value"`
}

type settingRule struct {
	Setting
	// put a value in its place, or say why it is not one
	set func(l *liveSettings, raw string) error
	// what the page may not decide though .env could: nil for most. Given
	// what .env says and what the page asks
	page func(env, raw string) error
}

// decides is the rule as the page meets it: a value .env would take, and
// one the page is allowed to put in its place
func (rule settingRule) decides(raw string) error {
	if err := rule.set(&liveSettings{}, raw); err != nil {
		return err
	}
	if rule.page != nil {
		return rule.page(envSettings[rule.Key], raw)
	}
	return nil
}

// The security log is what is read after an admin's browser was taken: the
// page may keep it longer than .env says, never shorter, or whoever took
// the browser would empty the log from it within the hour (0 is for good)
func longerOnly(env, raw string) error {
	days := func(v string) float64 {
		n, _ := strconv.ParseFloat(strings.TrimSpace(v), 64)
		if n == 0 {
			return math.Inf(1)
		}
		return n
	}
	if days(raw) < days(env) {
		return fmt.Errorf("the page keeps it longer than .env says (%s), never shorter", strings.TrimSpace(env))
	}
	return nil
}

func (rule settingRule) onPage(page func(env, raw string) error) settingRule {
	rule.page = page
	return rule
}

func choice(key, group string, choices []string, into func(l *liveSettings, v string)) settingRule {
	return settingRule{Setting: Setting{Key: key, Group: group, Kind: "choice", Choices: choices}, set: func(l *liveSettings, raw string) error {
		v := strings.ToLower(strings.TrimSpace(raw))
		for _, c := range choices {
			if v == c {
				into(l, v)
				return nil
			}
		}
		return fmt.Errorf(`expected "%s", got %q`, strings.Join(choices, `", "`), raw)
	}}
}

func onOff(key, group string, into func(l *liveSettings, on bool)) settingRule {
	return choice(key, group, []string{"on", "off"}, func(l *liveSettings, v string) { into(l, v == "on") })
}

func whole(key, group, unit string, min, max int, into func(l *liveSettings, n int)) settingRule {
	return settingRule{Setting: Setting{Key: key, Group: group, Kind: "number", Min: float64(min), Max: float64(max), Unit: unit}, set: func(l *liveSettings, raw string) error {
		n, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
		if err != nil || n != math.Trunc(n) || n < float64(min) || n > float64(max) {
			return fmt.Errorf("expected a whole number from %d to %d, got %q", min, max, raw)
		}
		into(l, int(n))
		return nil
	}}
}

// megabytes may be a fraction: MAX_UPLOAD_MB=0.5 is half a megabyte
func megs(key string, min, max float64, into func(l *liveSettings, bytes int64)) settingRule {
	return settingRule{Setting: Setting{Key: key, Group: "limits", Kind: "number", Min: min, Max: max, Unit: "MB"}, set: func(l *liveSettings, raw string) error {
		n, err := strconv.ParseFloat(strings.TrimSpace(raw), 64)
		if err != nil || math.IsNaN(n) || n < min || n > max {
			return fmt.Errorf("expected megabytes from %v to %v, got %q", min, max, raw)
		}
		into(l, megabytes(n))
		return nil
	}}
}

// the most a megabyte limit may be asked for: a terabyte
const maxMegabytes = 1 << 20

// The list. The order is the page's.
var settingRules = []settingRule{
	choice("SIGNUPS", "door", []string{"open", "invite", "closed"}, func(l *liveSettings, v string) { l.signups = v }),
	choice("WORKSPACE_CREATION", "door", []string{"anyone", "admins"}, func(l *liveSettings, v string) { l.workspaceCreation = v }),
	choice("WORKSPACE_IMPORT", "door", []string{"admins", "creators"}, func(l *liveSettings, v string) { l.workspaceImport = v }),

	// a file and an archive need a limit: 0 is refused, here as in .env
	megs("MAX_UPLOAD_MB", 0.001, maxMegabytes, func(l *liveSettings, b int64) { l.maxUploadBytes = b }),
	megs("MAX_STORAGE_MB", 0, maxMegabytes, func(l *liveSettings, b int64) { l.maxStorageBytes = b }),
	megs("MAX_UPLOAD_DAY_MB", 0, maxMegabytes, func(l *liveSettings, b int64) { l.maxUploadDayBytes = b }),
	whole("MAX_WORKSPACES_PER_USER", "limits", "", 0, 100000, func(l *liveSettings, n int) { l.maxWorkspaces = n }),
	whole("MAX_MEMBERS", "limits", "", 0, 1000000, func(l *liveSettings, n int) { l.maxMembers = n }),
	megs("IMPORT_MAX_MB", 0.001, maxMegabytes, func(l *liveSettings, b int64) { l.importMaxBytes = b }),

	onOff("VOICE_MESSAGES", "features", func(l *liveSettings, on bool) { l.voiceMessages = on }),
	whole("VOICE_MESSAGE_SECONDS", "features", "seconds", 10, 1800, func(l *liveSettings, n int) { l.voiceMessageSeconds = n }),
	onOff("FILE_SEARCH", "features", func(l *liveSettings, on bool) { l.fileSearch = on }),
	onOff("PERSONAL_TOKENS", "features", func(l *liveSettings, on bool) { l.personalTokens = on }),
	onOff("MESSAGE_REPORTS", "features", func(l *liveSettings, on bool) { l.reports = on }),

	// a fraction or a negative is a typo, and a typo must not empty the log
	whole("SECURITY_LOG_DAYS", "keeping", "days", 0, 3650, func(l *liveSettings, n int) { l.securityLogDays = n }).onPage(longerOnly),
	whole("DRAFT_DAYS", "keeping", "days", 1, 365, func(l *liveSettings, n int) { l.draftDays = n }),
	// below three, a count on a day can be one person's
	whole("STATS_MIN_COUNT", "keeping", "", 3, 100, func(l *liveSettings, n int) { l.statsMinCount = n }),
	whole("RETENTION_DEFAULT_DAYS", "keeping", "days", 0, 3650, func(l *liveSettings, n int) { l.retentionDefaultDays = n }),

	{Setting: Setting{Key: "REPORT_CONTACT", Group: "notices", Kind: "text", Max: 200}, set: func(l *liveSettings, raw string) error {
		v := strings.TrimSpace(raw)
		if v != "" && !contactish(v) {
			return fmt.Errorf("expected an email address or an https:// page, got %q", raw)
		}
		l.reportContact = v
		return nil
	}},
	choice("ACCESSIBILITY_STATUS", "notices", []string{"unassessed", "partial", "full"}, func(l *liveSettings, v string) { l.accessibilityStatus = v }),
	{Setting: Setting{Key: "ACCESSIBILITY_NOTES", Group: "notices", Kind: "text", Max: 2000}, set: func(l *liveSettings, raw string) error {
		v := strings.TrimSpace(raw)
		if len(v) > 2000 {
			return fmt.Errorf("expected at most 2000 characters, got %d", len(v))
		}
		l.accessibilityNotes = v
		return nil
	}},
}

// an address people can write to, or a page of the web: what a notice
// points at. Nothing else - it is shown as a link
func contactish(v string) bool {
	if len(v) > 200 || strings.ContainsAny(v, " \t\r\n<>\"'") {
		return false
	}
	if strings.HasPrefix(v, "https://") {
		u, err := url.Parse(v)
		return err == nil && u.Host != ""
	}
	a, err := mail.ParseAddress(v)
	return err == nil && a.Address == v
}

func ruleOf(key string) (settingRule, bool) {
	for _, rule := range settingRules {
		if rule.Key == key {
			return rule, true
		}
	}
	return settingRule{}, false
}

// what .env says of each, or its default: written once, at boot
var envSettings = map[string]string{}

// settingsFromEnv is the first reading: .env alone, refused by name when a
// value is malformed, like every other variable
func settingsFromEnv(raw map[string]string) *liveSettings {
	l := &liveSettings{}
	for _, rule := range settingRules {
		value, ok := raw[rule.Key]
		if !ok {
			log.Fatalf("piazza: %s is a setting with no variable behind it", rule.Key)
		}
		if err := rule.set(l, value); err != nil {
			log.Fatalf("piazza: %s: %v", rule.Key, err)
		}
		envSettings[rule.Key] = strings.TrimSpace(value)
	}
	return l
}

type decided struct {
	value string
	by    string
	at    time.Time
}

func decidedSettings(ctx context.Context) (map[string]decided, error) {
	rows, err := db.DB.QueryContext(ctx, `select key, value, changed_by_name, changed_at from instance_settings`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]decided{}
	for rows.Next() {
		var key string
		var d decided
		if err := rows.Scan(&key, &d.value, &d.by, &d.at); err != nil {
			return nil, err
		}
		out[key] = d
	}
	return out, rows.Err()
}

// loadSettings reads what the page decided over what .env says. A row the
// rule refuses - written by a newer piazza, or by hand - is said in the
// server's log and passed over: the variable holds, and the server starts.
func loadSettings(ctx context.Context) error {
	rows, err := decidedSettings(ctx)
	if err != nil {
		return err
	}
	l := &liveSettings{}
	for _, rule := range settingRules {
		if err := rule.set(l, envSettings[rule.Key]); err != nil {
			return fmt.Errorf("%s: %w", rule.Key, err)
		}
		d, ok := rows[rule.Key]
		if !ok {
			continue
		}
		// a rule writes nothing it refuses: what .env said is still in place
		if err := rule.decides(d.value); err != nil {
			log.Printf("piazza: the admin page's %s is passed over, .env holds: %v", rule.Key, err)
		} else if err := rule.set(l, d.value); err != nil {
			log.Printf("piazza: the admin page's %s is passed over, .env holds: %v", rule.Key, err)
		}
	}
	liveNow.Store(l)
	// personal tokens switched off are heard by the streams now, not at their next tick
	recheckStreams()
	return nil
}

// StartSettings reads what the admin page decided, before the port opens;
// the schedule reads it again every minute (api/schedule.go): a second
// piazza on the same database hears of a change within that minute, as
// does a row set by hand.
func StartSettings() {
	if err := loadSettings(context.Background()); err != nil {
		log.Fatalf("piazza: the settings kept in the database could not be read: %v", err)
	}
}

func listSettings(ctx context.Context) ([]Setting, error) {
	rows, err := decidedSettings(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]Setting, 0, len(settingRules))
	for _, rule := range settingRules {
		s := rule.Setting
		if s.Choices == nil {
			s.Choices = []string{}
		}
		s.Env = envSettings[s.Key]
		s.Value = s.Env
		if d, ok := rows[s.Key]; ok {
			// one the rule refuses is not what holds: loadSettings passed it over
			if rule.decides(d.value) == nil {
				at := d.at
				s.Value, s.Decided, s.By, s.At = d.value, true, d.by, &at
			}
		}
		out = append(out, s)
	}
	return out, nil
}

//borgo:route GET /api/admin/settings
func adminSettings(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	settings, err := listSettings(r.Context())
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not read the settings")
		return
	}
	borgo.JSON(w, http.StatusOK, SettingList{Settings: settings})
}

// what the log says of a change: the words of a notice are its writer's
// and long, so a text is named and not quoted
func settingWords(rule settingRule, value string) string {
	if rule.Kind == "text" {
		return rule.Key
	}
	return rule.Key + " is " + strings.TrimSpace(value)
}

// One setting decided from the page. It holds from the answer on.
//
//borgo:route PUT /api/admin/settings/{key}
func adminSetSetting(w http.ResponseWriter, r *http.Request) {
	me, ok := requireAdmin(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "settings", 60, time.Hour, "that is a lot of changes") {
		return
	}
	rule, ok := ruleOf(r.PathValue("key"))
	if !ok {
		fail(w, http.StatusNotFound, "no such setting: what is not in the list is decided in .env")
		return
	}
	in, err := borgo.Bind[SettingChange](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	value := strings.TrimSpace(in.Value)
	if len(value) > 4000 {
		failField(w, http.StatusBadRequest, "value", "that is too long for a setting")
		return
	}
	if err := rule.decides(value); err != nil {
		failField(w, http.StatusBadRequest, "value", lang.Say("{key} cannot be that: {why}", "key", rule.Key, "why", err.Error()))
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into instance_settings (key, value, changed_by, changed_by_name) values ($1, $2, $3, $4)
		 on conflict (key) do update set value = excluded.value, changed_by = excluded.changed_by,
		    changed_by_name = excluded.changed_by_name, changed_at = now()`,
		rule.Key, value, me.UserID, "@"+me.Username); err != nil {
		fail(w, http.StatusInternalServerError, "could not save the setting")
		return
	}
	settingChanged(w, r, rule, settingWords(rule, value))
}

// Back to what .env says.
//
//borgo:route DELETE /api/admin/settings/{key}
func adminResetSetting(w http.ResponseWriter, r *http.Request) {
	if _, ok := requireAdmin(w, r); !ok {
		return
	}
	rule, ok := ruleOf(r.PathValue("key"))
	if !ok {
		fail(w, http.StatusNotFound, "no such setting: what is not in the list is decided in .env")
		return
	}
	res, err := db.DB.ExecContext(r.Context(), `delete from instance_settings where key = $1`, rule.Key)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not save the setting")
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// nothing was decided: nothing is written of it
		settingAnswer(w, r, rule)
		return
	}
	settingChanged(w, r, rule, rule.Key+" is left to .env")
}

func settingChanged(w http.ResponseWriter, r *http.Request, rule settingRule, words string) {
	if err := loadSettings(context.WithoutCancel(r.Context())); err != nil {
		borgo.Log(r).Error("piazza: settings", "err", err)
	}
	record(r, "setting", words)
	audit(r, Event{Kind: "instance.setting", Nobody: false, Target: words})
	// the public pages say some of these: who may sign up, the limits, whom to write to
	for _, tag := range []string{"stats", "instance"} {
		if err := borgo.RevalidateTag(tag); err != nil {
			borgo.Log(r).Error(fmt.Sprintf("revalidate %s", tag), "err", err)
		}
	}
	settingAnswer(w, r, rule)
}

func settingAnswer(w http.ResponseWriter, r *http.Request, rule settingRule) {
	settings, err := listSettings(r.Context())
	if err != nil {
		fail(w, http.StatusInternalServerError, "saved, but could not be read back")
		return
	}
	for _, s := range settings {
		if s.Key == rule.Key {
			borgo.JSON(w, http.StatusOK, s)
			return
		}
	}
	fail(w, http.StatusInternalServerError, "saved, but could not be read back")
}
