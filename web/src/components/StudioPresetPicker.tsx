import { useId } from "react";

/**
 * A row of large choice chips (a radio group): one tap picks a preset. Each chip carries a small drawing of what the
 * preset does (StudioWorkspace.css, by data-preset), so the choice reads without jargon. On a phone the row wraps.
 */
export function StudioPresetPicker<T extends string>({ label, value, options, noneLabel, labelOf, onChange, disabled, hint, group, dragType }: {
  label: string; value: T | undefined; options: readonly T[]; noneLabel?: string; labelOf: (id: T) => string;
  onChange: (value: T | undefined) => void; disabled?: boolean; hint?: string; group: string;
  /** With a mouse, a chip can also be dragged (e.g. a transition onto a cut of the timeline): its id under this type. */
  dragType?: string;
}) {
  const id = useId();
  const choices: (T | "")[] = noneLabel ? ["", ...options] : [...options];
  return <div className="studio-picker" data-group={group}>
    <span className="studio-picker-label" id={id}>{label}</span>
    <div className="studio-picker-row" role="radiogroup" aria-labelledby={id}>
      {choices.map(choice => {
        const on = (value ?? "") === choice;
        return <button key={choice || "none"} type="button" role="radio" aria-checked={on} disabled={disabled}
          className="studio-chip" data-preset={choice || "none"}
          draggable={!!dragType && !!choice && !disabled}
          onDragStart={dragType && choice ? e => { e.dataTransfer.setData(dragType, choice); e.dataTransfer.setData("text/plain", labelOf(choice)); e.dataTransfer.effectAllowed = "copy"; } : undefined}
          onClick={() => onChange((choice || undefined) as T | undefined)}>
          <span className="studio-chip-art" aria-hidden="true"><i /></span>
          <span className="studio-chip-text">{choice ? labelOf(choice) : noneLabel}</span>
        </button>;
      })}
    </div>
    {hint && <p className="studio-picker-hint">{hint}</p>}
  </div>;
}
