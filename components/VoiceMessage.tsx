import { useEffect, useMemo, useRef, useState } from "react";
import type { Attachment } from "@/.borgo/api-types";
import { Icon } from "@/components/bits";
import { useT } from "@/lib/i18n";
import { clock, heights, loudness, recordingName, recordingType, shape } from "@/lib/recording";

// A voice message, said and heard. The microphone is asked for when the
// button is pressed and not before, and let go the moment the recording
// stops or is thrown away: no track stays open behind a page.

// a recording done: the file to send, how long it lasts and its shape
export type Recorded = { file: File; ms: number; wave: string };

type Running = {
  stream: MediaStream;
  recorder: MediaRecorder;
  chunks: Blob[];
  levels: number[];
  began: number;
  audio?: AudioContext;
  tick: ReturnType<typeof setInterval>;
};

// Recorder is the composer's row while a message is being said: a red dot,
// the time it has lasted out of the time it may, how loud it is now, and
// the two ways out - throw it away, or stop it and send it. At its limit
// it stops by itself and waits in the composer to be sent.
export function Recorder({
  maxSeconds,
  onDone,
  onCancel,
  onError,
}: {
  maxSeconds: number;
  // sendNow: stopped by its button, to be sent at once; false when the
  // limit stopped it, to be sent as the person decides
  onDone: (recorded: Recorded, sendNow: boolean) => void;
  onCancel: () => void;
  onError: (words: string) => void;
}) {
  const t = useT();
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [ready, setReady] = useState(false);
  const running = useRef<Running | null>(null);
  const done = useRef(onDone);
  done.current = onDone;

  const letGo = (r: Running) => {
    clearInterval(r.tick);
    for (const track of r.stream.getTracks()) track.stop();
    r.audio?.close().catch(() => {});
  };

  const finish = (sendNow: boolean) => {
    const r = running.current;
    if (!r) return;
    running.current = null;
    const ms = Math.round(performance.now() - r.began);
    r.recorder.onstop = () => {
      letGo(r);
      const type = r.recorder.mimeType || r.chunks[0]?.type || "audio/webm";
      const blob = new Blob(r.chunks, { type });
      if (blob.size === 0) {
        onError(t("nothing was recorded: try again"));
        return;
      }
      done.current({ file: new File([blob], recordingName(type), { type }), ms: Math.max(1, Math.min(ms, maxSeconds * 1000)), wave: shape(r.levels) }, sendNow);
    };
    if (r.recorder.state !== "inactive") r.recorder.stop();
    else r.recorder.onstop?.(new Event("stop"));
  };

  useEffect(() => {
    let gone = false;
    (async () => {
      if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
        onError(t("this browser cannot record sound"));
        return;
      }
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (error) {
        const name = (error as DOMException)?.name;
        onError(
          name === "NotAllowedError" || name === "SecurityError"
            ? t("piazza may not use your microphone: allow it for this site in the browser's settings, then try again")
            : name === "NotFoundError"
              ? t("no microphone was found")
              : t("the microphone could not be opened"),
        );
        return;
      }
      if (gone) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      const type = recordingType((candidate) => MediaRecorder.isTypeSupported(candidate));
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48_000 } : { audioBitsPerSecond: 48_000 });
      } catch {
        for (const track of stream.getTracks()) track.stop();
        onError(t("this browser cannot record sound"));
        return;
      }
      const r: Running = { stream, recorder, chunks: [], levels: [], began: performance.now(), tick: 0 as unknown as ReturnType<typeof setInterval> };
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) r.chunks.push(e.data);
      };
      // how loud it is, read from the same stream: the bars of its shape. A
      // browser that gives no audio graph still records, with even bars
      let analyser: AnalyserNode | null = null;
      let samples: Float32Array<ArrayBuffer> | null = null;
      try {
        r.audio = new AudioContext();
        await r.audio.resume().catch(() => {});
        analyser = r.audio.createAnalyser();
        analyser.fftSize = 1024;
        r.audio.createMediaStreamSource(stream).connect(analyser);
        samples = new Float32Array(analyser.fftSize);
      } catch {
        analyser = null;
      }
      recorder.start(1000);
      r.began = performance.now();
      r.tick = setInterval(() => {
        const now = performance.now() - r.began;
        if (analyser && samples) {
          analyser.getFloatTimeDomainData(samples);
          const l = loudness(samples);
          r.levels.push(l);
          setLevel(Math.min(1, l * 4));
        }
        setElapsed(now);
        if (now >= maxSeconds * 1000) finish(false);
      }, 100);
      running.current = r;
      setReady(true);
    })();
    return () => {
      gone = true;
      const r = running.current;
      running.current = null;
      if (r) {
        r.recorder.onstop = null;
        if (r.recorder.state !== "inactive") r.recorder.stop();
        letGo(r);
      }
    };
  }, []);

  const cancel = () => {
    const r = running.current;
    running.current = null;
    if (r) {
      r.recorder.onstop = null;
      if (r.recorder.state !== "inactive") r.recorder.stop();
      letGo(r);
    }
    onCancel();
  };

  return (
    <div className="recorder" role="group" aria-label={t("Recording a voice message")}>
      <button type="button" className="ghost" onClick={cancel} aria-label={t("Throw the recording away")} title={t("Throw the recording away")}>
        <Icon name="trash" />
      </button>
      <span className={ready ? "recording-dot live" : "recording-dot"} aria-hidden="true" />
      <span className="recording-time" role="timer" aria-live="off">
        {clock(elapsed)} <span className="quiet">/ {clock(maxSeconds * 1000)}</span>
      </span>
      <span className="recording-level" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.max(0.04, level)})` }} />
      </span>
      <span className="sr-only" aria-live="polite">
        {ready ? t("Recording. Press send to stop and send it.") : t("Opening the microphone…")}
      </span>
      <button type="button" className="button send" onClick={() => finish(true)} disabled={!ready} aria-label={t("Stop and send the voice message")} title={t("Stop and send the voice message")}>
        <Icon name="send" />
      </button>
    </div>
  );
}

// VoicePlayer plays a voice message where it was said: a button, its shape
// filling as it is heard, and how long it lasts. Its length is the one
// recorded with it, since a recording a browser made often does not say
// it itself. A browser that cannot play the container is offered the file.
export function VoicePlayer({ file, compact = false }: { file: Attachment; compact?: boolean }) {
  const t = useT();
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [at, setAt] = useState(0);
  const [broken, setBroken] = useState(false);
  const bars = useMemo(() => heights(file.wave), [file.wave]);
  const total = file.voiceMs;
  const share = total > 0 ? Math.min(1, at / total) : 0;

  // one voice at a time on a page: another that starts stops this one
  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const others = (e: Event) => {
      if (e.target !== el && e.target instanceof HTMLAudioElement && !el.paused) el.pause();
    };
    document.addEventListener("play", others, true);
    return () => document.removeEventListener("play", others, true);
  }, []);

  const toggle = async () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) {
      try {
        await el.play();
      } catch {
        setBroken(true);
      }
    } else el.pause();
  };
  const seek = (ms: number) => {
    const el = audio.current;
    if (!el || total <= 0) return;
    const to = Math.max(0, Math.min(total, ms));
    try {
      el.currentTime = to / 1000;
      setAt(to);
    } catch {}
  };

  return (
    <div className={compact ? "voice-player compact" : "voice-player"}>
      <button type="button" className="voice-play" onClick={toggle} aria-label={playing ? t("Pause the voice message") : t("Play the voice message")} disabled={broken}>
        <Icon name={playing ? "pause" : "play"} size={16} />
      </button>
      <span
        className="voice-wave"
        role="slider"
        tabIndex={0}
        aria-label={t("Where in the voice message")}
        aria-valuemin={0}
        aria-valuemax={Math.round(total / 1000)}
        aria-valuenow={Math.round(at / 1000)}
        aria-valuetext={`${clock(at)} / ${clock(total)}`}
        onClick={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          seek(((e.clientX - box.left) / Math.max(1, box.width)) * total);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowRight") (e.preventDefault(), seek(at + 5000));
          if (e.key === "ArrowLeft") (e.preventDefault(), seek(at - 5000));
          if (e.key === " " || e.key === "Enter") (e.preventDefault(), toggle());
        }}
      >
        {bars.map((h, i) => (
          <span key={i} className={(i + 0.5) / bars.length <= share ? "heard" : undefined} style={{ height: `${Math.round(h * 100)}%` }} />
        ))}
      </span>
      <span className="voice-time">{clock(playing || at > 0 ? at : total)}</span>
      <audio
        ref={audio}
        src={file.url}
        preload="none"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setAt(0);
        }}
        onTimeUpdate={(e) => setAt(Math.min(total, e.currentTarget.currentTime * 1000))}
        onError={() => {
          setPlaying(false);
          setBroken(true);
        }}
      />
      {broken && (
        <a href={file.url} download={file.filename} className="voice-fallback">
          {t("this browser cannot play it: download it")}
        </a>
      )}
    </div>
  );
}
