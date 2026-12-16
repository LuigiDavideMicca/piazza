package api

import (
	"context"
	"net/http/httptest"
	"os"
	"strings"
	"testing"

	"piazza/db"
)

// Against a database: DATABASE_URL and SESSION_SECRET as the app takes them.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run SecurityLog -v
func openForLog(t *testing.T) {
	t.Helper()
	if os.Getenv("DATABASE_URL") == "" {
		t.Skip("set DATABASE_URL to a database piazza may migrate")
	}
	if db.DB == nil {
		if err := db.Open(); err != nil {
			t.Fatal(err)
		}
		// the schema the app would apply at its start
		if err := db.Migrate(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
}

// The helper keeps the rule whatever a handler hands it: a secret in the
// words is hidden, the address is cut to its network, and the browser is
// its family.
func TestSecurityLogKeepsNoSecret(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	mark := "rule-" + randomHex(4)
	token := "pz_" + randomHex(24)
	r := httptest.NewRequest("POST", "/api/anything", nil)
	r.RemoteAddr = "203.0.113.77:41234"
	r.Header.Set("User-Agent", "=cmd|' /C calc'!A0 "+token)
	audit(r, Event{Kind: "test.rule", Nobody: true, Target: mark + " " + token + " from 198.51.100.23", Reason: "code 123456"})
	var target, reason, network, agent string
	if err := db.DB.QueryRowContext(ctx,
		`select target, reason, network, agent from security_events where kind = 'test.rule' and target like $1 || '%'`, mark,
	).Scan(&target, &reason, &network, &agent); err != nil {
		t.Fatal(err)
	}
	defer db.DB.ExecContext(ctx, `delete from security_events where kind = 'test.rule'`)
	line := strings.Join([]string{target, reason, network, agent}, " | ")
	for _, secret := range []string{token, "198.51.100.23", "203.0.113.77", "123456", "cmd"} {
		if strings.Contains(line, secret) {
			t.Errorf("the line holds %q: %s", secret, line)
		}
	}
	if network != "203.0.113.0/24" || !strings.Contains(target, "198.51.100.0/24") || agent != "" {
		t.Errorf("the address is not cut, or the browser is not a family: %s", line)
	}
}

// Past SECURITY_LOG_DAYS a line goes; inside it, it stays.
func TestSecurityLogIsSweptPastItsDays(t *testing.T) {
	openForLog(t)
	ctx := context.Background()
	was := live().securityLogDays
	live().securityLogDays = 365
	defer func() { live().securityLogDays = was }()
	for _, age := range []string{"400 days", "10 days"} {
		if _, err := db.DB.ExecContext(ctx,
			`insert into security_events (kind, target, at) values ('test.sweep', $1::text, now() - $1::text::interval)`, age); err != nil {
			t.Fatal(err)
		}
	}
	defer db.DB.ExecContext(ctx, `delete from security_events where kind = 'test.sweep'`)
	sweepSecurityLog(ctx)
	var old, recent int
	if err := db.DB.QueryRowContext(ctx,
		`select count(*) filter (where target = '400 days'), count(*) filter (where target = '10 days') from security_events where kind = 'test.sweep'`,
	).Scan(&old, &recent); err != nil {
		t.Fatal(err)
	}
	if old != 0 || recent != 1 {
		t.Errorf("after the sweep: %d lines past a year, %d of ten days ago; want 0 and 1", old, recent)
	}
	// and 0 keeps every line
	live().securityLogDays = 0
	db.DB.ExecContext(ctx, `insert into security_events (kind, target, at) values ('test.sweep', 'ancient', now() - interval '5000 days')`)
	sweepSecurityLog(ctx)
	var ancient int
	db.DB.QueryRowContext(ctx, `select count(*) from security_events where kind = 'test.sweep' and target = 'ancient'`).Scan(&ancient)
	if ancient != 1 {
		t.Errorf("with SECURITY_LOG_DAYS=0 a line was swept")
	}
}
