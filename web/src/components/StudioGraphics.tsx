import { useEffect, useRef, useState } from "react";
import { t as tr, useLocale, getLocale } from "../i18n";
import { studioControlText, type StudioControlKey } from "../lib/studioControlText";
import { duration, validStory, type Story } from "../lib/studioStory";
import { drawLayers, colorOf } from "../lib/studioLayers";
import { applyEffect } from "../lib/studioEffects";
import { defaultBrand, layerFamily, type StudioBrand, type StudioLayer } from "../../../server/src/studiolayers";
import { effectControls, layerOnlyEffects, MAX_EFFECTS, newEffect, studioEffectIds, type StudioEffect, type StudioEffectId } from "../../../server/src/studioeffects";
import { buildPreset, gridPlaces, motionPresets, placementOf, presetById, presetCategories, type GridPlace, type MotionPreset, type PresetCategory, type PresetPlacement } from "../../../server/src/studiomotionpresets";
import { parseStudioCube, MAX_CUBE_BYTES } from "../../../server/src/studio-cube";
import { safeAreaOf } from "../../../server/src/studioplatforms";
import "./StudioGraphics.css";

type Change = (next: Story, tag?: string) => void;
/** Keys built from catalogue ids (presets, their inputs): all present in every locale (studio.gfx.*). */
const say = (key: string, vars?: Record<string, string | number>) => tr(key as Parameters<typeof tr>[0], vars);
const control=(key:StudioControlKey)=>studioControlText(getLocale(),key);
const round = (n: number) => Math.round(n * 1000) / 1000;
const sizes = { vertical: [54, 96], square: [72, 72], wide: [96, 54] } as const;
const hexOf = (c: string | undefined, brand: StudioBrand | undefined, fallback: string) => {
  const v = colorOf(c, brand, fallback);
  return /^#[0-9a-f]{6}$/i.test(v) ? v : fallback;
};
const without = <T extends object, K extends keyof T>(o: T, key: K): Omit<T, K> => { const { [key]: _drop, ...rest } = o; return rest; };
/** A story with `layers` (or `effects`) set, the field dropped when the list is empty, so old projects keep their shape. */
const withLayers = (s: Story, layers: StudioLayer[]): Story => layers.length ? { ...s, layers } : without(s, "layers");
const withEffects = <T extends { effects?: StudioEffect[] }>(o: T, effects: StudioEffect[]): T => effects.length ? { ...o, effects } : without(o, "effects") as T;
/** A small id for a new layer, unused in the story. */
function freshId(layers: StudioLayer[], stem: string) {
  const used = new Set(layers.map(l => l.id));
  for (let i = 1; ; i++) if (!used.has(stem + i)) return stem + i;
}

/** A still of a preset in the middle of its hold, drawn by the same code as the preview and the export. */
function PresetThumb({ preset, story }: { preset: MotionPreset; story: Story }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [w, h] = sizes[story.aspect];
  const brand = story.brand;
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const built = buildPreset({ id: preset.id, start: 0 }, "thumb", safeAreaOf(story.platform));
    if ("error" in built) return;
    const W = canvas.width, H = canvas.height, g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#2b3240"); g.addColorStop(1, "#11151c");
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    drawLayers(ctx, built.layers, { brand, time: preset.enter + (preset.length - preset.enter - preset.exit) * 0.6 }, W, H);
  }, [preset, brand, story.platform, w, h]);
  return <canvas ref={ref} className="studio-gfx-thumb" width={w * 2} height={h * 2} aria-hidden="true" />;
}

