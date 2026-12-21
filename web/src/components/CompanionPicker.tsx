/** Choose a colour or shape first. Only a complete, existing pair may leave the editor. */
import { useId, useState } from "react";
import { useT } from "../i18n";
import { COMPANION_COLOR_FAMILIES, COMPANION_SHAPES, companionColorsOf, companionFor, splitCompanion } from "../types";
import type { Character as CharacterLook, CompanionColor, CompanionShape } from "../types";
import { CompanionImg } from "./character/companion";
import { useReducedMotion } from "../lib/useReducedMotion";
import { COMPANION_TINT } from "../lib/colors";

export { COMPANION_TINT };

type PartialChoice = { from: string; shape: CompanionShape; color: CompanionColor; needs: "shape" | "color" };

/** The form and its picker share one draft. An incomplete choice never enters character.companion. */
export function useCompanionChoice(look: Parameters<typeof companionFor>[0]) {
  const value = companionFor(look);
  const [draft, setDraft] = useState<PartialChoice | null>(null);
  if (draft && draft.from !== value) setDraft(null);
  return { value, pending: draft, setDraft, cancel: () => setDraft(null) };
}
export type CompanionChoice = ReturnType<typeof useCompanionChoice>;

export function CompanionPicker({ choice, onChange, size = 44 }: {
  choice: CompanionChoice; onChange: (id: string) => void; size?: number;
}) {
  const t = useT();
  const status = useId();
  const mood = useReducedMotion() ? undefined : "idle";
  const { value, pending, setDraft, cancel } = choice;
  const { shape, color } = pending ?? splitCompanion(value)!;
  const colors = companionColorsOf(shape);
  const shapeName = t(`companion.shape.${shape}`);
  const colorName = t(`companion.color.${color}`);
  const matches = COMPANION_SHAPES.filter(s => companionColorsOf(s).includes(color));
  function choose(s: CompanionShape, c: CompanionColor, needs: PartialChoice["needs"]) {
    if (!companionColorsOf(s).includes(c)) {
      setDraft({ from: value, shape: s, color: c, needs });
      return;
    }
    cancel();
    onChange(`${s}-${c}`);
  }
  const hint = pending?.needs === "shape"
    ? t("look.chooseShape", { shape: shapeName, color: colorName, n: matches.length })
    : pending ? t("look.chooseColor", { shape: shapeName, color: colorName }) : "";
  return (
    <div className="cmp-picker">
      <div className="cmp-shapes" role="radiogroup" aria-label={t("look.shape")} aria-describedby={status}>
        {COMPANION_SHAPES.map(s => {
          const fits = matches.includes(s);
          // A neutral still identifies the silhouette without suggesting a different colour.
          const id = `${s}-${fits ? color : "violet"}`;
          const on = pending?.needs !== "shape" && s === shape;
          const name = t(`companion.shape.${s}`);
          const label = `${name} · ${fits ? colorName : t("look.otherColor")}`;
          return (
            <button key={s} type="button" role="radio" aria-checked={on} aria-label={label} title={label}
              className={`cmp-shape${on ? " is-selected" : ""}${fits ? "" : " needs-color"}`} onClick={() => choose(s, color, "color")}>
              <CompanionImg id={id} size={size} mood={fits ? mood : undefined} />
            </button>
          );
        })}
      </div>
      <div className="cmp-colors-row">
        <div className="look-colors cmp-colors" role="radiogroup" aria-label={t("look.companionColors", { shape: shapeName })} aria-describedby={status}>
          {Object.values(COMPANION_COLOR_FAMILIES).map((group, g) => (
            <span key={g} className="cmp-family">
              {group.map((c, i) => {
                const fits = colors.includes(c);
                const on = pending?.needs !== "color" && c === color;
                const name = t(`companion.color.${c}`);
                const note = fits ? undefined : t("look.otherShape");
                return <button key={c} type="button" role="radio" aria-checked={on} aria-label={name}
                  aria-description={note} title={note ? `${name} · ${note}` : name}
                  className={`swatch${on ? " is-selected" : ""}${g > 0 && i === 0 ? " is-family-start" : ""}${fits ? "" : " needs-shape"}`}
                  style={{ backgroundColor: COMPANION_TINT[c] }} onClick={() => choose(shape, c, "shape")} />;
              })}
            </span>
          ))}
        </div>
      </div>
      <div className="cmp-summary">
        <div id={status} role="status" aria-atomic="true">
          <span className="cmp-name">{pending?.needs === "shape" ? colorName : pending ? shapeName : `${shapeName} · ${colorName}`}</span>
          {hint && <p className="field-hint cmp-picker-hint">{hint}</p>}
        </div>
        {pending && <button type="button" className="btn btn-small" onClick={cancel}>{t("common.cancel")}</button>}
      </div>
    </div>
  );
}

/** The look with this companion picked (the type becomes "companion"). */
export const withCompanion = (character: CharacterLook, id: string): CharacterLook => ({ ...character, type: "companion", companion: id });
