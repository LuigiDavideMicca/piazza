import { useEffect, useMemo, useRef, useState } from "react";
import type { Person, VoiceNote } from "@/.borgo/api-types";
import { Icon, Tile } from "@/components/bits";
import { refused, useT } from "@/lib/i18n";
import {
  canShareScreen,
  chooseCamera,
  chooseMic,
  declineRing,
  forgetEnded,
  forgetTrouble,
  joinVoice,
  leaveVoice,
  readRoom,
  setSmall,
  toggleCamera,
  toggleMute,
  toggleScreen,
  useRing,
  useRoomVoice,
  useVoice,
  type VoiceView,
} from "@/lib/voice";
import { Sheet } from "./Sheet";

// What a call looks like. lib/voice.ts holds the call; everything here
// only shows it: the button in a room's head, the line that says a call is
// on, the stage with everybody's faces, and the bar the stage becomes while
// its person reads something else.

const clock = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  const pad = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${Math.floor(s / 60)}:${pad(s % 60)}`;
};

type Room = { slug: string; channelId: number; title: string; kind: string; max: number };

// in a room's head: starts a call, or joins the one that is on
export function VoiceButton({ room, meId, archived }: { room: Room; meId: number; archived: boolean }) {
  const t = useT();
  const voice = useVoice();
  const state = useRoomVoice(room.channelId);
  useEffect(() => {
    readRoom(room.slug, room.channelId);
  }, [room.slug, room.channelId]);
  const here = voice.status !== "idle" && voice.where?.channelId === room.channelId;
  const on = Boolean(state?.on);
  if (archived) return null;
  const label = here ? t("Show the call") : on ? t("Join the call") : t("Start a call");
  const hint = here || on ? label : room.kind === "dm" ? t("Talk aloud: call {name}", { name: room.title }) : t("Talk aloud: start a call in this room");
  return (
    <button
      type="button"
      className={`ghost voice-button${on ? " live" : ""}`}
      aria-label={label}
      title={hint}
      disabled={voice.status === "joining"}
      onClick={() => joinVoice(room, meId)}
    >
      <Icon name="phone" />
    </button>
  );
}

// under a room's head while a call is on in it: who is in, and the way in
export function VoiceBanner({ room, meId, names }: { room: Room; meId: number; names: Map<number, string> }) {
  const t = useT();
  const voice = useVoice();
  const state = useRoomVoice(room.channelId);
  const people = state?.people ?? [];
  if (!state?.on || people.length === 0) return null;
  const here = voice.status !== "idle" && voice.where?.channelId === room.channelId;
  const who = people.map((p) => (p.userId === meId ? t("You") : (names.get(p.userId) ?? "…"))).join(", ");
  const full = !here && people.length >= state.max;
  return (
    <p className="voice-banner" role="status">
      <span className="lamp lit" />
      <span className="voice-banner-words">
        <strong>{t("A call is on here")}</strong> · {people.length === 1 ? t("1 in the call") : t("{n} in the call", { n: people.length })}
        <span className="quiet"> · {who}</span>
      </span>
      {here ? (
        voice.small && (
          <button type="button" className="button small quiet-button" onClick={() => setSmall(false)}>
            {t("Show the call")}
          </button>
        )
      ) : full ? (
        <span className="quiet">{t("It is full: {n} people at most.", { n: state.max })}</span>
      ) : (
        <button type="button" className="button small" disabled={voice.status === "joining"} onClick={() => joinVoice(room, meId)}>
          <Icon name="phone" size={15} /> {t("Join")}
        </button>
      )}
    </p>
  );
}

// the line a call leaves among the messages of its room
export function VoiceLine({ note }: { note: VoiceNote }) {
  const t = useT();
  return (
    <p className="voice-line">
      <Icon name="phone" size={15} />{" "}
      {!note.endedAt
        ? t("Started a call. It is on now.")
        : note.peak < 2
          ? t("Started a call that nobody joined.")
          : t("Started a call. It lasted {time}, with up to {n} people.", { time: clock(note.seconds), n: note.peak })}
    </p>
  );
}

// a picture that plays what a stream carries. Always silent: voices are
// played by the audio elements of the dock, once each, whatever is shown
function Picture({ stream, mirrored, label }: { stream: MediaStream; mirrored?: boolean; label: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.play().catch(() => {});
  }, [stream]);
  return <video ref={ref} className={mirrored ? "mirrored" : undefined} autoPlay playsInline muted aria-label={label} />;
}

function Voice({ stream, userId }: { stream: MediaStream; userId: number }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream;
    el.play().catch(() => {});
  });
  return <audio ref={ref} autoPlay data-voice-user={userId} />;
}

const hasPicture = (stream: MediaStream | null) => Boolean(stream?.getVideoTracks().some((track) => track.readyState === "live"));

type Seat = {
  key: string;
  userId: number;
  name: string;
  avatar?: string;
  screen: boolean;
  self: boolean;
  stream: MediaStream | null;
  muted: boolean;
  conn: string;
  speaking: boolean;
};

function seatsOf(voice: VoiceView, members: Map<number, Person>, youName: string): Seat[] {
  const out: Seat[] = [];
  const peers = new Map(voice.peers.map((p) => [p.userId, p]));
  for (const person of voice.people) {
    const self = person.userId === voice.me;
    const peer = peers.get(person.userId);
    const member = members.get(person.userId);
    const name = self ? youName : (member?.displayName ?? "…");
    const face = self ? (voice.camera ? voice.preview : null) : person.camera && hasPicture(peer?.stream ?? null) ? peer!.stream : null;
    out.push({
      key: `face-${person.userId}`,
      userId: person.userId,
      name,
      avatar: member?.avatar,
      screen: false,
      self,
      stream: face,
      muted: self ? voice.muted : person.muted,
      conn: self ? "connected" : (peer?.conn ?? "waiting"),
      speaking: !self && voice.speaker === person.userId,
    });
    const shown = self ? (voice.sharing ? voice.screenPreview : null) : person.screen && hasPicture(peer?.screen ?? null) ? peer!.screen : null;
    if (shown) {
      out.push({ key: `screen-${person.userId}`, userId: person.userId, name, screen: true, self, stream: shown, muted: false, conn: "connected", speaking: false });
    }
  }
  return out;
}

function SeatTile({ seat, large, onPick }: { seat: Seat; large?: boolean; onPick?: () => void }) {
  const t = useT();
  const label = seat.screen ? t("{name}'s screen", { name: seat.name }) : seat.name;
  return (
    <li
      className={`voice-tile${large ? " large" : ""}${seat.screen ? " screen" : ""}${seat.speaking ? " speaking" : ""}${seat.self ? " self" : ""}`}
      data-voice-tile={seat.screen ? `screen-${seat.userId}` : seat.userId}
      data-conn={seat.conn}
      onClick={onPick}
    >
      {seat.stream ? (
        <Picture stream={seat.stream} mirrored={seat.self && !seat.screen} label={label} />
      ) : (
        <span className="voice-face">
          <Tile id={seat.userId} name={seat.name} src={seat.avatar} size="xl" />
        </span>
      )}
      <span className="voice-name">
        {seat.screen && <Icon name="screen" size={14} />}
        {!seat.screen && seat.muted && (
          <span className="voice-muted" title={t("muted")}>
            <Icon name="micoff" size={14} />
            <span className="sr-only">{t("muted")}</span>
          </span>
        )}
        <span>{label}</span>
        {seat.conn === "waiting" && <em>{t("connecting…")}</em>}
        {seat.conn === "reconnecting" && <em>{t("reconnecting…")}</em>}
        {seat.conn === "failed" && <em className="bad">{t("could not connect")}</em>}
      </span>
    </li>
  );
}

// what is open on this person's side, said in words and not only by a
// colour: the microphone, the camera, the screen
function Live({ voice }: { voice: VoiceView }) {
  const t = useT();
  const micOn = voice.mic === "on" && !voice.muted;
  return (
    <ul className="voice-live" aria-label={t("What you are sending")}>
      <li className={micOn ? "lit" : ""}>
        <Icon name={micOn ? "mic" : "micoff"} size={14} /> <span>{micOn ? t("Your microphone is on") : t("You are muted")}</span>
      </li>
      {voice.camera && (
        <li className="lit">
          <Icon name="video" size={14} /> <span>{t("Your camera is on")}</span>
        </li>
      )}
      {voice.sharing && (
        <li className="lit">
          <Icon name="screen" size={14} /> <span>{t("You are sharing your screen")}</span>
        </li>
      )}
    </ul>
  );
}

function Devices({ voice }: { voice: VoiceView }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <span className="voice-devices">
      <button type="button" className="voice-control" aria-expanded={open} aria-label={t("Microphone and camera")} title={t("Microphone and camera")} onClick={() => setOpen(!open)}>
        <Icon name="gear" />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
        <div className="popover voice-devices-panel" role="dialog" aria-label={t("Microphone and camera")}>
          <label className="field">
            <span>{t("Microphone")}</span>
            <select value={voice.micId} onChange={(e) => chooseMic(e.target.value)} disabled={voice.mics.length === 0}>
              <option value="">{t("the browser's choice")}</option>
              {voice.mics.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${t("Microphone")} ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>{t("Camera")}</span>
            <select value={voice.cameraId} onChange={(e) => chooseCamera(e.target.value)} disabled={voice.cameras.length === 0}>
              <option value="">{t("the browser's choice")}</option>
              {voice.cameras.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `${t("Camera")} ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
          <p className="quiet">{t("Sound and picture go from browser to browser, encrypted between them. The server does not receive them, and nothing is recorded.")}</p>
          <p className="quiet">{t("A call holds up to {n} people: every browser sends to every other. A larger call needs a media server, which this piazza does not have.", { n: voice.max })}</p>
          <button type="button" className="ghost" onClick={() => setOpen(false)}>
            <Icon name="close" size={16} /> {t("close")}
          </button>
        </div>
        </Sheet>
      )}
    </span>
  );
}

