package api

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/db"
	"piazza/env"
	"piazza/lang"
	"piazza/voice"
)

// Talking aloud: a call in a conversation face to face or in a room, with
// voice, a camera and a shared screen.
//
// The browsers of the people in it connect to each other, every one to
// every other, and encrypt what they send between themselves. This server
// introduces them: it holds who is in the call, and passes along the few
// lines two browsers need to find each other. It never receives a sound or
// a picture, and could not read one if it did.
//
// Who may join is who may read the room and is in it, asked of the database
// on every request as every other route asks it. Who is passed a signal is who sits
// in the same call at that instant, and nobody else.

var voiceConfig = readVoice(env.Must())

func readVoice(e env.Server) voice.Config {
	c, err := voice.Parse(voice.Settings{
		Voice:      e.VOICE,
		Max:        int(e.VOICE_MAX),
		StunURLs:   deref(e.VOICE_STUN_URLS),
		TurnURLs:   deref(e.VOICE_TURN_URLS),
		TurnSecret: deref(e.VOICE_TURN_SECRET),
	})
	if err != nil {
		log.Fatalf("piazza: %v", err)
	}
	return c
}

const (
	// a browser in a call says so this often, and is let go when it has
	// said nothing for this long: a closed laptop, a phone out of reach
	voiceBeat = 10 * time.Second
	voiceLife = 35 * time.Second
)

var voiceBook = voice.NewBook(voiceConfig.Max, voiceLife)

type VoicePerson struct {
	UserID int64 `json:"userId"`
	// changes when the same person comes back from another browser
	Sitting int  `json:"sitting"`
	Muted   bool `json:"muted"`
	Camera  bool `json:"camera"`
	Screen  bool `json:"screen"`
}

// VoiceState is the call in a room as anybody who reads the room may know
// it: whether one is on, since when, and who is in it
type VoiceState struct {
	ChannelID int64         `json:"channelId"`
	On        bool          `json:"on"`
	SessionID int64         `json:"sessionId"`
	StartedBy int64         `json:"startedBy"`
	StartedAt *time.Time    `json:"startedAt"`
	People    []VoicePerson `json:"people"`
	// how many a call holds here
	Max int `json:"max"`
	// of two states, the one with the higher Rev is the later
	Rev int64 `json:"rev"`
}

type VoiceIceServer struct {
	URLs       []string `json:"urls"`
	Username   string   `json:"username,omitempty"`
	Credential string   `json:"credential,omitempty"`
}

// VoiceSeat is what somebody who joined is handed: the name of their seat,
// which every later request repeats, and where their browser may ask for
// its address or be relayed - nowhere, unless the operator named a place
type VoiceSeat struct {
	Peer  string           `json:"peer"`
	State VoiceState       `json:"state"`
	Ice   []VoiceIceServer `json:"ice"`
	// whether a call that cannot connect directly has a relay to go through
	Relay bool `json:"relay"`
	// seconds between two beats
	Beat int `json:"beat"`
}

type VoiceIce struct {
	Ice []VoiceIceServer `json:"ice"`
}

type VoicePeer struct {
	Peer string `json:"peer"`
}

type VoiceShow struct {
	Peer   string `json:"peer"`
	Muted  bool   `json:"muted"`
	Camera bool   `json:"camera"`
	Screen bool   `json:"screen"`
}

type VoiceCandidate struct {
	Candidate        string `json:"candidate"`
	SDPMid           string `json:"sdpMid"`
	SDPMLineIndex    *int   `json:"sdpMLineIndex"`
	UsernameFragment string `json:"usernameFragment"`
}

type VoiceSignal struct {
	// "offer", "answer" or "candidate"
	Kind      string          `json:"kind"`
	SDP       string          `json:"sdp"`
	Main      string          `json:"main"`
	Screen    string          `json:"screen"`
	Candidate *VoiceCandidate `json:"candidate"`
}

type VoiceSignals struct {
	Peer    string        `json:"peer"`
	To      int64         `json:"to"`
	Signals []VoiceSignal `json:"signals"`
}

