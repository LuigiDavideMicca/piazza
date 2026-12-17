package api

import (
	"net/http"
	"strings"
	"testing"
)

// A17 of the roles work: a new key for a bot is the bot's rooms in the hand
// that takes it. An admin outside a private room the bot sits in rolled its
// key, and the new key read the room. Nobody gains a private room they are
// not in that way - not a role, not an admin, not an owner: an owner reaches
// a private room only through the export, which every owner reads in the log.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run BotKey -v
func TestBotKeyOnlyForWhoReadsEveryRoomOfIt(t *testing.T) {
	rw := newRoomWorld(t)
	// the vault holds the owner and Adele; the den holds Adele alone
	ines := rw.user("Ines", false)
	rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'admin')`, rw.ws, ines)
	den := rw.id(`insert into channels (workspace_id, slug, name, kind) values ($1, 'den', 'den', 'private') returning id`, rw.ws)
	rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, den, rw.admin)

	bot := func(name string, rooms ...int64) int64 {
		id := rw.user(name, false)
		rw.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, rw.ws, id)
		rw.exec(`update users set bot_of = $1 where id = $2`, rw.ws, id)
		rw.exec(`insert into api_tokens (user_id, workspace_id, token_hash, created_by) values ($1, $2, $3, $4)`, id, rw.ws, tokenHash(randomHex(8)), rw.owner)
		for _, room := range rooms {
			rw.exec(`insert into channel_members (channel_id, user_id) values ($1, $2)`, room, id)
		}
		return id
	}
	inVault := bot("Vault bot", rw.general, rw.secret)
	inDen := bot("Den bot", den)
	outside := bot("Lobby bot", rw.general)

	roll := func(who, id int64) (int, string) {
		out := callAt(t, rollBotToken, "POST /api/w/{workspace}/bots/{id}/token", "/api/w/"+rw.slug+"/bots/"+itoa(id)+"/token", rw.me(who), nil)
		return out.Code, out.Body.String()
	}
	refusedLines := func() int {
		return countOf(t, `select count(*) from security_events where workspace_id = $1 and kind = 'token.rotated' and outcome = 'failed'`, rw.ws)
	}

	// an admin outside the vault: refused, and written down
	if code, body := roll(ines, inVault); code != http.StatusForbidden || strings.Contains(body, "pz_") {
		t.Errorf("an admin outside the vault took its bot's key: %d %s", code, body)
	}
	// an owner outside the den: refused too
	if code, body := roll(rw.owner, inDen); code != http.StatusForbidden || strings.Contains(body, "pz_") {
		t.Errorf("an owner outside the den took its bot's key: %d %s", code, body)
	}
	if n := refusedLines(); n != 2 {
		t.Errorf("refused rolls in the security log: %d, want 2", n)
	}
	// whoever reads every room of the bot: as before
	if code, body := roll(rw.admin, inVault); code != http.StatusOK || !strings.Contains(body, `"secret"`) {
		t.Errorf("an admin in the vault could not roll its bot's key: %d %s", code, body)
	}
	if code, _ := roll(rw.owner, inVault); code != http.StatusOK {
		t.Errorf("the owner in the vault could not roll its bot's key: %d", code)
	}
	if code, _ := roll(ines, outside); code != http.StatusOK {
		t.Errorf("an admin could not roll the key of a bot of public rooms: %d", code)
	}

	// and the list says whose key this reader may roll, so the page offers
	// no button that would be refused
	list := decode[Integrations](t, callAt(t, listIntegrations, "GET /api/w/{workspace}/integrations", "/api/w/"+rw.slug+"/integrations", rw.me(ines), nil))
	for _, b := range list.Bots {
		want := b.ID == outside
		if b.Rekey != want {
			t.Errorf("bot %s: rekey %v for an admin outside its rooms, want %v", b.Name, b.Rekey, want)
		}
	}
}