function Controls({ voice, compact }: { voice: VoiceView; compact?: boolean }) {
  const t = useT();
  const micOn = voice.mic === "on" && !voice.muted;
  // each button says what pressing it does now ("Mute your microphone"),
  // and is not also a toggle: "Unmute, pressed" says the same thing twice
  // and contradicts itself
  return (
    <>
      <button
        type="button"
        className={`voice-control${micOn ? " on" : " off"}`}
        aria-label={micOn ? t("Mute your microphone") : t("Unmute your microphone")}
        title={micOn ? t("Mute your microphone") : t("Unmute your microphone")}
        onClick={() => toggleMute()}
      >
        <Icon name={micOn ? "mic" : "micoff"} />
      </button>
      {!compact && (
        <>
          <button
            type="button"
            className={`voice-control${voice.camera ? " on" : ""}`}
            aria-label={voice.camera ? t("Turn your camera off") : t("Turn your camera on")}
            title={voice.camera ? t("Turn your camera off") : t("Turn your camera on")}
            onClick={() => toggleCamera()}
          >
            <Icon name={voice.camera ? "video" : "videooff"} />
          </button>
          {canShareScreen() && (
            <button
              type="button"
              className={`voice-control${voice.sharing ? " on" : ""}`}
              aria-label={voice.sharing ? t("Stop sharing your screen") : t("Share your screen")}
              title={voice.sharing ? t("Stop sharing your screen") : t("Share your screen")}
              onClick={() => toggleScreen()}
            >
              <Icon name="screen" />
            </button>
          )}
          <Devices voice={voice} />
        </>
      )}
      <button type="button" className="voice-control leave" aria-label={t("Leave the call")} title={t("Leave the call")} onClick={() => leaveVoice()}>
        <Icon name="hangup" />
      </button>
    </>
  );
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const started = since ? new Date(since).getTime() : now;
  return <time className="voice-clock">{clock((now - started) / 1000)}</time>;
}

