import { useSyncExternalStore } from "react";
import { apiFetch, subscribe } from "borgo-framework";
import type { VoiceIceServer, VoicePerson, VoiceRing, VoiceSeat, VoiceSignal, VoiceSignalled, VoiceState } from "@/.borgo/api-types";

// Talking aloud, in the browser. A call is a mesh: this browser holds one
// connection to each other person in it, and what is said and shown goes
// over those, encrypted between the two ends (DTLS-SRTP). The server only
// introduces them - api/voice.go - and never receives a sound or a picture.
//
// One call at a time, held here and not in a component: it goes on while
// its person reads another room, and the frame only shows it.
//
// What is asked of the browser is asked when it is needed and given back
// the moment it is not: the microphone on joining, the camera and the
// screen when their buttons are pressed, and every one of them is stopped
// on leaving, on being put out, and when the tab closes.

// max is how many people a call holds on this instance
export type Where = { slug: string; channelId: number; title: string; kind: string; max: number };

export type PeerView = {
  userId: number;
  // "waiting" until the two browsers have found each other
  conn: "waiting" | "connected" | "reconnecting" | "failed";
  // their voice and their face, and their screen: null until one arrives
  stream: MediaStream | null;
  screen: MediaStream | null;
};

export type Notice = { text: string; vars?: Record<string, string | number> };

export type VoiceView = {
  status: "idle" | "joining" | "on";
  where: Where | null;
  me: number;
  people: VoicePerson[];
  peers: PeerView[];
  startedAt: string;
  max: number;
  relay: boolean;
  // the microphone: "on" when the browser gave one, or why it did not
  mic: "on" | "refused" | "none" | "insecure";
  muted: boolean;
  camera: boolean;
  sharing: boolean;
  // what this person shows, for their own tile
  preview: MediaStream | null;
  screenPreview: MediaStream | null;
  mics: MediaDeviceInfo[];
  cameras: MediaDeviceInfo[];
  micId: string;
  cameraId: string;
  small: boolean;
  // who is speaking now, 0 for nobody
  speaker: number;
  // something that went wrong while the call goes on
  trouble: Notice | null;
  // why the call is over, said once after it ended
  ended: Notice | null;
  // bumped when a stream gained or lost a track: the same object, changed
  tick: number;
};

const IDLE: VoiceView = {
  status: "idle",
  where: null,
  me: 0,
  people: [],
  peers: [],
  startedAt: "",
  max: 0,
  relay: false,
  mic: "on",
  muted: false,
  camera: false,
  sharing: false,
  preview: null,
  screenPreview: null,
  mics: [],
  cameras: [],
  micId: "",
  cameraId: "",
  small: false,
  speaker: 0,
  trouble: null,
  ended: null,
  tick: 0,
};

let view: VoiceView = IDLE;
const watchers = new Set<() => void>();
const set = (patch: Partial<VoiceView>) => {
  view = { ...view, ...patch };
  for (const tell of watchers) tell();
};
const listen = (tell: () => void) => {
  watchers.add(tell);
  return () => watchers.delete(tell);
};
export const useVoice = () => useSyncExternalStore(listen, () => view, () => IDLE);

// --- the call in each room, as whoever reads the room may know it ------------------

let rooms: Record<number, VoiceState> = {};
const roomWatchers = new Set<() => void>();
// from the room's own socket, or from an answer of the api: the later wins
export function noteRoom(state: VoiceState, fresh = false) {
  const known = rooms[state.channelId];
  if (!fresh && known && state.rev <= known.rev) return;
  rooms = { ...rooms, [state.channelId]: state };
  for (const tell of roomWatchers) tell();
}
export async function readRoom(slug: string, channelId: number) {
  const res = await fetch(`/api/w/${slug}/channels/${channelId}/voice`).catch(() => null);
  if (res?.ok) noteRoom((await res.json()) as VoiceState, true);
}
const listenRooms = (tell: () => void) => {
  roomWatchers.add(tell);
  return () => roomWatchers.delete(tell);
};
export const useRoomVoice = (channelId: number): VoiceState | undefined =>
  useSyncExternalStore(listenRooms, () => rooms[channelId], () => undefined);