// what the person a signal is for receives: the same lines, and who from
type VoiceSignalled struct {
	ChannelID int64 `json:"channelId"`
	From      int64 `json:"from"`
	// which sitting of theirs: a signal from a browser that came back is
	// not for the connection made with the one that left
	Sitting int           `json:"sitting"`
	Signals []VoiceSignal `json:"signals"`
}

// VoiceRing reaches the other side of a conversation when a call starts in
// it, and again, with Ringing false, when there is nothing left to answer
type VoiceRing struct {
	Workspace string `json:"workspace"`
	ChannelID int64  `json:"channelId"`
	From      int64  `json:"from"`
	FromName  string `json:"fromName"`
	Ringing   bool   `json:"ringing"`
}

// VoiceLeft tells one tab that its seat is gone, and why: "elsewhere" (the
// same person joined from another tab), "removed" (they lost the room) or
// "timeout" (the server stopped hearing from it)
type VoiceLeft struct {
	ChannelID int64  `json:"channelId"`
	Peer      string `json:"peer"`
	Reason    string `json:"reason"`
}

type VoiceDeclined struct {
	ChannelID int64 `json:"channelId"`
	UserID    int64 `json:"userId"`
}

// VoiceNote is the line a call leaves in its room: one message, written
// when it starts and completed when it ends
type VoiceNote struct {
	SessionID int64      `json:"sessionId"`
	StartedAt time.Time  `json:"startedAt"`
	EndedAt   *time.Time `json:"endedAt"`
	Seconds   int        `json:"seconds"`
	Peak      int        `json:"peak"`
}

func voiceStateOf(channelID int64) VoiceState {
	state := VoiceState{ChannelID: channelID, People: []VoicePerson{}, Max: voiceConfig.Max}
	snap, on := voiceBook.On(channelID)
	if !on {
		return state
	}
	return voiceStateFrom(snap)
}

func voiceStateFrom(snap voice.Snapshot) VoiceState {
	state := VoiceState{ChannelID: snap.ChannelID, People: []VoicePerson{}, Max: voiceConfig.Max, Rev: snap.Rev}
	if len(snap.People) == 0 {
		return state
	}
	at := snap.StartedAt
	state.On, state.SessionID, state.StartedBy, state.StartedAt = true, snap.ID, snap.StartedBy, &at
	for _, p := range snap.People {
		state.People = append(state.People, VoicePerson{UserID: p.UserID, Sitting: p.Sitting, Muted: p.Muted, Camera: p.Camera, Screen: p.Screen})
	}
	return state
}

func iceFor(userID int64) []VoiceIceServer {
	out := []VoiceIceServer{}
	for _, s := range voiceConfig.ICEServers(userID, time.Now()) {
		out = append(out, VoiceIceServer{URLs: s.URLs, Username: s.Username, Credential: s.Credential})
	}
	return out
}

// everybody who reads the room learns that a call is on in it, and who is in
func pushVoiceState(state VoiceState) {
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", state.ChannelID), "voice", state); err != nil {
		log.Printf("push voice: %v", err)
	}
}

func pushVoiceLeft(userID int64, left VoiceLeft) {
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", userID), "voice-left", left); err != nil {
		log.Printf("push voice left: %v", err)
	}
}

func pushVoiceRing(userID int64, ring VoiceRing) {
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", userID), "voice-ring", ring); err != nil {
		log.Printf("push voice ring: %v", err)
	}
}

// what every call route opens with: the room's own question - signed in,
// in the workspace, able to read this room - and then the call's. A room
// somebody cannot read answers as one that does not exist, so nobody
// learns from here that it does, or that a call is on in it.
func voiceScope(w http.ResponseWriter, r *http.Request) (Me, Membership, Channel, bool) {
	me, m, c, ok := channelScope(w, r)
	if !ok {
		return Me{}, Membership{}, Channel{}, false
	}
	if !voiceConfig.On {
		fail(w, http.StatusNotFound, "calls are switched off on this server")
		return Me{}, Membership{}, Channel{}, false
	}
	if me.Script {
		fail(w, http.StatusForbidden, "a call is for people: a token speaks in writing")
		return Me{}, Membership{}, Channel{}, false
	}
	return me, m, c, true
}

