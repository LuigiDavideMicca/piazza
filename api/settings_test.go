package api

import (
	"context"
	"testing"

	"piazza/db"
)

// setLive turns the settings for one test: a copy of what holds, changed,
// and what held put back when the test ends
func setLive(t *testing.T, change func(l *liveSettings)) {
	t.Helper()
	was := live()
	now := *was
	change(&now)
	liveNow.Store(&now)
	t.Cleanup(func() { liveNow.Store(was) })
}

// Every setting has a variable behind it, and .env and the page are read by
// one rule: what one refuses the other refuses.
func TestSettingsRules(t *testing.T) {
	for _, rule := range settingRules {
		if _, ok := envSettings[rule.Key]; !ok {
			t.Errorf("%s has no value from the environment", rule.Key)
		}
		if err := rule.set(&liveSettings{}, envSettings[rule.Key]); err != nil {
			t.Errorf("%s: its own default is refused: %v", rule.Key, err)
		}
	}
	for key, bad := range map[string][]string{
		"SIGNUPS":                {"", "everyone", "open "},
		"MAX_UPLOAD_MB":          {"0", "-1", "lots", "NaN"},
		"MAX_MEMBERS":            {"-1", "1.5", "x"},
		"SECURITY_LOG_DAYS":      {"-1", "0.5", "3651"},
		"STATS_MIN_COUNT":        {"2", "101"},
		"VOICE_MESSAGES":         {"yes", "true"},
		"RETENTION_DEFAULT_DAYS": {"-3", "9999"},
		"REPORT_CONTACT":         {"javascript:alert(1)", "http://plain.example", "not an address", "a@b.example <x>"},
		"ACCESSIBILITY_STATUS":   {"perfect"},
	} {
		rule, ok := ruleOf(key)
		if !ok {
			t.Fatalf("no rule for %s", key)
		}
		for _, raw := range bad {
			// "open " is trimmed and taken: it is the one in the list that is fine
			if key == "SIGNUPS" && raw == "open " {
				continue
			}
			if err := rule.set(&liveSettings{}, raw); err == nil {
				t.Errorf("%s takes %q", key, raw)
			}
		}
	}
	for key, good := range map[string]string{"REPORT_CONTACT": "abuse@example.org", "MAX_UPLOAD_MB": "0.5", "SIGNUPS": "Invite"} {
		rule, _ := ruleOf(key)
		if err := rule.set(&liveSettings{}, good); err != nil {
			t.Errorf("%s refuses %q: %v", key, good, err)
		}
	}
	// the security log is kept longer from the page, never shorter than .env says
	logDays, _ := ruleOf("SECURITY_LOG_DAYS")
	said := envSettings["SECURITY_LOG_DAYS"]
	for env, asked := range map[string]map[string]bool{
		"365": {"1": false, "364": false, "365": true, "400": true, "3650": true, "0": true},
		"0":   {"0": true, "1": false, "3650": false},
		"30":  {"29": false, "30": true, "0": true},
	} {
		envSettings["SECURITY_LOG_DAYS"] = env
		for value, taken := range asked {
			if err := logDays.decides(value); (err == nil) != taken {
				t.Errorf("SECURITY_LOG_DAYS=%s in .env, %s from the page: taken %v, want %v", env, value, err == nil, taken)
			}
		}
	}
	envSettings["SECURITY_LOG_DAYS"] = said
	if _, ok := ruleOf("SESSION_SECRET"); ok {
		t.Error("a secret is in the list of what the page may set")
	}
	for _, guard := range []string{"SIGNIN", "REQUIRE_TWO_STEP", "SSO_SECOND_STEP", "SESSION_LIFETIME", "SESSION_IDLE", "PASSWORD_MIN_LENGTH", "INSTANCE_ADMINS", "RATE_LIMITS", "DATA_KEY", "DATABASE_URL", "OIDC_CLIENT_SECRET", "SMTP_PASSWORD", "S3_SECRET_ACCESS_KEY"} {
		if _, ok := ruleOf(guard); ok {
			t.Errorf("%s guards the door or is a secret: it stays in .env", guard)
		}
	}
}

// What the page decided stands before .env; taken back, .env holds again;
// and a row the rule refuses is passed over.
func TestSettingsPrecedence(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	was := live()
	t.Cleanup(func() {
		db.DB.ExecContext(ctx, `delete from instance_settings where key in ('DRAFT_DAYS', 'SIGNUPS')`)
		liveNow.Store(was)
	})
	fromEnv := was.draftDays
	set := func(key, value string) {
		t.Helper()
		if _, err := db.DB.ExecContext(ctx,
			`insert into instance_settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value`, key, value); err != nil {
			t.Fatal(err)
		}
		if err := loadSettings(ctx); err != nil {
			t.Fatal(err)
		}
	}
	db.DB.ExecContext(ctx, `delete from instance_settings where key in ('DRAFT_DAYS', 'SIGNUPS')`)
	if err := loadSettings(ctx); err != nil {
		t.Fatal(err)
	}
	fromEnv = live().draftDays
	set("DRAFT_DAYS", "7")
	if live().draftDays != 7 {
		t.Fatalf("the page said 7 days, %d hold", live().draftDays)
	}
	set("DRAFT_DAYS", "9000")
	if live().draftDays != fromEnv {
		t.Fatalf("a row out of range holds: %d", live().draftDays)
	}
	set("SIGNUPS", "everybody")
	if live().signups != envSettings["SIGNUPS"] {
		t.Fatalf("a row that is no choice holds: %q", live().signups)
	}
	listed, err := listSettings(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range listed {
		if (s.Key == "DRAFT_DAYS" || s.Key == "SIGNUPS") && (s.Decided || s.Value != s.Env) {
			t.Errorf("%s is listed as decided by a row that was passed over: %+v", s.Key, s)
		}
	}
	db.DB.ExecContext(ctx, `delete from instance_settings where key = 'DRAFT_DAYS'`)
	if err := loadSettings(ctx); err != nil {
		t.Fatal(err)
	}
	if live().draftDays != fromEnv {
		t.Fatalf("taken back, .env does not hold: %d", live().draftDays)
	}
}