// --- somebody is calling -----------------------------------------------------------

let ring: VoiceRing | null = null;
let ringTimer: ReturnType<typeof setTimeout> | undefined;
const ringWatchers = new Set<() => void>();
const setRing = (next: VoiceRing | null) => {
  ring = next;
  clearTimeout(ringTimer);
  // a call nobody answers stops ringing by itself; its line stays in the conversation
  if (next) ringTimer = setTimeout(() => setRing(null), 45_000);
  for (const tell of ringWatchers) tell();
};
// the frame hears "voice-ring" on its person's own topic and hands it here
export function heardRing(data: VoiceRing) {
  if (!data.ringing) {
    if (ring?.channelId === data.channelId) setRing(null);
    return;
  }
  // already talking there, or anywhere: a second call does not ring over the first
  if (view.status !== "idle") return;
  setRing(data);
}
export const quietRing = () => setRing(null);
export function declineRing() {
  const was = ring;
  setRing(null);
  if (was) apiFetch(`/api/w/${was.workspace}/channels/${was.channelId}/voice/decline`, { method: "POST" }).catch(() => {});
}
const listenRing = (tell: () => void) => {
  ringWatchers.add(tell);
  return () => ringWatchers.delete(tell);
};
export const useRing = () => useSyncExternalStore(listenRing, () => ring, () => null);

// --- the call ------------------------------------------------------------------------

type Peer = {
  id: number;
  sitting: number;
  pc: RTCPeerConnection;
  // of two who offer at the same instant, the polite one gives way: the
  // one with the higher id
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
  settingAnswer: boolean;
  // this side's tracks are on the connection
  attached: boolean;
  audio: RTCRtpSender | null;
  video: RTCRtpSender | null;
  shown: RTCRtpSender | null;
  // the ids the other side gave its two streams
  mainId: string;
  screenId: string;
  stream: MediaStream | null;
  screen: MediaStream | null;
  work: Promise<void>;
  out: VoiceSignal[];
  sending: boolean;
  tries: number;
  failed: boolean;
  everConnected: boolean;
  timer?: ReturnType<typeof setTimeout>;
  nudge?: ReturnType<typeof setTimeout>;
};

let seat = "";
let base = "";
let ice: RTCIceServer[] = [];
// what the api names is what the browser is told, and nothing else: with
// none named, a connection is made with no server outside the call at all
const iceFrom = (list: VoiceIceServer[] | null): RTCIceServer[] =>
  (list ?? []).filter((s) => (s.urls ?? []).length > 0).map((s) => ({ urls: s.urls ?? [], username: s.username, credential: s.credential }));
let lastRev = 0;
let generation = 0;
const peers = new Map<number, Peer>();
// what goes out carries these two ids for the whole call: the other side
// tells a face from a screen by which of them a track belongs to
let mainOut: MediaStream | null = null;
let screenOut: MediaStream | null = null;
let micTrack: MediaStreamTrack | null = null;
let camTrack: MediaStreamTrack | null = null;
let screenTrack: MediaStreamTrack | null = null;
let beatTimer: ReturnType<typeof setInterval> | undefined;
let levelTimer: ReturnType<typeof setInterval> | undefined;
let sockets: Array<{ close(): void }> = [];
let lastSpoke = 0;

const post = (path: string, body?: unknown, keepalive = false) =>
  apiFetch(`${base}/${path}`, {
    method: "POST",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    keepalive,
  });

const tick = () => set({ tick: view.tick + 1, peers: peerViews() });

function peerViews(): PeerView[] {
  return [...peers.values()].map((p) => ({
    userId: p.id,
    conn: p.failed ? "failed" : p.pc.connectionState === "connected" ? "connected" : p.everConnected ? "reconnecting" : "waiting",
    stream: p.stream,
    screen: p.screen,
  }));
}

