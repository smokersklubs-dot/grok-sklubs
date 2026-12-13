import { Component, useId, useMemo, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { useT, type Key } from "../i18n";
import { arcPath, niceScale, parseChart, pieSlices, type ChartError, type ChartSpec } from "../lib/chartspec";
import { bandAt, rowAt, sliceAt, stepTo, tipPlace } from "../lib/charthover";
import "./ChatChart.css";

/**
 * « Graphiques dans les réponses » (docs/GRAPHIQUES.md): a ```chart block of a bot's reply, drawn as our own SVG — line,
 * bar, pie or donut, and a simple Gantt timeline — in the companions' colours (--viz-1 … --viz-8). Accessible: a caption with the title, the SVG named by
 * a one-line summary, axis labels, and the same numbers in a table (« Voir les données », also read by screen readers).
 * Fits a 390 px wide screen (the SVG scales, the legend wraps, long labels are cut with the full text in the table).
 * A block that is not valid shows as it was written, with a small notice; a drawing error does the same, never a crash.
 * V1-052: a tooltip with the exact value (label, series, value) on hover, on a tap, and with the keyboard (Tab onto the
 * chart, then the arrows, Home, End; Escape closes it); a screen reader hears the same text (lib/charthover.ts).
 */

const fmt = (n: number, unit = "") => `${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}${unit ? (/^[%€$£]/.test(unit) ? "" : " ") + unit : ""}`;
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const W = 560, H = 280;
type XYSpec = Extract<ChartSpec, { type: "line" | "bar" }>;
type PieSpec = Extract<ChartSpec, { type: "pie" | "donut" }>;
const isXY = (s: ChartSpec): s is XYSpec => s.type === "line" || s.type === "bar";
const isPie = (s: ChartSpec): s is PieSpec => s.type === "pie" || s.type === "donut";

export function ChatChart({ source }: { source: string }) {
  const parsed = useMemo(() => parseChart(source), [source]);
  if ("error" in parsed) return <RawChart source={source} error={parsed.error} />;
  return <ChartGuard source={source}><ChartFigure spec={parsed.ok} /></ChartGuard>;
}

/** The block as the bot wrote it, with why it is not drawn. */
function RawChart({ source, error }: { source: string; error: ChartError }) {
  const t = useT();
  return (
    <div className="chat-chart-raw">
      <p className="chat-chart-notice" role="note">{t("chart.invalid", { why: t(`chart.err.${error.code}` as Key, { n: error.detail ?? "" }) })}</p>
      <pre><code>{"```chart\n" + source + "\n```"}</code></pre>
    </div>
  );
}

class ChartGuard extends Component<{ source: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: Error) { console.error("[chart]", e); }
  render() { return this.state.failed ? <RawChart source={this.props.source} error={{ code: "json" }} /> : this.props.children; }
}

function ChartFigure({ spec }: { spec: ChartSpec }) {
  const t = useT();
  const id = useId();
  const summary = summaryOf(spec, t);
  return (
    <figure className={`chat-chart is-${spec.type}`} aria-labelledby={`${id}-cap`}>
      <figcaption id={`${id}-cap`} className="chat-chart-title">{spec.title || t(`chart.kind.${spec.type}` as Key)}</figcaption>
      {isXY(spec) ? <XY spec={spec} summary={summary} /> : isPie(spec) ? <Pie spec={spec} summary={summary} /> : <Gantt spec={spec} summary={summary} />}
      <Legend spec={spec} />
      {spec.source && <p className="chat-chart-source">{t("chart.source", { source: spec.source })}</p>}
      <details className="chat-chart-data">
        <summary>{t("chart.data")}</summary>
        <DataTable spec={spec} />
      </details>
    </figure>
  );
}

function summaryOf(spec: ChartSpec, t: ReturnType<typeof useT>): string {
  const kind = t(`chart.kind.${spec.type}` as Key);
  if (spec.type === "gantt") return t("chart.sumGantt", { kind, title: spec.title, n: spec.tasks.length });
  if (isPie(spec)) return t("chart.sumPie", { kind, title: spec.title, n: spec.labels.length });
  return t("chart.sumXY", { kind, title: spec.title, n: spec.labels.length, s: spec.series.length });
}

function Svg({ summary, children, h = H }: { summary: string; children: ReactNode; h?: number }) {
  return <svg className="chat-chart-svg" viewBox={`0 0 ${W} ${h}`} role="img" aria-label={summary} preserveAspectRatio="xMidYMid meet">{children}</svg>;
}