/** A still of an effect: on a small picture, or on the letters « Aa » for the effects of a drawn layer. */
function EffectThumb({ id, onLayer, effect }: { id: StudioEffectId; onLayer: boolean; effect?:StudioEffect }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, "#5a8fd8"); sky.addColorStop(0.6, "#ffe94d"); sky.addColorStop(0.61, "#2f6b4f"); sky.addColorStop(1, "#173528");
    ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
    if (onLayer) {
      drawLayers(ctx, [{ id: "a", kind: "text", start: 0, length: 2, text: "Aa", size: 0.5, w: 0.9, h: 0.6, color: "#ffffff", weight: 900, effects: [effect??newEffect(id, 3)] }], { time: 0.6 }, W, H);
      return;
    }
    ctx.fillStyle = "#fff4c2"; ctx.beginPath(); ctx.arc(W * 0.68, H * 0.38, W * 0.13, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0f1d16"; ctx.fillRect(W * 0.18, H * 0.42, W * 0.12, H * 0.3);
    // A strong version, so the difference shows at this small size.
    const fx = effect??newEffect(id, 3);
    applyEffect(ctx, { ...fx, amount: Math.max(fx.amount, 0.85) }, W, H, 0.6);
  }, [id, onLayer,effect]);
  return <canvas ref={ref} className="studio-gfx-fxthumb" width={96} height={96} aria-hidden="true" />;
}

