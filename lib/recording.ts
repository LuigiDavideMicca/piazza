// What a voice message is made of before it is sent and when it is played:
// the container a browser records into, its shape as a few letters, and its
// length as a clock reads it. Nothing here touches a microphone: the
// component that does is components/VoiceMessage.tsx.

// the containers asked for, in order. Chrome, Edge and Firefox record Opus
// in WebM; Safari, and every browser on an iPhone, records AAC in MP4; a
// Firefox that will not do WebM does Ogg. The api takes these three and
// nothing else (api/voicemessages.go)
const WANTED = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus", "audio/ogg"];

export function recordingType(supported: (type: string) => boolean): string {
  for (const type of WANTED) {
    try {
      if (supported(type)) return type;
    } catch {}
  }
  // the browser's own choice, which may still be one of the three
  return "";
}

// the name a recording is sent under: its container's own ending
export function recordingName(type: string, at = new Date()): string {
  const ending = type.startsWith("audio/mp4") ? "m4a" : type.startsWith("audio/ogg") ? "ogg" : "webm";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `voice-${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.${ending}`;
}

// a loudness from 0 to 63 is one letter of base64url, as the api keeps it
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
export const BARS = 48;

// shape draws the loudness heard while recording - one reading every tenth of
// a second or so - as at most BARS bars: each the loudest reading of its
// stretch, scaled so the loudest of all fills the height. Silence is the
// lowest bar, never none, so a quiet recording still shows its length
export function shape(levels: number[], bars = BARS): string {
  const clean = levels.map((l) => (Number.isFinite(l) && l > 0 ? l : 0));
  if (clean.length === 0) return "";
  const n = Math.min(bars, clean.length);
  const peaks: number[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * clean.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * clean.length) / n));
    peaks.push(Math.max(...clean.slice(from, to)));
  }
  const top = Math.max(...peaks);
  return peaks.map((p) => LETTERS[top > 0 ? Math.max(1, Math.round((p / top) * 63)) : 1]).join("");
}

// heights reads a shape back as heights from 0 to 1. A file sent with none,
// or with a shape that is not one, is drawn as a row of even bars
export function heights(wave: string, bars = BARS): number[] {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(wave)) return Array.from({ length: bars }, () => 0.35);
  return [...wave].map((letter) => Math.max(0.12, LETTERS.indexOf(letter) / 63));
}

// the loudness of a stretch of samples, from -1 to 1: its root mean square
export function loudness(samples: ArrayLike<number>): number {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  return samples.length ? Math.sqrt(sum / samples.length) : 0;
}

// clock writes a length as a player does: 0:07, 1:42, 12:05
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