// the book's refusals, in the status each deserves. 410 is the one a
// browser acts on by itself: the call it thought it was in is not there -
// it ended, or the server restarted and knows nothing of it
func voiceRefused(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, voice.ErrNoCall):
		fail(w, http.StatusGone, "the call is over")
	case errors.Is(err, voice.ErrNotIn):
		fail(w, http.StatusGone, "you are not in this call any more")
	case errors.Is(err, voice.ErrElsewhere):
		fail(w, http.StatusConflict, "you joined this call from somewhere else")
	case errors.Is(err, voice.ErrPeerGone):
		fail(w, http.StatusNotFound, "they are not in this call")
	case errors.Is(err, voice.ErrSelf):
		fail(w, http.StatusBadRequest, "a signal is for somebody else")
	case errors.Is(err, voice.ErrScreenTaken):
		fail(w, http.StatusConflict, "somebody is already sharing a screen: one at a time")
	default:
		fail(w, http.StatusInternalServerError, "that did not work")
	}
}

func voiceFullWords() string {
	return lang.Say("this call is full: {n} people is the most a call holds here. A larger one needs a media server, which this piazza does not have", "n", voiceConfig.Max)
}

func insideChannel(ctx context.Context, channelID, userID int64) bool {
	var in bool
	err := db.DB.QueryRowContext(ctx,
		`select exists (select 1 from channel_members where channel_id = $1 and user_id = $2)`, channelID, userID).Scan(&in)
	return err == nil && in
}

//borgo:route GET /api/w/{workspace}/channels/{channel}/voice
func readVoiceState(w http.ResponseWriter, r *http.Request) {
	_, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	borgo.JSON(w, http.StatusOK, voiceStateOf(c.ID))
}

// openVoice writes that a call started: the line in the room, and the row
// that says who started it and when. It returns the call's id and its
// message's.
func openVoice(ctx context.Context, c Channel, me Me) (int64, int64, error) {
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return 0, 0, err
	}
	defer tx.Rollback()
	var messageID, id int64
	if err := tx.QueryRowContext(ctx,
		`insert into messages (channel_id, user_id, body) values ($1, $2, '') returning id`, c.ID, me.UserID).Scan(&messageID); err != nil {
		return 0, 0, err
	}
	if err := tx.QueryRowContext(ctx,
		`insert into voice_sessions (channel_id, message_id, started_by) values ($1, $2, $3) returning id`,
		c.ID, messageID, me.UserID).Scan(&id); err != nil {
		return 0, 0, err
	}
	return id, messageID, tx.Commit()
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/join
func joinVoice(w http.ResponseWriter, r *http.Request) {
	me, m, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "voice-join", 20, time.Minute, "that is a lot of calls for one minute") {
		return
	}
	if why := voice.Admit(voice.Door{
		Kind: c.Kind, Role: string(m.Role), Inside: insideChannel(r.Context(), c.ID, me.UserID), Left: c.Left, Archived: c.Archived, Script: me.Script,
	}); why != "" {
		fail(w, http.StatusForbidden, why)
		return
	}
	peer := randomHex(12)
	var messageID int64
	errMayNotStart := errors.New("may not start")
	snap, started, replaced, err := voiceBook.Join(c.ID, c.WorkspaceID, me.UserID, peer, func() (int64, error) {
		// starting a call writes a line in the room: where only the admins
		// write, only they start one. Anybody who reads may join it
		if mayNotWrite(r.Context(), c, m) != "" {
			return 0, errMayNotStart
		}
		id, mid, err := openVoice(r.Context(), c, me)
		messageID = mid
		return id, err
	})
	switch {
	case errors.Is(err, voice.ErrFull):
		fail(w, http.StatusConflict, voiceFullWords())
		return
	case errors.Is(err, errMayNotStart):
		fail(w, http.StatusForbidden, "only the admins of the workspace start a call in this room")
		return
	case err != nil:
		borgo.Log(r).Error("voice: start", "err", err)
		fail(w, http.StatusInternalServerError, "could not start the call")
		return
	}
	slug := r.PathValue("workspace")
	state := voiceStateFrom(snap)
	if started {
		announceVoice(r.Context(), c, slug, me, messageID)
	} else {
		// how many it has held is written as it grows: a call a restart cuts
		// off is closed with what was known of it
		if _, err := db.DB.ExecContext(r.Context(), `update voice_sessions set peak = greatest(peak, $2), seen_at = now() where id = $1 and ended_at is null`, snap.ID, snap.Peak); err != nil {
			borgo.Log(r).Error("voice: peak", "err", err)
		}
		if c.Kind == "dm" {
			// answered: the other browsers of whoever answered stop ringing
			pushVoiceRing(me.UserID, VoiceRing{Workspace: slug, ChannelID: c.ID, Ringing: false})
		}
	}
	if replaced != "" {
		pushVoiceLeft(me.UserID, VoiceLeft{ChannelID: c.ID, Peer: replaced, Reason: "elsewhere"})
	}
	pushVoiceState(state)
	borgo.JSON(w, http.StatusOK, VoiceSeat{Peer: peer, State: state, Ice: iceFor(me.UserID), Relay: voiceConfig.Relay(), Beat: int(voiceBeat / time.Second)})
}