function describe(p: Peer): VoiceSignal | null {
  const d = p.pc.localDescription;
  if (!d || (d.type !== "offer" && d.type !== "answer")) return null;
  return { kind: d.type, sdp: d.sdp, main: mainOut?.id ?? "", screen: screenOut?.id ?? "", candidate: null };
}

function send(p: Peer, signal: VoiceSignal | null) {
  if (!signal) return;
  p.out.push(signal);
  pump(p);
}

// one request at a time for each person, so what was said first arrives
// first, and whatever gathered meanwhile goes in the next
async function pump(p: Peer) {
  if (p.sending) return;
  p.sending = true;
  try {
    while (p.out.length > 0 && peers.get(p.id) === p) {
      const batch = p.out.splice(0, 32);
      const res = await post("signal", { peer: seat, to: p.id, signals: batch }).catch(() => null);
      if (peers.get(p.id) !== p) return;
      if (!res || res.status === 429 || res.status >= 500) {
        // not delivered: kept, and tried again in a moment
        p.out.unshift(...batch);
        await new Promise((wait) => setTimeout(wait, 1500));
      } else if (res.status === 410 || res.status === 409) {
        beat();
        return;
      }
      // 404: they left between the two lines. The room's state says so next
    }
  } finally {
    p.sending = false;
  }
}

function attach(p: Peer, offering: boolean) {
  if (p.attached || !mainOut || !screenOut) return;
  p.attached = true;
  if (micTrack) p.audio = p.pc.addTrack(micTrack, mainOut);
  // with no microphone there is still somebody to listen to
  else if (offering) p.pc.addTransceiver("audio", { direction: "recvonly" });
  if (camTrack) p.video = p.pc.addTrack(camTrack, mainOut);
  if (screenTrack) p.shown = p.pc.addTrack(screenTrack, screenOut);
}

async function freshIce(p: Peer) {
  // a relay's credential runs out: a connection that has to be made again
  // asks for one that is good now
  if (!ice.some((s) => s.credential)) return;
  const res = await post("ice", { peer: seat }).catch(() => null);
  if (!res?.ok || peers.get(p.id) !== p) return;
  ice = iceFrom(((await res.json()) as { ice: VoiceIceServer[] | null }).ice);
  try {
    p.pc.setConfiguration({ iceServers: ice });
  } catch {}
}

// A relay's credential lasts an hour (voice.CredentialLife): long enough for
// a call to begin, short enough that one taken from a call is little use as
// a proxy. A call that goes on is given a fresh one before it runs out, and
// a connection that goes through the relay looks for its way again with it,
// so that the relay is never asked to keep a credential that has expired
const RELAY_RENEW_MS = 45 * 60 * 1000;
let renewTimer: ReturnType<typeof setTimeout> | undefined;

function renewRelay() {
  clearTimeout(renewTimer);
  if (!ice.some((s) => s.credential)) return;
  const mine = generation;
  renewTimer = setTimeout(async () => {
    if (mine !== generation || !seat) return;
    const res = await post("ice", { peer: seat }).catch(() => null);
    if (mine !== generation) return;
    if (res?.ok) {
      ice = iceFrom(((await res.json()) as { ice: VoiceIceServer[] | null }).ice);
      for (const p of peers.values()) {
        try {
          p.pc.setConfiguration({ iceServers: ice });
        } catch {}
        if (await relayed(p.pc)) p.pc.restartIce();
      }
    }
    renewRelay();
  }, RELAY_RENEW_MS);
}

// whether the pair of candidates a connection uses goes through a relay
async function relayed(pc: RTCPeerConnection): Promise<boolean> {
  try {
    const stats = await pc.getStats();
    let local = "";
    stats.forEach((s) => {
      if (s.type === "transport" && s.selectedCandidatePairId) {
        const pair = stats.get(s.selectedCandidatePairId);
        if (pair) local = pair.localCandidateId;
      }
    });
    return local !== "" && stats.get(local)?.candidateType === "relay";
  } catch {
    return false;
  }
}