/** The effects of the film, of a picture layer or of a motion layer: strength, colours, speed, and a gallery to add one. */
function EffectsEditor({ legend, list, onLayer, disabled, onChange, revision }: {
  revision: Story; legend: string; list: StudioEffect[]; onLayer: boolean; disabled: boolean; onChange: (list: StudioEffect[], tag?: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [lutNote,setLutNote]=useState("");
  const [reading,setReading]=useState(false);
  const latest=useRef({revision,disabled,list,onChange});
  latest.current={revision,disabled,list,onChange};
  const generation=useRef(0);
  useEffect(()=>()=>{generation.current++;},[]);
  const importLut=async(file:File)=>{
    const ticket=++generation.current,start=latest.current.revision;
    setLutNote("");setReading(true);
    try{
      if(!/\.cube$/i.test(file.name)||file.size>MAX_CUBE_BYTES||file.size===0)throw Error("Invalid file");
      const source=new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
      const lut=parseStudioCube(source);
      if(generation.current!==ticket)return;
      const current=latest.current;
      if(current.disabled||current.revision!==start){setLutNote(control("lutStale"));return;}
      const existing=current.list.findIndex(f=>f.id==="grade-custom");
      if(existing<0&&current.list.length>=MAX_EFFECTS){setLutNote(tr("studio.gfx.maxEffects"));return;}
      const fx:StudioEffect={...newEffect("grade-custom",7+current.list.length*131),lut};
      current.onChange(existing<0?[...current.list,fx]:current.list.map((f,i)=>i===existing?{...f,lut}:f));
      setAdding(false);
    }catch{if(generation.current===ticket)setLutNote(control("lutInvalid"));}
    finally{if(generation.current===ticket)setReading(false);}
  };
  const choices = studioEffectIds.filter(id => id!=="grade-custom" && (onLayer || !layerOnlyEffects.includes(id)) && !list.some(e => e.id === id));
  const set = (i: number, patch: Partial<StudioEffect>, tag: string) => onChange(list.map((e, j) => j === i ? { ...e, ...patch } : e), tag + ":" + i);
  return <fieldset className="studio-panel-group studio-gfx-effects" disabled={disabled}>
    <legend>{legend}</legend>
    {list.length === 0 && <p className="studio-picker-hint">{tr("studio.gfx.noEffect")}</p>}
    {list.map((fx, i) => <div className="studio-gfx-fx" key={fx.id}>
      <EffectThumb id={fx.id} onLayer={onLayer} effect={fx} />
      <div className="studio-gfx-fx-body">
        <label>
          <span>{tr(`studio.gfx.effect.${fx.id}`)} · {tr("studio.gfx.strength")}</span>
          <input type="range" min="0" max="1" step="0.05" value={fx.amount} onChange={e => set(i, { amount: e.target.valueAsNumber }, "amount")} />
        </label>
        {effectControls[fx.id].map(c => c === "speed"
          ? <label key={c}><span>{tr("studio.gfx.speed")}</span>
            <input type="range" min="0" max="3" step="0.1" value={fx.speed ?? 1} onChange={e => set(i, { speed: e.target.valueAsNumber }, "speed")} /></label>
          : <label key={c} className="studio-gfx-inline"><span>{tr(c === "color" ? "studio.gfx.color" : "studio.gfx.color2")}</span>
            <input type="color" value={fx[c] ?? "#ffffff"} onChange={e => set(i, { [c]: e.target.value }, c)} /></label>)}
      </div>
      <button type="button" className="btn btn-small" aria-label={tr("studio.gfx.removeEffect", { name: tr(`studio.gfx.effect.${fx.id}`) })}
        onClick={() => onChange(list.filter((_, j) => j !== i))}>✕</button>
    </div>)}
    {list.length < MAX_EFFECTS
      ? <button type="button" className="btn btn-small" aria-expanded={adding} onClick={() => setAdding(a => !a)}>{tr("studio.gfx.addEffect")}</button>
      : <p className="studio-picker-hint">{tr("studio.gfx.maxEffects")}</p>}
    {(list.length<MAX_EFFECTS||list.some(f=>f.id==="grade-custom"))&&<label className="studio-gfx-inline">
      <span>{control("lutImport")}</span>
      <input type="file" accept=".cube" disabled={disabled||reading} onChange={e=>{
        const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void importLut(file);
      }} />
    </label>}
    {lutNote&&<p role="status" className="studio-picker-hint">{lutNote}</p>}
    {adding && list.length < MAX_EFFECTS && <div className="studio-gfx-fxgrid">
      {choices.map(id => <button key={id} type="button" className="studio-gfx-card" onClick={() => {
        // The seed only has to differ between effects of a project; it is stored, so the frames never change afterwards.
        onChange([...list, newEffect(id, 7 + list.length * 131 + studioEffectIds.indexOf(id))]); setAdding(false);
      }}>
        <EffectThumb id={id} onLayer={onLayer} /><span>{tr(`studio.gfx.effect.${id}`)}</span>
      </button>)}
    </div>}
  </fieldset>;
}

/** A colour of a layer or preset: the three brand colours, or a colour of its own. */
function ColorField({ label, value, brand, onChange }: { label: string; value: string | undefined; brand: StudioBrand | undefined; onChange: (v: string) => void }) {
  return <div className="studio-gfx-color" role="group" aria-label={label}>
    <span>{label}</span>
    {(["@1", "@2", "@3"] as const).map((token, i) => <button key={token} type="button" className="studio-gfx-swatch" aria-pressed={value === token}
      style={{ background: colorOf(token, brand, "#888888") }} aria-label={tr("studio.gfx.brandColor", { n: i + 1 })} onClick={() => onChange(token)} />)}
    <input type="color" aria-label={tr("studio.gfx.ownColor")} value={hexOf(value, brand, "#ffffff")} onChange={e => onChange(e.target.value)} />
  </div>;
}

/** The settings of a preset group: its inputs, length, place on the 3 × 3 grid and backdrop; changing them rebuilds it. */
function PresetSettings({ story, group, total, onRebuild }: {
  story: Story; group: StudioLayer; total: number; onRebuild: (p: PresetPlacement, tag: string) => void;
}) {
  const placement = placementOf(group)!, preset = presetById(placement.id)!;
  const values = placement.values ?? {};
  const set = (key: string, v: unknown) => onRebuild({ ...placement, values: { ...values, [key]: v } }, key);
  return <>
    {Object.entries(preset.inputs).map(([key, input]) => {
      const label = say(`studio.gfx.input.${key}`);
      const v = values[key] ?? input.default;
      if (input.kind === "color") return <ColorField key={key} label={label} value={String(v)} brand={story.brand} onChange={c => set(key, c)} />;
      if (input.kind === "number") return <label key={key}>{label}
        <input className="input" type="number" min={input.min} max={input.max} step="any" value={Number(v)}
          onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= input.min && n <= input.max) set(key, n); }} /></label>;
      if (input.kind === "list") return <label key={key}>{label} <small>({tr("studio.gfx.listHint")})</small>
        <textarea className="input" rows={Math.min(input.max, 5)} value={(v as string[]).join("\n")}
          onChange={e => set(key, e.target.value.split("\n").slice(0, input.max).map(x => x.slice(0, input.itemMax)))} /></label>;
      return <label key={key}>{label}
        <input className="input" type="text" maxLength={input.max} value={String(v)} onChange={e => set(key, e.target.value)} /></label>;
    })}
    <div className="studio-pair">
      <label>{tr("studio.gfx.start")}
        <input className="input" type="number" min="0" max={total} step="0.1" value={group.start}
          onChange={e => { const n = e.target.valueAsNumber; if (n >= 0) onRebuild({ ...placement, start: round(n) }, "start"); }} /></label>
      <label>{tr("studio.gfx.length")}
        <input className="input" type="number" min={round(preset.enter + preset.exit + 0.2)} max="60" step="0.1" value={group.length}
          onChange={e => { const n = e.target.valueAsNumber; if (n > 0) onRebuild({ ...placement, length: round(n) }, "length"); }} /></label>
    </div>
    {preset.place !== "full" && <div className="studio-gfx-place">
      <span id={"place-" + group.id}>{tr("studio.gfx.place")}</span>
      <div role="radiogroup" aria-labelledby={"place-" + group.id}>
        {gridPlaces.map(p => <button key={p} type="button" role="radio" aria-checked={(placement.place ?? preset.place) === p}
          aria-label={tr(`studio.gfx.place.${p}`)} onClick={() => onRebuild({ ...placement, place: p as GridPlace }, "place")}><i /></button>)}
      </div>
      <label className="studio-check"><input type="checkbox" checked={!!placement.backdrop}
        onChange={e => onRebuild({ ...placement, backdrop: e.target.checked || undefined }, "backdrop")} />{tr("studio.gfx.backdrop")}</label>
    </div>}
  </>;
}

