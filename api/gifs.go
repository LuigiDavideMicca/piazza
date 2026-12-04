package api

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/env"
)

// Gif search, through this server: the key stays here, and a browser looking
// for a gif never tells giphy who it is. A picked gif is fetched through
// here too and uploaded like any other file, so a message never points at
// somebody else's server.
type Gif struct {
	ID      string `json:"id"`
	Title   string `json:"title"`
	Preview string `json:"preview"`
	Full    string `json:"full"`
	Width   int    `json:"width"`
	Height  int    `json:"height"`
}

type GifResults struct {
	Enabled bool  `json:"enabled"`
	Gifs    []Gif `json:"gifs"`
}

const maxGifBytes = 12 << 20

var (
	gifIDRe   = regexp.MustCompile(`^[A-Za-z0-9]{4,64}$`)
	gifClient = &http.Client{Timeout: 8 * time.Second}
	// what giphy calls the two sizes this app shows
	gifSizes = map[string]string{"preview": "200w.gif", "full": "giphy.gif"}
)

func gifKey() string {
	if key := env.Must().GIPHY_API_KEY; key != nil {
		return *key
	}
	return ""
}

//borgo:route GET /api/gifs
func searchGifs(w http.ResponseWriter, r *http.Request) {
	me, ok := borgo.GetSession[Me](r)
	if !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	// the key is the operator's, and so is its quota
	if !throttleUser(w, me.UserID, "gifs", 60, time.Minute, "that is a lot of gifs") {
		return
	}
	conf := env.Must()
	out := GifResults{Gifs: []Gif{}}
	if gifKey() == "" {
		borgo.JSON(w, http.StatusOK, out)
		return
	}
	out.Enabled = true
	q := strings.TrimSpace(r.URL.Query().Get("q"))
	params := url.Values{"api_key": {gifKey()}, "limit": {"24"}, "rating": {"g"}}
	endpoint := "/v1/gifs/trending"
	if q != "" {
		endpoint = "/v1/gifs/search"
		params.Set("q", q)
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, strings.TrimRight(conf.GIPHY_API_URL, "/")+endpoint+"?"+params.Encode(), nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not search for gifs")
		return
	}
	res, err := gifClient.Do(req)
	if err != nil {
		fail(w, http.StatusBadGateway, "the gif service did not answer")
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		fail(w, http.StatusBadGateway, "the gif service refused the search")
		return
	}
	var body struct {
		Data []struct {
			ID     string `json:"id"`
			Title  string `json:"title"`
			Images struct {
				FixedWidth struct {
					Width  string `json:"width"`
					Height string `json:"height"`
				} `json:"fixed_width"`
			} `json:"images"`
		} `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 2<<20)).Decode(&body); err != nil {
		fail(w, http.StatusBadGateway, "the gif service answered something unreadable")
		return
	}
	for _, g := range body.Data {
		// an id is all that is kept of what the service said: the urls a
		// browser is given are this app's own
		if !gifIDRe.MatchString(g.ID) {
			continue
		}
		width, _ := strconv.Atoi(g.Images.FixedWidth.Width)
		height, _ := strconv.Atoi(g.Images.FixedWidth.Height)
		out.Gifs = append(out.Gifs, Gif{
			ID: g.ID, Title: g.Title, Width: width, Height: height,
			Preview: "/api/gifs/" + g.ID + "/preview", Full: "/api/gifs/" + g.ID + "/full",
		})
	}
	borgo.JSON(w, http.StatusOK, out)
}

//borgo:route GET /api/gifs/{id}/{size}
func fetchGif(w http.ResponseWriter, r *http.Request) {
	if _, ok := borgo.GetSession[Me](r); !ok {
		fail(w, http.StatusUnauthorized, "sign in to continue")
		return
	}
	conf := env.Must()
	file, known := gifSizes[r.PathValue("size")]
	id := r.PathValue("id")
	// the id is letters and digits and the host is the configured one: this
	// route fetches nothing a caller chose
	if !known || !gifIDRe.MatchString(id) || gifKey() == "" {
		fail(w, http.StatusNotFound, "no such gif")
		return
	}
	req, err := http.NewRequestWithContext(r.Context(), http.MethodGet, strings.TrimRight(conf.GIPHY_MEDIA_URL, "/")+"/"+id+"/"+file, nil)
	if err != nil {
		fail(w, http.StatusInternalServerError, "could not fetch the gif")
		return
	}
	res, err := gifClient.Do(req)
	if err != nil {
		fail(w, http.StatusBadGateway, "the gif service did not answer")
		return
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		fail(w, http.StatusNotFound, "no such gif")
		return
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxGifBytes+1))
	if err != nil || len(data) > maxGifBytes || http.DetectContentType(data) != "image/gif" {
		fail(w, http.StatusBadGateway, "that is not a gif this app will pass on")
		return
	}
	w.Header().Set("Content-Type", "image/gif")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Write(data)
}
