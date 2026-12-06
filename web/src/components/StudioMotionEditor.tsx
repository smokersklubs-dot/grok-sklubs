import { t as tr } from "../i18n";
import type { StudioMotion } from "../../../server/src/studiomotion";

export function StudioMotionEditor({ motion, length, time, onSeek, onEdit }: {
  motion?: StudioMotion; length: number; time: number;
  onSeek: (time: number) => void; onEdit?: (motion: StudioMotion | undefined) => void;
}) {
  if (!motion && !onEdit) return null;
  const add = () => {
    const start = Math.min(Math.floor(time * 100) / 100, Math.max(0, length - 0.5));
    const draft: StudioMotion = {
      type: "timeline", design: "editorial", start, end: Math.min(length, start + 5),
      title: tr("studio.motionDefault"),
      steps: [tr("studio.motionStep1"), tr("studio.motionStep2"), tr("studio.motionStep3")],
    };
    onEdit?.(draft);
    onSeek(start + 0.4);
  };
  if (!motion) {
    return <button type="button" className="btn btn-small studio-add-timeline" onClick={add}>
      {tr("studio.motionAdd")}
    </button>;
  }
  const update = (patch: Partial<StudioMotion>) => onEdit?.({ ...motion, ...patch });
  return (
    <details className="studio-subtitle-editor" open>
      <summary>{tr("studio.motionHeading")}</summary>
      <div className="studio-subtitle-cue">
        <button type="button" className="btn btn-small" disabled={!(motion.end > motion.start)}
          onClick={() => onSeek(Math.min(length, motion.start + Math.min(0.65, (motion.end - motion.start) * 0.8)))}>
          {tr("studio.motionPreview")}
        </button>
        {onEdit ? <>
          <label>{tr("studio.motionDesign")}
            <select className="input" value={motion.design ?? "classic"}
              onChange={event => update({ design: event.target.value === "editorial" ? "editorial" : "classic" })}>
              <option value="classic">{tr("studio.subtitleStyle.classic")}</option>
              <option value="editorial">{tr("studio.subtitleStyle.editorial")}</option>
            </select>
          </label>
          <label>{tr("studio.motionPlacement")}
            <select className="input" value={motion.placement ?? "top"}
              onChange={event => update({ placement: event.target.value === "lower" ? "lower" : "top" })}>
              <option value="top">{tr("studio.motionTop")}</option>
              <option value="lower">{tr("studio.motionLower")}</option>
            </select>
          </label>
          <label>{tr("studio.motionTitle")}
            <input className="input" type="text" maxLength={64} value={motion.title}
              onChange={event => update({ title: event.target.value })} />
          </label>
          {motion.steps.map((step, index) => <label key={index}>{tr("studio.motionStep", { count: index + 1 })}
            <input className="input" type="text" maxLength={48} value={step}
              onChange={event => update({ steps: motion.steps.map((old, i) => i === index ? event.target.value : old) })} />
          </label>)}
          <div className="studio-pair">
            {(["start", "end"] as const).map(field => <label key={field}>
              {field === "start" ? (tr("studio.motionStart")) : (tr("studio.motionEnd"))}
              <input className="input" type="number" step=".01" min="0" max={length}
                value={Number.isFinite(motion[field]) ? motion[field] : ""}
                onChange={event => update({ [field]: event.target.valueAsNumber })} />
            </label>)}
          </div>
          <div className="studio-actions">
            {motion.steps.length < 4 && <button type="button" className="btn btn-small"
              onClick={() => update({ steps: [...motion.steps, tr("studio.motionNewStep")] })}>{tr("studio.motionAddStep")}</button>}
            {motion.steps.length > 2 && <button type="button" className="btn btn-small"
              onClick={() => update({ steps: motion.steps.slice(0, -1) })}>{tr("studio.motionRemoveStep")}</button>}
            <button type="button" className="btn btn-small" onClick={() => onEdit(undefined)}>{tr("studio.motionRemove")}</button>
          </div>
        </> : <p>{motion.title} · {motion.steps.join(" · ")}</p>}
      </div>
    </details>
  );
}
