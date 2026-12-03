package api

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// Three kinds of topic, each held by whoever the same question over http
// would answer: a channel by who may read it, a workspace by its members,
// and user:<id> by that user alone. Decided at the handshake.
func init() {
	borgo.CanSubscribe(func(r *http.Request, topic string) bool {
		me, ok := borgo.GetSession[Me](r)
		if !ok {
			return false
		}
		kind, raw, found := strings.Cut(topic, ":")
		id, err := strconv.ParseInt(raw, 10, 64)
		if !found || err != nil {
			return false
		}
		switch kind {
		case "user":
			return id == me.UserID
		case "workspace":
			var in bool
			err := db.DB.QueryRowContext(r.Context(),
				`select exists (select 1 from memberships where workspace_id = $1 and user_id = $2)`,
				id, me.UserID).Scan(&in)
			return err == nil && in
		case "channel":
			var m Membership
			if err := db.DB.QueryRowContext(r.Context(),
				`select m.workspace_id, m.user_id, m.role
				   from memberships m join channels c on c.workspace_id = m.workspace_id
				  where c.id = $1 and m.user_id = $2`, id, me.UserID,
			).Scan(&m.WorkspaceID, &m.UserID, &m.Role); err != nil {
				return false
			}
			_, err = readableChannel(r.Context(), id, m)
			return err == nil
		}
		return false
	})
	// everything said on a topic is said by Go, after the api checked the
	// role and stored it; a browser writing to the topic would skip both
	borgo.CanPublish(func(r *http.Request, topic string) bool { return false })
}