function Stage({ voice, members }: { voice: VoiceView; members: Map<number, Person> }) {
  const t = useT();
  const [pinned, setPinned] = useState("");
  const seats = seatsOf(voice, members, t("You"));
  const faces = seats.filter((s) => !s.screen);
  // the shared screen is what everybody came to see; with many faces and
  // no screen, whoever speaks; with a few, nobody is larger than the rest
  const chosen =
    seats.find((s) => s.key === pinned) ??
    seats.find((s) => s.screen) ??
    (faces.length > 4 ? (faces.find((s) => s.speaking) ?? faces.find((s) => !s.self)) : undefined);
  const rest = chosen ? seats.filter((s) => s !== chosen) : seats;
  const pick = (seat: Seat) => () => setPinned(pinned === seat.key ? "" : seat.key);
  const alone = voice.status === "on" && voice.people.length < 2;
  const title = voice.where?.title ?? "";
  return (
    <section className="voice-stage" role="dialog" aria-label={t("Talking aloud")}>
      <header className="voice-head">
        <span className="voice-title">
          <span className="lamp lit" />
          <strong>{voice.where?.kind === "dm" ? title : `#${title}`}</strong>
          <span className="quiet">
            {voice.people.length === 1 ? t("1 in the call") : t("{n} in the call", { n: voice.people.length })}
            {voice.status === "on" && (
              <>
                {" · "}
                <Elapsed since={voice.startedAt} />
              </>
            )}
          </span>
        </span>
        <button type="button" className="voice-control plain" aria-label={t("Make the call small")} title={t("Make the call small")} onClick={() => setSmall(true)}>
          <Icon name="down" />
        </button>
      </header>
      {voice.trouble && (
        <p className="voice-trouble" role="alert">
          <Icon name="warn" size={16} /> <span>{t(voice.trouble.text, voice.trouble.vars)}</span>
          <button type="button" className="ghost" aria-label={t("close")} onClick={() => forgetTrouble()}>
            <Icon name="close" size={15} />
          </button>
        </p>
      )}
      {voice.status === "joining" ? (
        <p className="voice-waiting">{t("Joining the call…")}</p>
      ) : (
        <div className={chosen ? "voice-floor focus" : `voice-floor grid n${Math.min(seats.length, 6)}`}>
          {chosen && (
            <ul className="voice-main">
              <SeatTile seat={chosen} large onPick={pick(chosen)} />
            </ul>
          )}
          <ul className={chosen ? "voice-strip" : "voice-grid"}>
            {rest.map((seat) => (
              <SeatTile key={seat.key} seat={seat} onPick={pick(seat)} />
            ))}
          </ul>
        </div>
      )}
      {alone && (
        <p className="voice-waiting small">
          {voice.where?.kind === "dm" ? t("Waiting for an answer…") : t("Nobody else is here yet. Whoever reads the room can join.")}
        </p>
      )}
      {voice.peers.some((p) => p.conn === "failed") && (
        <p className="voice-trouble" role="alert">
          <Icon name="warn" size={16} />{" "}
          <span>
            {t("Your browser and theirs could not reach each other. A call goes from browser to browser, and some networks do not let that through.")}{" "}
            {!voice.relay && t("This server has no relay for such networks.")}
          </span>
        </p>
      )}
      <footer className="voice-foot">
        <Live voice={voice} />
        <div className="voice-controls">
          <Controls voice={voice} />
        </div>
      </footer>
    </section>
  );
}

