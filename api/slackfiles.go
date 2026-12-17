package api

import (
	"context"
	"errors"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"piazza/archive"
	"piazza/env"
	"piazza/linkpreview"
)

// The files of a Slack export are on Slack's servers, behind a token. An
// owner who brings a workspace in may give one when the import starts: the
// files the export names and does not hold are then fetched with it before
// the import begins, into a folder beside the archive, and handed to the
// import as if the zip held them.
//
// The token is used for that and for nothing else. It is held in this
// process's memory only - never in the database, the queue, the log or a
// file - from the start of the import until its job takes it, and
// forgotten as it is taken; an import whose process restarts before its
// job runs finds no token and brings no file, and says so. It is sent to
// https://files.slack.com and nowhere else: an address the export names on
// any other host, or any other scheme, is not fetched, a redirect is
// followed only to that host, the address it resolves to must be a public
// one, and every file is held to MAX_UPLOAD_MB, the workspace's
// MAX_STORAGE_MB and the disk's DISK_FREE_MIN_MB, and to a time.

// slackFilesHost is the only host a token is sent to; a test points it at
// a server of its own, with the transport below
var (
	slackFilesHost      = "files.slack.com"
	slackFilesTransport http.RoundTripper
)

const (
	// one file: past this it is left out and the next tried
	slackFileTimeout = 5 * time.Minute
	// all of them: what is not fetched by then is left out
	slackFilesBudget = 3 * time.Hour
	// what an export may name to fetch
	maxSlackRemote = 200_000
)

// a token as Slack writes them: xoxb-, xoxp-, xoxe.xoxp- and the rest
var slackTokenRe = regexp.MustCompile(`^xox[a-z]?(\.[a-z]+)?-[A-Za-z0-9-]{8,250}$`)

// the tokens given for an import, until its job takes them
var slackTokens = struct {
	sync.Mutex
	m map[string]slackHeld
}{m: map[string]slackHeld{}}

type slackHeld struct {
	token string
	at    time.Time
}

func holdSlackToken(id, token string) {
	slackTokens.Lock()
	slackTokens.m[id] = slackHeld{token, time.Now()}
	slackTokens.Unlock()
}

// takeSlackToken hands the token over once, and forgets it
func takeSlackToken(id string) (string, bool) {
	slackTokens.Lock()
	defer slackTokens.Unlock()
	t, ok := slackTokens.m[id]
	delete(slackTokens.m, id)
	return t.token, ok
}

// forgetSlackTokens lets go of tokens whose import never ran
func forgetSlackTokens() {
	slackTokens.Lock()
	for id, t := range slackTokens.m {
		if time.Since(t.at) > transferLife {
			delete(slackTokens.m, id)
		}
	}
	slackTokens.Unlock()
}

// slackFileURL is where a file is fetched from: the address the export
// gives, only when it is Slack's file host over https
func slackFileURL(raw string) (*url.URL, bool) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || !strings.EqualFold(u.Hostname(), slackFilesHost) || (u.Port() != "" && slackFilesTransport == nil) {
		return nil, false
	}
	return u, true
}

func slackFilesClient() *http.Client {
	c := (&linkpreview.Fetcher{Timeout: slackFileTimeout}).Client()
	if slackFilesTransport != nil {
		c.Transport = slackFilesTransport
	}
	c.CheckRedirect = func(req *http.Request, via []*http.Request) error {
		if len(via) > 3 {
			return errors.New("too many redirects")
		}
		if _, ok := slackFileURL(req.URL.String()); !ok {
			// Slack's own way of saying the token does not open it: a page to sign in
			return http.ErrUseLastResponse
		}
		return nil
	}
	return c
}

// fetchedFiles is a folder of files fetched for one import, by Slack's ids
type fetchedFiles struct {
	dir  string
	have map[string]int64
}

func (f *fetchedFiles) Has(id string) bool { _, ok := f.have[id]; return ok }

func (f *fetchedFiles) Open(id string) (io.ReadCloser, int64, error) {
	size, ok := f.have[id]
	if !ok || !archive.ValidRef(id) {
		return nil, 0, archive.ErrMissing
	}
	file, err := os.Open(filepath.Join(f.dir, id))
	return file, size, err
}

func (f *fetchedFiles) remove() {
	if f != nil && f.dir != "" {
		os.RemoveAll(f.dir)
	}
}

