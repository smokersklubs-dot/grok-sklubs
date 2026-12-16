/** Pure helpers of the indicator history (lib/kpiHistory.ts), tested in scripts/kpi-history.test.mjs. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The change since the last earlier day that has a value; null when there is none (no invented trend). */
export function kpiTrend(points: (number | null)[] | undefined): number | null {
  if (!points || points.length < 2) return null;
  const today = points[points.length - 1];
  if (today == null) return null;
  for (let i = points.length - 2; i >= 0; i--) if (points[i] != null) return today - (points[i] as number);
  return null;
}

/** SVG polyline points for a curve `w`×`h` (null where there are fewer than two known days). */
export function sparkPoints(points: (number | null)[] | undefined, w = 64, h = 22): string | null {
  if (!points) return null;
  const known = points.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] != null);
  if (known.length < 2) return null;
  const max = Math.max(...known.map((p) => p[1])), min = Math.min(...known.map((p) => p[1]));
  const span = max - min || 1, step = points.length > 1 ? w / (points.length - 1) : w;
  return known.map(([i, v]) => `${(i * step).toFixed(1)},${(h - 2 - ((v - min) / span) * (h - 4)).toFixed(1)}`).join(" ");
}