// a soft double note, made here: there is no file to fetch, and a browser
// that will not play it without a touch simply stays silent
function useChime(on: boolean) {
  useEffect(() => {
    if (!on) return;
    let ctx: AudioContext | undefined;
    const strike = () => {
      try {
        ctx ??= new AudioContext();
        const at = ctx.currentTime;
        for (const [i, pitch] of [660, 880].entries()) {
          const tone = ctx.createOscillator();
          const loud = ctx.createGain();
          tone.frequency.value = pitch;
          loud.gain.setValueAtTime(0.0001, at + i * 0.28);
          loud.gain.exponentialRampToValueAtTime(0.12, at + i * 0.28 + 0.03);
          loud.gain.exponentialRampToValueAtTime(0.0001, at + i * 0.28 + 0.6);
          tone.connect(loud).connect(ctx.destination);
          tone.start(at + i * 0.28);
          tone.stop(at + i * 0.28 + 0.65);
        }
      } catch {}
    };
    strike();
    const timer = setInterval(strike, 3200);
    return () => {
      clearInterval(timer);
      ctx?.close().catch(() => {});
    };
  }, [on]);
}

// The call folded away: who is in, what this person is sending, and the
// two things done without opening it - mute and leave. It stands at the
// top of the page, in its flow, so it covers nothing of the room.
export function VoiceBar({ members, meId }: { members: Person[]; meId: number }) {
  const t = useT();
  const voice = useVoice();
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  if (voice.status === "idle" || !voice.small) return null;
  const title = voice.where ? (voice.where.kind === "dm" ? voice.where.title : `#${voice.where.title}`) : "";
  return (
    <>
      <div className="voice-bar" role="region" aria-label={t("Talking aloud")}>
        <button type="button" className="voice-bar-open" onClick={() => setSmall(false)} title={t("Open the call")}>
          <span className="lamp lit" />
          <strong>{title}</strong>
          <span className="quiet">
            {voice.people.length === 1 ? t("1 in the call") : t("{n} in the call", { n: voice.people.length })}
            <span className="voice-bar-who"> · {voice.people.map((p) => (p.userId === meId ? t("You") : (byId.get(p.userId)?.displayName ?? "…"))).join(", ")}</span>
          </span>
        </button>
        <Live voice={voice} />
        <Controls voice={voice} compact />
        <button type="button" className="voice-control plain" aria-label={t("Open the call")} title={t("Open the call")} onClick={() => setSmall(false)}>
          <Icon name="up" />
        </button>
      </div>
      {voice.trouble && (
        <p className="voice-trouble in-bar" role="alert">
          <Icon name="warn" size={16} /> <span>{t(voice.trouble.text, voice.trouble.vars)}</span>
          <button type="button" className="ghost" aria-label={t("close")} onClick={() => forgetTrouble()}>
            <Icon name="close" size={15} />
          </button>
        </p>
      )}
    </>
  );
}

