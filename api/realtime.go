package api

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// A channel's topic is held by whoever may read the channel, decided at the
// handshake by the same rule as its messages: a guest only where added, a
// member in every public channel of their workspace and the private ones
// they were added to.
func init() {
	borgo.CanSubscribe(func(r *http.Request, topic string) bool {
		me, ok := borgo.GetSession[Me](r)
		if !ok {
			return false
		}
		id, err := strconv.ParseInt(strings.TrimPrefix(topic, "channel:"), 10, 64)
		if !strings.HasPrefix(topic, "channel:") || err != nil {
			return false
		}
		var role Role
		if err := db.DB.QueryRowContext(r.Context(),
			`select m.role from memberships m join channels c on c.workspace_id = m.workspace_id
			  where c.id = $1 and m.user_id = $2`, id, me.UserID,
		).Scan(&role); err != nil {
			return false
		}
		_, err = readableChannel(r.Context(), id, me.UserID, role)
		return err == nil
	})
	// messages are posted through the api, which checks the role and stores
	// them; a browser writing to the topic would skip both
	borgo.CanPublish(func(r *http.Request, topic string) bool { return false })
}
