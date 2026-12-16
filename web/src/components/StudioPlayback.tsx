import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { useStore } from "../store";
import { drawFrame, duration, visualRates, visualSources, visualTimes, mediaUrl, type Story, type Visual } from "../lib/studioStory";
import { timelineAudio } from "../lib/studioAudio";
import { ErrorNote } from "./ui";
import { timelineMarkup, timelineStyle } from "../../../server/src/studiomotion";

import { StudioTransport } from "./StudioTransport";
import { StudioSafeGuides } from "./StudioSafeGuides";
import type { FrameSample } from "../lib/studioQuality";

/** What the editor can do with the preview: play and stop (keyboard), a cover picture, frames for the quality check. */
export interface PlayerControl {
  source?: (clipId: string) => Visual | undefined;
  toggle: () => void;
  stop: () => void;
  /** The frame at `time` as a JPEG of `width` × `height` (the export size). */
  cover?: (time: number, width: number, height: number) => Promise<Blob | null>;
  /** Brightness and change of the frames at these times (drawn small, videos seeked like the export does). */
  probe?: (times: number[], progress: (done: number) => void, signal: AbortSignal) => Promise<FrameSample[]>;
}
const stored = (key: string) => { try { return localStorage.getItem(key) === "1"; } catch { return false; } };
const keep = (key: string, on: boolean) => { try { localStorage.setItem(key, on ? "1" : "0"); } catch { /* private mode */ } };

