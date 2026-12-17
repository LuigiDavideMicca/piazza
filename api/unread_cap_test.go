package api

import "testing"

// An unread count stops at unreadCap: the pages say 99+, and a room nobody
// opened in a year is not counted whole on every load of the sidebar.
//
//	DATABASE_URL=... SESSION_SECRET=... go test ./api -run UnreadCap -v
func TestUnreadCapStopsTheCount(t *testing.T) {
	rw := newRoomWorld(t)
	rw.exec(`insert into messages (channel_id, user_id, body, created_at)
	         select $1, $2, 'line ' || n, now() + n * interval '1 millisecond' from generate_series(1, 150) n`, rw.general, rw.admin)
	rw.exec(`insert into mentions (message_id, user_id)
	         select id, $2 from messages where channel_id = $1 order by id limit 120`, rw.general, rw.owner)
	rooms, err := channelsFor(rw.ctx, Membership{WorkspaceID: rw.ws, UserID: rw.owner, Role: RoleOwner})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range rooms {
		if c.ID == rw.general && (c.Unread != unreadCap || c.Mentions != unreadCap) {
			t.Errorf("general: %d unread, %d mentions, want both %d", c.Unread, c.Mentions, unreadCap)
		}
	}
	// under the cap, the count is exact
	rw.exec(`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, (select created_at from messages where channel_id = $1 order by created_at offset 139 limit 1))
	         on conflict (channel_id, user_id) do update set last_read_at = excluded.last_read_at`, rw.general, rw.owner)
	rooms, _ = channelsFor(rw.ctx, Membership{WorkspaceID: rw.ws, UserID: rw.owner, Role: RoleOwner})
	for _, c := range rooms {
		if c.ID == rw.general && c.Unread != 10 {
			t.Errorf("general after reading 140: %d unread, want 10", c.Unread)
		}
	}
}