/** The settings of a plain layer (or of a layer from a preset that was broken apart). */
function LayerSettings({ story, layer, onPatch }: { story: Story; layer: StudioLayer; onPatch: (p: Partial<StudioLayer>, tag: string) => void }) {
  const num = (key: "x" | "y" | "opacity", fallback: number, step: string) => <label key={key}>{tr(`studio.gfx.${key}`)}
    <input className="input" type="number" min="0" max={key === "opacity" ? 1 : 2} step={step} value={layer[key] ?? fallback}
      onChange={e => { const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= 0 && n <= (key === "opacity" ? 1 : 2)) onPatch({ [key]: round(n) }, key); }} /></label>;
  return <>
    {layer.kind === "text" && !layer.count && <label>{tr("studio.gfx.text")}
      <input className="input" type="text" maxLength={300} value={layer.text ?? ""} onChange={e => onPatch({ text: e.target.value }, "text")} /></label>}
    <div className="studio-pair">
      <label>{tr("studio.gfx.start")}
        <input className="input" type="number" min="0" step="0.1" value={layer.start}
          onChange={e => { const n = e.target.valueAsNumber; if (n >= 0) onPatch({ start: round(n) }, "start"); }} /></label>
      <label>{tr("studio.gfx.length")}
        <input className="input" type="number" min="0.1" step="0.1" value={layer.length}
          onChange={e => { const n = e.target.valueAsNumber; if (n >= 0.04) onPatch({ length: round(n) }, "length"); }} /></label>
    </div>
    {layer.kind !== "group" && layer.kind !== "adjust" && <div className="studio-pair">{num("x", 0.5, "0.01")}{num("y", 0.5, "0.01")}</div>}
    {num("opacity", 1, "0.05")}
    {layer.kind==="shape"&&<div className="studio-pair">
      {(["w","h"] as const).map(key=><label key={key}>{control(key==="w"?"maskWidth":"maskHeight")}
        <input className="input" type="number" min=".01" max="4" step=".01" value={layer[key]??.5}
          onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&n>=.01&&n<=4)onPatch({[key]:round(n)},key);}}/>
      </label>)}
      <label>{control("maskRotation")}
        <input className="input" type="number" min="-3600" max="3600" step="1" value={layer.rotation??0}
          onChange={e=>{const n=e.target.valueAsNumber;if(Number.isFinite(n)&&Math.abs(n)<=3600)onPatch({rotation:round(n)},"rotation");}}/>
      </label>
    </div>}
    {(layer.kind === "text" || layer.kind === "solid") && <ColorField label={tr("studio.gfx.color")} value={layer.color} brand={story.brand} onChange={color => onPatch({ color }, "color")} />}
    {layer.kind === "shape" && layer.fill !== "none" && <ColorField label={tr("studio.gfx.fill")} value={layer.fill} brand={story.brand} onChange={fill => onPatch({ fill }, "fill")} />}
  </>;
}