async function reconnect(p: Peer) {
  if (peers.get(p.id) !== p || p.pc.connectionState === "connected") return;
  // three more tries, each with a new search for a way through, and then it is said
  if (p.tries >= 3) {
    p.failed = true;
    tick();
    return;
  }
  p.tries++;
  await freshIce(p);
  if (peers.get(p.id) !== p) return;
  attach(p, true);
  p.pc.restartIce();
  tick();
  // and if that one finds no way either, again, a little later each time
  clearTimeout(p.timer);
  p.timer = setTimeout(() => reconnect(p), 6000 + p.tries * 3000);
}

function makePeer(person: VoicePerson, offering: boolean): Peer {
  const pc = new RTCPeerConnection({ iceServers: ice });
  const p: Peer = {
    id: person.userId,
    sitting: person.sitting,
    pc,
    polite: view.me > person.userId,
    makingOffer: false,
    ignoreOffer: false,
    settingAnswer: false,
    attached: false,
    audio: null,
    video: null,
    shown: null,
    mainId: "",
    screenId: "",
    stream: null,
    screen: null,
    work: Promise.resolve(),
    out: [],
    sending: false,
    tries: 0,
    failed: false,
    everConnected: false,
  };
  peers.set(p.id, p);
  pc.onnegotiationneeded = async () => {
    try {
      p.makingOffer = true;
      await pc.setLocalDescription();
      send(p, describe(p));
    } catch {
      // the connection closed under it, or the other side's offer came first
    } finally {
      p.makingOffer = false;
    }
  };
  pc.onicecandidate = ({ candidate }) => {
    if (!candidate) return;
    send(p, {
      kind: "candidate",
      sdp: "",
      main: "",
      screen: "",
      candidate: { candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? "", sdpMLineIndex: candidate.sdpMLineIndex, usernameFragment: candidate.usernameFragment ?? "" },
    });
  };
  pc.ontrack = ({ track, streams }) => {
    const from = streams[0]?.id ?? "";
    const isScreen = from !== "" && from === p.screenId;
    const into = isScreen ? (p.screen ??= new MediaStream()) : (p.stream ??= new MediaStream());
    for (const old of into.getTracks()) if (old.kind === track.kind && old !== track) into.removeTrack(old);
    if (!into.getTracks().includes(track)) into.addTrack(track);
    track.onunmute = tick;
    track.onmute = tick;
    track.onended = tick;
    tick();
  };
  pc.onconnectionstatechange = () => {
    if (pc.connectionState === "connected") {
      p.everConnected = true;
      p.failed = false;
      p.tries = 0;
      clearTimeout(p.timer);
    }
    if (pc.connectionState === "failed") reconnect(p);
    tick();
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === "failed") reconnect(p);
    else if (pc.iceConnectionState === "disconnected") {
      // a network that hiccups comes back by itself more often than not
      clearTimeout(p.timer);
      p.timer = setTimeout(() => pc.iceConnectionState === "disconnected" && reconnect(p), 4000);
    }
  };
  if (offering) attach(p, true);
  else {
    // whoever came in last offers. If their offer has not arrived in a
    // while - it was lost, or their page counted differently - this side
    // offers, and the two sort it out
    p.nudge = setTimeout(() => {
      if (peers.get(p.id) === p && !p.attached) attach(p, true);
    }, 8000);
  }
  // nobody has waited for half a minute without being told why
  clearTimeout(p.timer);
  p.timer = setTimeout(() => !p.everConnected && reconnect(p), 15_000);
  return p;
}

function dropPeer(id: number) {
  const p = peers.get(id);
  if (!p) return;
  peers.delete(id);
  clearTimeout(p.timer);
  clearTimeout(p.nudge);
  p.pc.onnegotiationneeded = p.pc.onicecandidate = p.pc.ontrack = p.pc.onconnectionstatechange = p.pc.oniceconnectionstatechange = null;
  p.pc.close();
}