// announceVoice tells the room a call began. A room is told once and
// quietly: one line, counted as unread and rung for nobody - whoever is
// there sees that a call is on and joins if they like. A conversation face
// to face rings the other side, here and, for whoever is not around and
// asked to be reached, on their closed browser.
func announceVoice(ctx context.Context, c Channel, slug string, me Me, messageID int64) {
	msg, err := loadMessage(ctx, c.ID, messageID)
	if err != nil {
		borgo.LogContext(ctx).Error("voice: announce", "err", err)
		return
	}
	if err := touchRead(ctx, c.ID, me.UserID); err != nil {
		borgo.LogContext(ctx).Error("touch read", "err", err)
	}
	//borgo:topic channel:{id}
	if err := borgo.Push(topicOf("channel:", c.ID), "message", msg); err != nil {
		borgo.LogContext(ctx).Error("push message", "err", err)
	}
	// told to the people in the room: whoever left it hears of no call there
	readers, err := inside(ctx, c)
	if err != nil {
		borgo.LogContext(ctx).Error("voice: who is in the room", "err", err)
		return
	}
	ids := make([]int64, 0, len(readers))
	for id := range readers {
		ids = append(ids, id)
	}
	quiet := quietAmong(ctx, ids)
	here := presence.attentive(c.WorkspaceID)
	var away []int64
	for reader := range readers {
		if reader == me.UserID {
			continue
		}
		rings := c.Kind == "dm" && !quiet[reader]
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", reader), "activity", Activity{Workspace: slug, ChannelID: c.ID, Quiet: !rings}); err != nil {
			borgo.LogContext(ctx).Error("push activity", "err", err)
		}
		if !rings {
			continue
		}
		pushVoiceRing(reader, VoiceRing{Workspace: slug, ChannelID: c.ID, From: me.UserID, FromName: me.DisplayName, Ringing: true})
		if !here[reader] {
			away = append(away, reader)
		}
	}
	// a call that rang a pocket an hour late is noise: the push service is
	// told to drop it after a minute
	pushNoteTo(ctx, db.DB, c.WorkspaceID, c.ID, away, "call:"+itoa(messageID), func(code, detail string) pushNote {
		title, body := callNote(code, detail, me.DisplayName)
		return pushNote{Title: title, Body: body, URL: "/w/" + slug + "/c/" + itoa(c.ID), Tag: "piazza-voice-" + itoa(c.ID)}
	}, time.Minute)
}