// The call, wherever its person is in the workspace. Mounted once by the
// frame, which does not unmount between pages; leaving the workspace
// leaves the call.
export function VoiceDock({ members, meId, max }: { members: Person[]; meId: number; max: number }) {
  const t = useT();
  const voice = useVoice();
  const ring = useRing();
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members]);
  useChime(Boolean(ring));
  useEffect(() => () => leaveVoice(), []);
  // a notice that the call is over is read and goes
  useEffect(() => {
    if (!voice.ended) return;
    const timer = setTimeout(forgetEnded, 12_000);
    return () => clearTimeout(timer);
  }, [voice.ended]);
  const caller = ring ? byId.get(ring.from) : undefined;
  return (
    <>
      {/* each voice once, whether the stage is open or folded away */}
      <div className="voice-voices" hidden>
        {voice.peers.map((p) => (p.stream ? <Voice key={p.userId} stream={p.stream} userId={p.userId} /> : null))}
      </div>
      {voice.status !== "idle" && !voice.small && <Stage voice={voice} members={byId} />}
      {voice.status === "idle" && voice.ended && (
        <p className="voice-ended" role="status">
          <Icon name="phone" size={16} /> <span>{voice.ended.vars ? t(voice.ended.text, voice.ended.vars) : refused(t, voice.ended.text)}</span>
          <button type="button" className="ghost" aria-label={t("close")} onClick={() => forgetEnded()}>
            <Icon name="close" size={15} />
          </button>
        </p>
      )}
      {ring && (
        <div className="voice-ring" role="alertdialog" aria-label={t("{name} is calling you", { name: ring.fromName })}>
          <Tile id={ring.from} name={ring.fromName} src={caller?.avatar} size="lg" />
          <p>
            <strong>{t("{name} is calling you", { name: ring.fromName })}</strong>
            <span className="quiet">{t("face to face")}</span>
          </p>
          <div className="voice-ring-answers">
            <button
              type="button"
              className="button small"
              autoFocus
              onClick={() => joinVoice({ slug: ring.workspace, channelId: ring.channelId, title: ring.fromName, kind: "dm", max }, meId)}
            >
              <Icon name="phone" size={15} /> {t("Take the call")}
            </button>
            <button type="button" className="button small quiet-button" onClick={() => declineRing()}>
              {t("Not now")}
            </button>
          </div>
        </div>
      )}
    </>
  );
}
