import { t as tr } from "../i18n";
import { clipPose, type Story } from "../lib/studioStory";
import { removeKey, setKey, sourceTime, MAX_KEYS } from "../lib/studioTimelineEdit";
import { timecode } from "../lib/studioTimecode";
import { Icon } from "./Icon";

type Prop = "x" | "y" | "scale" | "opacity";
const props: { key: Prop; label: "studio.layer.horizontal" | "studio.layer.vertical" | "studio.layer.size" | "studio.layer.opacity"; min: number }[] = [
  { key: "x", label: "studio.layer.horizontal", min: 0 },
  { key: "y", label: "studio.layer.vertical", min: 0 },
  { key: "scale", label: "studio.layer.size", min: 0.02 },
  { key: "opacity", label: "studio.layer.opacity", min: 0 },
];

/**
 * Animation of a picture layer: steps (keyframes) that set its position, size and opacity at given moments; the
 * preview and the export glide smoothly from one step to the next. While the layer has steps, moving a slider changes
 * (or adds) the step under the playhead. Steps follow the footage when the layer is trimmed or moved.
 */
export function StudioKeyframes({ story, id, time, editable, onChange, onSeek }: {
  story: Story; id: string; time: number; editable: boolean;
  onChange: (story: Story, tag?: string) => void; onSeek: (time: number) => void;
}) {
  const clip = story.clips?.find(c => c.id === id);
  if (!clip || clip.kind !== "visual") return null;
  const end = clip.start + (clip.outPoint - clip.inPoint) / (clip.speed ?? 1);
  const inside = time >= clip.start - 1e-6 && time <= end + 1e-6;
  const keys = clip.keys ?? [];
  const t = sourceTime(clip, time);
  const here = keys.find(k => Math.abs(k.t - t) < 0.02);
  const pose = clipPose(clip, Math.max(clip.inPoint, Math.min(clip.outPoint, t)));
  const at = (k: { t: number }) => clip.start + (k.t - clip.inPoint) / (clip.speed ?? 1);
  const prev = [...keys].reverse().find(k => at(k) < time - 1e-3), next = keys.find(k => at(k) > time + 1e-3);
  return <fieldset className="studio-panel-group studio-keys" disabled={!editable}>
    <legend>{tr("studio.keys.title")}</legend>
    {!keys.length ? <>
      <p className="studio-picker-hint">{tr("studio.keys.intro")}</p>
      <button type="button" className="btn btn-small" disabled={!inside} onClick={() => onChange(setKey(story, id, time, {}))}>
        <Icon name="keyframe" size={15} /> {tr("studio.keys.start")}
      </button>
      {!inside && <p className="studio-picker-hint">{tr("studio.keys.moveInside")}</p>}
    </> : <>
      <div className="studio-keys-nav">
        <button type="button" className="studio-tool" disabled={!prev} onClick={() => prev && onSeek(at(prev))}
          aria-label={tr("studio.keys.previous")} title={tr("studio.keys.previous")}><Icon name="arrowLeft" size={16} /></button>
        {here
          ? <button type="button" className="btn btn-small" onClick={() => onChange(removeKey(story, id, here.t))}><Icon name="trash" size={14} /> {tr("studio.keys.remove")}</button>
          : <button type="button" className="btn btn-small" disabled={!inside || keys.length >= MAX_KEYS} onClick={() => onChange(setKey(story, id, time, {}))}><Icon name="keyframe" size={14} /> {tr("studio.keys.add")}</button>}
        <button type="button" className="studio-tool studio-flip" disabled={!next} onClick={() => next && onSeek(at(next))}
          aria-label={tr("studio.keys.next")} title={tr("studio.keys.next")}><Icon name="arrowLeft" size={16} /></button>
      </div>
      <ol className="studio-keys-list" aria-label={tr("studio.keys.list")}>
        {keys.map(k => <li key={k.t}><button type="button" className={"studio-chip-time" + (k === here ? " is-here" : "")} onClick={() => onSeek(at(k))}>
          <i aria-hidden="true" />{timecode(at(k), true, true)}</button></li>)}
      </ol>
      {props.map(p => <label key={p.key} className="studio-slider">{tr(p.label)}
        <span><input type="range" min={p.min} max={1} step=".01" value={pose[p.key]} disabled={!inside}
          aria-valuetext={Math.round(pose[p.key] * 100) + " %"}
          onChange={e => onChange(setKey(story, id, time, { [p.key]: e.target.valueAsNumber }), "key:" + id + ":" + p.key)} />
        <output>{Math.round(pose[p.key] * 100)} %</output></span></label>)}
      <label className="studio-slider">{tr("studio.comp.rotation")}
        <span><input type="range" min={-360} max={360} step={1} value={pose.rotation} disabled={!inside}
          aria-valuetext={Math.round(pose.rotation) + "°"}
          onChange={e => onChange(setKey(story, id, time, { rotation: e.target.valueAsNumber }), "key:" + id + ":rotation")} />
        <output>{Math.round(pose.rotation)}°</output></span></label>
      <p className="studio-picker-hint">{tr(inside ? "studio.keys.hint" : "studio.keys.moveInside")}</p>
    </>}
  </fieldset>;
}
