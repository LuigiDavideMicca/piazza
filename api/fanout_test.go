package api

import (
	"encoding/json"
	"fmt"
	"sync"
	"testing"
	"time"
)

// A busy room's messages reach its sockets a few at a time, in order, and
// anything else said on the room sends what waits before it.
//
//	go test ./api -run RoomBatch -v
func TestRoomBatchKeepsOrderAndWaitsNoLongerThanTheWindow(t *testing.T) {
	type frame struct {
		event string
		ids   []int
	}
	var mu sync.Mutex
	var got []frame
	was := deliverToSockets
	deliverToSockets = func(topic, event string, data json.RawMessage) error {
		f := frame{event: event}
		switch event {
		case "message", "message-edited":
			var m struct{ ID int }
			json.Unmarshal(data, &m)
			f.ids = []int{m.ID}
		case "messages":
			var b struct{ Messages []struct{ ID int } }
			json.Unmarshal(data, &b)
			for _, m := range b.Messages {
				f.ids = append(f.ids, m.ID)
			}
		}
		mu.Lock()
		got = append(got, f)
		mu.Unlock()
		return nil
	}
	t.Cleanup(func() { deliverToSockets = was })
	topic := "channel:" + randomHex(6)
	say := func(event string, id int) {
		if err := toRoom(topic, event, json.RawMessage(fmt.Sprintf(`{"id":%d}`, id))); err != nil {
			t.Fatal(err)
		}
	}
	frames := func() []frame {
		mu.Lock()
		defer mu.Unlock()
		return append([]frame(nil), got...)
	}

	// a quiet room: the first goes out at once, alone
	say("message", 1)
	if f := frames(); len(f) != 1 || f[0].event != "message" || f[0].ids[0] != 1 {
		t.Fatalf("the first message did not go out at once: %+v", f)
	}
	// then three within the window: held, and sent together at its end
	say("message", 2)
	say("message", 3)
	say("message", 4)
	if f := frames(); len(f) != 1 {
		t.Fatalf("messages within the window went out before its end: %+v", f)
	}
	time.Sleep(2 * roomBatchWindow)
	if f := frames(); len(f) != 2 || f[1].event != "messages" || fmt.Sprint(f[1].ids) != "[2 3 4]" {
		t.Fatalf("the batch: %+v", f)
	}
	time.Sleep(2 * roomBatchWindow)
	// quiet again: the next goes at once; one more waits, and an edit sends
	// it before itself
	say("message", 5)
	say("message", 6)
	say("message-edited", 5)
	if f := frames(); len(f) != 5 || f[2].ids[0] != 5 || f[3].event != "message" || f[3].ids[0] != 6 || f[4].event != "message-edited" {
		t.Fatalf("an edit overtook a waiting message: %+v", f)
	}
	time.Sleep(2 * roomBatchWindow)
	if f := frames(); len(f) != 5 {
		t.Fatalf("something was sent twice: %+v", f)
	}
}
