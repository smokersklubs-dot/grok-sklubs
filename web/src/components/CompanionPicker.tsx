/**
 * « Compagnons »: choose a shape (18), then a colour among those that exist for it. Used in the create-bot modal and in
 * bot settings → Apparence (CharacterEditor.tsx LookPicker), wherever the character type is "companion".
 */
import { useT } from "../i18n";
import { COMPANION_SHAPES, companionColorsOf, companionOf, splitCompanion } from "../types";
import type { Character as CharacterLook, CompanionColor, CompanionShape } from "../types";
import { CompanionImg } from "./character/companion";

/** A swatch tint per colour, taken from the art (the fur's mid tone). */
export const COMPANION_TINT: Record<CompanionColor, string> = {
  violet: "#a173ec", menthe: "#79d89c", "bleu-ciel": "#8cc2f3", rose: "#f497b6",
  jaune: "#f4d354", peche: "#f6a26b", corail: "#f2786a", lilas: "#c6a6ef",
};

export function CompanionPicker({ value, onChange, size = 44 }: { value: string; onChange: (id: string) => void; size?: number }) {
  const t = useT();
  const cur = splitCompanion(value) ?? { shape: "boule" as CompanionShape, color: "violet" as CompanionColor };
  const colors = companionColorsOf(cur.shape);
  const shapeName = t(`companion.shape.${cur.shape}`);
  return (
    <div className="cmp-picker">
      <p className="field-hint cmp-picker-hint">{t("look.companionHint")}</p>
      <div className="cmp-shapes" role="radiogroup" aria-label={t("look.shape")}>
        {COMPANION_SHAPES.map((s) => {
          const id = companionOf(s, cur.color);
          const on = s === cur.shape;
          const name = t(`companion.shape.${s}`);
          return (
            <button key={s} type="button" role="radio" aria-checked={on} aria-label={name} title={name} className={`cmp-shape ${on ? "is-selected" : ""}`} onClick={() => onChange(id)}>
              <CompanionImg id={id} size={size} />
            </button>
          );
        })}
      </div>
      <div className="cmp-colors-row">
        <div className="look-colors cmp-colors" role="radiogroup" aria-label={t("look.companionColors", { shape: shapeName })}>
          {colors.map((c) => {
            const on = c === cur.color;
            const name = t(`companion.color.${c}`);
            return <button key={c} type="button" role="radio" aria-checked={on} aria-label={name} title={name} className={`swatch ${on ? "is-selected" : ""}`} style={{ background: COMPANION_TINT[c] }} onClick={() => onChange(`${cur.shape}-${c}`)} />;
          })}
        </div>
        <span className="cmp-name" aria-hidden="true">{shapeName} · {t(`companion.color.${cur.color}`)}</span>
      </div>
    </div>
  );
}

/** The look with this companion picked (the type becomes "companion"). */
export const withCompanion = (character: CharacterLook, id: string): CharacterLook => ({ ...character, type: "companion", companion: id });
