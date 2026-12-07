import { useT, type Key } from "../../i18n";
import { useReducedMotion } from "../../lib/useReducedMotion";
import { SHAPES, COLORS, PALETTES, type PlushSelection } from "./catalog.mjs";
import { PlushPortrait } from "./PlushPortrait";
import "./picker.css";

export type PlushCollectionPickerProps = {
  value: PlushSelection;
  onChange: (value: PlushSelection) => void;
  onApply: () => void;
  disabled?: boolean;
  applied?: boolean;
  previewState?: string;
  previewLevel?: number;
};

/** Controlled collection picker. Choosing an illustration does not save it until Apply. */
export function PlushCollectionPicker({ value, onChange, onApply, disabled = false, applied = false, previewState = "idle", previewLevel = 0 }: PlushCollectionPickerProps) {
  const t = useT();
  const reducedMotion = useReducedMotion();
  const selectedShape = SHAPES.find(shape => shape.id === value.shapeId) ?? SHAPES[0];
  const selectedColor = COLORS.find(color => color.id === value.colorId) ?? COLORS[0];
  const shapeName = t(selectedShape.labelKey as Key);
  const colorName = t(selectedColor.labelKey as Key);

  return <section className="plush-picker" data-testid="plush-picker" aria-label={t("plush.title")}>
    <header className="plush-picker-heading">
      <div>
        <span className="plush-picker-eyebrow">{t("plush.mode")}</span>
        <h2>{t("plush.title")}</h2>
      </div>
      <p className="plush-picker-count">{t("plush.count")}</p>
    </header>

    <div className="plush-picker-top">
      <div className="plush-picker-preview">
        <div className="plush-picker-stage">
          <PlushPortrait selection={value} state={previewState} level={previewLevel} reducedMotion={reducedMotion}
            className="plush-picker-portrait" label={`${t("plush.preview")} : ${shapeName}, ${colorName}`} />
        </div>
        <div className="plush-picker-selection" aria-live="polite" aria-atomic="true">
          <strong><span>{selectedShape.id}</span> {shapeName}</strong>
          <span>{colorName}</span>
        </div>
        <button type="button" className="plush-picker-apply" data-testid="plush-apply"
          disabled={disabled || applied} onClick={onApply}>
          {applied && <span aria-hidden="true">✓</span>}
          {t(applied ? "plush.applied" : "plush.apply")}
        </button>
        <p className="plush-picker-local">{t("plush.localOnly")}</p>
      </div>

      <fieldset className="plush-picker-colors" disabled={disabled}>
        <legend>{t("plush.chooseColor")}</legend>
        {PALETTES.map(palette => <div className="plush-picker-palette" key={palette.id}>
          <h3>{t(palette.labelKey as Key)}</h3>
          <div className="plush-picker-swatches">
            {COLORS.filter(color => color.family === palette.id).map(color => {
              const selected = value.colorId === color.id;
              return <button type="button" key={color.id} className="plush-picker-color"
                aria-pressed={selected} aria-label={t(color.labelKey as Key)}
                data-testid={`plush-color-${color.id}`}
                onClick={() => onChange({ ...value, colorId: color.id })}>
                <span className="plush-picker-swatch" style={{ backgroundColor: color.hex }} aria-hidden="true">
                  {selected && <span className="plush-picker-check">✓</span>}
                </span>
                <span>{t(color.labelKey as Key)}</span>
              </button>;
            })}
          </div>
        </div>)}
      </fieldset>
    </div>

    <fieldset className="plush-picker-shapes" disabled={disabled}>
      <legend>{t("plush.chooseShape")}</legend>
      <div className="plush-picker-grid">
        {SHAPES.map(shape => {
          const selected = value.shapeId === shape.id;
          return <button type="button" key={shape.id} className="plush-picker-shape"
            aria-pressed={selected} aria-label={`${shape.id} · ${t(shape.labelKey as Key)}`}
            data-testid={`plush-shape-${shape.id}`}
            onClick={() => onChange({ ...value, shapeId: shape.id })}>
            <span className="plush-picker-shape-number" aria-hidden="true">{shape.id}</span>
            {selected && <span className="plush-picker-shape-check" aria-hidden="true">✓</span>}
            <PlushPortrait selection={{ ...value, shapeId: shape.id }} state="idle"
              reducedMotion={true} decorative={true} className="plush-picker-thumbnail" />
            <span className="plush-picker-shape-name">{t(shape.labelKey as Key)}</span>
          </button>;
        })}
      </div>
    </fieldset>
  </section>;
}