/** One row of a tooltip: the series' colour, its name, the exact value. */
interface TipRow { k: number; name: string; value: string }
interface Tip { head: string; rows: TipRow[]; at: [number, number]; beside?: number }
const tipText = (tip: Tip, t: ReturnType<typeof useT>) => [tip.head, ...tip.rows.map((r) => (r.name ? t("chart.pair", { name: r.name, value: r.value }) : r.value))].join(" · ");

/**
 * The drawing with its tooltip (V1-052). The pointer is turned into drawing units (the SVG keeps its proportions), `hit`
 * says which item is there; a mouse shows it while it hovers, a tap shows it until another tap or a tap elsewhere.
 */
function Plot({ n, h = H, hit, active, setActive, tip, children }: { n: number; h?: number; hit: (vx: number, vy: number) => number | null; active: number | null; setActive: (i: number | null) => void; tip: Tip | null; children: ReactNode }) {
  const t = useT();
  const at = (e: PointerEvent<HTMLDivElement>) => {
    const svg = e.currentTarget.querySelector("svg")?.getBoundingClientRect();
    if (!svg || !svg.width || !svg.height) return null;
    return hit(((e.clientX - svg.left) / svg.width) * W, ((e.clientY - svg.top) / svg.height) * h);
  };
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = stepTo(active, e.key, n);
    if (next === undefined) return;
    e.preventDefault();
    setActive(next);
  };
  const place = tip ? tipPlace(tip.at[0], tip.at[1], W, h, tip.beside) : null;
  return (
    <div className="chat-chart-plot" tabIndex={0} role="group" aria-label={t("chart.explore")} onKeyDown={onKey}
      onFocus={(e) => { if (active === null && e.target === e.currentTarget && !e.currentTarget.matches(":hover")) setActive(0); }}
      onBlur={() => setActive(null)}
      onPointerMove={(e) => { if (e.pointerType === "mouse") setActive(at(e)); }}
      onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}
      onPointerDown={(e) => { if (e.pointerType !== "mouse") { const i = at(e); setActive(i === active ? null : i); } }}>
      {children}
      {tip && place && (
        <div className={`chat-chart-tip is-${place.h} is-${place.v}`} style={{ left: `${place.left}%`, top: `${place.top}%` }} aria-hidden="true">
          <p className="chat-chart-tip-head">{tip.head}</p>
          {tip.rows.map((r) => <p key={r.k} className={`chat-chart-tip-row c${r.k}`}><span className="chat-chart-swatch" />{r.name && <span className="chat-chart-tip-name">{r.name}</span>}<strong>{r.value}</strong></p>)}
        </div>
      )}
      <p className="sr-only" aria-live="polite">{tip ? tipText(tip, t) : ""}</p>
    </div>
  );
}

