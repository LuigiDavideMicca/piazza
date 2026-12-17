package api

import (
	"net/http"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

type Stats struct {
	Workspaces int `json:"workspaces"`
	Channels   int `json:"channels"`
	Messages   int `json:"messages"`
	People     int `json:"people"`
}

// the same numbers for every visitor: the one page in this app that a shared
// render is honest for
//
//borgo:route GET /api/stats
func stats(w http.ResponseWriter, r *http.Request) {
	var s Stats
	err := db.DB.QueryRowContext(r.Context(),
		// the demo's are made up, and counted nowhere
		`select (select count(*) from workspaces where not demo), (select count(*) from channels c where `+outsideDemo("c")+`),
		        (select count(*) from messages m join channels c on c.id = m.channel_id where m.deleted_at is null and `+outsideDemo("c")+`),
		        (select count(*) from users where demo = '')`,
	).Scan(&s.Workspaces, &s.Channels, &s.Messages, &s.People)
	if err != nil {
		borgo.JSON(w, http.StatusInternalServerError, ErrorBody{Error: "could not read the numbers"})
		return
	}
	borgo.JSON(w, http.StatusOK, s)
}
