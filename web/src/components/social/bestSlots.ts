/**
 * Social Studio — « meilleurs créneaux »: the hours of the week when the owner's own published posts did best, measured
 * from the metrics the networks returned (likes, comments, shares, saves, clicks…; views or reach only when a network
 * gives nothing else). Nothing is invented: below MIN_MEASURED measured publications in the window there is no
 * suggestion, and the calendar says so. Pure, so it is tested on its own (scripts/best-slots.test.mjs).
 */
export interface SlotDelivery { status: string; publishedAt: number | null; metrics: Record<string, number> | null }
export interface SlotPost { scheduledAt: string | null; deliveries: SlotDelivery[] }
export interface BestSlot { day: number; hour: number; score: number; count: number }
export interface BestSlots { slots: BestSlot[]; measured: number; enough: boolean }

export const MIN_MEASURED = 5;
const WINDOW_MS = 90 * 24 * 3600_000;
const ACTION = /like|comment|share|repost|retweet|reaction|engag|click|save|reply|quote/i;
const AUDIENCE = /view|impression|reach|play/i;

/** One delivery's score: actions people took; audience size only when the network reports no action (weighted down). */
export function scoreOf(m: Record<string, number> | null): number | null {
  if (!m) return null;
  let act = 0, aud = 0, hasAct = false, hasAud = false;
  for (const [k, v] of Object.entries(m)) {
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0) continue;
    if (ACTION.test(k)) { act += v; hasAct = true; } else if (AUDIENCE.test(k)) { aud = Math.max(aud, v); hasAud = true; }
  }
  if (hasAct) return act;
  return hasAud ? aud / 100 : null;
}

/** Monday = 0 … Sunday = 6, as the calendar lays out a week. */
export const weekday = (d: Date) => (d.getDay() + 6) % 7;

export function bestSlots(posts: SlotPost[], now = Date.now(), top = 3): BestSlots {
  const cells = new Map<string, { day: number; hour: number; total: number; count: number }>();
  let measured = 0;
  let samples = 0;
  for (const p of posts) {
    const perSlot = new Map<string, { day: number; hour: number; total: number; count: number }>();
    for (const d of p.deliveries) {
      if (d.status !== "published") continue;
      const at = d.publishedAt ?? (p.scheduledAt ? Date.parse(p.scheduledAt) : NaN);
      if (!Number.isFinite(at) || at > now || now - at > WINDOW_MS) continue;
      const s = scoreOf(d.metrics);
      if (s === null) continue;
      const when = new Date(at), key = `${weekday(when)}-${when.getHours()}`;
      const c = perSlot.get(key) ?? { day: weekday(when), hour: when.getHours(), total: 0, count: 0 };
      c.total += s; c.count++; perSlot.set(key, c);
    }
    if (perSlot.size) measured++;
    for (const [key, slot] of perSlot) {
      const c = cells.get(key) ?? { day: slot.day, hour: slot.hour, total: 0, count: 0 };
      c.total += slot.total / slot.count; c.count++; samples++; cells.set(key, c);
    }
  }
  if (measured < MIN_MEASURED) return { slots: [], measured, enough: false };
  const mean = [...cells.values()].reduce((a, c) => a + c.total, 0) / samples;
  const slots = [...cells.values()].map((c) => ({ day: c.day, hour: c.hour, score: c.total / c.count, count: c.count }))
    .filter((c) => c.score > mean).sort((a, b) => b.score - a.score || b.count - a.count).slice(0, top);
  return { slots, measured, enough: true };
}

/** The next free moment in one of the best slots, at least `minLeadMs` from now (for the composer's suggestion). */
export function nextBestTime(slots: BestSlot[], now = Date.now(), minLeadMs = 15 * 60_000): Date | null {
  let best: Date | null = null;
  for (const s of slots) {
    const d = new Date(now); d.setHours(s.hour, 0, 0, 0);
    d.setDate(d.getDate() + ((s.day - weekday(d) + 7) % 7));
    if (d.getTime() < now + minLeadMs) d.setDate(d.getDate() + 7);
    if (!best || d < best) best = d;
  }
  return best;
}