async function handle(p: Peer, signal: VoiceSignal) {
  const pc = p.pc;
  if (signal.kind === "candidate") {
    if (!signal.candidate) return;
    try {
      await pc.addIceCandidate({
        candidate: signal.candidate.candidate,
        sdpMid: signal.candidate.sdpMid || undefined,
        sdpMLineIndex: signal.candidate.sdpMLineIndex ?? undefined,
        usernameFragment: signal.candidate.usernameFragment || undefined,
      });
    } catch (error) {
      if (!p.ignoreOffer) console.warn("voice: a candidate did not fit", error);
    }
    return;
  }
  if (signal.kind !== "offer" && signal.kind !== "answer") return;
  // the "perfect negotiation" of the WebRTC specification: both sides may
  // offer whenever they have something to add, and when two offers cross,
  // the polite side takes the other's and makes its own again afterwards
  const ready = !p.makingOffer && (pc.signalingState === "stable" || p.settingAnswer);
  const collision = signal.kind === "offer" && !ready;
  p.ignoreOffer = !p.polite && collision;
  if (p.ignoreOffer) return;
  p.mainId = signal.main;
  p.screenId = signal.screen;
  p.settingAnswer = signal.kind === "answer";
  await pc.setRemoteDescription({ type: signal.kind, sdp: signal.sdp });
  p.settingAnswer = false;
  if (signal.kind === "offer") {
    clearTimeout(p.nudge);
    attach(p, false);
    await pc.setLocalDescription();
    send(p, describe(p));
  }
}

function heardSignal(data: VoiceSignalled) {
  if (view.status !== "on" || data.channelId !== view.where?.channelId) return;
  let p = peers.get(data.from);
  // from a browser of theirs that is not the one this connection was made with
  if (p && data.sitting !== p.sitting) {
    // the last word of the one that left: nothing to follow
    if (data.sitting < p.sitting) return;
    dropPeer(data.from);
    p = undefined;
  }
  if (!p) p = makePeer({ userId: data.from, sitting: data.sitting, muted: false, camera: false, screen: false }, false);
  const peer = p;
  for (const signal of data.signals ?? []) {
    peer.work = peer.work
      .then(() => (peers.get(peer.id) === peer ? handle(peer, signal) : undefined))
      .catch((error) => console.warn("voice: a signal could not be followed", error));
  }
  tick();
}

function applyState(state: VoiceState) {
  noteRoom(state);
  if (view.status !== "on" || state.channelId !== view.where?.channelId || state.rev <= lastRev) return;
  lastRev = state.rev;
  const people = state.people ?? [];
  // a state that does not list this person is not how they learn they are
  // out: the seat's own answer is (beat), or the word sent to it
  if (!people.some((person) => person.userId === view.me)) {
    beat();
    return;
  }
  const there = new Map(people.map((person) => [person.userId, person]));
  for (const p of [...peers.values()]) {
    const person = there.get(p.id);
    if (!person || person.sitting !== p.sitting) dropPeer(p.id);
  }
  for (const person of people) {
    if (person.userId !== view.me && !peers.has(person.userId)) makePeer(person, false);
  }
  set({ people, peers: peerViews(), startedAt: state.startedAt ?? view.startedAt });
}

async function beat() {
  if (view.status !== "on") return;
  const mine = generation;
  const res = await post("beat", { peer: seat }).catch(() => null);
  if (mine !== generation || view.status !== "on" || !res) return;
  if (res.ok) return applyState((await res.json()) as VoiceState);
  // the room is not theirs any more, or the seat is somebody else's tab
  if (res.status === 404) return finish({ text: "You are no longer in this room, so you left its call." });
  if (res.status === 409) return finish({ text: "You joined this call from another tab or device." });
  // the server knows nothing of this call: it ended, or the server restarted
  if (res.status === 410) return finish({ text: "The call was cut off: the server lost it, as happens when it restarts. Start it again." });
}

