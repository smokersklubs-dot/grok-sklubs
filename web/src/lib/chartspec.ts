/**
 * « Graphiques dans les réponses » (docs/GRAPHIQUES.md): a bot writes a chart as data in a fenced block
 *
 *     ```chart
 *     { "type": "bar", "title": "Ventes", "labels": ["Lun", "Mar"], "series": [{ "name": "€", "values": [120, 180] }] }
 *     ```
 *
 * and the web chat draws it (components/ChatChart.tsx). This module is pure (no React, no DOM): it finds the blocks in
 * a message and checks one block's JSON. Anything it refuses comes back with a reason; the chat then shows the raw block
 * and a small notice, never a crash. Types: line, bar, pie, donut, gantt.
 */

export type ChartType = "line" | "bar" | "pie" | "donut" | "gantt";
export interface ChartSeries { name: string; values: number[] }
export interface GanttTask { name: string; start: number; end: number; startText: string; endText: string; done: boolean }
export type ChartSpec =
  | { type: "line" | "bar"; title: string; x: string; y: string; unit: string; source: string; labels: string[]; series: ChartSeries[] }
  | { type: "pie" | "donut"; title: string; unit: string; source: string; labels: string[]; values: number[] }
  | { type: "gantt"; title: string; source: string; tasks: GanttTask[] };

export const CHART_LIMITS = { title: 120, text: 60, labels: 24, series: 4, slices: 8, tasks: 20, chars: 8000, spanDays: 3 * 366 } as const;

/** Why a block was refused: a key of the web dictionary (chart.err.*) and its values. */
export interface ChartError { code: "json" | "type" | "labels" | "series" | "values" | "slices" | "tasks" | "dates" | "size"; detail?: string }
export type ChartResult = { ok: ChartSpec } | { error: ChartError };

/** A piece of a message: plain Markdown, or the text of one ```chart block. */
export type Segment = { kind: "md"; text: string } | { kind: "chart"; source: string };

