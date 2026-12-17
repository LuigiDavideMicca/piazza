package api

import (
	"bytes"
	"encoding/json"
	"log"
	"strings"
	"sync"
	"time"

	"github.com/LuigiDavideMicca/borgo"
)

// What a busy room costs is frames, not words. A message said in a room is
// encoded once and handed to borgo, which writes the same frame to every
// socket holding the room's topic: one write each, a system call each. On a
// replica with 2,200 sockets on one room, three quarters of the app's time
// went to those writes and nothing else (docs/sizing.md).
//
// So the sockets of a busy room are told of its messages a few at a time.
// The first message after a quiet spell goes out at once, alone, as it
// always did; what follows within roomBatchWindow waits for the end of the
// window and goes out together, as one "messages" event carrying them in
// the order they were said. A room said into thirty times a second costs
// each of its sockets ten frames a second instead of thirty, and nobody
// waits more than the window for a line.
//
// Nothing about who hears changes: the batch is said on the room's own
// topic, which borgo gives only to the sockets realtime.go let hold it, and
// a socket sent away by recheckSockets hears nothing more of it - a batch
// is delivered to the sockets holding the topic when it goes out, never to
// those that held it when its first message was said. Anything else said on
// the room (an edit, a deletion, a line that somebody types) sends what
// waits first, so the order a page sees is the order things happened in.
// The streams of tokens are not batched: tapStreams copies each event to
// them as it arrives, before this.

const (
	// how long a busy room's messages wait to go out together
	roomBatchWindow = 100 * time.Millisecond
	// what one batch carries at most: well under the megabyte borgo lets a
	// websocket message be, whatever the messages carry
	roomBatchBytes = 512 << 10
)

// MessageBatch is what the "messages" event of a room carries: messages
// said in it within a fraction of a second, oldest first, each as the
// "message" event would have carried it
type MessageBatch struct {
	Messages []json.RawMessage `json:"messages"`
}

type roomBatch struct {
	mu      sync.Mutex
	last    time.Time
	pending []json.RawMessage
	size    int
	timer   *time.Timer
}

var roomBatches sync.Map // topic -> *roomBatch

// what hands an event to this process's sockets; a test listens here
var deliverToSockets = borgo.Deliver

// toRoom delivers an event said on a room's topic to this process's
// sockets, batching its messages
func toRoom(topic, event string, data json.RawMessage) error {
	v, _ := roomBatches.LoadOrStore(topic, &roomBatch{})
	b := v.(*roomBatch)
	b.mu.Lock()
	defer b.mu.Unlock()
	now := time.Now()
	if event != "message" {
		b.flush(topic)
		return deliverToSockets(topic, event, data)
	}
	if len(b.pending) == 0 && now.Sub(b.last) >= roomBatchWindow {
		b.last = now
		return deliverToSockets(topic, event, data)
	}
	if b.size+len(data) > roomBatchBytes {
		b.flush(topic)
	}
	b.pending = append(b.pending, data)
	b.size += len(data)
	if b.timer == nil {
		wait := roomBatchWindow - now.Sub(b.last)
		if wait < 0 {
			wait = 0
		}
		b.timer = time.AfterFunc(wait, func() {
			b.mu.Lock()
			defer b.mu.Unlock()
			b.timer = nil
			b.flush(topic)
		})
	}
	return nil
}

// flush sends what waits, with the lock held: one message as the "message"
// it was, more as one "messages"
func (b *roomBatch) flush(topic string) {
	if len(b.pending) == 0 {
		return
	}
	if b.timer != nil {
		b.timer.Stop()
		b.timer = nil
	}
	var err error
	if len(b.pending) == 1 {
		err = deliverToSockets(topic, "message", b.pending[0])
	} else {
		var raw bytes.Buffer
		raw.Grow(b.size + len(b.pending) + 16)
		raw.WriteString(`{"messages":[`)
		for i, m := range b.pending {
			if i > 0 {
				raw.WriteByte(',')
			}
			raw.Write(m)
		}
		raw.WriteString(`]}`)
		err = deliverToSockets(topic, "messages", raw.Bytes())
		roomBatched.Add(int64(len(b.pending)))
	}
	if err != nil {
		log.Printf("deliver %d messages of %s: %v", len(b.pending), topic, err)
	}
	b.pending, b.size, b.last = nil, 0, time.Now()
}

// isRoomTopic says whether an event is said on a room's own topic
func isRoomTopic(topic string) bool { return strings.HasPrefix(topic, "channel:") }