const stop = (track: MediaStreamTrack | null) => {
  if (!track) return;
  track.onended = null;
  track.stop();
};

// everything given back, whatever the reason: no device stays open after a call
function release() {
  generation++;
  clearTimeout(renewTimer);
  clearInterval(beatTimer);
  clearInterval(levelTimer);
  for (const socket of sockets) socket.close();
  sockets = [];
  for (const id of [...peers.keys()]) dropPeer(id);
  stop(micTrack);
  stop(camTrack);
  stop(screenTrack);
  micTrack = camTrack = screenTrack = null;
  mainOut = screenOut = null;
  seat = "";
  lastRev = 0;
  if (typeof window !== "undefined") {
    window.removeEventListener("pagehide", onPageHide);
    navigator.mediaDevices?.removeEventListener?.("devicechange", listDevices);
  }
}

function finish(ended: Notice | null) {
  if (view.status === "idle") return;
  release();
  set({ ...IDLE, ended });
}

const onPageHide = () => {
  // the tab is closing: the seat is given back in a request that outlives
  // the page, and the devices are stopped with it
  if (seat) post("leave", { peer: seat }, true).catch(() => {});
  release();
};

export function leaveVoice() {
  if (view.status === "idle") return;
  if (seat) post("leave", { peer: seat }, true).catch(() => {});
  finish(null);
}

export const forgetEnded = () => view.ended && set({ ended: null });
export const forgetTrouble = () => view.trouble && set({ trouble: null });
export const setSmall = (small: boolean) => set({ small });

async function listDevices() {
  try {
    const all = await navigator.mediaDevices.enumerateDevices();
    set({ mics: all.filter((d) => d.kind === "audioinput" && d.deviceId), cameras: all.filter((d) => d.kind === "videoinput" && d.deviceId) });
  } catch {}
}

const refusal = (error: unknown): "refused" | "none" => ((error as DOMException)?.name === "NotAllowedError" || (error as DOMException)?.name === "SecurityError" ? "refused" : "none");

async function openMic(deviceId?: string): Promise<VoiceView["mic"]> {
  if (!navigator.mediaDevices?.getUserMedia) return "insecure";
  try {
    const got = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    });
    stop(micTrack);
    micTrack = got.getAudioTracks()[0] ?? null;
    return micTrack ? "on" : "none";
  } catch (error) {
    return refusal(error);
  }
}

const MIC_WORDS: Record<string, string> = {
  refused: "The browser was not allowed to use the microphone. You can listen, and nobody hears you. Allow the microphone for this site in the browser, then press the microphone button.",
  none: "No microphone was found. You can listen, and nobody hears you.",
  insecure: "The microphone and the camera need a secure connection (https), which this page does not have. You can listen, and nobody hears you.",
};

const sayShown = () => {
  if (seat) post("show", { peer: seat, muted: view.muted || !micTrack, camera: view.camera, screen: view.sharing }).catch(() => {});
};

