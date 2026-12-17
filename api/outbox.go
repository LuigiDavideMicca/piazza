package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"regexp"

	"piazza/db"
)

// A message that waited in a browser for the connection to come back is
// sent with a key of the browser's own making, and may be sent twice: the
// first answer lost in a tunnel, the second try a minute later. The same
// key from the same person is the same message - said once, and answered
// the second time with what it became.
//
// The key is taken before the message is written and filled in after: two
// tries arriving together find one of them holding it, and the other is
// told to ask again. A key left empty by a server that stopped in between
// is anybody's again after a minute.

var messageKeyShape = regexp.MustCompile(`^[A-Za-z0-9_-]{16,64}$`)

const (
	keyMine      = iota // taken now: say it, then keep what it became
	keySaid             // said before: this is the message
	keyOnItsWay         // being said by another request right now
	keyElsewhere        // the key is of a message in another room
)

// takeMessageKey claims a key for a message about to be said in a room
func takeMessageKey(ctx context.Context, userID, channelID int64, key string) (int, int64, error) {
	var mine bool
	err := db.DB.QueryRowContext(ctx,
		`insert into message_keys (user_id, key, channel_id) values ($1, $2, $3)
		 on conflict (user_id, key) do update set created_at = now(), channel_id = $3
		   where message_keys.message_id is null and message_keys.created_at < now() - interval '1 minute'
		 returning true`, userID, key, channelID).Scan(&mine)
	if err == nil {
		return keyMine, 0, nil
	}
	if !errors.Is(err, sql.ErrNoRows) {
		return 0, 0, err
	}
	var in int64
	var said sql.NullInt64
	if err := db.DB.QueryRowContext(ctx, `select channel_id, message_id from message_keys where user_id = $1 and key = $2`, userID, key).Scan(&in, &said); err != nil {
		// gone between the two questions: the message it named was deleted
		if errors.Is(err, sql.ErrNoRows) {
			return keyOnItsWay, 0, nil
		}
		return 0, 0, err
	}
	switch {
	case in != channelID:
		return keyElsewhere, 0, nil
	case !said.Valid:
		return keyOnItsWay, 0, nil
	}
	return keySaid, said.Int64, nil
}

// keepMessageKey notes what a key became; dropMessageKey gives it back
// when nothing was said after all, so that the same words can be tried again
func keepMessageKey(ctx context.Context, userID int64, key string, messageID int64) {
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx), `update message_keys set message_id = $3 where user_id = $1 and key = $2`, userID, key, messageID); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("outbox: the key of message %d was not kept", messageID), "err", err)
	}
}

func dropMessageKey(ctx context.Context, userID int64, key string) {
	if _, err := db.DB.ExecContext(context.WithoutCancel(ctx), `delete from message_keys where user_id = $1 and key = $2 and message_id is null`, userID, key); err != nil {
		borgo.LogContext(ctx).Error("outbox: a key was not given back", "err", err)
	}
}

// a browser does not keep a message waiting for a month
func sweepMessageKeys(ctx context.Context) {
	for range 100 {
		res, err := db.DB.ExecContext(ctx,
			`delete from message_keys where ctid in (
			   select ctid from message_keys where created_at < now() - interval '30 days' limit 5000)`)
		if err != nil {
			borgo.LogContext(ctx).Error("sweep message keys", "err", err)
			return
		}
		if n, _ := res.RowsAffected(); n < 5000 {
			return
		}
	}
}
