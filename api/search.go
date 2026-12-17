package api

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/query"
)

type SearchHit struct {
	Message     Message `json:"message"`
	ChannelName string  `json:"channelName"`
	ChannelKind string  `json:"channelKind"`
}

type SearchResults struct {
	Hits []SearchHit `json:"hits"`
	// there are more matches than these. Newest first, they are the older
	// ones: ask again with before=<the last id>. Best first: with from=<next>
	HasMore bool `json:"hasMore"`
	// the order the hits are in: "relevance", the best match first, or "new"
	Sort string `json:"sort"`
	// best first: where the next page starts
	Next string `json:"next"`
	// the terms as they were compared, folded as the database folds them:
	// what a page marks in a hit
	Terms []string `json:"terms"`
	// on the first page, with words: the people and the files they name
	People []Person    `json:"people"`
	Files  []FileEntry `json:"files"`
}

const searchPage = 40

var likeEscaper = strings.NewReplacer("!", "!!", "%", "!%", "_", "!_")

// search asks the database twice: for the terms as it folds them, and then
// for the page. query.Ask writes the statement that finds the hits; what a
// hit shows is fetched here, for the forty that are shown.
type searchAsk struct{ query.Ask }

func (a searchAsk) statement() (string, []any) {
	hits, args := a.Hits()
	return `with hit as (
` + hits + `
)
select ` + messageColumns + `, c.name, c.kind, hit.score` + messageJoins + `
  join channels c on c.id = m.channel_id
  join hit on hit.id = m.id
 order by hit.score desc, hit.id desc`, args
}

// folds asks the database for the terms as it compares them, and for what
// they ask of the index. The folding is the database's alone - search_plain,
// in the migration that made the index (0134) - so that what is asked and
// what is stored cannot come to differ.
func (a *searchAsk) folds(ctx context.Context) error {
	if len(a.Terms) == 0 {
		return nil
	}
	texts := append([]string{}, a.Terms...)
	if len(texts) > 1 {
		texts = append(texts, a.Words)
	}
	var args []any
	var asked, columns []string
	for i, text := range texts {
		args = append(args, text)
		place := "$" + strconv.Itoa(i+1) + "::text"
		columns = append(columns, "search_plain("+place+")")
		if i < len(a.Terms) {
			asked = append(asked, place)
		}
	}
	out := make([]string, len(texts))
	into := []any{&a.Grams}
	for i := range out {
		into = append(into, &out[i])
	}
	err := db.DB.QueryRowContext(ctx, `select search_plain_asks(array[`+strings.Join(asked, ", ")+`])::text, `+strings.Join(columns, ", "), args...).Scan(into...)
	if err != nil {
		return err
	}
	a.Folded = out[:len(a.Terms)]
	if len(texts) > 1 {
		a.Whole = out[len(out)-1]
	}
	return nil
}

