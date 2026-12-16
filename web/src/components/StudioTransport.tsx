import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { t as tr } from "../i18n";
import { clock, position } from "../lib/studioClock";
import { FPS } from "../lib/studioTimecode";
import { Icon, type IconName } from "./Icon";
import { StudioMenu } from "./StudioMenu";

/**
 * The viewer's controls, in order of importance: a large play button between « 5 s back » and « 5 s forward », the time
 * as people read it (« 0:07 / 0:13 », the exact timecode in its tooltip), a thick progress bar that shows the time under
 * the pointer before a click, and full screen. Looping, the safe-area guides and frame-by-frame steps live in the « ⋯ »
 * menu (their keyboard shortcuts keep working). Shown once: the timeline below has no second clock.
 */
export function StudioTransport({ time, total, playing, ready, locked, loop, guides, fullscreen, full, onToggle, onSeek, onLoop, onGuides, onFullscreen, desk = false, cuts = [], extra }: {
  time: number; total: number; playing: boolean; ready: boolean; locked: boolean; desk?: boolean; cuts?: number[]; extra?: ReactNode;
  loop: boolean; guides: boolean; fullscreen: boolean; full: boolean;
  onToggle: () => void; onSeek: (seconds: number) => void; onLoop: () => void; onGuides: () => void; onFullscreen: () => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [scrubbing, setScrubbing] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const at = (clientX: number) => {
    const r = bar.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - r.left) / Math.max(1, r.width))) * total;
  };
  const clamp = (n: number) => Math.max(0, Math.min(total, n));
  const frame = (delta: number) => onSeek(clamp((Math.round(time * FPS) + delta) / FPS));
  // Tenths only for a paused playhead between two seconds (« 0:04.5 »); the hover bubble always has them.
  const shown = position(time, total, !playing && Math.floor(time * 10 + 1e-6) % 10 !== 0);
  const playLabel = tr(playing ? "goal.pause" : "studio.play");
  if (desk) {
    // The maquette's computer transport: the time on the left; previous shot, previous frame, play, next frame, next shot
    // in the middle; loop and full screen on the right. The timeline is the scrub bar.
    const before = [...cuts].reverse().find(c => c < time - 0.05) ?? 0;
    const after = cuts.find(c => c > time + 0.05) ?? total;
    const key = (label: string, icon: IconName, run: () => void, extra = {}) => <button type="button" className="studio-player-key" disabled={locked}
      aria-label={label} title={label} onClick={run} {...extra}><Icon name={icon} size={17} /></button>;
    return <div className="studio-transport is-desk">
      <output className="studio-timecode" title={shown.exact} aria-label={tr("studio.player.at", { time: shown.text, total: shown.total })}>
        <b>{shown.text}</b> <span>/ {shown.total}</span>
      </output>
      <div className="studio-transport-keys">
        {key(tr("studio.player.prevShot"), "skipStart", () => onSeek(before))}
        {key(tr("studio.view.frameBack"), "frameBack", () => frame(-1))}
        <button type="button" className="studio-player-key studio-player-play" aria-label={playLabel} title={playLabel + " (" + tr("studio.key.space") + ")"}
          disabled={!ready || locked} onClick={onToggle}><Icon name={playing ? "pause" : "play"} size={18} /></button>
        {key(tr("studio.view.frameForward"), "frameForward", () => frame(1))}
        {key(tr("studio.player.nextShot"), "skipEnd", () => onSeek(after))}
      </div>
      <div className="studio-transport-end">
        <button type="button" className="studio-player-key" aria-pressed={loop} aria-label={tr("studio.view.loop")} title={tr("studio.view.loop")} onClick={onLoop}><Icon name="loop" size={17} /></button>
        {fullscreen && <button type="button" className="studio-player-key" aria-label={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")}
          title={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")} onClick={onFullscreen}><Icon name={full ? "fullscreenExit" : "fullscreen"} size={17} /></button>}
      </div>
    </div>;
  }
  return <div className="studio-transport">
    <div className={"studio-scrub" + (scrubbing ? " is-scrubbing" : "")} ref={bar}
      onPointerMove={e => { if (e.pointerType !== "touch") setHover(at(e.clientX)); }} onPointerLeave={() => setHover(null)}
      style={{ "--progress": total ? Math.min(1, time / total) : 0 } as CSSProperties}>
      <input type="range" min="0" max={total} step="any" value={Math.min(time, total)} disabled={locked}
        aria-label={tr("studio.playhead")} aria-valuetext={tr("studio.player.at", { time: clock(time), total: shown.total })}
        onPointerDown={() => setScrubbing(true)} onPointerUp={() => setScrubbing(false)} onBlur={() => setScrubbing(false)}
        onChange={e => onSeek(+e.target.value)}
        onKeyDown={e => {
          // Free dragging, but the arrows move by one frame (one second with Shift), like the editor's own keys.
          const d = e.key === "ArrowRight" || e.key === "ArrowUp" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowDown" ? -1 : 0;
          if (!d) return;
          e.preventDefault(); e.stopPropagation();
          frame(d * (e.shiftKey ? FPS : 1));
        }} />
      {hover !== null && <output className="studio-scrub-bubble" aria-hidden="true" style={{ left: (100 * hover / Math.max(total, 1e-6)) + "%" }}>{clock(hover, true)}</output>}
    </div>
    <div className="studio-transport-row">
      <output className="studio-timecode" title={shown.exact} aria-label={tr("studio.player.at", { time: shown.text, total: shown.total })}>
        <b>{shown.text}</b> <span>/ {shown.total}</span>
      </output>
      <div className="studio-transport-keys">
        {extra}
        <button type="button" className="studio-player-key studio-player-play" aria-label={playLabel} title={playLabel + " (" + tr("studio.key.space") + ")"}
          disabled={!ready || locked} onClick={onToggle}><Icon name={playing ? "pause" : "play"} size={20} /></button>
        {fullscreen && <button type="button" className="studio-player-key" aria-label={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")}
          title={tr(full ? "frame.exitFullscreen" : "frame.fullscreen")} onClick={onFullscreen}>
          <Icon name={full ? "fullscreenExit" : "fullscreen"} size={18} />
        </button>}
      </div>
    </div>
  </div>;
}
