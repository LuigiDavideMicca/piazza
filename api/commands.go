package api

import (
	"net/http"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// The slash commands of the composer are the browser's: each one is a call
// to the api the page would make anyway - the status, the quiet hours, how
// a room rings, its topic, who is in it, a question, a reminder - and is
// asked everything that call is asked. What the api adds is the commands a
// room's bots hear: an outgoing webhook whose trigger begins with a slash
// is a command of that room, sent as the message it always was.

type RoomCommand struct {
	// what is typed, "/deploy"
	Command string `json:"command"`
	// the bot that hears it
	Bot string `json:"bot"`
}

type RoomCommands struct {
	Commands []RoomCommand `json:"commands"`
}

// the commands a room's bots hear, to whoever may read the room. None on a
// server whose outgoing webhooks are off, and none of a hook that stopped
//
//borgo:route GET /api/w/{workspace}/channels/{channel}/commands
func roomCommands(w http.ResponseWriter, r *http.Request) {
	_, _, c, ok := channelScope(w, r)
	if !ok {
		return
	}
	out := RoomCommands{Commands: []RoomCommand{}}
	if outgoingTo() == "off" {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	rows, err := db.DB.QueryContext(r.Context(),
		`select distinct on (lower(o.trigger)) o.trigger, u.display_name
		   from outgoing_hooks o join users u on u.id = o.user_id
		  where o.channel_id = $1 and o.failures < $2 and o.trigger like '/_%'
		  order by lower(o.trigger), o.id`, c.ID, outgoingGiveUp)
	if err != nil {
		borgo.Log(r).Error("commands", "err", err)
		fail(w, http.StatusInternalServerError, "could not read the room's commands")
		return
	}
	defer rows.Close()
	for rows.Next() {
		var rc RoomCommand
		if err := rows.Scan(&rc.Command, &rc.Bot); err != nil {
			fail(w, http.StatusInternalServerError, "could not read the room's commands")
			return
		}
		out.Commands = append(out.Commands, rc)
	}
	borgo.JSON(w, http.StatusOK, out)
}
