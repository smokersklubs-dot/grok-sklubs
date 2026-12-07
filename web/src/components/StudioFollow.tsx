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
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [drag, setDrag] = useState<{ x: number; y: number; second: boolean } | null>(null);
  const video = useRef<HTMLVideoElement>(null), view = useRef<HTMLDivElement>(null);
  const at = r3((scene.mediaIn ?? 0) + Math.min(Math.max(0, local), scene.seconds));
  useEffect(() => { const v = video.current; if (v && Math.abs(v.currentTime - at) > 0.04) v.currentTime = at; }, [at, track]);

  const analyse = async (mode: StudioTrackMode, split = !!track?.split) => {
    setBusy(true); setError("");
    try {
      const r = await api<{ track: StudioTrack }>("POST", `/bots/${bot}/video-studio/reframe`,
        { media: scene.media, start: scene.mediaIn ?? 0, length: scene.seconds, ratio: ratioOf(story), mode, ...(scene.focus ? { focus: scene.focus } : {}), ...(split ? { split } : {}) });
      onPatch({ track: r.track });
    } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  /** The track with new frames placed by hand (`second`: those of the bottom person in the split view) or a new mode. */
  const rebuild = (t: StudioTrack, manual: StudioTrackManual[] | undefined, mode = t.mode, second?: StudioTrackManual[]): StudioTrack => {
    const { manual: _old, split, ...rest } = t;
    const bottom = split && (second ?? split.manual);
    return { ...rest, mode, ...(manual?.length ? { manual } : {}), path: trackPath(t.seen, manual, mode, t.crop, scene.focus),
      ...(split ? { split: { seen: split.seen, ...(bottom?.length ? { manual: bottom } : {}), path: trackPath(split.seen, bottom, mode, t.crop, scene.focus) } } : {}) };
  };
  if (!track) return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <p className="studio-picker-hint">{tr("studio.follow.hint")}</p>
    <div className="studio-actions">
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse("auto", false)}>{tr(busy ? "studio.follow.busy" : "studio.follow.start")}</button>
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse("auto", true)}>{tr("studio.follow.splitStart")}</button>
    </div>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
  </div>;

  const [cw, ch] = track.crop;
  const place = (x: number, y: number) => ({ x: r3(clampTo(x, cw / 2)), y: r3(clampTo(y, ch / 2)) });
  const commit = (p: { x: number; y: number }, second = false) => {
    const own = second ? track.split?.manual : track.manual;
    const marks = [...(own ?? []).filter(m => Math.abs(m.t - at) > 0.25), { t: at, ...place(p.x, p.y) }].sort((a, b) => a.t - b.t).slice(-60);
    onPatch({ track: second ? rebuild(track, track.manual, track.mode, marks) : rebuild(track, marks) });
  };
  const fromPointer = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return place((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  // The box nearest to where the pointer goes down is the one dragged (in the split view, one box per person).
  const nearest = (p: { x: number; y: number }) => !!track.split &&
    Math.hypot(p.x - trackAt(track.split.path, at).x, p.y - trackAt(track.split.path, at).y) < Math.hypot(p.x - trackAt(track.path, at).x, p.y - trackAt(track.path, at).y);
  const box = (second: boolean) => {
    const shown = drag && drag.second === second ? drag : trackAt(second ? track.split!.path : track.path, at);
    return <div key={second ? "b" : "a"} className={"studio-follow-box" + (second ? " is-second" : "")} role="slider" tabIndex={0}
      aria-label={tr(second ? "studio.follow.box2" : "studio.follow.box")}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(shown.x * 100)}
      style={{ left: `${(shown.x - cw / 2) * 100}%`, width: `${cw * 100}%`, top: `${(shown.y - ch / 2) * 100}%`, height: `${ch * 100}%` }}
      onKeyDown={e => {
        const step = e.shiftKey ? 0.1 : 0.02, d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        commit({ x: shown.x + d[0], y: shown.y + d[1] }, second);
      }} />;
  };
  const found = track.seen.length ? Math.round(100 * track.seen.filter(s => s[1] >= 0).length / track.seen.length) : 0;
  const frame = ratioOf(story) * (track.split ? 2 : 1);
  const aspect = track.crop[1] >= 1 ? frame / track.crop[0] : frame * track.crop[1];
  return <div className="studio-picker studio-follow">
    <span className="studio-picker-label">{tr("studio.follow.title")}</span>
    <div ref={view} className="studio-follow-view" style={{ aspectRatio: String(aspect) }}
      onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); const p = fromPointer(e); setDrag({ ...p, second: nearest(p) }); }}
      onPointerMove={e => { if (drag) setDrag({ ...fromPointer(e), second: drag.second }); }}
      onPointerUp={e => { if (drag) { commit(fromPointer(e), drag.second); setDrag(null); } }}
      onPointerCancel={() => setDrag(null)}>
      <video ref={video} src={mediaUrl(bot, scene.media)} muted playsInline preload="auto" aria-hidden="true" />
      {box(false)}
      {track.split && box(true)}
      {[...(track.manual ?? []), ...(track.split?.manual ?? [])].filter(m => Math.abs(m.t - at) <= 0.25).map(m => <i key={m.t + "/" + m.x} className="studio-follow-mark" style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%` }} />)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.dragHint")}</p>
    <div className="studio-follow-modes" role="radiogroup" aria-label={tr("studio.follow.modes")}>
      {studioTrackModes.map(m => <button key={m} type="button" role="radio" className="studio-gfx-cat" aria-checked={track.mode === m}
        onClick={() => onPatch({ track: rebuild(track, track.manual, m) })}>{tr(modeKey[m])}</button>)}
    </div>
    <p className="studio-picker-hint">{tr("studio.follow.stats", { found, moves: Math.max(0, track.path.length - 1), marks: track.manual?.length ?? 0 })}</p>
    {found < 20 && <p className="studio-picker-hint">{tr("studio.follow.fewFound")}</p>}
    <button type="button" className="btn btn-small" aria-pressed={!!track.split} disabled={busy} onClick={() => void analyse(track.mode, !track.split)}>{tr("studio.follow.split")}</button>
    {track.split && <p className="studio-picker-hint">{tr("studio.follow.splitHint")}</p>}
    <div className="studio-actions">
      {track.manual?.length || track.split?.manual?.length ? <button type="button" className="btn btn-small" onClick={() => onPatch({ track: rebuild(track, undefined, track.mode, []) })}>{tr("studio.follow.clearMarks")}</button> : null}
      <button type="button" className="btn btn-small" disabled={busy} onClick={() => void analyse(track.mode)}>{tr(busy ? "studio.follow.busy" : "studio.follow.again")}</button>
      <button type="button" className="btn btn-small" onClick={() => onPatch({ track: undefined })}>{tr("studio.follow.stop")}</button>
    </div>
    {error && <p className="studio-follow-error" role="alert">{error}</p>}
  </div>;
}