function XY({ spec, summary }: { spec: Extract<ChartSpec, { type: "line" | "bar" }>; summary: string }) {
  const all = spec.series.flatMap((s) => s.values);
  const sc = niceScale(Math.min(...all), Math.max(...all));
  const L = 56, R = 12, T = 12, B = spec.x ? 52 : 34;
  const pw = W - L - R, ph = H - T - B;
  const y = (v: number) => T + ph * (1 - (v - sc.lo) / (sc.hi - sc.lo || 1));
  const n = spec.labels.length;
  const band = pw / n;
  const x = (i: number) => L + band * (i + 0.5);
  const every = Math.max(1, Math.ceil(n / 8));
  const bw = Math.min(36, (band * 0.75) / spec.series.length);
  const t = useT();
  const [active, setActive] = useState<number | null>(null);
  const tip: Tip | null = active === null ? null : {
    head: spec.x ? t("chart.pair", { name: spec.x, value: spec.labels[active] }) : spec.labels[active],
    rows: spec.series.map((s, k) => ({ k, name: s.name || (spec.series.length > 1 ? "" : spec.y || t("chart.col.value")), value: fmt(s.values[active], spec.unit) })),
    at: [x(active), T + 4], beside: band / 2, // next to the column, never over its bars
  };
  return (
    <>{(spec.y || spec.unit) && <p className="chat-chart-yname" aria-hidden="true">{spec.y || spec.unit}</p>}
    <Plot n={n} hit={(vx) => bandAt(vx, L, band, n)} active={active} setActive={setActive} tip={tip}>
    <Svg summary={summary}>
      <g aria-hidden="true">
        {active !== null && (spec.type === "bar" ? <rect className="chat-chart-hl" x={L + band * active} y={T} width={band} height={ph} rx={3} /> : <line className="chat-chart-guide" x1={x(active)} x2={x(active)} y1={T} y2={T + ph} />)}
        {sc.values.map((v) => <g key={v}><line className="chat-chart-grid" x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text className="chat-chart-tick" x={L - 6} y={y(v) + 4} textAnchor="end">{fmt(v)}</text></g>)}
        <line className="chat-chart-axis" x1={L} x2={W - R} y1={y(Math.max(sc.lo, 0))} y2={y(Math.max(sc.lo, 0))} />
        {spec.labels.map((l, i) => (i % every === 0 ? <text key={i} className="chat-chart-tick" x={x(i)} y={T + ph + 18} textAnchor="middle">{cut(l, 12)}</text> : null))}
        {spec.x && <text className="chat-chart-axislabel" x={L + pw / 2} y={H - 8} textAnchor="middle">{spec.x}</text>}
        {(spec.y || spec.unit) && <text className="chat-chart-axislabel is-y" x={14} y={T + ph / 2} textAnchor="middle" transform={`rotate(-90 14 ${T + ph / 2})`}>{spec.y || spec.unit}</text>}
        {spec.type === "bar"
          ? spec.series.map((s, k) => s.values.map((v, i) => { const top = y(Math.max(v, 0)), bot = y(Math.min(v, 0)); return <rect key={`${k}-${i}`} className={`chat-chart-fill c${k}${active !== null && i !== active ? " is-dim" : ""}`} x={x(i) - (bw * spec.series.length) / 2 + k * bw} y={top} width={Math.max(1, bw - 2)} height={Math.max(1, bot - top)} rx={2} />; }))
          : spec.series.map((s, k) => (
            <g key={k}>
              <path className={`chat-chart-line c${k}`} d={s.values.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ")} />
              {s.values.map((v, i) => (n <= 24 || i === active ? <circle key={i} className={`chat-chart-dot c${k}${i === active ? " is-active" : ""}`} cx={x(i)} cy={y(v)} r={i === active ? 5 : 3} /> : null))}
            </g>
          ))}
      </g>
    </Svg></Plot></>
  );
}

function Pie({ spec, summary }: { spec: Extract<ChartSpec, { type: "pie" | "donut" }>; summary: string }) {
  const slices = pieSlices(spec.values);
  const cx = W / 2, cy = H / 2, r = H / 2 - 14, inner = spec.type === "donut" ? r * 0.58 : 0;
  const [active, setActive] = useState<number | null>(null);
  const tip: Tip | null = active === null ? null : (() => {
    const s = slices[active], a = (s.start + s.end) / 2, rr = r * 0.92; // on the slice's outer edge: the tip opens outwards
    const share = spec.unit === "%" ? "" : ` · ${Math.round(s.share * 1000) / 10} %`; // a value already in % is not repeated
    return { head: spec.labels[active], rows: [{ k: active, name: "", value: `${fmt(spec.values[active], spec.unit)}${share}` }], at: [cx + rr * Math.sin(a), cy - rr * Math.cos(a)] as [number, number] };
  })();
  return (
    <Plot n={slices.length} hit={(vx, vy) => sliceAt(vx, vy, cx, cy, r, inner, slices)} active={active} setActive={setActive} tip={tip}>
    <Svg summary={summary}>
      <g aria-hidden="true">
        {slices.map((s, i) => <path key={i} className={`chat-chart-fill c${i}${active === null ? "" : i === active ? " is-active" : " is-dim"}`} d={arcPath(cx, cy, r, inner, s.start, s.end)} />)}
        {slices.map((s, i) => { if (s.share < 0.06) return null; const a = (s.start + s.end) / 2, rr = spec.type === "donut" ? r * 0.79 : r * 0.62; return <text key={`t${i}`} className={`chat-chart-slice-label c${i}`} x={cx + rr * Math.sin(a)} y={cy - rr * Math.cos(a) + 5} textAnchor="middle">{Math.round(s.share * 100)} %</text>; })}
      </g>
    </Svg></Plot>
  );
}

function Gantt({ spec, summary }: { spec: Extract<ChartSpec, { type: "gantt" }>; summary: string }) {
  const lo = Math.min(...spec.tasks.map((x) => x.start)), hi = Math.max(...spec.tasks.map((x) => x.end));
  const row = 26, top = 26, L = 150, R = 12;
  const h = top + spec.tasks.length * row + 8;
  const pw = W - L - R;
  const x = (ms: number) => L + (pw * (ms - lo)) / (hi - lo || 1);
  const days = (hi - lo) / 86_400_000;
  const ticks: number[] = [];
  const d = new Date(lo);
  if (days > 75) { d.setUTCDate(1); for (; d.getTime() <= hi; d.setUTCMonth(d.getUTCMonth() + 1)) if (d.getTime() >= lo) ticks.push(d.getTime()); }
  else { const stepDays = days > 21 ? 7 : days > 8 ? 2 : 1; for (let ms = lo; ms <= hi; ms += stepDays * 86_400_000) ticks.push(ms); }
  const tickText = (ms: number) => new Date(ms).toLocaleDateString(undefined, days > 75 ? { month: "short", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  const every = Math.max(1, Math.ceil(ticks.length / 6));
  const t = useT();
  const [active, setActive] = useState<number | null>(null);
  const cur = active === null ? null : spec.tasks[active];
  const tip: Tip | null = !cur || active === null ? null : {
    head: cur.done ? `${cur.name} (${t("chart.done")})` : cur.name,
    rows: [{ k: cur.done ? 1 : 0, name: "", value: `${cur.startText} → ${cur.endText}` }],
    at: [(x(cur.start) + x(cur.end)) / 2, top + active * row + 5],
  };
  return (
    <Plot n={spec.tasks.length} h={h} hit={(_, vy) => rowAt(vy, top, row, spec.tasks.length)} active={active} setActive={setActive} tip={tip}>
    <Svg summary={summary} h={h}>
      <g aria-hidden="true">
        {active !== null && <rect className="chat-chart-hl" x={4} y={top + active * row} width={W - 8} height={row} rx={3} />}
        {ticks.map((ms, i) => <g key={ms}><line className="chat-chart-grid" x1={x(ms)} x2={x(ms)} y1={top - 6} y2={h - 6} />{i % every === 0 && <text className="chat-chart-tick" x={x(ms) + 3} y={14}>{tickText(ms)}</text>}</g>)}
        {spec.tasks.map((task, i) => (
          <g key={i}>
            <text className="chat-chart-tick is-task" x={L - 8} y={top + i * row + row / 2 + 4} textAnchor="end">{cut(task.name, 18)}</text>
            <rect className={`chat-chart-fill ${task.done ? "c1" : "c0"}`} x={x(task.start)} y={top + i * row + 5} width={Math.max(3, x(task.end) - x(task.start))} height={row - 10} rx={3} />
          </g>
        ))}
      </g>
    </Svg></Plot>
  );
}

function Legend({ spec }: { spec: ChartSpec }) {
  const t = useT();
  const items = isPie(spec)
    ? spec.labels.map((l, i) => ({ name: `${l} · ${fmt(spec.values[i], spec.unit)}`, k: i }))
    : spec.type === "gantt" ? (spec.tasks.some((x) => x.done) ? [{ name: t("chart.todo"), k: 0 }, { name: t("chart.done"), k: 1 }] : [])
    : spec.series.length > 1 || spec.series[0].name ? spec.series.map((s, i) => ({ name: s.name, k: i })) : [];
  if (!items.length) return null;
  return <ul className="chat-chart-legend" aria-hidden="true">{items.map((it) => <li key={it.k}><span className={`chat-chart-swatch c${it.k}`} />{it.name}</li>)}</ul>;
}

function DataTable({ spec }: { spec: ChartSpec }) {
  const t = useT();
  if (spec.type === "gantt") {
    return (
      <div className="md-table"><table>
        <thead><tr><th scope="col">{t("chart.col.task")}</th><th scope="col">{t("chart.col.start")}</th><th scope="col">{t("chart.col.end")}</th></tr></thead>
        <tbody>{spec.tasks.map((x, i) => <tr key={i}><th scope="row">{x.name}{x.done ? ` (${t("chart.done")})` : ""}</th><td>{x.startText}</td><td>{x.endText}</td></tr>)}</tbody>
      </table></div>
    );
  }
  if (isPie(spec)) {
    const total = spec.values.reduce((s, v) => s + v, 0) || 1;
    return (
      <div className="md-table"><table>
        <thead><tr><th scope="col">{t("chart.col.label")}</th><th scope="col">{t("chart.col.value")}</th><th scope="col">%</th></tr></thead>
        <tbody>{spec.labels.map((l, i) => <tr key={i}><th scope="row">{l}</th><td>{fmt(spec.values[i], spec.unit)}</td><td>{Math.round((spec.values[i] / total) * 1000) / 10}</td></tr>)}</tbody>
      </table></div>
    );
  }
  return (
    <div className="md-table"><table>
      <thead><tr><th scope="col">{spec.x || t("chart.col.label")}</th>{spec.series.map((s, i) => <th key={i} scope="col">{s.name || spec.y || t("chart.col.value")}</th>)}</tr></thead>
      <tbody>{spec.labels.map((l, i) => <tr key={i}><th scope="row">{l}</th>{spec.series.map((s, k) => <td key={k}>{fmt(s.values[i], spec.unit)}</td>)}</tr>)}</tbody>
    </table></div>
  );
}
