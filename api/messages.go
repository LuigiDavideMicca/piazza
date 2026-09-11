package api

import (
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

type Message struct {
	ID          int64     `json:"id"`
	ChannelID   int64     `json:"channelId"`
	UserID      int64     `json:"userId"`
	Username    string    `json:"username"`
	DisplayName string    `json:"displayName"`
	Body        string    `json:"body"`
	CreatedAt   time.Time `json:"createdAt"`
}

type MessageList struct {
	Messages []Message `json:"messages"`
	// the cursor to ask for the page before this one, or empty at the start
	Before string `json:"before"`
}

type NewMessage struct {
	Body string `json:"body"`
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/messages
func listMessages(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleGuest)
	if !ok {
		return
	}
	id, valid := channelIDParam(r)
	if !valid {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "channel id must be a number"})
		return
	}
	if _, err := readableChannel(r.Context(), id, me.UserID, m.Role); err != nil {
		// a channel you cannot read must not be distinguishable from one that
		// does not exist, or the 403 becomes a directory of private channels
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such channel"})
		return
	}

	before := time.Now().Add(time.Hour)
	if raw := r.URL.Query().Get("before"); raw != "" {
		parsed, err := time.Parse(time.RFC3339Nano, raw)
		if err != nil {
			borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "before must be an RFC3339 timestamp"})
			return
		}
		before = parsed
	}
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		n, err := strconv.Atoi(raw)
		if err != nil || n < 1 || n > 200 {
			borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "limit must be between 1 and 200"})
			return
		}
		limit = n
	}

	rows, err := db.DB.QueryContext(r.Context(),
		`select m.id, m.channel_id, coalesce(m.user_id, 0), coalesce(u.username, 'deleted'),
		        coalesce(u.display_name, 'deleted user'), m.body, m.created_at
		   from messages m left join users u on u.id = m.user_id
		  where m.channel_id = $1 and m.deleted_at is null and m.created_at < $2
		  order by m.created_at desc limit $3`,
		id, before, limit)
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the messages"})
		return
	}
	defer rows.Close()
	out := MessageList{Messages: []Message{}}
	for rows.Next() {
		var msg Message
		if err := rows.Scan(&msg.ID, &msg.ChannelID, &msg.UserID, &msg.Username,
			&msg.DisplayName, &msg.Body, &msg.CreatedAt); err != nil {
			borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the messages"})
			return
		}
		out.Messages = append(out.Messages, msg)
	}
	// oldest first for the reader; the cursor is the oldest row we returned
	for i, j := 0, len(out.Messages)-1; i < j; i, j = i+1, j-1 {
		out.Messages[i], out.Messages[j] = out.Messages[j], out.Messages[i]
	}
	if len(out.Messages) == limit {
		out.Before = out.Messages[0].CreatedAt.Format(time.RFC3339Nano)
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/messages
func postMessage(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleGuest)
	if !ok {
		return
	}
	id, valid := channelIDParam(r)
	if !valid {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "channel id must be a number"})
		return
	}
	channel, err := readableChannel(r.Context(), id, me.UserID, m.Role)
	if err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such channel"})
		return
	}
	if channel.Archived {
		borgo.JSON(w, http.StatusForbidden, ErrorBody{Error: "this channel is archived"})
		return
	}
	in, err := borgo.Bind[NewMessage](r)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	body := strings.TrimSpace(in.Body)
	if body == "" || len(body) > 8000 {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "a message is 1 to 8000 characters", Field: "body"})
		return
	}

	var msg Message
	err = db.DB.QueryRowContext(r.Context(),
		`insert into messages (channel_id, user_id, body) values ($1, $2, $3)
		 returning id, channel_id, user_id, body, created_at`,
		id, me.UserID, body,
	).Scan(&msg.ID, &msg.ChannelID, &msg.UserID, &msg.Body, &msg.CreatedAt)
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not post the message"})
		return
	}
	msg.Username, msg.DisplayName = me.Username, me.DisplayName

	// every open tab on this channel learns about it. NOTE (FRICTION P1): the
	// topic name is the only thing standing between this message and a
	// stranger - borgo's relay lets any browser subscribe to any topic, so a
	// private channel's traffic is readable by anyone who guesses "channel:7"
	// the about page counts these: the copy everyone shares stops being
	// true the moment this row lands
	if err := borgo.RevalidateTag("stats"); err != nil {
		log.Printf("revalidate stats: %v", err)
	}
	borgo.Push("channel:"+strconv.FormatInt(id, 10), "message", msg)
	borgo.JSON(w, http.StatusCreated, msg)
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/read
func markRead(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, r.PathValue("workspace"), RoleGuest)
	if !ok {
		return
	}
	id, valid := channelIDParam(r)
	if !valid {
		borgo.JSON(w, http.StatusBadRequest, ErrorBody{Error: "channel id must be a number"})
		return
	}
	if _, err := readableChannel(r.Context(), id, me.UserID, m.Role); err != nil {
		borgo.JSON(w, http.StatusNotFound, ErrorBody{Error: "no such channel"})
		return
	}
	if _, err := db.DB.ExecContext(r.Context(),
		`insert into channel_members (channel_id, user_id, last_read_at) values ($1, $2, now())
		 on conflict (channel_id, user_id) do update set last_read_at = now()`,
		id, me.UserID,
	); err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not mark the channel read"})
		return
	}
	borgo.JSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func messageByID(r *http.Request, id int64) (Message, error) {
	var msg Message
	err := db.DB.QueryRowContext(r.Context(),
		`select id, channel_id, coalesce(user_id, 0), body, created_at from messages where id = $1`, id,
	).Scan(&msg.ID, &msg.ChannelID, &msg.UserID, &msg.Body, &msg.CreatedAt)
	if errors.Is(err, sql.ErrNoRows) {
		return Message{}, errors.New("no such message")
	}
	return msg, err
}