// voiceGone says what follows from a seat being given up or taken away:
// the room sees who is left, and a call nobody is left in is closed
func voiceGone(g voice.Gone) {
	pushVoiceState(voiceStateFrom(g.After))
	if g.Ended != nil {
		closeVoice(*g.Ended)
	}
}

// closeVoice writes how a call ended and completes its line in the room
func closeVoice(e voice.Ended) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var messageID int64
	err := db.DB.QueryRowContext(ctx,
		`update voice_sessions set ended_at = now(), seen_at = now(), peak = $2 where id = $1 and ended_at is null returning message_id`,
		e.ID, e.Peak).Scan(&messageID)
	if errors.Is(err, sql.ErrNoRows) {
		// its line was deleted while it was on, and the row with it
		err = nil
	} else if err == nil {
		if msg, err := loadMessage(ctx, e.ChannelID, messageID); err == nil {
			//borgo:topic channel:{id}
			if err := borgo.Push(topicOf("channel:", e.ChannelID), "message-edited", msg); err != nil {
				borgo.LogContext(ctx).Error("push message edited", "err", err)
			}
		}
	}
	if err != nil {
		borgo.LogContext(ctx).Error("voice: close", "err", err)
	}
	// a conversation that was ringing stops: there is nothing to answer
	var kind, slug string
	if err := db.DB.QueryRowContext(ctx,
		`select c.kind, w.slug from channels c join workspaces w on w.id = c.workspace_id where c.id = $1`, e.ChannelID).Scan(&kind, &slug); err != nil || kind != "dm" {
		return
	}
	rows, err := db.DB.QueryContext(ctx, `select user_id from channel_members where channel_id = $1`, e.ChannelID)
	if err != nil {
		return
	}
	defer rows.Close()
	for rows.Next() {
		var id int64
		if rows.Scan(&id) == nil {
			pushVoiceRing(id, VoiceRing{Workspace: slug, ChannelID: e.ChannelID, Ringing: false})
		}
	}
}

