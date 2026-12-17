package api

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"time"

	"github.com/LuigiDavideMicca/borgo/jobs"

	"piazza/db"
	"piazza/env"
	"piazza/linkpreview"
)

// The card under a link: read by this server, once, after the message is
// said, and shown as text - a title, a line, the site. No picture: one
// would be fetched from somebody else's server by every reader's browser,
// which tells that server who reads this room. LINK_PREVIEWS=false turns
// the fetching off for an instance that should make no requests of its own.

const maxPreviews = 2

var previews = &linkpreview.Fetcher{}

func pagePreviews(ctx context.Context, at map[int64]*Message, ids []int64) error {
	rows, err := db.DB.QueryContext(ctx,
		`select message_id, url, title, description, site from link_previews where message_id = any($1) order by message_id, position`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var mid int64
		var p linkpreview.Preview
		if err := rows.Scan(&mid, &p.URL, &p.Title, &p.Description, &p.Site); err != nil {
			return err
		}
		at[mid].Previews = append(at[mid].Previews, p)
	}
	return rows.Err()
}

// / previewLinks is called after a message is said or edited, and returns
// at once: the message does not wait for the pages it links to. The fetch
// is a job, so a restart in between does not leave a link without its card
func previewLinks(ctx context.Context, c Channel, msg Message) {
	if !env.Must().LINK_PREVIEWS {
		return
	}
	if len(linkpreview.Links(msg.Body, maxPreviews)) == 0 && len(msg.Previews) == 0 {
		return
	}
	// the demo fetches nothing: a link a visitor writes is not a page this
	// server goes to read
	if inDemo(ctx, c.WorkspaceID) {
		return
	}
	// each saying or edit of a message is its own fetch: the key is the time
	// it was asked, so that an edit back to an earlier text fetches again
	key := itoa(msg.ID) + ":" + itoa(time.Now().UnixNano())
	if err := enqueue(context.WithoutCancel(ctx), db.DB, "preview", key, previewJob{Channel: c.ID, Message: msg.ID}); err != nil {
		borgo.LogContext(ctx).Error(fmt.Sprintf("preview: message %d", msg.ID), "err", err)
	}
}

type previewJob struct {
	Channel int64 `json:"channel"`
	Message int64 `json:"message"`
}

// runPreview reads the pages the message links to now, as it is now: an
// edit made in the meantime is what the cards are for. A page that does not
// answer has no card; only the database failing is tried again
func runPreview(ctx context.Context, j jobs.Job) error {
	var p previewJob
	if err := payloadOf(j, &p); err != nil {
		return err
	}
	if !env.Must().LINK_PREVIEWS {
		return nil
	}
	c, err := readableChannelByID(ctx, p.Channel)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	msg, err := loadMessage(ctx, c.ID, p.Message)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	links := linkpreview.Links(msg.Body, maxPreviews)
	had := len(msg.Previews) > 0
	if len(links) == 0 && !had {
		return nil
	}
	var found []linkpreview.Preview
	for _, link := range links {
		if p, err := previews.Fetch(ctx, link); err == nil {
			found = append(found, p)
		}
	}
	if len(found) == 0 && !had {
		return nil
	}
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `delete from link_previews where message_id = $1`, msg.ID); err != nil {
		return err
	}
	for i, p := range found {
		// the message may be gone by now: the insert then fails on its key,
		// and there is nothing to show the cards under
		if _, err := tx.ExecContext(ctx,
			`insert into link_previews (message_id, position, url, title, description, site) values ($1, $2, $3, $4, $5, $6)`,
			msg.ID, i, p.URL, p.Title, p.Description, p.Site); err != nil {
			return nil
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	if fresh, err := loadMessage(ctx, c.ID, msg.ID); err == nil {
		pushEdited(c, fresh)
	}
	return nil
}
