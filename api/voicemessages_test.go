package api

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/LuigiDavideMicca/borgo"
)

// What a recording is, read from its first bytes, and what an archive may
// say a voice message is: no database, no request.

func TestVoiceTypeIsReadFromTheBytes(t *testing.T) {
	for _, c := range []struct {
		head []byte
		kind string
		ok   bool
	}{
		{[]byte{0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81}, "audio/webm", true},
		{[]byte("OggS\x00\x02\x00\x00"), "audio/ogg", true},
		{[]byte("\x00\x00\x00\x1cftypM4A \x00\x00"), "audio/mp4", true},
		{[]byte("\x00\x00\x00\x18ftypiso5"), "audio/mp4", true},
		{[]byte("ID3\x04\x00\x00\x00\x00"), "", false},
		{[]byte("<script>"), "", false},
		{[]byte("RIFF\x24\x00\x00\x00WAVE"), "", false},
		{[]byte{0x1a, 0x45}, "", false},
		{nil, "", false},
	} {
		kind, ok := voiceType(c.head)
		if kind != c.kind || ok != c.ok {
			t.Errorf("%q: %q %v, want %q %v", c.head, kind, ok, c.kind, c.ok)
		}
	}
}

func TestAnImportedVoiceMessageIsOneOnlyWhenItsBytesAgree(t *testing.T) {
	kind, ms, wave := importedVoice("audio/webm", "video/webm", 4200, "ABC_-z")
	if kind != "audio/webm" || ms != 4200 || wave != "ABC_-z" {
		t.Errorf("a webm recording: %q %v %v", kind, ms, wave)
	}
	// Safari's mp4 sniffs as nothing in particular
	if kind, _, _ := importedVoice("audio/mp4", "application/octet-stream", 900, ""); kind != "audio/mp4" {
		t.Errorf("an mp4 recording: %q", kind)
	}
	// a shape that is not one is dropped, the recording kept
	if kind, ms, wave := importedVoice("audio/ogg", "application/ogg", 900, "<b>"); kind != "audio/ogg" || ms != 900 || wave != nil {
		t.Errorf("a bad shape: %q %v %v", kind, ms, wave)
	}
	for _, c := range []struct{ said, sniffed string }{
		{"audio/webm", "text/html; charset=utf-8"},
		{"text/html", "text/html; charset=utf-8"},
		{"audio/webm", "image/png"},
		{"video/webm", "video/webm"},
	} {
		if kind, ms, wave := importedVoice(c.said, c.sniffed, 1000, "AB"); kind != "" || ms != nil || wave != nil {
			t.Errorf("%s sniffed as %s became a voice message", c.said, c.sniffed)
		}
	}
	if kind, _, _ := importedVoice("audio/webm", "video/webm", 0, ""); kind != "" {
		t.Error("a voice message of no length")
	}
	if kind, _, _ := importedVoice("audio/webm", "video/webm", 3_600_000, ""); kind != "" {
		t.Error("a voice message of an hour")
	}
}

func TestAServerWithVoiceMessagesOffTakesNone(t *testing.T) {
	was := instance.voiceMessages
	instance.voiceMessages = false
	defer func() { instance.voiceMessages = was }()
	w := httptest.NewRecorder()
	if _, _, ok := checkVoice(w, borgo.File{}, 1000, ""); ok || w.Code != http.StatusForbidden || !strings.Contains(w.Body.String(), "turned them off") {
		t.Errorf("with VOICE_MESSAGES=off a recording was taken: %v %d %s", ok, w.Code, w.Body.String())
	}
	instance.voiceMessages = true
	w = httptest.NewRecorder()
	if _, _, ok := checkVoice(w, borgo.File{}, instance.voiceMessageSeconds*1000+voiceSlackMs+1, ""); ok || w.Code != http.StatusBadRequest {
		t.Errorf("a recording longer than the limit was taken: %d", w.Code)
	}
}
