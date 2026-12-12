/**
 * « Compagnons »: choose a shape (18), then a colour among those that exist for it, grouped by family (pastels, vivid,
 * contrasts), each family in its own segment. Used in the create-bot modal and in
 * bot settings → Apparence (CharacterEditor.tsx LookPicker), wherever the character type is "companion".
 */
import { useState } from "react";
import { useT } from "../i18n";
import { COMPANION_COLOR_FAMILIES, COMPANION_SHAPES, companionColorsOf, splitCompanion } from "../types";
import type { Character as CharacterLook, CompanionColor, CompanionShape } from "../types";
import { CompanionImg } from "./character/companion";
import { useReducedMotion } from "../lib/useReducedMotion";
import { COMPANION_TINT } from "../lib/colors";

/** A swatch tint per colour, taken from the art (the fur's mid tone): lib/colors.ts. */
export { COMPANION_TINT };

export function CompanionPicker({ value, onChange, size = 44 }: { value: string; onChange: (id: string) => void; size?: number }) {
  const t = useT();
  // Animated companions breathe and blink here too (their idle loop), unless the device asks for less motion.
  const mood = useReducedMotion() ? undefined : "idle";
  const cur = splitCompanion(value) ?? { shape: "boule" as CompanionShape, color: "violet" as CompanionColor };
  // A shape without the current colour is a pending choice, not a silently recoloured bot.
  const [pending, setPending] = useState<{ shape: CompanionShape; from: string } | null>(null);
  const selectedShape = pending?.from === value ? pending.shape : cur.shape;
  const colors = companionColorsOf(selectedShape);
  const families = Object.values(COMPANION_COLOR_FAMILIES);
  const shapeName = t(`companion.shape.${selectedShape}`);
  const selectShape = (shape: CompanionShape) => {
    if (companionColorsOf(shape).includes(cur.color)) {
      setPending(null);
      onChange(`${shape}-${cur.color}`);
    } else {
      setPending({ shape, from: value });
    }
  };
  return (
    <div className="cmp-picker">
      <p className="field-hint cmp-picker-hint">{t("look.companionHint")}</p>
      <div className="cmp-shapes" role="radiogroup" aria-label={t("look.shape")}>
        {COMPANION_SHAPES.map((s) => {
          const available = companionColorsOf(s);
          // The tile is only a labelled preview; it must not write an alternative colour.
          const previewColor = available.includes(cur.color) ? cur.color : available[0];
          const id = `${s}-${previewColor}`;
          const on = s === selectedShape;
          const name = t(`companion.shape.${s}`);
          const previewName = `${name} · ${t(`companion.color.${previewColor}`)}`;
          return (
            <button key={s} type="button" role="radio" aria-checked={on} aria-label={previewName} title={previewName} className={`cmp-shape ${on ? "is-selected" : ""}`} onClick={() => selectShape(s)}>
              <CompanionImg id={id} size={size} mood={mood} />
            </button>
          );
        })}
      </div>
      <div className="cmp-colors-row">
        <div className="look-colors cmp-colors" role="radiogroup" aria-label={t("look.companionColors", { shape: shapeName })}>
          {families.map((group, g) => (
            <span key={g} className="cmp-family">
              {group.map((c, i) => {
                const available = colors.includes(c);
                const on = selectedShape === cur.shape && c === cur.color;
                const name = t(`companion.color.${c}`);
                return <button key={c} type="button" role="radio" aria-checked={on} aria-label={name} title={name} className={`swatch ${on ? "is-selected" : ""} ${g > 0 && i === 0 ? "is-family-start" : ""}`} disabled={!available} style={{ background: COMPANION_TINT[c], opacity: available ? 1 : 0.3, cursor: available ? undefined : "not-allowed" }} onClick={() => { if (!available) return; setPending(null); onChange(`${selectedShape}-${c}`); }} />;
              })}
            </span>
          ))}
        </div>
        <span className="cmp-name" aria-hidden="true">{shapeName}{selectedShape === cur.shape ? ` · ${t(`companion.color.${cur.color}`)}` : ""}</span>
      </div>
    </div>
  );
}

/** The look with this companion picked (the type becomes "companion"). */
export const withCompanion = (character: CharacterLook, id: string): CharacterLook => ({ ...character, type: "companion", companion: id });