const OPEN = /^ {0,3}(`{3,}|~{3,})\s*chart\s*$/i;
/** The line that closes a fence opened with `fence` (same character, at least as many). */
const closer = (fence: string) => new RegExp(`^ {0,3}${fence[0] === "~" ? "~" : "`"}{${fence.length},}\\s*$`);

/** Splits a message into Markdown and ```chart blocks. A block that is never closed (still streaming) stays Markdown. */
export function splitCharts(text: string): Segment[] {
  if (!/(`{3,}|~{3,})\s*chart/i.test(text)) return [{ kind: "md", text }];
  const lines = text.split("\n");
  const out: Segment[] = [];
  let md: string[] = [];
  let inOther: RegExp | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (inOther) { md.push(line); if (inOther.test(line)) inOther = null; continue; }
    const open = OPEN.exec(line);
    if (open) {
      const fence = open[1];
      const close = closer(fence);
      let j = i + 1;
      while (j < lines.length && !close.test(lines[j])) j++;
      if (j < lines.length) {
        if (md.length) out.push({ kind: "md", text: md.join("\n") });
        md = [];
        out.push({ kind: "chart", source: lines.slice(i + 1, j).join("\n") });
        i = j;
        continue;
      }
    }
    const other = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (other) inOther = closer(other[1]);
    md.push(line);
  }
  if (md.length) out.push({ kind: "md", text: md.join("\n") });
  return out.filter((s) => s.kind === "chart" || s.text.trim());
}

const str = (v: unknown, n: number): string => {
  const s = (typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" ? v : "").replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return s.length > n ? s.slice(0, n - 1) + "…" : s;
};
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v.replace(",", ".")) : NaN;
  return Number.isFinite(n) && Math.abs(n) < 1e15 ? n : null;
};
const DAY = 86_400_000;
/** "2026-12-07" → UTC midnight (ms), or null. */
export function isoDay(v: unknown): number | null {
  const m = typeof v === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(v.trim()) : null;
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const d = new Date(t);
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t : null;
}

/** Checks one ```chart block: exactly what the chat may draw, or why not. */
export function parseChart(source: string): ChartResult {
  if (source.length > CHART_LIMITS.chars) return { error: { code: "size" } };
  let raw: unknown;
  try { raw = JSON.parse(source); } catch { return { error: { code: "json" } }; }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: { code: "json" } };
  const a = raw as Record<string, unknown>;
  const type = String(a.type ?? a.kind ?? "").toLowerCase();
  const title = str(a.title, CHART_LIMITS.title);
  const source_ = str(a.source, CHART_LIMITS.title);
  const unit = str(a.unit, 12);
  if (type === "gantt") {
    const list = Array.isArray(a.tasks) ? a.tasks : [];
    if (!list.length || list.length > CHART_LIMITS.tasks) return { error: { code: "tasks", detail: String(CHART_LIMITS.tasks) } };
    const tasks: GanttTask[] = [];
    for (const [i, t] of list.entries()) {
      const o = (t && typeof t === "object" ? t : {}) as Record<string, unknown>;
      const start = isoDay(o.start), end = isoDay(o.end ?? o.start);
      if (start === null || end === null || end < start) return { error: { code: "dates", detail: String(i + 1) } };
      tasks.push({ name: str(o.name ?? o.label, CHART_LIMITS.text) || `#${i + 1}`, start, end: end + DAY, startText: String(o.start).trim(), endText: String(o.end ?? o.start).trim(), done: o.done === true });
    }
    const span = (Math.max(...tasks.map((t) => t.end)) - Math.min(...tasks.map((t) => t.start))) / DAY;
    if (span > CHART_LIMITS.spanDays) return { error: { code: "dates", detail: "span" } };
    return { ok: { type: "gantt", title, source: source_, tasks } };
  }
  if (type !== "line" && type !== "bar" && type !== "pie" && type !== "donut") return { error: { code: "type" } };
  const labels = (Array.isArray(a.labels) ? a.labels : []).map((l) => str(l, CHART_LIMITS.text));
  const max = type === "pie" || type === "donut" ? CHART_LIMITS.slices : CHART_LIMITS.labels;
  if (labels.length < 1 || labels.length > max) return { error: { code: type === "pie" || type === "donut" ? "slices" : "labels", detail: String(max) } };
  const rawSeries: unknown[] = Array.isArray(a.series) ? a.series : Array.isArray(a.values) ? [{ name: a.name ?? "", values: a.values }] : [];
  const series: ChartSeries[] = [];
  for (const [i, s] of rawSeries.slice(0, CHART_LIMITS.series + 1).entries()) {
    const o = (s && typeof s === "object" ? s : {}) as Record<string, unknown>;
    const values = (Array.isArray(o.values) ? o.values : Array.isArray(s) ? s : []).map(num);
    if (values.length !== labels.length || values.some((v) => v === null)) return { error: { code: "values", detail: String(labels.length) } };
    series.push({ name: str(o.name, CHART_LIMITS.text) || (rawSeries.length > 1 ? `#${i + 1}` : ""), values: values as number[] });
  }
  if (type === "pie" || type === "donut") {
    if (series.length !== 1) return { error: { code: "series", detail: "1" } };
    const values = series[0].values;
    if (values.some((v) => v < 0) || values.every((v) => v === 0)) return { error: { code: "values", detail: String(labels.length) } };
    return { ok: { type, title, unit, source: source_, labels, values } };
  }
  if (!series.length || series.length > CHART_LIMITS.series) return { error: { code: "series", detail: String(CHART_LIMITS.series) } };
  return { ok: { type, title, x: str(a.x ?? a.xLabel, CHART_LIMITS.text), y: str(a.y ?? a.yLabel, CHART_LIMITS.text), unit, source: source_, labels, series } };
}

/** A round top for the y axis (1, 2, 2.5 or 5 × a power of ten), and its ticks. */
export function niceScale(min: number, max: number, ticks = 4): { lo: number; hi: number; step: number; values: number[] } {
  const lo0 = Math.min(0, min), hi0 = Math.max(0, max);
  const range = hi0 - lo0 || Math.abs(hi0) || 1;
  const raw = range / ticks;
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? 10 * p;
  const lo = Math.floor(lo0 / step) * step, hi = Math.ceil(hi0 / step) * step || step;
  const values: number[] = [];
  for (let v = lo; v <= hi + step / 2; v += step) values.push(Math.round(v / step) * step);
  return { lo, hi, step, values };
}

/** Pie slices: start and end angles (radians, clockwise from the top) and the share of each value. */
export function pieSlices(values: number[]): { start: number; end: number; share: number }[] {
  const total = values.reduce((s, v) => s + v, 0) || 1;
  let at = 0;
  return values.map((v) => { const share = v / total; const s = { start: at * 2 * Math.PI, end: (at + share) * 2 * Math.PI, share }; at += share; return s; });
}

/** An SVG arc path for a slice (cx, cy, radius r, inner radius ri for a donut). */
export function arcPath(cx: number, cy: number, r: number, ri: number, start: number, end: number): string {
  if (end - start >= 2 * Math.PI - 1e-9) end = start + 2 * Math.PI - 1e-4;
  const pt = (rad: number, a: number) => `${(cx + rad * Math.sin(a)).toFixed(2)} ${(cy - rad * Math.cos(a)).toFixed(2)}`;
  const large = end - start > Math.PI ? 1 : 0;
  if (ri <= 0) return `M${cx} ${cy} L${pt(r, start)} A${r} ${r} 0 ${large} 1 ${pt(r, end)} Z`;
  return `M${pt(r, start)} A${r} ${r} 0 ${large} 1 ${pt(r, end)} L${pt(ri, end)} A${ri} ${ri} 0 ${large} 0 ${pt(ri, start)} Z`;
}