// a seat's own requests carry its name; a body that is not that is refused
// before anything is asked of the book
func seatName(w http.ResponseWriter, peer string) bool {
	if len(peer) != 24 || strings.Trim(peer, "0123456789abcdef") != "" {
		fail(w, http.StatusBadRequest, "that is not a seat in a call")
		return false
	}
	return true
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/leave
func leaveVoice(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	in, err := borgo.BindMax[VoicePeer](r, 1<<10)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !seatName(w, in.Peer) {
		return
	}
	g, err := voiceBook.Leave(c.ID, me.UserID, in.Peer)
	if err != nil {
		// already gone is gone: a tab that closes says so twice
		if errors.Is(err, voice.ErrNoCall) || errors.Is(err, voice.ErrNotIn) {
			borgo.JSON(w, http.StatusOK, Done{OK: true})
			return
		}
		voiceRefused(w, err)
		return
	}
	voiceGone(g)
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/beat
func beatVoice(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "voice-beat", 60, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.BindMax[VoicePeer](r, 1<<10)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !seatName(w, in.Peer) {
		return
	}
	snap, err := voiceBook.Beat(c.ID, me.UserID, in.Peer)
	if err != nil {
		voiceRefused(w, err)
		return
	}
	borgo.JSON(w, http.StatusOK, voiceStateFrom(snap))
}

// a relay's credential runs out; a call that has to reconnect asks again
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/ice
func voiceIce(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "voice-ice", 30, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.BindMax[VoicePeer](r, 1<<10)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !seatName(w, in.Peer) {
		return
	}
	// only somebody seated is handed a way onto the relay
	if _, err := voiceBook.Beat(c.ID, me.UserID, in.Peer); err != nil {
		voiceRefused(w, err)
		return
	}
	borgo.JSON(w, http.StatusOK, VoiceIce{Ice: iceFor(me.UserID)})
}

//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/show
func showVoice(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "voice-show", 120, time.Minute, "slow down a little") {
		return
	}
	in, err := borgo.BindMax[VoiceShow](r, 1<<10)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !seatName(w, in.Peer) {
		return
	}
	snap, err := voiceBook.Show(c.ID, me.UserID, in.Peer, in.Muted, in.Camera, in.Screen)
	if err != nil {
		voiceRefused(w, err)
		return
	}
	state := voiceStateFrom(snap)
	pushVoiceState(state)
	borgo.JSON(w, http.StatusOK, state)
}

// Two browsers finding each other. What one says is passed to the other
// only while both sit in this call; it is counted against whoever sends it
// whatever RATE_LIMITS says, because each request makes this server write
// to somebody else's browser.
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/signal
func signalVoice(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	// six people with a camera each find each other in well under this
	if ok, wait := localLimits.allow("voice-signal|user|"+itoa(me.UserID), 300, 10*time.Second); !ok {
		w.Header().Set("Retry-After", strconv.Itoa(int(wait/time.Second)+1))
		fail(w, http.StatusTooManyRequests, "that is a lot of signalling. Try again in a moment")
		return
	}
	in, err := borgo.BindMax[VoiceSignals](r, voice.MaxSignalBody)
	if err != nil {
		borgo.BindError(w, err)
		return
	}
	if !seatName(w, in.Peer) {
		return
	}
	if in.To <= 0 {
		fail(w, http.StatusBadRequest, "a signal is for somebody")
		return
	}
	batch := make([]voice.Signal, len(in.Signals))
	for i, s := range in.Signals {
		batch[i] = voice.Signal{Kind: s.Kind, SDP: s.SDP, Main: s.Main, Screen: s.Screen}
		if s.Candidate != nil {
			batch[i].Candidate = &voice.Candidate{Candidate: s.Candidate.Candidate, SDPMid: s.Candidate.SDPMid, SDPMLineIndex: s.Candidate.SDPMLineIndex, UsernameFragment: s.Candidate.UsernameFragment}
		}
	}
	if err := voice.ValidateBatch(batch); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, voice.ErrTooLarge) {
			status = http.StatusRequestEntityTooLarge
		}
		fail(w, status, err.Error())
		return
	}
	sitting, err := voiceBook.Relay(c.ID, me.UserID, in.Peer, in.To)
	if err != nil {
		voiceRefused(w, err)
		return
	}
	//borgo:topic user:{id}
	if err := borgo.Push(topicOf("user:", in.To), "voice-signal", VoiceSignalled{ChannelID: c.ID, From: me.UserID, Sitting: sitting, Signals: in.Signals}); err != nil {
		borgo.Log(r).Error("push voice signal", "err", err)
		fail(w, http.StatusInternalServerError, "the signal could not be passed on")
		return
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// "not now", from the side that was rung: its own browsers stop ringing,
// and whoever is waiting in the call is told
//
//borgo:route POST /api/w/{workspace}/channels/{channel}/voice/decline
func declineVoice(w http.ResponseWriter, r *http.Request) {
	me, _, c, ok := voiceScope(w, r)
	if !ok {
		return
	}
	if !throttleUser(w, me.UserID, "voice-decline", 20, time.Minute, "slow down a little") {
		return
	}
	snap, on := voiceBook.On(c.ID)
	if !on || c.Kind != "dm" {
		borgo.JSON(w, http.StatusOK, Done{OK: true})
		return
	}
	pushVoiceRing(me.UserID, VoiceRing{Workspace: r.PathValue("workspace"), ChannelID: c.ID, Ringing: false})
	for _, p := range snap.People {
		if p.UserID == me.UserID {
			continue
		}
		//borgo:topic user:{id}
		if err := borgo.Push(topicOf("user:", p.UserID), "voice-declined", VoiceDeclined{ChannelID: c.ID, UserID: me.UserID}); err != nil {
			borgo.Log(r).Error("push voice declined", "err", err)
		}
	}
	borgo.JSON(w, http.StatusOK, Done{OK: true})
}

// --- who loses the room loses the call ---------------------------------------

// may this person still sit in a call in this room: the room's rule again -
// they read it and are in it - asked now, of an account that is not
// suspended and a room not archived
func mayStayInVoice(ctx context.Context, channelID, userID int64) bool {
	var m Membership
	if err := db.DB.QueryRowContext(ctx,
		`select m.workspace_id, m.user_id, m.role
		   from memberships m
		   join channels c on c.workspace_id = m.workspace_id
		   join users u on u.id = m.user_id
		  where c.id = $1 and m.user_id = $2 and u.suspended_at is null and c.archived_at is null and `+present("m"),
		channelID, userID).Scan(&m.WorkspaceID, &m.UserID, &m.Role); err != nil {
		return false
	}
	c, err := readableChannel(ctx, channelID, m)
	return err == nil && !c.Left
}

// recheckVoice is called wherever access was just taken away, beside the
// sockets being sent to ask again: every seat the change may have touched
// is asked the room's question once more, and one that fails it is emptied
// at that moment. From then on nothing is relayed to it, and the others
// drop it when they see who is left.
func recheckVoice(touched func(voice.Place) bool) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	for _, seat := range voiceBook.Seats() {
		if !touched(seat) || mayStayInVoice(ctx, seat.ChannelID, seat.UserID) {
			continue
		}
		if g, ok := voiceBook.Remove(seat.ChannelID, seat.UserID); ok {
			pushVoiceLeft(g.UserID, VoiceLeft{ChannelID: g.ChannelID, Peer: g.Peer, Reason: "removed"})
			voiceGone(g)
		}
	}
}

