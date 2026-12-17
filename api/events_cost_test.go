package api

import (
	"bufio"
	"context"
	"database/sql"
	"database/sql/driver"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
)

// What a bot's stream costs the database, counted rather than guessed: every
// query the pool is sent while events are written to N streams, divided by
// the events written and the streams. By default it runs three streams and
// fails past two reads for each event and stream; STREAM_COST=1 runs 1, 10
// and 50 and prints the table docs/integrations.md quotes.
//
//	STREAM_COST=1 DATABASE_URL=... SESSION_SECRET=... go test ./api -run TokenStreamCost -v

// a pool that counts what it is asked: the driver's own connections, each
// query and each statement counted as it goes to the server
type countingConnector struct {
	driver.Connector
	n *atomic.Int64
}

func (c countingConnector) Connect(ctx context.Context) (driver.Conn, error) {
	conn, err := c.Connector.Connect(ctx)
	if err != nil {
		return nil, err
	}
	return countingConn{conn, c.n}, nil
}

type countingConn struct {
	driver.Conn
	n *atomic.Int64
}

func (c countingConn) QueryContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Rows, error) {
	c.n.Add(1)
	return c.Conn.(driver.QueryerContext).QueryContext(ctx, q, args)
}

func (c countingConn) ExecContext(ctx context.Context, q string, args []driver.NamedValue) (driver.Result, error) {
	c.n.Add(1)
	return c.Conn.(driver.ExecerContext).ExecContext(ctx, q, args)
}

func (c countingConn) CheckNamedValue(v *driver.NamedValue) error {
	if checker, ok := c.Conn.(driver.NamedValueChecker); ok {
		return checker.CheckNamedValue(v)
	}
	return driver.ErrSkip
}

func TestTokenStreamCost(t *testing.T) {
	w := newStreamWorld(t)
	defer w.cleanup()
	connector, err := db.DB.Driver().(driver.DriverContext).OpenConnector(os.Getenv("DATABASE_URL"))
	if err != nil {
		t.Fatal(err)
	}
	var queries atomic.Int64
	counted := sql.OpenDB(countingConnector{connector, &queries})
	defer counted.Close()

	root := w.message(w.general, w.olga, "the thread")
	sizes := []int{3}
	if os.Getenv("STREAM_COST") != "" {
		sizes = []int{1, 10, 50}
	}
	fmt.Printf("\n%8s %-24s %7s %8s %17s %15s\n", "streams", "event", "events", "queries", "per event/stream", "ms per event")
	for _, n := range sizes {
		// n bots, each with a token and a stream, all in the public room
		var held []heldToken
		var bots []int64
		for i := 0; i < n; i++ {
			bot := w.id(`insert into users (email, username, display_name, hash, bot_of) values ($1, $1, 'Bot', '!', $2) returning id`, "cost-bot-"+randomHex(4), w.ws)
			w.users = append(w.users, bot)
			w.exec(`insert into memberships (workspace_id, user_id, role) values ($1, $2, 'member')`, w.ws, bot)
			bots = append(bots, bot)
			held = append(held, w.token(bot, false, ""))
		}
		mux := http.NewServeMux()
		mux.HandleFunc("GET /api/w/{workspace}/events", func(rw http.ResponseWriter, r *http.Request) {
			var i int
			fmt.Sscan(r.URL.Query().Get("i"), &i)
			r = borgo.WithSession(r, Me{UserID: bots[i], Username: "bot", Script: true})
			tokenEvents(rw, r.WithContext(context.WithValue(r.Context(), heldTokenKey{}, held[i])))
		})
		server := httptest.NewServer(mux)
		frames := make(chan string, 4096)
		var bodies []*http.Response
		for i := range n {
			res, err := http.Get(server.URL + "/api/w/" + w.slug + "/events?i=" + fmt.Sprint(i))
			if err != nil || res.StatusCode != 200 {
				t.Fatalf("stream %d: %v", i, err)
			}
			bodies = append(bodies, res)
			go func() {
				sc := bufio.NewScanner(res.Body)
				for sc.Scan() {
					if e, ok := strings.CutPrefix(sc.Text(), "event: "); ok {
						frames <- e
					}
				}
			}()
		}
		wait := func(want int) {
			t.Helper()
			deadline := time.After(30 * time.Second)
			for got := 0; got < want; {
				select {
				case e := <-frames:
					if e == "message" || e == "message-edited" {
						got++
					}
				case <-deadline:
					t.Fatalf("%d of %d events came", got, want)
				}
			}
		}
		// every stream says ready first
		for got := 0; got < n; got++ {
			select {
			case <-frames:
			case <-time.After(10 * time.Second):
				t.Fatal("a stream did not open")
			}
		}

		saved := db.DB
		db.DB = counted
		const events = 20
		for _, c := range []struct {
			name  string
			topic string
			event string
		}{
			{"message, in a room", topicOf("channel:", w.general), "message"},
			{"message, in a thread", topicOf("thread:", root), "message"},
		} {
			queries.Store(0)
			start := time.Now()
			for i := range events {
				tapStreams(c.topic, c.event, raw(map[string]any{"id": root + 1000 + int64(i)}))
				// one at a time, as a room's messages come: each stream asks
				// its questions for each, with nothing queued behind it
				wait(n)
			}
			q, took := queries.Load(), time.Since(start)
			per := float64(q) / float64(events*n)
			fmt.Printf("%8d %-24s %7d %8d %17.2f %15.1f\n", n, c.name, events, q, per, float64(took.Microseconds())/1000/events)
			// the quiet tick may fall inside a run and add its one read
			if per > 2.1 {
				t.Errorf("%s: %.2f reads for each event and stream, where the token and the room are two", c.name, per)
			}
		}
		db.DB = saved
		for _, b := range bodies {
			b.Body.Close()
		}
		server.Close()
	}
}