// the words somebody may find are the words they may read: the rule is the
// last condition of query.Ask.Hits. A message is found when it holds
// every term, in any order and anywhere, also inside a longer word; words
// between quotes are one term, and are found in a row. Among the words, a
// few say where to look and in what order - from:ada in:general has:file
// has:link before:2026-03-01 after:2026-01-01 sort:new - and are read by
// query.Parse. The best match comes first, unless the newest was asked for.
//
//borgo:route GET /api/w/{workspace}/search
func search(w http.ResponseWriter, r *http.Request) {
	me, m, ok := require(w, r, RoleGuest)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "search", 40, time.Minute, "that is a lot of searching") {
		return
	}
	raw := strings.TrimSpace(r.URL.Query().Get("q"))
	out := SearchResults{Hits: []SearchHit{}, Sort: "relevance", Terms: []string{}, People: []Person{}, Files: []FileEntry{}}
	if len(raw) > 200 {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	ask := searchAsk{query.Ask{Workspace: m.WorkspaceID, User: m.UserID, Role: string(m.Role), Query: query.Parse(raw), At: time.Now(), Limit: searchPage + 1}}
	// a word at least, of one character or more, or a filter that narrows the room by itself
	if len(ask.Terms) == 0 && !ask.Filtered() {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	// newest first, a page at a time: before= is the last id of the page
	// above. Asking with it is asking for that order, as a page that was
	// written before there was another does
	before, paged, valid := idQuery(r, "before")
	if !valid {
		fail(w, http.StatusBadRequest, "before must be a message id")
		return
	}
	if paged {
		ask.Below, ask.New = before, true
	}
	// best first: from= is what the page above gave as next
	if cursor := r.URL.Query().Get("from"); cursor != "" && !ask.New {
		if !ask.Resume(cursor) {
			fail(w, http.StatusBadRequest, "from must be the next of a page of this search")
			return
		}
	}
	if err := ask.folds(r.Context()); err != nil {
		borgo.Log(r).Error("search", "err", err)
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	out.Terms = append(out.Terms, ask.Folded...)
	if ask.Newest() {
		out.Sort = "new"
	}
	// terms that hold nothing the index keeps - a control character alone -
	// are in no message
	if len(ask.Folded) > 0 && ask.Grams == "{}" {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	statement, args := ask.statement()
	rows, err := db.DB.QueryContext(r.Context(), statement, args...)
	if err != nil {
		borgo.Log(r).Error("search", "err", err)
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	defer rows.Close()
	var found []Message
	var scores []float64
	for rows.Next() {
		var hit SearchHit
		var score float64
		if err := scanMessage(rows, &hit.Message, &hit.ChannelName, &hit.ChannelKind, &score); err != nil {
			fail(w, http.StatusInternalServerError, "could not search")
			return
		}
		out.Hits = append(out.Hits, hit)
		found = append(found, hit.Message)
		scores = append(scores, score)
	}
	if err := rows.Err(); err != nil {
		borgo.Log(r).Error("search", "err", err)
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	// one more than a page was asked for, to know whether there is another
	if len(out.Hits) > searchPage {
		out.Hits, out.HasMore, found = out.Hits[:searchPage], true, found[:searchPage]
		if !ask.Newest() {
			out.Next = ask.Next(scores[searchPage-1], found[searchPage-1].ID)
		}
	}
	// what a hit carries is shown with it: a file asked for by has:file above all
	if err := decorate(r.Context(), found); err != nil {
		fail(w, http.StatusInternalServerError, "could not search")
		return
	}
	for i := range out.Hits {
		out.Hits[i].Message = found[i]
	}
	if ask.Below == 0 && !ask.Paged && !ask.Filtered() {
		needle := strings.ToLower(ask.Words)
		if people, err := peopleFor(r.Context(), m); err == nil {
			for _, p := range people {
				if strings.Contains(strings.ToLower(p.DisplayName), needle) || strings.Contains(p.Username, strings.TrimPrefix(needle, "@")) {
					if out.People = append(out.People, p); len(out.People) == 8 {
						break
					}
				}
			}
		}
		files, err := db.DB.QueryContext(r.Context(),
			fileSelect+` where`+readableWhere+` and a.filename ilike $3 escape '!'
			  order by m.created_at desc, a.id limit 8`, m.WorkspaceID, me.UserID, "%"+likeEscaper.Replace(ask.Words)+"%")
		if err == nil {
			defer files.Close()
			out.Files, _, _ = scanFiles(files, 8)
		}
		// and the files whose words hold what was asked: after those named
		// by it, each once
		inside, err := filesByWords(r.Context(), &ask)
		if err != nil {
			borgo.Log(r).Error("search: files", "err", err)
		}
		for _, f := range inside {
			if !slices.ContainsFunc(out.Files, func(o FileEntry) bool { return o.File.ID == f.File.ID }) {
				out.Files = append(out.Files, f)
			}
		}
	}
	borgo.JSON(w, http.StatusOK, out)
}