func recheckVoiceUsers(users map[int64]bool) {
	recheckVoice(func(p voice.Place) bool { return users[p.UserID] })
}

func recheckVoiceTopic(topic string) {
	kind, raw, _ := strings.Cut(topic, ":")
	id, err := strconv.ParseInt(raw, 10, 64)
	if err != nil {
		return
	}
	recheckVoice(func(p voice.Place) bool {
		return kind == "channel" && p.ChannelID == id || kind == "workspace" && p.WorkspaceID == id
	})
}

// --- what survives the process -------------------------------------------------

// voiceNotes puts on each message that announces a call what is known of
// the call
func voiceNotes(ctx context.Context, at map[int64]*Message, ids []int64) error {
	rows, err := db.DB.QueryContext(ctx,
		`select message_id, id, started_at, ended_at, peak from voice_sessions where message_id = any($1)`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var mid int64
		var n VoiceNote
		if err := rows.Scan(&mid, &n.SessionID, &n.StartedAt, &n.EndedAt, &n.Peak); err != nil {
			return err
		}
		if n.EndedAt != nil {
			n.Seconds = int(n.EndedAt.Sub(n.StartedAt) / time.Second)
		}
		if m := at[mid]; m != nil {
			m.Voice = &n
		}
	}
	return rows.Err()
}

// StartVoice closes the calls a restart cut off - the process that held
// them is gone, and with it everybody's seat - at the last moment they
// were known to be on, and then keeps the book: lets go of whoever went
// silent, and notes that the calls still on are still on.
func StartVoice() {
	if _, err := db.DB.Exec(`update voice_sessions set ended_at = seen_at where ended_at is null`); err != nil {
		log.Printf("voice: closing what a restart cut off: %v", err)
	}
	go func() {
		for tick := 1; ; tick++ {
			time.Sleep(5 * time.Second)
			for _, g := range voiceBook.Sweep() {
				pushVoiceLeft(g.UserID, VoiceLeft{ChannelID: g.ChannelID, Peer: g.Peer, Reason: "timeout"})
				voiceGone(g)
			}
			if tick%6 != 0 {
				continue
			}
			if live := voiceBook.Live(); len(live) > 0 {
				if _, err := db.DB.Exec(`update voice_sessions set seen_at = now() where id = any($1) and ended_at is null`, live); err != nil {
					log.Printf("voice: seen: %v", err)
				}
			}
		}
	}()
}
