import { useState } from "react";
import { sampleBorder } from "../lib/studioBorder";
import { clipBlends, clipShapes, type StudioClip, type ChromaKey } from "../../../server/src/studioclips";
import { t } from "../i18n";

const defaults: ChromaKey = { color: "#00ff00", tolerance: .22, softness: .15, spill: .5 };

export function StudioComposite({ clip, setClip, source, inside }: {
  source: () => CanvasImageSource | undefined; inside: boolean;
  clip: StudioClip; setClip: (patch: Partial<StudioClip>, tag: string) => void;
}) {
  const [manual, setManual] = useState(false);
  const change = (patch: Partial<StudioClip>, group = "") => setClip(patch, group && "composite:" + clip.id + ":" + group);
  const key = clip.chroma;
  const setKey = (patch: Partial<ChromaKey>, group = "") => {
    setManual(false);
    change({ chroma: { ...(key ?? defaults), ...patch } }, group);
  };
  const crop = clip.crop ?? { left: 0, right: 0, top: 0, bottom: 0 };
  const active = clip.crop || clip.blend || clip.shape || clip.flipX || clip.flipY || key || (!clip.keys && clip.rotation);
  return <details className="studio-composite">
    <summary>{t("studio.comp.title")}</summary>
    <div className="studio-feature">
      <label>{t("studio.comp.blend")}
        <select className="input" value={clip.blend ?? ""} onChange={e => change({ blend: e.target.value as StudioClip["blend"] || undefined })}>
          <option value="">{t("studio.comp.normal")}</option>
          {clipBlends.map(id => <option key={id} value={id}>{t(`studio.comp.${id}`)}</option>)}
        </select>
      </label>
      <details>
        <summary>{t("studio.comp.crop")}</summary>
        {(["left","right","top","bottom"] as const).map((edge, i, edges) => {
          const max = Math.floor((.950001 - crop[edges[i ^ 1]]) * 100) / 100;
          return <label key={edge} className="studio-slider">{t(`studio.comp.${edge}`)}
            <span><input type="range" min={0} max={max} step={.01} value={crop[edge]} aria-valuetext={Math.round(crop[edge] * 100) + " %"}
              onChange={e => change({ crop: { ...crop, [edge]: e.target.valueAsNumber } }, edge)} /><output>{Math.round(crop[edge] * 100)} %</output></span>
          </label>;
        })}
      </details>
      <label>{t("studio.comp.mask")}
        <select className="input" value={clip.shape ?? ""} onChange={e => change({ shape: e.target.value as StudioClip["shape"] || undefined })}>
          <option value="">{t("studio.comp.none")}</option>
          {clipShapes.map(id => <option key={id} value={id}>{t(`studio.comp.${id}`)}</option>)}
        </select>
      </label>
      <div className="studio-feature-row">
        {(["flipX", "flipY"] as const).map(axis => <label className="studio-check" key={axis}>
          <input type="checkbox" checked={!!clip[axis]} onChange={e => change({ [axis]: e.target.checked || undefined })} />
          {t(`studio.comp.${axis}`)}
        </label>)}
      </div>
      {!clip.keys && <label className="studio-slider">{t("studio.comp.rotation")}
        <span><input type="range" min={-360} max={360} step={1} value={clip.rotation ?? 0} aria-valuetext={(clip.rotation ?? 0) + "°"}
          onChange={e => change({ rotation: e.target.valueAsNumber || undefined }, "rotation")} /><output>{clip.rotation ?? 0}°</output></span>
      </label>}
      <label className="studio-check"><input type="checkbox" checked={!!key}
        onChange={e => change({ chroma: e.target.checked ? { ...defaults } : undefined })} />{t("studio.comp.key")}</label>
      <button type="button" className="btn btn-small" disabled={!inside} onClick={() => {
        const color = sampleBorder(source());
        setManual(!color);
        if (color) setKey({ color });
      }}>{t("studio.comp.detect")}</button>
      {manual && <p role="status">{t("studio.comp.manual")}</p>}
      {key && <>
        <div className="studio-feature-row">
          <input type="color" aria-label={t("studio.comp.sample")} value={key.color.toLowerCase()} onChange={e => setKey({ color: e.target.value }, "color")} />
          <button type="button" className="btn btn-small" onClick={() => setKey({ color: "#00ff00" })}>{t("studio.comp.green")}</button>
          <button type="button" className="btn btn-small" onClick={() => setKey({ color: "#0000ff" })}>{t("studio.comp.blue")}</button>
        </div>
        {(["tolerance", "softness", "spill"] as const).map(prop => <label key={prop} className="studio-slider">{t(`studio.comp.${prop}`)}
          <span><input type="range" min={0} max={1} step={.01} value={key[prop]} aria-valuetext={Math.round(key[prop] * 100) + " %"}
            onChange={e => setKey({ [prop]: e.target.valueAsNumber }, prop)} /><output>{Math.round(key[prop] * 100)} %</output></span>
        </label>)}
      </>}
      {!!active && <button type="button" className="btn btn-small" onClick={() => change({
        blend: undefined, crop: undefined, shape: undefined, flipX: undefined, flipY: undefined, chroma: undefined,
        ...(!clip.keys ? { rotation: undefined } : {})
      })}>{t("studio.comp.reset")}</button>}
    </div>
  </details>;
}
