// A sound when a message rings: off until its person turns it on, on this
// device only. Two short notes made here, in the browser - no file is
// fetched, and nothing plays that the page did not already ring for.

const SOUND = "piazza-sound";

export const wantsSound = () => {
  try {
    return localStorage.getItem(SOUND) === "on";
  } catch {
    return false;
  }
};
export const setSound = (on: boolean) => {
  try {
    localStorage.setItem(SOUND, on ? "on" : "off");
  } catch {}
};

type AudioWindow = Window & { webkitAudioContext?: typeof AudioContext };
let context: AudioContext | null = null;
let last = 0;

// said: whether it is asked for by the setting itself, to be heard once
export function chime(asked = false) {
  if (typeof window === "undefined" || (!asked && !wantsSound())) return;
  // a burst of messages is one sound
  const now = Date.now();
  if (!asked && now - last < 1500) return;
  last = now;
  try {
    const Maker = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
    if (!Maker) return;
    context ??= new Maker();
    // a browser holds the sound until its person has touched the page
    if (context.state === "suspended") context.resume().catch(() => {});
    const at = context.currentTime;
    [
      [660, 0],
      [880, 0.12],
    ].forEach(([pitch, after]) => {
      const tone = context!.createOscillator();
      const loud = context!.createGain();
      tone.type = "sine";
      tone.frequency.value = pitch;
      loud.gain.setValueAtTime(0.0001, at + after);
      loud.gain.exponentialRampToValueAtTime(0.12, at + after + 0.02);
      loud.gain.exponentialRampToValueAtTime(0.0001, at + after + 0.28);
      tone.connect(loud).connect(context!.destination);
      tone.start(at + after);
      tone.stop(at + after + 0.3);
    });
  } catch {
    // no sound is not an error
  }
}
