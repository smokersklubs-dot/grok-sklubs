/**
 * V1-058 « Ressources par tâche terminée » (components/UsagePerTask.tsx), from GET /usage/per-task (server
 * usagepertask.ts): the small curve of a measure over 14 days, and how its trend reads. Tested in
 * web/scripts/usage-per-task.test.mjs.
 */
export interface Avg { value: number | null; n: number }
export type TaskKind = "routine" | "background" | "board";
export interface PerTaskWindow { tasks: number; kinds: Record<TaskKind, number>; time: Avg; cost: Avg; tokens: Avg }
export interface PerTaskDay { day: string; tasks: number; ms: number | null; usd: number | null; tokens: number | null }
export interface PerTaskReport {
  windowDays: number; minTasks: number; current: PerTaskWindow; previous: PerTaskWindow;
  trend: { time: number | null; cost: number | null; tokens: number | null }; days: PerTaskDay[];
}

/**
 * The curve's path in a w × h box: one point a day, evenly spaced, scaled to the highest value (0 at the bottom). A day
 * with nothing measured breaks the line (never drawn as 0); a point alone shows as a dot (a tiny segment, round caps).
 */
export function sparkPath(values: (number | null)[], w: number, h: number, pad = 2): string {
  const top = Math.max(0, ...values.filter((v): v is number => v !== null && Number.isFinite(v)));
  if (values.length === 0 || !values.some((v) => v !== null)) return "";
  const step = values.length > 1 ? (w - 2 * pad) / (values.length - 1) : 0;
  const y = (v: number) => (top > 0 ? pad + (h - 2 * pad) * (1 - v / top) : h - pad);
  const out: string[] = [];
  let open = false;
  values.forEach((v, i) => {
    if (v === null || !Number.isFinite(v)) { open = false; return; }
    const x = pad + i * step;
    const next = values[i + 1];
    if (!open) {
      out.push(`M${x.toFixed(1)} ${y(v).toFixed(1)}`);
      if (next === null || next === undefined) out.push(`h0.1`); // alone: a dot
    } else out.push(`L${x.toFixed(1)} ${y(v).toFixed(1)}`);
    open = true;
  });
  return out.join(" ");
}

/** How a change reads: within ±5 % it is « stable »; otherwise up or down, with the rounded percentage. */
export function trendOf(change: number | null): { dir: "up" | "down" | "flat"; percent: number } | null {
  if (change === null || !Number.isFinite(change)) return null;
  const percent = Math.round(Math.abs(change) * 100);
  return { dir: Math.abs(change) < 0.05 ? "flat" : change > 0 ? "up" : "down", percent };
}