// fetchSlackFiles fetches what a Slack export names and does not hold,
// with the token, before the import's transaction begins. What it leaves out
// it counts under the words the report says
func (in *importTask) fetchSlackFiles(ctx context.Context, src archive.Fetchable, token string, skip func(string, int)) (*fetchedFiles, error) {
	remote, more, err := src.Remote(maxSlackRemote)
	if err != nil {
		return nil, err
	}
	skip("slack-files-many", more)
	if len(remote) == 0 {
		return nil, nil
	}
	dir, err := os.MkdirTemp(transferDir(), in.id+".scratch-")
	if err != nil {
		return nil, err
	}
	f := &fetchedFiles{dir: dir, have: map[string]int64{}}
	client := slackFilesClient()
	deadline := time.Now().Add(slackFilesBudget)
	var total int64
	refusedToken := 0
	for i, r := range remote {
		if err := ctx.Err(); err != nil {
			f.remove()
			return nil, err
		}
		switch {
		case refusedToken >= 3:
			// three files in a row Slack would not give: the token opens none
			skip("slack-files-token", len(remote)-i)
			return f, nil
		case time.Now().After(deadline):
			skip("slack-files-time", len(remote)-i)
			return f, nil
		}
		u, ok := slackFileURL(r.URL)
		if !ok {
			skip("slack-files-elsewhere", 1)
			continue
		}
		if r.Bytes > live().maxUploadBytes {
			skip("files-too-big", 1)
			continue
		}
		if most := live().maxStorageBytes; most > 0 && total+max(r.Bytes, 0) > most {
			skip("storage-full", 1)
			continue
		}
		if !diskHasRoom(max(r.Bytes, 0)) {
			skip("slack-files-disk", len(remote)-i)
			return f, nil
		}
		n, why := fetchOne(ctx, client, u, token, filepath.Join(dir, r.ID))
		switch why {
		case "":
			f.have[r.ID] = n
			total += n
			refusedToken = 0
			// the page shows the files as they come, before any room
			if len(f.have)%20 == 1 {
				progressed(in.id, TransferProgress{Files: len(f.have)})
			}
		case "token":
			refusedToken++
			skip("slack-files-token", 1)
		default:
			skip(why, 1)
		}
	}
	return f, nil
}

// fetchOne writes one file to path; "" when it is there whole, or the word
// the report counts it under
func fetchOne(ctx context.Context, client *http.Client, u *url.URL, token, path string) (int64, string) {
	ctx, cancel := context.WithTimeout(ctx, slackFileTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.String(), nil)
	if err != nil {
		return 0, "slack-files-failed"
	}
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("User-Agent", "piazza-import")
	res, err := client.Do(req)
	if err != nil {
		var dns *net.DNSError
		if errors.As(err, &dns) {
			return 0, "slack-files-failed"
		}
		// never the error itself in the log: it holds the address, which
		// names the file, and nothing of the request, which holds the token
		borgo.LogContext(ctx).Warn(fmt.Sprintf("import: a Slack file could not be fetched (%T)", errors.Unwrap(err)))
		return 0, "slack-files-failed"
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode == http.StatusUnauthorized || res.StatusCode == http.StatusForbidden ||
		(res.StatusCode >= 300 && res.StatusCode < 400) ||
		strings.HasPrefix(res.Header.Get("Content-Type"), "text/html"):
		return 0, "token"
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone:
		return 0, "files-missing"
	case res.StatusCode != http.StatusOK:
		return 0, "slack-files-failed"
	}
	most := live().maxUploadBytes
	if res.ContentLength > most {
		return 0, "files-too-big"
	}
	out, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return 0, "slack-files-failed"
	}
	n, err := io.Copy(out, io.LimitReader(res.Body, most+1))
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err != nil || n > most {
		os.Remove(path)
		if n > most {
			return 0, "files-too-big"
		}
		return 0, "slack-files-failed"
	}
	return n, ""
}

// diskHasRoom says whether the disk under UPLOAD_DIR keeps its floor once
// need more bytes are written
func diskHasRoom(need int64) bool {
	floor := megabytes(env.Must().DISK_FREE_MIN_MB)
	if floor <= 0 {
		return true
	}
	free, ok := diskFree(env.Must().UPLOAD_DIR)
	return !ok || free-need >= floor
}
