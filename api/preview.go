package api

import (
	"context"
	"log"
	"time"

	"github.com/LuigiDavideMicca/borgo"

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

// one fetch at a time per instance is slow; a hundred at once is a way to
// make this server knock on doors for somebody. Eight, and the rest wait
var previewSlots = make(chan struct{}, 8)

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

// previewLinks is started after a message is said or edited, and returns
// at once: the message does not wait for the pages it links to
func previewLinks(c Channel, msg Message) {
	if !env.Must().LINK_PREVIEWS {
		return
	}
	links := linkpreview.Links(msg.Body, maxPreviews)
	had := len(msg.Previews) > 0
	if len(links) == 0 && !had {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var found []linkpreview.Preview
		for _, link := range links {
			select {
			case previewSlots <- struct{}{}:
			case <-ctx.Done():
				return
			}
			p, err := previews.Fetch(ctx, link)
			<-previewSlots
			if err == nil {
				found = append(found, p)
			}
		}
		if len(found) == 0 && !had {
			return
		}
		tx, err := db.DB.BeginTx(ctx, nil)
		if err != nil {
			return
		}
		defer tx.Rollback()
		if _, err := tx.ExecContext(ctx, `delete from link_previews where message_id = $1`, msg.ID); err != nil {
			return
		}
		for i, p := range found {
			// the message may be gone by now: the insert then fails on its key
			if _, err := tx.ExecContext(ctx,
				`insert into link_previews (message_id, position, url, title, description, site) values ($1, $2, $3, $4, $5, $6)`,
				msg.ID, i, p.URL, p.Title, p.Description, p.Site); err != nil {
				return
			}
		}
		if tx.Commit() != nil {
			return
		}
		fresh, err := loadMessage(ctx, c.ID, msg.ID)
		if err != nil {
			return
		}
		//borgo:topic channel:{id}
		if err := borgo.Push(topicOf("channel:", c.ID), "message-edited", fresh); err != nil {
			log.Printf("push preview: %v", err)
		}
	}()
}
