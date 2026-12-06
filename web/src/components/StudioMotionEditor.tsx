import type { StudioMotion } from "../../../server/src/studiomotion";

export function StudioMotionEditor({ motion, length, time, fr, onSeek, onEdit }: {
  motion?: StudioMotion; length: number; time: number; fr: boolean;
  onSeek: (time: number) => void; onEdit?: (motion: StudioMotion | undefined) => void;
}) {
  if (!motion && !onEdit) return null;
  const add = () => {
    const start = Math.min(Math.floor(time * 100) / 100, Math.max(0, length - 0.5));
    const draft: StudioMotion = {
      type: "timeline", start, end: Math.min(length, start + 5),
      title: fr ? "Les étapes" : "The steps",
      steps: fr ? ["Première étape", "Deuxième étape", "Troisième étape"] : ["First step", "Second step", "Third step"],
    };
    onEdit?.(draft);
    onSeek(start + 0.4);
  };
  if (!motion) {
    return <button type="button" className="btn btn-small studio-add-timeline" onClick={add}>
      {fr ? "Ajouter une frise animée" : "Add an animated timeline"}
    </button>;
  }
  const update = (patch: Partial<StudioMotion>) => onEdit?.({ ...motion, ...patch });
  return (
    <details className="studio-subtitle-editor" open>
      <summary>{fr ? "Frise animée HyperFrames" : "HyperFrames animated timeline"}</summary>
      <div className="studio-subtitle-cue">
        <button type="button" className="btn btn-small" disabled={!(motion.end > motion.start)}
          onClick={() => onSeek(Math.min(length, motion.start + Math.min(0.65, (motion.end - motion.start) * 0.8)))}>
          {fr ? "Voir la frise dans l’aperçu" : "Show timeline in preview"}
        </button>
        {onEdit ? <>
          <label>{fr ? "Titre de la frise" : "Timeline title"}
            <input className="input" type="text" maxLength={64} value={motion.title}
              onChange={event => update({ title: event.target.value })} />
          </label>
          {motion.steps.map((step, index) => <label key={index}>{(fr ? "Étape " : "Step ") + (index + 1)}
            <input className="input" type="text" maxLength={48} value={step}
              onChange={event => update({ steps: motion.steps.map((old, i) => i === index ? event.target.value : old) })} />
          </label>)}
          <div className="studio-pair">
            {(["start", "end"] as const).map(field => <label key={field}>
              {field === "start" ? (fr ? "Apparition de la frise (s)" : "Timeline starts (s)") : (fr ? "Fin de la frise (s)" : "Timeline ends (s)")}
              <input className="input" type="number" step=".01" min="0" max={length}
                value={Number.isFinite(motion[field]) ? motion[field] : ""}
                onChange={event => update({ [field]: event.target.valueAsNumber })} />
            </label>)}
          </div>
          <div className="studio-actions">
            {motion.steps.length < 4 && <button type="button" className="btn btn-small"
              onClick={() => update({ steps: [...motion.steps, fr ? "Nouvelle étape" : "New step"] })}>{fr ? "Ajouter une étape" : "Add a step"}</button>}
            {motion.steps.length > 2 && <button type="button" className="btn btn-small"
              onClick={() => update({ steps: motion.steps.slice(0, -1) })}>{fr ? "Retirer la dernière étape" : "Remove last step"}</button>}
            <button type="button" className="btn btn-small" onClick={() => onEdit(undefined)}>{fr ? "Retirer la frise" : "Remove timeline"}</button>
          </div>
        </> : <p>{motion.title} · {motion.steps.join(" · ")}</p>}
      </div>
    </details>
  );
}