const layerLabel = (l: StudioLayer) => l.preset ? say(`studio.gfx.preset.${l.preset.id}`)
  : l.kind === "text" && l.text ? l.text.slice(0, 40) : tr(`studio.gfx.kind.${l.kind}`);

/**
 * « Graphismes »: the gallery of animated presets by category, the motion layers of the film with their settings,
 * the looks of the film, of the selected picture layer and of the selected motion layer, and the three brand colours.
 * Every change goes through the same project format, so the preview, the bot and the export see the same thing.
 */
export function StudioGraphics({ story, time, editable, busy, clipId, onChange, onSeek }: {
  story: Story; time: number; editable: boolean; busy: boolean; clipId?: string; onChange: Change; onSeek: (t: number) => void;
}) {
  useLocale();
  const [category, setCategory] = useState<PresetCategory>("titles");
  const [chosen, setChosen] = useState("");
  const [note, setNote] = useState("");
  const total = duration(story), layers = story.layers ?? [];
  const selected = layers.find(l => l.id === chosen);
  const safe = safeAreaOf(story.platform);
  const disabled = !editable || busy;
  /** Applies a change only when the project stays valid (else says why, and nothing changes). */
  const apply = (next: Story, tag?: string) => {
    if (!validStory(next)) { setNote(tr("studio.gfx.invalid")); return false; }
    setNote(""); onChange(next, tag); return true;
  };
  const add = (preset: MotionPreset) => {
    const length = Math.min(preset.length, total);
    if (length < preset.enter + preset.exit + 0.2) { setNote(tr("studio.gfx.noRoom")); return; }
    const id = freshId(layers, "g");
    const built = buildPreset({ id: preset.id, start: round(Math.max(0, Math.min(time, total - length))), length }, id, safe);
    if ("error" in built) { setNote(built.error); return; }
    if (apply(withLayers(story, [...layers, ...built.layers]))) setChosen(id);
  };
  /** Rebuilds a preset group in place (same spot in the list, same id), from its new placement. */
  const rebuild = (group: StudioLayer, p: PresetPlacement, tag: string) => {
    const built = buildPreset(p, group.id, safe);
    if ("error" in built) { setNote(built.error); return; }
    const family = layerFamily(layers, group.id), at = layers.findIndex(l => l.id === group.id);
    const rest = layers.filter(l => !family.has(l.id));
    const before = layers.slice(0, at).filter(l => !family.has(l.id)).length;
    apply(withLayers(story, [...rest.slice(0, before), ...built.layers, ...rest.slice(before)]), "gfx:" + group.id + ":" + tag);
  };
  const patchLayer = (layer: StudioLayer, p: Partial<StudioLayer>, tag: string) => {
    const next = { ...layer, ...p };
    for (const key of Object.keys(p) as (keyof StudioLayer)[]) if (next[key] === undefined) delete next[key];
    apply(withLayers(story, layers.map(l => l.id === layer.id ? next : l)), "gfx:" + layer.id + ":" + tag);
  };
  const removeLayer = (layer: StudioLayer) => {
    const family = layerFamily(layers, layer.id);
    if (apply(withLayers(story, layers.filter(l => !family.has(l.id)).map(l=>l.mask&&family.has(l.mask)?without(without(without(l,"mask"),"maskInvert"),"maskFeather"):l)))) setChosen("");
  };
  const maskOptions=selected&&!layers.some(l=>l.mask===selected.id)
    ?layers.filter(l=>l.id!==selected.id&&l.parent===selected.parent&&l.kind==="shape"&&!l.off&&!l.mask)
    :[];
  const createMask=()=>{
    if(!selected||selected.mask||selected.kind==="adjust"||layers.some(l=>l.mask===selected.id))return;
    const id=freshId(layers,"mask");
    const mask:StudioLayer={id,kind:"shape",shape:"ellipse",start:selected.start,length:selected.length,x:.5,y:.5,w:.5,h:.5,fill:"#ffffff",...(selected.parent?{parent:selected.parent}:{})};
    apply(withLayers(story,[...layers.map(l=>l.id===selected.id?{...l,mask:id}:l),mask]));
  };
  const clip = clipId ? story.clips?.find(c => c.id === clipId && c.kind === "visual") : undefined;
  const top = layers.filter(l => !l.parent);
  const brand = story.brand ?? defaultBrand;

  return <div className="studio-panel studio-gfx">
    {note && <p className="studio-gfx-note" role="status">{note}</p>}
    {editable && <fieldset className="studio-panel-group" disabled={disabled}>
      <legend>{tr("studio.gfx.presets")}</legend>
      <div className="studio-gfx-cats" role="radiogroup" aria-label={tr("studio.gfx.categories")}>
        {presetCategories.map(c => <button key={c} type="button" role="radio" aria-checked={category === c} className="studio-gfx-cat"
          onClick={() => setCategory(c)}>{tr(`studio.gfx.category.${c}`)}</button>)}
      </div>
      <div className="studio-gfx-grid">
        {motionPresets.filter(p => p.category === category).map(p => <button key={p.id} type="button" className="studio-gfx-card"
          aria-label={tr("studio.gfx.addPreset", { name: say(`studio.gfx.preset.${p.id}`) })} onClick={() => add(p)}>
          <PresetThumb preset={p} story={story} /><span>{say(`studio.gfx.preset.${p.id}`)}</span>
        </button>)}
      </div>
      <p className="studio-picker-hint">{tr("studio.gfx.addHint")}</p>
    </fieldset>}
    <fieldset className="studio-panel-group" disabled={busy}>
      <legend>{tr("studio.gfx.layers")}</legend>
      {top.length === 0 ? <p className="studio-picker-hint">{tr("studio.gfx.noLayers")}</p>
        : <ul className="studio-gfx-list">
          {top.map(l => <li key={l.id}>
            <button type="button" aria-pressed={chosen === l.id} onClick={() => { setChosen(chosen === l.id ? "" : l.id); onSeek(l.start + Math.min(l.length / 2, 1.2)); }}>
              <span>{layerLabel(l)}</span><small>{l.start.toFixed(1)} s → {(l.start + l.length).toFixed(1)} s</small>
            </button>
          </li>)}
        </ul>}
    </fieldset>
    {selected && <fieldset className="studio-panel-group" disabled={disabled}>
      <legend>{layerLabel(selected)}</legend>
      {selected.preset
        ? <PresetSettings story={story} group={selected} total={total} onRebuild={(p, tag) => rebuild(selected, p, tag)} />
        : <LayerSettings story={story} layer={selected} onPatch={(p, tag) => patchLayer(selected, p, tag)} />}
      {selected.kind!=="adjust"&&!layers.some(l=>l.mask===selected.id)&&<>
        <label>{control("maskSelect")}
          <select className="input" value={selected.mask??""} onChange={e=>patchLayer(selected,e.target.value?{mask:e.target.value}:{mask:undefined,maskInvert:undefined,maskFeather:undefined},"mask")}>
            <option value="">{control("maskNone")}</option>
            {selected.mask&&!maskOptions.some(l=>l.id===selected.mask)&&<option value={selected.mask}>{selected.mask}</option>}
            {maskOptions.map(l=><option key={l.id} value={l.id}>{layerLabel(l)} · {l.id}</option>)}
          </select>
        </label>
        {!selected.mask&&<button type="button" className="btn btn-small" onClick={createMask}>{control("maskCreate")}</button>}
        {selected.mask&&<>
          <label className="studio-check"><input type="checkbox" checked={!!selected.maskInvert} onChange={e=>patchLayer(selected,{maskInvert:e.target.checked?true:undefined},"maskInvert")} />{control("maskInvert")}</label>
          <label>{control("maskFeather")} · {Math.round((selected.maskFeather??0)*100)}%
            <input type="range" min="0" max=".1" step=".005" value={selected.maskFeather??0} onChange={e=>patchLayer(selected,{maskFeather:e.target.valueAsNumber||undefined},"maskFeather")} />
          </label>
        </>}
      </>}
      <div className="studio-actions">
        {selected.preset && <button type="button" className="btn btn-small" title={tr("studio.gfx.breakHint")}
          onClick={() => patchLayer(selected, { preset: undefined }, "break")}>{tr("studio.gfx.breakApart")}</button>}
        <button type="button" className="btn btn-small" onClick={() => removeLayer(selected)}>{tr("studio.gfx.delete")}</button>
      </div>
    </fieldset>}
    {selected && editable && selected.kind !== "group" && <EffectsEditor key={"layer:"+selected.id} revision={story} legend={tr("studio.gfx.effects.layer")} list={selected.effects ?? []}
      onLayer={selected.kind === "text" || selected.kind === "shape"} disabled={disabled}
      onChange={(list, tag) => apply(withLayers(story, layers.map(l => l.id === selected.id ? withEffects(l, list) : l)), tag && "gfx:" + selected.id + ":" + tag)} />}
    {clip && editable && <EffectsEditor key={"clip:"+clip.id} revision={story} legend={tr("studio.gfx.effects.clip", { name: clip.name })} list={clip.effects ?? []} onLayer={false} disabled={disabled}
      onChange={(list, tag) => apply({ ...story, clips: story.clips!.map(c => c.id === clip.id ? withEffects(c, list) : c) }, tag && "clipfx:" + clip.id + ":" + tag)} />}
    {editable && <EffectsEditor revision={story} legend={tr("studio.gfx.effects.film")} list={story.effects ?? []} onLayer={false} disabled={disabled}
      onChange={(list, tag) => apply(withEffects(story, list), tag && "filmfx:" + tag)} />}
    {editable && <fieldset className="studio-panel-group" disabled={disabled}>
      <legend>{tr("studio.gfx.brand")}</legend>
      <div className="studio-gfx-brand">
        {brand.colors.map((c, i) => <label key={i}><input type="color" value={c} onChange={e => {
          const colors = [...brand.colors] as StudioBrand["colors"]; colors[i] = e.target.value;
          apply({ ...story, brand: { colors } }, "brand:" + i);
        }} /><span>{say(`studio.gfx.brand.${i + 1}`)}</span></label>)}
      </div>
      <p className="studio-picker-hint">{tr("studio.gfx.brandHint")}</p>
    </fieldset>}
  </div>;
}
