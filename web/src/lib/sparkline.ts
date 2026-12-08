/** Small charts of the dashboard cards (components/BotCards.tsx): pure helpers, tested in web/scripts/bot-cards.test.mjs. */

/** Points of a small chart → an SVG path in a `w`×`h` box (2 px inner margin). Pure, for the tests. */
export function sparkPath(points: number[], w: number, h: number): string {
  if (points.length < 2) return "";
  const min = Math.min(...points), max = Math.max(...points);
  const span = max - min || 1;
  const x = (i: number) => 2 + (i * (w - 4)) / (points.length - 1);
  const y = (v: number) => (max === min ? h / 2 : 2 + (h - 4) * (1 - (v - min) / span));
  return points.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(" ");
}

/** Bar heights (px) for the points in a box `h` px tall (2 px margins), from zero when every point is on one side of it. */
export function sparkBars(points: number[], h: number): number[] {
  const lo = Math.min(0, ...points), hi = Math.max(0, ...points);
  const span = hi - lo || 1;
  return points.map((v) => Math.max(1, ((v - lo) / span) * (h - 4)));
}
