import { useEffect, useRef, useState } from "react";
import { t as tr } from "../i18n";
import { api, errText } from "../api";
import { mediaUrl, type Scene, type Story } from "../lib/studioStory";
import { trackAt } from "../lib/studioPresets";
import { platformSpecs } from "../../../server/src/studioplatforms";
import { studioTrackModes, trackPath, type StudioTrack, type StudioTrackManual, type StudioTrackMode } from "../../../server/src/studioreframe";
import "./StudioFollow.css";

const modeKey = { auto: "studio.follow.mode.auto", glide: "studio.follow.mode.glide", cut: "studio.follow.mode.cut" } as const;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clampTo = (n: number, half: number) => half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, n));

/** Width / height of the film (its platform preset, or its format), as the server's filmRatio. */
function ratioOf(story: Story) {
  const spec = story.platform ? platformSpecs[story.platform] : undefined;
  return spec ? spec.width / spec.height : story.aspect === "vertical" ? 9 / 16 : story.aspect === "square" ? 1 : 16 / 9;
}

/**
 * « Suivre le visage » (F4) on a video shot: the rush is analysed on the bot's computer, then the frame follows the
 * subject. The whole rush is shown with the frame over it at the playhead: drag it (or use the arrow keys) to place
 * a frame by hand; the smoothing goes through the user's frames. Every change is an ordinary, undoable change.
 */
export function StudioFollow({ bot, story, scene, local, onPatch }: {
  bot: string; story: Story; scene: Scene; local: number; onPatch: (patch: Partial<Scene>) => void;
}) {
  const track = scene.track?.of === scene.media ? scene.track : undefined;
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const video = useRef<HTMLVideoElement>(null), view = useRef<HTMLDivElement>(null);
  const at = r3((scene.mediaIn ?? 0) + Math.min(Math.max(0, local), scene.seconds));
  useEffect(() => { const v = video.current; if (v && Math.abs(v.currentTime - at) > 0.04) v.currentTime = at; }, [at, track]);

  const analyse = async (mode: StudioTrackMode) => {
    setBusy(true); setError("");
    try {
      const r = await api<{ track: StudioTrack }>("POST", `/bots/${bot}/video-studio/reframe`,
        { media: scene.media, start: scene.mediaIn ?? 0, length: scene.seconds, ratio: ratioOf(story), mode, ...(scene.focus ? { focus: scene.focus } : {}) });
      onPatch({ track: r.track });
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  const rebuild = (t: StudioTrack, manual: StudioTrackManual[] | undefined, mode = t.mode): StudioTrack => {
    const { manual: _old, ...rest } = t;
    return { ...rest, mode, ...(manual?.length ? { manual } : {}), path: trackPath(t.seen, manual, mode, t.crop, scene.focus) };
  };
  if (!track) return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <p className="studio-picker-hint">{tr("studio.follow.hint")}</p>
    <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse("auto")}>{tr(busy ? "studio.follow.busy" : "studio.follow.start")}</button>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
  </div>;

  const [cw, ch] = track.crop;
  const place = (x: number, y: number) => ({ x: r3(clampTo(x, cw / 2)), y: r3(clampTo(y, ch / 2)) });
  const shown = drag ?? trackAt(track.path, at);
  const commit = (p: { x: number; y: number }) => {
    const manual = [...(track.manual ?? []).filter(m => Math.abs(m.t - at) > 0.25), { t: at, ...place(p.x, p.y) }].sort((a, b) => a.t - b.t).slice(-60);
    onPatch({ track: rebuild(track, manual) });
  };
  const fromPointer = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return place((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const found = track.seen.length ? Math.round(100 * track.seen.filter(s => s[1] >= 0).length / track.seen.length) : 0;
  const aspect = track.crop[1] >= 1 ? ratioOf(story) / track.crop[0] : ratioOf(story) * track.crop[1];
  return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <div ref={view} className="studio-follow-view" style={{ aspectRatio: String(aspect) }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(fromPointer(e)); }}
      onPointerMove={e => { if (drag) setDrag(fromPointer(e)); }}
      onPointerUp={e => { if (drag) { commit(fromPointer(e)); setDrag(null); } }}
      onPointerCancel={() => setDrag(null)}>
      <video ref={video} src={mediaUrl(bot, scene.media)} muted playsInline preload="auto" aria-hidden="true" />
      <div className="studio-follow-box" role="slider" tabIndex={0} aria-label={tr("studio.follow.box")}
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown.x * 100)}
        style={{ left: `${(shown.x - cw / 2) * 100}%`, width: `${cw * 100}%`, top: `${(shown.y - ch / 2) * 100}%`, height: `${ch * 100}%` }}
        onKeyDown={e => {
          const step = e.shiftKey ? 0.1 : 0.02, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
          if (!d) return;
          e.preventDefault();
          commit({ x: shown.x + d[0], y: shown.y + d[1] });
        }} />
      {track.manual?.filter(m => Math.abs(m.t - at) <= 0.25).map(m => <i key={m.t} className="studio-follow-mark" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }} />)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.dragHint")}</p>
    <div className="studio-follow-modes" role="radiogroup" aria-label={tr("studio.follow.modes")}>
      {studioTrackModes.map(m => <button key={m} type="button" role="radio" className="studio-gfx-cat" aria-checked={track.mode === m}
        onClick={() => onPatch({ track: rebuild(track, track.manual, m) })}>{tr(modeKey[m])}</button>)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.stats", { found, moves: Math.max(0, track.path.length - 1), marks: track.manual?.length ?? 0 })}</p>
    {found < 20 && <p className="studio-picker-hint">{tr("studio.follow.fewFound")}</p>}
    <div className="studio-actions">
      {track.manual?.length ? <button type="button" className="btn btn-small" onClick={() => onPatch({ track: rebuild(track, undefined) })}>{tr("studio.follow.clearMarks")}</button> : null}
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse(track.mode)}>{tr(busy ? "studio.follow.busy" : "studio.follow.again")}</button>
      <button type="button" className="btn btn-small" onClick={() => onPatch({ track: undefined })}>{tr("studio.follow.stop")}</button>
    </div>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
  </div>;
}
