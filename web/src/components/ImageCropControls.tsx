import { useT } from "../i18n";
import { FULL_IMAGE_CROP, type ImageCrop } from "../lib/creative-graphics/document";

const edges = ["left", "top", "right", "bottom"] as const;
const opposite = { left:"right", top:"bottom", right:"left", bottom:"top" } as const;

/** Shared non-destructive image trim controls for both Canvix entries. Margins are percentages of the original. */
export function ImageCropControls({ value, disabled, onChange }: { value?: ImageCrop; disabled?: boolean; onChange: (crop: ImageCrop) => void }) {
  const t = useT(), crop = value ?? FULL_IMAGE_CROP;
  return <section data-testid="image-crop" aria-label={t("studio.comp.crop")}>
    <strong>{t("studio.comp.crop")}</strong>
    {edges.map(edge => <label key={edge}>
      <span>{t(`design.align.${edge}` as const)} · {crop[edge]}%</span>
      <input type="range" min={0} max={99-crop[opposite[edge]]} step={1} value={crop[edge]}
        aria-label={t(`design.align.${edge}` as const)} disabled={disabled}
        onChange={e => onChange({...crop,[edge]:Number(e.target.value)})} />
    </label>)}
    <button className="btn btn-small btn-ghost" type="button" disabled={disabled || edges.every(edge=>crop[edge]===0)}
      aria-label={t("studio.preset.focusOff")} onClick={()=>onChange({...FULL_IMAGE_CROP})}>{t("studio.preset.focusOff")}</button>
  </section>;
}