export async function joinVoice(where: Where, me: number) {
  if (view.status !== "idle") {
    if (view.where?.channelId === where.channelId) return set({ small: false });
    return set({ trouble: { text: "You are already in a call. Leave it first." } });
  }
  if (typeof RTCPeerConnection === "undefined") return set({ ended: { text: "This browser cannot make calls." } });
  quietRing();
  const mine = ++generation;
  base = `/api/w/${where.slug}/channels/${where.channelId}/voice`;
  set({ ...IDLE, status: "joining", where, me });
  // the microphone is asked for here, when its person chose to talk, and not before
  const mic = await openMic();
  if (mine !== generation) {
    // left while the browser was still asking: what it then gave is given back
    stop(micTrack);
    micTrack = null;
    return;
  }
  const res = await post("join").catch(() => null);
  if (mine !== generation) return;
  if (!res?.ok) {
    const said = res ? ((await res.json().catch(() => null)) as { error?: string } | null) : null;
    release();
    const full = res?.status === 409;
    return set({
      ...IDLE,
      ended: full
        ? { text: "This call is full: {n} people is the most a call holds here. A larger call needs a media server, which this piazza does not have.", vars: { n: where.max } }
        : { text: said?.error ?? "Could not join the call." },
    });
  }
  const got = (await res.json()) as VoiceSeat;
  seat = got.peer;
  ice = iceFrom(got.ice);
  renewRelay();
  mainOut = new MediaStream();
  screenOut = new MediaStream();
  lastRev = got.state.rev;
  noteRoom(got.state);
  const people = got.state.people ?? [];
  set({
    status: "on",
    people,
    max: got.state.max,
    relay: got.relay,
    startedAt: got.state.startedAt ?? "",
    mic,
    muted: mic !== "on",
    trouble: mic === "on" ? null : { text: MIC_WORDS[mic] },
  });
  // whoever comes in offers to everybody already there
  for (const person of people) if (person.userId !== me) makePeer(person, true);
  set({ peers: peerViews() });
  if (mic !== "on") sayShown();

  sockets = [
    subscribe(
      `user:${me}`,
      (event, data) => {
        if (event === "voice-signal") heardSignal(data);
        else if (event === "voice-left" && data.channelId === where.channelId && data.peer === seat) {
          finish({
            text:
              data.reason === "elsewhere"
                ? "You joined this call from another tab or device."
                : data.reason === "removed"
                  ? "You are no longer in this room, so you left its call."
                  : "The server stopped hearing from this browser, and you left the call.",
          });
        } else if (event === "voice-declined" && data.channelId === where.channelId) {
          set({ trouble: { text: "They cannot talk right now." } });
        }
      },
      { onOpen: ({ reconnected }) => reconnected && beat() },
    ),
    subscribe(
      `channel:${where.channelId}`,
      (event, data) => {
        if (event === "voice") applyState(data);
      },
      { onOpen: ({ reconnected }) => reconnected && beat() },
    ),
  ];
  beatTimer = setInterval(beat, Math.max(5, got.beat) * 1000);
  levelTimer = setInterval(hear, 400);
  window.addEventListener("pagehide", onPageHide);
  navigator.mediaDevices?.addEventListener?.("devicechange", listDevices);
  listDevices();
}

// who is speaking: the loudest voice arriving, held a moment so the picture
// does not jump between two people who answer each other
function hear() {
  let loudest = 0;
  let who = 0;
  for (const p of peers.values()) {
    const receiver = p.pc.getReceivers().find((r) => r.track?.kind === "audio");
    const level = receiver?.getSynchronizationSources?.()[0]?.audioLevel ?? 0;
    if (level > loudest) {
      loudest = level;
      who = p.id;
    }
  }
  const now = Date.now();
  if (loudest > 0.02) {
    lastSpoke = now;
    if (who !== view.speaker) set({ speaker: who });
  } else if (view.speaker && now - lastSpoke > 2000) set({ speaker: 0 });
}

export async function toggleMute() {
  if (view.status !== "on") return;
  if (!micTrack) {
    // refused or missing when the call was joined: asked again, because its person asked
    const mic = await openMic(view.micId || undefined);
    if (view.status !== "on") return stop(micTrack);
    if (mic !== "on" || !micTrack || !mainOut) return set({ mic, trouble: { text: MIC_WORDS[mic] } });
    for (const p of peers.values()) {
      if (!p.attached) continue;
      if (p.audio) await p.audio.replaceTrack(micTrack).catch(() => {});
      else p.audio = p.pc.addTrack(micTrack, mainOut);
    }
    set({ mic: "on", muted: false, trouble: null });
    listDevices();
    return sayShown();
  }
  micTrack.enabled = view.muted;
  set({ muted: !view.muted });
  sayShown();
}

async function sendCamera(track: MediaStreamTrack | null) {
  for (const p of peers.values()) {
    if (!p.attached) continue;
    if (p.video) await p.video.replaceTrack(track).catch(() => {});
    else if (track && mainOut) p.video = p.pc.addTrack(track, mainOut);
  }
}

