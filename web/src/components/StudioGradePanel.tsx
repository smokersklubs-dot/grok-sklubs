import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { t as tr } from "../i18n";
import { cleanGrade, curveNames, gradeKeys, hueBands, wheelNames, type CurveName, type CurvePoint, type HueBand, type StudioGrade, type WheelName } from "../../../server/src/studioeffects";
import { parseCube } from "../../../server/src/studiolut";

type Tab = "basic" | "curves" | "hsl" | "wheels" | "lut";
const TABS: Tab[] = ["basic", "curves", "hsl", "wheels", "lut"];
const IDENTITY: CurvePoint[] = [[0, 0], [1, 1]];
const BAND_COLOR: Record<HueBand, string> = { red: "#e5393b", orange: "#f08a24", yellow: "#e8d53a", green: "#3fb950", aqua: "#2bc4c4", blue: "#3a6fe8", purple: "#8a4fe0", magenta: "#d93fb0" };
const CHANNEL_COLOR: Record<CurveName, string> = { master: "#e9eef5", r: "#ff6b6b", g: "#5bd16b", b: "#6b9bff" };
const MAX_POINTS = 8;

/** One curve on a square: drag a point, tap the line to add one, Delete or the button removes the chosen one. */
function CurveEditor({ points, color, label, onChange }: { points: CurvePoint[]; color: string; label: string; onChange: (points: CurvePoint[]) => void }) {
  const box = useRef<SVGSVGElement>(null);
  const [chosen, setChosen] = useState<number | null>(null);
  const dragging = useRef<number | null>(null);
  const S = 200, px = (v: number) => v * S, py = (v: number) => (1 - v) * S;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const at = (event: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return [clamp((event.clientX - r.left) / r.width), clamp(1 - (event.clientY - r.top) / r.height)] as const;
  };
  const move = (i: number, x: number, y: number) => {
    const last = points.length - 1;
    // The end points keep their input (0 and 1); the others stay between their neighbours.
    const nx = i === 0 ? 0 : i === last ? 1 : Math.min(points[i + 1][0] - 0.02, Math.max(points[i - 1][0] + 0.02, x));
    onChange(points.map((p, j) => j === i ? [nx, y] as CurvePoint : p));
  };
  const down = (event: PointerEvent<SVGElement>, i: number) => {
    event.stopPropagation(); event.currentTarget.setPointerCapture(event.pointerId);
    dragging.current = i; setChosen(i);
  };
  const drag = (event: PointerEvent<SVGElement>) => { if (dragging.current !== null) { const [x, y] = at(event); move(dragging.current, x, y); } };
  const add = (event: PointerEvent<SVGSVGElement>) => {
    if (points.length >= MAX_POINTS) return;
    const [x, y] = at(event);
    if (points.some(p => Math.abs(p[0] - x) < 0.04)) return;
    const next = [...points, [x, y] as CurvePoint].sort((a, b) => a[0] - b[0]);
    onChange(next); setChosen(next.findIndex(p => p[0] === x));
  };
  const remove = (i: number) => { if (i > 0 && i < points.length - 1) { onChange(points.filter((_, j) => j !== i)); setChosen(null); } };
  const key = (event: KeyboardEvent<SVGElement>, i: number) => {
    const step = event.shiftKey ? 0.1 : 0.02, [x, y] = points[i];
    if (event.key === "ArrowUp") move(i, x, clamp(y + step)); else if (event.key === "ArrowDown") move(i, x, clamp(y - step));
    else if (event.key === "ArrowRight") move(i, x + step, y); else if (event.key === "ArrowLeft") move(i, x - step, y);
    else if (event.key === "Delete" || event.key === "Backspace") remove(i);
    else return;
    event.preventDefault();
  };
  const path = points.map((p, i) => `${i ? "L" : "M"}${px(p[0])},${py(p[1])}`).join(" ");
  return <div className="studio-curve">
    <svg ref={box} viewBox={`0 0 ${S} ${S}`} className="studio-curve-box" role="group" aria-label={label} onPointerDown={add} onPointerMove={drag}
      onPointerUp={() => { dragging.current = null; }} onPointerCancel={() => { dragging.current = null; }}>
      <path d={`M0,${S} L${S},0`} className="studio-curve-diagonal" />
      {[0.25, 0.5, 0.75].map(v => <path key={v} d={`M${px(v)},0 V${S} M0,${py(v)} H${S}`} className="studio-curve-grid" />)}
      <path d={path} stroke={color} className="studio-curve-line" />
      {points.map((p, i) => <g key={i}>
        <circle cx={px(p[0])} cy={py(p[1])} r={16} className="studio-curve-hit" onPointerDown={e => down(e, i)} />
        <circle cx={px(p[0])} cy={py(p[1])} r={6} fill={color} className={"studio-curve-point" + (chosen === i ? " is-chosen" : "")} tabIndex={0} role="slider"
          aria-label={`${label} ${i + 1}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p[1] * 100)}
          onKeyDown={e => key(e, i)} onFocus={() => setChosen(i)} />
      </g>)}
    </svg>
    <div className="studio-curve-actions">
      <button type="button" className="btn btn-small" disabled={chosen === null || chosen === 0 || chosen === points.length - 1} onClick={() => chosen !== null && remove(chosen)}>{tr("studio.grade.curveRemove")}</button>
      <button type="button" className="btn btn-small" onClick={() => { onChange(IDENTITY); setChosen(null); }}>{tr("studio.grade.curveReset")}</button>
    </div>
  </div>;
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return <label><span>{label}</span><input type="range" min="-1" max="1" step="0.05" value={value} onChange={e => onChange(e.target.valueAsNumber)} /></label>;
}

/** The colour grade of an effect: basic sliders, curves, hue bands, wheels and a .cube LUT. Every change is a whole new grade. */
export function StudioGradePanel({ grade, onChange }: { grade: StudioGrade | undefined; onChange: (grade: StudioGrade, tag: string) => void }) {
  const [tab, setTab] = useState<Tab>("basic");
  const [curve, setCurve] = useState<CurveName>("master");
  const [band, setBand] = useState<HueBand>("red");
  const [error, setError] = useState("");
  const g = grade ?? {};
  const emit = (patch: StudioGrade, tag: string) => onChange(cleanGrade({ ...g, ...patch }), "grade-" + tag);
  const wheelPart = (name: WheelName, channel: "r" | "g" | "b" | "l", v: number) =>
    emit({ wheels: { ...g.wheels, [name]: { ...g.wheels?.[name], [channel]: v } } }, name + channel);
  const importLut = async (file: File | undefined) => {
    if (!file) return;
    setError("");
    try { const lut = parseCube(await file.text(), file.name.replace(/\.cube$/i, "")); emit({ lut: { ...lut, ...(g.lut?.amount !== undefined ? { amount: g.lut.amount } : {}) } }, "lut"); }
    catch { setError(tr("studio.grade.lutInvalid")); }
  };
  return <div className="studio-grade">
    <div className="studio-grade-tabs" role="tablist" aria-label={tr("studio.grade.tabs")}>
      {TABS.map(id => <button key={id} type="button" role="tab" aria-selected={tab === id} className={"studio-grade-tab" + (tab === id ? " is-on" : "")} onClick={() => setTab(id)}>{tr(`studio.grade.tab.${id}`)}</button>)}
    </div>
    {tab === "basic" && <div className="studio-grade-body">
      {gradeKeys.map(k => <Slider key={k} label={tr(`studio.grade.${k}`)} value={g[k] ?? 0} onChange={v => emit({ [k]: v }, k)} />)}
    </div>}
    {tab === "curves" && <div className="studio-grade-body">
      <div className="studio-grade-chips" role="group" aria-label={tr("studio.grade.curveChannel")}>
        {curveNames.map(n => <button key={n} type="button" aria-pressed={curve === n} className={"studio-grade-chip" + (curve === n ? " is-on" : "")} style={{ borderColor: CHANNEL_COLOR[n] }}
          onClick={() => setCurve(n)}>{tr(`studio.grade.curve.${n}`)}</button>)}
      </div>
      <CurveEditor key={curve} points={g.curves?.[curve] ?? IDENTITY} color={CHANNEL_COLOR[curve]} label={tr(`studio.grade.curve.${curve}`)}
        onChange={points => emit({ curves: { ...g.curves, [curve]: points } }, "curve-" + curve)} />
      <p className="studio-picker-hint">{tr("studio.grade.curveHint")}</p>
    </div>}
    {tab === "hsl" && <div className="studio-grade-body">
      <div className="studio-grade-chips" role="group" aria-label={tr("studio.grade.band")}>
        {hueBands.map(b => <button key={b} type="button" aria-pressed={band === b} aria-label={tr(`studio.grade.band.${b}`)} title={tr(`studio.grade.band.${b}`)}
          className={"studio-grade-chip studio-grade-dot" + (band === b ? " is-on" : "")} style={{ background: BAND_COLOR[b] }} onClick={() => setBand(b)} />)}
      </div>
      {(["h", "s", "l"] as const).map(k => <Slider key={k} label={`${tr(`studio.grade.band.${band}`)} · ${tr(`studio.grade.hsl.${k}`)}`} value={g.hsl?.[band]?.[k] ?? 0}
        onChange={v => emit({ hsl: { ...g.hsl, [band]: { ...g.hsl?.[band], [k]: v } } }, `hsl-${band}${k}`)} />)}
    </div>}
    {tab === "wheels" && <div className="studio-grade-body">
      {wheelNames.map(w => <fieldset key={w} className="studio-grade-wheel"><legend>{tr(`studio.grade.wheel.${w}`)}</legend>
        {(["r", "g", "b", "l"] as const).map(c => <Slider key={c} label={tr(`studio.grade.wheel.${c}`)} value={g.wheels?.[w]?.[c] ?? 0} onChange={v => wheelPart(w, c, v)} />)}
      </fieldset>)}
    </div>}
    {tab === "lut" && <div className="studio-grade-body">
      <label className="btn btn-small studio-grade-file">{tr("studio.grade.lutImport")}
        <input type="file" accept=".cube,text/plain" hidden onChange={e => { void importLut(e.target.files?.[0]); e.target.value = ""; }} />
      </label>
      {error && <p role="alert" className="studio-picker-hint">{error}</p>}
      {g.lut ? <>
        <p className="studio-picker-hint">{tr("studio.grade.lutName", { name: g.lut.name })}</p>
        <label><span>{tr("studio.grade.lutAmount")}</span>
          <input type="range" min="0" max="1" step="0.05" value={g.lut.amount ?? 1} onChange={e => emit({ lut: { ...g.lut!, amount: e.target.valueAsNumber } }, "lutamount")} /></label>
        <button type="button" className="btn btn-small" onClick={() => { const { lut: _lut, ...rest } = g; onChange(cleanGrade(rest), "grade-lutoff"); }}>{tr("studio.grade.lutRemove")}</button>
      </> : <p className="studio-picker-hint">{tr("studio.grade.lutNone")}</p>}
    </div>}
  </div>;
}
