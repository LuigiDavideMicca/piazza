package api

import (
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"

	"github.com/LuigiDavideMicca/borgo"

	"piazza/lang"
)

// A voice message is an attachment a browser recorded: the same upload,
// the same limits, the same check before anybody hears it, and the same
// end when its message goes. What it adds is how long it lasts and its
// shape, which the browser measured as it recorded, and a type the api
// reads from its first bytes: the containers a browser records into, and
// nothing else, are taken as one.
//
// VOICE_MESSAGES=off takes no new recording; the ones already sent stay,
// and play, as any file does.

// the slack a recording is given over VOICE_MESSAGE_SECONDS: the browser
// stops at the limit, and the clock it reads is not the encoder's
const voiceSlackMs = 2000

var waveRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// voiceTyped reads what a recording is from its first bytes: WebM (Chrome,
// Edge, Firefox), Ogg (Firefox), or MP4 (Safari, and every browser on an
// iPhone). The type is the audio one, whatever the container could also
// hold: a page plays it in a player, never as a video.
func voiceTyped(f borgo.File) (string, bool) {
	src, err := f.Open()
	if err != nil {
		return "", false
	}
	defer src.Close()
	head := make([]byte, 12)
	n, err := io.ReadFull(src, head)
	if err != nil && !errors.Is(err, io.ErrUnexpectedEOF) {
		return "", false
	}
	return voiceType(head[:n])
}

func voiceType(head []byte) (string, bool) {
	switch {
	case len(head) >= 4 && head[0] == 0x1a && head[1] == 0x45 && head[2] == 0xdf && head[3] == 0xa3:
		return "audio/webm", true
	case len(head) >= 4 && string(head[:4]) == "OggS":
		return "audio/ogg", true
	case len(head) >= 8 && string(head[4:8]) == "ftyp":
		return "audio/mp4", true
	}
	return "", false
}

// voiceTypes are what a voice message may say it is in an archive brought
// in, with what its bytes may sniff as for each
var voiceTypes = map[string][]string{
	"audio/webm": {"video/webm", "audio/webm"},
	"audio/ogg":  {"application/ogg", "audio/ogg"},
	"audio/mp4":  {"video/mp4", "audio/mp4", "application/octet-stream"},
}

// checkVoice says whether an upload that says it is a voice message may be
// one, and what it is: its type and its shape. A shape that is not one is
// dropped: it is drawn, never heard. False having answered
func checkVoice(w http.ResponseWriter, f borgo.File, ms int, wave string) (kind string, shape any, ok bool) {
	if !instance.voiceMessages {
		failField(w, http.StatusForbidden, "voiceMs", "this server takes no voice messages: its operator turned them off")
		return "", nil, false
	}
	if ms <= 0 {
		failField(w, http.StatusBadRequest, "voiceMs", "a voice message says how long it lasts")
		return "", nil, false
	}
	if ms > instance.voiceMessageSeconds*1000+voiceSlackMs {
		failField(w, http.StatusBadRequest, "voiceMs", voiceTooLongWords())
		return "", nil, false
	}
	kind, typed := voiceTyped(f)
	if !typed {
		failField(w, http.StatusUnsupportedMediaType, "file", "a voice message is a recording: webm, ogg or mp4 audio")
		return "", nil, false
	}
	if wave = strings.TrimSpace(wave); waveRe.MatchString(wave) {
		return kind, wave, true
	}
	return kind, nil, true
}

func voiceTooLongWords() string {
	return lang.Say("a voice message lasts {n} seconds at most", "n", instance.voiceMessageSeconds)
}

// importedVoice is what a file of an archive keeps of being a voice
// message: its type and length when what it says agrees with its bytes,
// nothing otherwise - it is then the file it is
func importedVoice(said string, sniffed string, ms int, wave string) (kind string, length any, shape any) {
	media, _, _ := strings.Cut(sniffed, ";")
	allowed, known := voiceTypes[said]
	if !known || ms <= 0 || ms > 1800*1000+voiceSlackMs {
		return "", nil, nil
	}
	for _, a := range allowed {
		if a == strings.TrimSpace(media) {
			if waveRe.MatchString(wave) {
				return said, ms, wave
			}
			return said, ms, nil
		}
	}
	return "", nil, nil
}