async function openCamera(deviceId?: string): Promise<boolean> {
  if (!navigator.mediaDevices?.getUserMedia) {
    set({ trouble: { text: MIC_WORDS.insecure } });
    return false;
  }
  try {
    const got = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 }, ...(deviceId ? { deviceId: { exact: deviceId } } : {}) },
    });
    const track = got.getVideoTracks()[0];
    if (!track) throw new DOMException("no camera", "NotFoundError");
    if (view.status !== "on") {
      track.stop();
      return false;
    }
    stop(camTrack);
    camTrack = track;
    // unplugged, or taken back in the browser's own controls
    track.onended = () => camTrack === track && closeCamera();
    return true;
  } catch (error) {
    set({ trouble: { text: refusal(error) === "refused" ? "The browser was not allowed to use the camera. Allow it for this site in the browser, then press the camera button." : "No camera was found." } });
    return false;
  }
}

async function closeCamera() {
  stop(camTrack);
  camTrack = null;
  await sendCamera(null);
  set({ camera: false, preview: null });
  sayShown();
}

export async function toggleCamera() {
  if (view.status !== "on") return;
  if (view.camera) return closeCamera();
  if (!(await openCamera(view.cameraId || undefined)) || !camTrack) return;
  await sendCamera(camTrack);
  set({ camera: true, preview: new MediaStream([camTrack]), trouble: null });
  listDevices();
  sayShown();
}

async function closeScreen() {
  stop(screenTrack);
  screenTrack = null;
  for (const p of peers.values()) if (p.shown) await p.shown.replaceTrack(null).catch(() => {});
  set({ sharing: false, screenPreview: null });
  sayShown();
}

export const canShareScreen = () => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getDisplayMedia === "function";

export async function toggleScreen() {
  if (view.status !== "on") return;
  if (view.sharing) return closeScreen();
  if (view.people.some((person) => person.screen && person.userId !== view.me)) {
    return set({ trouble: { text: "Somebody is already sharing a screen: one at a time." } });
  }
  let track: MediaStreamTrack | undefined;
  try {
    // the browser shows its own chooser: which screen, window or tab is its person's to say
    track = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false })).getVideoTracks()[0];
  } catch {
    return set({ trouble: { text: "The screen was not shared." } });
  }
  if (!track || view.status !== "on" || !screenOut) return stop(track ?? null);
  // the seat says so first: of two who press at once, one is told to wait
  const res = await post("show", { peer: seat, muted: view.muted || !micTrack, camera: view.camera, screen: true }).catch(() => null);
  if (!res?.ok) {
    track.stop();
    return set({ trouble: { text: res?.status === 409 ? "Somebody is already sharing a screen: one at a time." : "The screen was not shared." } });
  }
  screenTrack = track;
  // "stop sharing" pressed in the browser's own bar
  track.onended = () => screenTrack === track && closeScreen();
  for (const p of peers.values()) {
    if (!p.attached) continue;
    if (p.shown) await p.shown.replaceTrack(track).catch(() => {});
    else p.shown = p.pc.addTrack(track, screenOut);
  }
  set({ sharing: true, screenPreview: new MediaStream([track]), trouble: null });
}

export async function chooseMic(deviceId: string) {
  set({ micId: deviceId });
  if (view.status !== "on" || !micTrack) return;
  const was = view.muted;
  if ((await openMic(deviceId)) !== "on" || !micTrack) return set({ trouble: { text: MIC_WORDS.none } });
  micTrack.enabled = !was;
  for (const p of peers.values()) if (p.audio) await p.audio.replaceTrack(micTrack).catch(() => {});
}

export async function chooseCamera(deviceId: string) {
  set({ cameraId: deviceId });
  if (view.status !== "on" || !view.camera) return;
  if (!(await openCamera(deviceId)) || !camTrack) return;
  await sendCamera(camTrack);
  set({ preview: new MediaStream([camTrack]) });
}
