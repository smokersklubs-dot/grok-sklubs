import { useEffect, useRef, useState, type CSSProperties } from "react";
import { t as tr } from "../i18n";
import { useStore } from "../store";
import { drawFrame, duration, visualSources, visualTimes, mediaUrl, type Story, type Visual } from "../lib/studioStory";
import { timelineAudio } from "../lib/studioAudio";
import { ErrorNote } from "./ui";
import { Icon } from "./Icon";
import { timelineMarkup, timelineStyle } from "../../../server/src/studiomotion";

import { FPS, timecode } from "../lib/studioTimecode";

/** What the editor's keyboard shortcuts can do with the preview. */
export interface PlayerControl { toggle: () => void; stop: () => void }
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
    const target = visualTimes(story, t);
    for (const [path, el] of assets.current)
      if (el instanceof HTMLVideoElement) {
        const wanted = target.get(path);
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

  if (control) control.current = { toggle: () => (mode ? stop.current() : void start(false)), stop: () => stop.current() };
  const motion = story.motion;
  const showMotion = motion && time >= motion.start && time < motion.end;
  return (
    <div className="studio-player" ref={player}>
      <div className="studio-stage-area">
      <div className="studio-stage" style={{ "--studio-aspect": width / height } as CSSProperties}>
        <canvas ref={canvas} width={width} height={height} aria-label={story.title} />
        {motion && <style>{timelineStyle}</style>}
        {showMotion && <div className="hf-stage hf-seek" aria-hidden="true"
          style={{ "--offset": `${-(time - motion.start)}s` } as CSSProperties}
          dangerouslySetInnerHTML={{ __html: timelineMarkup(motion) }} />}
        {guides && <div className="studio-guides" aria-hidden="true"><i className="is-action" /><i className="is-title" /><i className="is-cross" /></div>}
        {!ready && !error && <div className="studio-stage-wait" role="status">{tr("common.loading")}</div>}
      </div>
      </div>
      <div className="studio-transport">
        <div className="studio-transport-keys">
          <button type="button" className="studio-player-key" aria-label={tr("studio.view.start")} title={tr("studio.view.start") + " (Home)"}
            disabled={mode === "export"} onClick={() => { stop.current(); onTime(0); }}><Icon name="skipStart" size={18} /></button>
          <button type="button" className="studio-player-key" aria-label={tr("studio.view.frameBack")} title={tr("studio.view.frameBack") + " (←)"}
            disabled={mode === "export"} onClick={() => { stop.current(); onTime(Math.max(0, (Math.round(time * FPS) - 1) / FPS)); }}><Icon name="frameBack" size={18} /></button>
          <button
            type="button"
            className="studio-player-key studio-player-play"
            aria-label={mode === "play" ? tr("goal.pause") : tr("studio.play")}
            title={(mode === "play" ? tr("goal.pause") : tr("studio.play")) + " (" + tr("studio.key.space") + ")"}
            disabled={!ready || mode === "export"}
            onClick={() => (mode ? stop.current() : void start(false))}
          >
            <Icon name={mode === "play" ? "pause" : "play"} size={19} />
          </button>
          <button type="button" className="studio-player-key" aria-label={tr("studio.view.frameForward")} title={tr("studio.view.frameForward") + " (→)"}
            disabled={mode === "export"} onClick={() => { stop.current(); onTime(Math.min(total, (Math.round(time * FPS) + 1) / FPS)); }}><Icon name="frameForward" size={18} /></button>
          <button type="button" className="studio-player-key" aria-label={tr("studio.view.end")} title={tr("studio.view.end") + " (End)"}
            disabled={mode === "export"} onClick={() => { stop.current(); onTime(total); }}><Icon name="skipEnd" size={18} /></button>
        </div>
        <output className="studio-timecode" aria-label={tr("studio.playhead")}>
          {timecode(time)} <span>/ {timecode(total)}</span>
        </output>
        <input
          type="range"
          min="0"
          max={total}
          step="any"
          value={Math.min(time, total)}
          aria-label={tr("studio.playhead")}
          aria-valuetext={timecode(time)}
          onChange={(e) => {
            stop.current();
            onTime(+e.target.value);
          }}
          onKeyDown={(e) => {
            // Free dragging, but the arrows move by one frame (one second with Shift), like the editor's own keys.
            const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
            if (!d) return;
            e.preventDefault();
            e.stopPropagation();
            stop.current();
            onTime(Math.max(0, Math.min(total, (Math.round(time * FPS) + d * (e.shiftKey ? FPS : 1)) / FPS)));
          }}
          disabled={mode === "export"}
        />
        <div className="studio-transport-keys">
          <button type="button" className="studio-player-key" aria-pressed={loop} aria-label={tr("studio.view.loop")} title={tr("studio.view.loop")}
            onClick={() => { setLoop(!loop); keep("studio.loop", !loop); }}><Icon name="loop" size={18} /></button>
          <button type="button" className="studio-player-key" aria-pressed={guides} aria-label={tr("studio.view.guides")} title={tr("studio.view.guidesHint")}
            onClick={() => { setGuides(!guides); keep("studio.guides", !guides); }}><Icon name="safeArea" size={18} /></button>
          {document.fullscreenEnabled && <button type="button" className="studio-player-key"
            aria-label={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")}
            title={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")}
            onClick={() => void toggleFullscreen()}>
            <Icon name={full ? "fullscreenExit" : "fullscreen"} size={19} />
          </button>}
        </div>
        {browserExport && !motion && <button
          className="btn btn-primary btn-small"
          disabled={!ready || mode === "play"}
          onClick={() => (mode === "export" ? stop.current() : void start(true))}
        >
          {mode === "export"
            ? tr("studio.cancelExport")
            : tr("studio.exportVideo")}
        </button>}
      </div>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