export function StudioPlayback({
  story,
  bot,
  time,
  onTime,
  seekRevision,
  browserExport,
  solo = "",
  control,
  onPlaying,
  desk = false,
  cuts,
  extra,
}: {
  story: Story;
  bot: string;
  time: number;
  onTime: (n: number) => void;
  seekRevision: number;
  browserExport: boolean;
  solo?: string;
  /** Lets the editor's keyboard shortcuts play, pause and stop the preview. */
  control?: { current: PlayerControl | null };
  /** Told when the preview starts or stops playing (the timeline then follows the playhead). */
  onPlaying?: (playing: boolean) => void;
  /** The computer layout of the maquette: a « Lecteur » bar above, the three-part transport below. */
  desk?: boolean;
  /** Where the shots start, for « plan précédent / suivant ». */
  cuts?: number[];
  /** A control placed before « play » on a phone (undo, as in the maquette). */
  extra?: ReactNode;
}) {
  const locale = useStore(s => s.locale);
  const player = useRef<HTMLDivElement>(null);
  const [full, setFull] = useState(false);
  const [loop, setLoop] = useState(() => stored("studio.loop"));
  const [guides, setGuides] = useState(() => stored("studio.guides"));
  const loopRef = useRef(loop);
  loopRef.current = loop;
  const startRef = useRef<(exporting: boolean, from?: number) => Promise<void>>(async () => {});
  const canvas = useRef<HTMLCanvasElement>(null),
    assets = useRef(new Map<string, Visual>()),
    audio = useRef<HTMLAudioElement | null>(null);
  const stop = useRef<() => void>(() => {}),
    playing = useRef(false),
    refreshed = useRef(() => {}),
    frame = useRef(0);
  const [ready, setReady] = useState(false),
    [mode, setMode] = useState(""),
    [error, setError] = useState("");
  const sources = JSON.stringify(visualSources(story));
  const total = duration(story),
    width = story.aspect === "vertical" ? 720 : 1280,
    height = story.aspect === "wide" ? 720 : story.aspect === "square" ? 1280 : 1280;
  useEffect(() => {
    let active = true;
    setReady(false);
    setError("");
    const all = new Map<string, Visual>();
    assets.current = all;
    function load(el: HTMLImageElement | HTMLMediaElement, path: string) {
      return new Promise<void>((resolve, reject) => {
        const done = () => resolve();
        el.addEventListener(el instanceof HTMLImageElement ? "load" : "loadeddata", done, { once: true });
        el.addEventListener(
          "error",
          () => reject(new Error(tr("studio.cannotReadMediaName", { name: path.split("/").pop() ?? "" }))),
          { once: true },
        );
        if (el instanceof HTMLMediaElement) el.preload = "auto";
        el.src = mediaUrl(bot, path);
      });
    }
    const jobs = (JSON.parse(sources) as [string,string][]).map(([key,path]) => {
      const el = /\.(mp4|webm|mov)$/i.test(path) ? document.createElement("video") : new Image();
      if (el instanceof HTMLVideoElement) {
        el.muted = true;
        el.playsInline = true;
        el.addEventListener("seeked", () => {
          if (active) refreshed.current();
        });
      }
      all.set(key, el);
      return load(el, path);
    });
    const song = story.audio ? new Audio() : null;
    audio.current = song;
    if (song) jobs.push(load(song, story.audio));
    Promise.all(jobs)
      .then(() => {
        if (active) setReady(true);
      })
      .catch((e) => {
        if (active) setError(String(e.message));
      });
    return () => {
      active = false;
      stop.current();
      for (const el of [...all.values(), song])
        if (el instanceof HTMLMediaElement) {
          el.pause();
          el.removeAttribute("src");
          el.load();
        }
      audio.current = null;
    };
  }, [sources, story.audio, bot, locale]);
  function paint(t: number, running: boolean) {
    if (!canvas.current) return;
    const target = visualTimes(story, t), rates = visualRates(story);
    for (const [path, el] of assets.current)
      if (el instanceof HTMLVideoElement) {
        const wanted = target.get(path), rate = rates.get(path) ?? 1;
        if (el.playbackRate !== rate) el.playbackRate = rate;
        if (wanted === undefined) {
          if (!el.paused) el.pause();
          continue;
        }
        const point = Math.min(wanted, Math.max(0, (el.duration || 0) - 0.04));
        if (Math.abs(point - el.currentTime) > (running ? 0.22 : 0.035)) el.currentTime = point;
        if (running && el.paused && wanted < el.duration) void el.play().catch(() => {});
        else if (!running) el.pause();
      }
    drawFrame(canvas.current, story, assets.current, t);
  }
  refreshed.current = () => {
    if (!playing.current && canvas.current) drawFrame(canvas.current, story, assets.current, time);
  };
  useEffect(() => () => stop.current(), []);
  useEffect(() => { stop.current(); }, [seekRevision]);
  useEffect(() => {
    if (ready && !playing.current) paint(time, false);
  }, [time, story, ready, seekRevision]);
  useEffect(() => {
    stop.current();
  }, [story, solo]);
  useEffect(() => { onPlaying?.(mode === "play"); }, [mode]);
  startRef.current = start;
  async function start(exporting: boolean, from?: number) {
    if (!ready || !canvas.current || playing.current) return;
    setError("");
    playing.current = true;
    setMode(exporting ? "export" : "play");
    let recorder: MediaRecorder | undefined,
      stream: MediaStream | undefined,
      mixer: Awaited<ReturnType<typeof timelineAudio>> | undefined;
    const controller = new AbortController();
    let finished = false,
      keep = false,
      current = from ?? (exporting || time >= total - 0.05 ? 0 : time);
    const reset = () => {
      finished = true;
      controller.abort();
      playing.current = false;
      cancelAnimationFrame(frame.current);
      mixer?.close();
      for (const e of assets.current.values()) if (e instanceof HTMLVideoElement) e.pause();
      if (recorder && recorder.state !== "inactive") recorder.stop();
      stream?.getTracks().forEach((t) => t.stop());

      setMode("");
      stop.current = () => {};
    };
    stop.current = reset;
    try {
      let mime = "";
      if (exporting) {
        if (typeof MediaRecorder === "undefined" || !canvas.current.captureStream)
          throw Error(tr("studio.browserCannotExportVideo"));
        mime =
          ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/mp4", "video/webm"].find((s) =>
            MediaRecorder.isTypeSupported(s),
          ) ?? "";
        stream = canvas.current.captureStream(25);
      }
      mixer = await timelineAudio(
        bot,
        story,
        stream,
        exporting ? "" : solo,
        () => {
          if (!finished) {
            setError(tr("studio.cannotPlayAudio"));
            reset();
          }
        },
        controller.signal,
      );
      if (finished) {
        mixer.close();
        return;
      }
      if (exporting && stream) {
        recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : {});
        const chunks: BlobPart[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data.size) chunks.push(e.data);
        };
        recorder.onstop = () => {
          if (!keep || !chunks.length) return;
          const kind = recorder!.mimeType,
            url = URL.createObjectURL(new Blob(chunks, { type: kind }));
          const a = document.createElement("a");
          a.href = url;
          a.download =
            (story.title.replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 72) || "montage") +
            (kind.includes("mp4") ? ".mp4" : ".webm");
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 60000);
        };
        recorder.onerror = () => {
          setError(tr("studio.exportInterrupted"));
          reset();
        };
      }
      paint(current, true);
      onTime(current);
      recorder?.start(250);
      const startAt = performance.now() - current * 1000;
      let lastUi = -1;
      const tick = (now: number) => {
        if (finished) return;
        current = Math.min(total, (now - startAt) / 1000);
        mixer?.tick(current);
        paint(current, true);
        if (current - lastUi >= 0.08 || current >= total) {
          onTime(current);
          lastUi = current;
        }
        if (current >= total) {
          keep = true;
          reset();
          // Loop: start again from the beginning (never while exporting).
          if (!exporting && loopRef.current) setTimeout(() => void startRef.current(false, 0), 0);
        } else frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    } catch (e) {
      if (!finished) {
        setError((e as Error).message);
        reset();
      }
    }
  }
  useEffect(() => {
    const changed = () => setFull(document.fullscreenElement === player.current);
    document.addEventListener("fullscreenchange", changed);
    return () => document.removeEventListener("fullscreenchange", changed);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === player.current) await document.exitFullscreen();
      else await player.current?.requestFullscreen();
    } catch {
      setError(tr("studio.fullscreenUnavailable"));
    }
  }

  /** Seek every video to the export's time for `t` (waiting for the decoded frame), then draw on `target`. */
  async function drawAt(target: HTMLCanvasElement, t: number) {
    await Promise.all([...visualTimes(story, t)].map(async ([key, local]) => {
      const el = assets.current.get(key);
      if (!(el instanceof HTMLVideoElement)) return;
      el.pause();
      const point = Math.min(local, Math.max(0, (el.duration || 0) - 0.04));
      if (Math.abs(point - el.currentTime) <= 0.005) return;
      const done = new Promise(resolve => el.addEventListener("seeked", resolve, { once: true }));
      el.currentTime = point;
      await Promise.race([done, new Promise(resolve => setTimeout(resolve, 3000))]);
    }));
    drawFrame(target, story, assets.current, t);
  }
  if (control) control.current = {
    source: id => ready ? assets.current.get("clip:" + id) : undefined,
    toggle: () => (mode ? stop.current() : void start(false)), stop: () => stop.current(),
    cover: async (t, w, h) => {
      if (!ready) return null;
      stop.current();
      const target = Object.assign(document.createElement("canvas"), { width: w, height: h });
      await drawAt(target, t);
      return new Promise(resolve => target.toBlob(resolve, "image/jpeg", 0.92));
    },
    probe: async (times, progress, signal) => {
      if (!ready) return [];
      stop.current();
      const target = Object.assign(document.createElement("canvas"), { width: 64, height: Math.max(36, Math.round(64 * height / width)) });
      const ctx = target.getContext("2d", { willReadFrequently: true })!;
      const out: FrameSample[] = [];
      let before: Uint8ClampedArray | null = null;
      for (const [i, t] of times.entries()) {
        if (signal.aborted) break;
        await drawAt(target, t);
        const data = ctx.getImageData(0, 0, target.width, target.height).data;
        let luma = 0, change = 0;
        for (let p = 0; p < data.length; p += 4) {
          luma += 0.2126 * data[p] + 0.7152 * data[p + 1] + 0.0722 * data[p + 2];
          if (before) change += Math.abs(data[p] - before[p]) + Math.abs(data[p + 1] - before[p + 1]) + Math.abs(data[p + 2] - before[p + 2]);
        }
        const pixels = data.length / 4;
        const video = [...visualTimes(story, t).keys()].some(key => assets.current.get(key) instanceof HTMLVideoElement);
        out.push({ t, luma: luma / pixels, change: before ? change / pixels / 3 : 255, video });
        before = data;
        progress(i + 1);
      }
      paint(time, false);
      return out;
    },
  };
  const motion = story.motion;
  const showMotion = motion && time >= motion.start && time < motion.end;
  return (
    <div className={"studio-player" + (desk ? " is-desk" : "")} ref={player}>
      {desk && <div className="studio-player-bar">
        <span className="studio-player-bar-title">{tr("studio.player.title")}</span>
        <span className="studio-player-bar-gap" />
        <span className="studio-player-chip">{story.aspect === "wide" ? "16:9" : story.aspect === "square" ? "1:1" : "9:16"}</span>
        <button type="button" className="studio-player-chip" aria-pressed={guides} onClick={() => { setGuides(!guides); keep("studio.guides", !guides); }}>{tr("studio.view.guides")}</button>
      </div>}
      <div className="studio-stage-area">
      <div className="studio-stage" style={{ "--studio-aspect": width / height } as CSSProperties}>
        <canvas ref={canvas} width={width} height={height} aria-label={story.title} />
        {motion && <style>{timelineStyle}</style>}
        {showMotion && <div className="hf-stage hf-seek" aria-hidden="true"
          style={{ "--offset": `${-(time - motion.start)}s` } as CSSProperties}
          dangerouslySetInnerHTML={{ __html: timelineMarkup(motion) }} />}
        {guides && (story.platform ? <StudioSafeGuides platform={story.platform} />
          : <div className="studio-guides" aria-hidden="true"><i className="is-action" /><i className="is-title" /><i className="is-cross" /></div>)}
        {!ready && !error && <div className="studio-stage-wait" role="status">{tr("common.loading")}</div>}
      </div>
      </div>
      <StudioTransport time={time} total={total} playing={mode === "play"} ready={ready} locked={mode === "export"}
        loop={loop} guides={guides} fullscreen={document.fullscreenEnabled} full={full} desk={desk} cuts={cuts} extra={extra}
        onToggle={() => (mode ? stop.current() : void start(false))}
        onSeek={(seconds) => { stop.current(); onTime(seconds); }}
        onLoop={() => { setLoop(!loop); keep("studio.loop", !loop); }}
        onGuides={() => { setGuides(!guides); keep("studio.guides", !guides); }}
        onFullscreen={() => void toggleFullscreen()} />
      {browserExport && !motion && <div className="studio-browser-export">
        <button
          className="btn btn-primary btn-small"
          disabled={!ready || mode === "play"}
          title={tr("studio.exportVideoHint")}
          onClick={() => (mode === "export" ? stop.current() : void start(true))}
        >
          {mode === "export"
            ? tr("studio.cancelExport")
            : tr("studio.exportVideo")}
        </button>
        <small className="studio-browser-export-hint">{tr("studio.exportVideoHint")}</small></div>}
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
