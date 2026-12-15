import type { Hono } from "hono";
import { q } from "./db.js";
import { emit } from "./bus.js";
import { body, fail } from "./routeinput.js";
import { audit, now, settings, type UserRecord } from "./store.js";
import { records } from "./tasktracking.js";

/**
 * The owner's weekly availability (« Mes disponibilités » of the agenda): for each weekday, Monday first, either
 * unknown (null), unavailable ("off") or one window [start, end) in minutes of the owner's local day, in `tz`.
 * The owner edits it in the agenda; a bot edits it when the owner says so in the conversation (tools-taskplan.ts),
 * and reads it before planning. Private to the account; never shared with other accounts.
 */
q.run(`CREATE TABLE IF NOT EXISTS owner_availability (
  user_id TEXT PRIMARY KEY, days TEXT NOT NULL, tz TEXT NOT NULL, updated_at INTEGER NOT NULL)`);

export type DayAvailability = null | "off" | [number, number];
export type Availability = { days: DayAvailability[]; tz: string; updatedAt: number | null };

export const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] as const;

export function validZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); return true; } catch { return false; }
}

/** One day as given by the owner or a bot: null, "off", or a window of whole minutes, 0 ≤ start < end ≤ 24 h. */
export function dayProblem(d: unknown): string | null {
  if (d === null || d === "off") return null;
  if (!Array.isArray(d) || d.length !== 2 || !d.every((m) => Number.isInteger(m))) return "Each day is null, \"off\" or [start, end] in minutes.";
  const [s, e] = d as number[];
  if (s < 0 || e > 1440 || e <= s) return "A window starts before it ends, within the day (0 to 1440 minutes).";
  return null;
}

export function availabilityOf(userId: string): Availability {
  const r = q.get<{ days: string; tz: string; updated_at: number }>("SELECT days,tz,updated_at FROM owner_availability WHERE user_id=?", userId);
  let days: DayAvailability[] = Array(7).fill(null);
  try {
    const parsed = r ? JSON.parse(r.days) : null;
    if (Array.isArray(parsed) && parsed.length === 7 && parsed.every((d) => dayProblem(d) === null)) days = parsed;
  } catch { /* a damaged row reads as unknown */ }
  const profileZone = settings.profile(userId).timezone;
  return { days, tz: r?.tz ?? (validZone(profileZone) ? profileZone : "UTC"), updatedAt: r?.updated_at ?? null };
}

/** `botId`: a bot changed it in a conversation; the agenda then refreshes like after a task change. */
export function saveAvailability(userId: string, days: DayAvailability[], tz: string, botId: string | null = null, at = now()): Availability {
  q.run(
    `INSERT INTO owner_availability(user_id,days,tz,updated_at) VALUES (?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET days=excluded.days,tz=excluded.tz,updated_at=excluded.updated_at`,
    userId, JSON.stringify(days), tz, at,
  );
  if (botId) emit(userId, { type: "tasks", botId });
  return availabilityOf(userId);
}

/** The owner's local weekday (0 = Monday), date and minute of the day at instant `t`, in `tz`. */
function localMoment(t: number, tz: string): { day: number; date: string; min: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(t)).map((p) => [p.type, p.value]));
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  return { day, date: `${parts.year}-${parts.month}-${parts.day}`, min: Number(parts.hour) * 60 + Number(parts.minute) };
}

/** Whether a bot may plan a slot [start, end) in the owner's week: refused on a day they marked unavailable, or outside
 * the window they gave for that day. A day they have not given is not checked. Null when it fits; else the reason. */
export function slotOutsideAvailability(a: Availability, start: number, end: number): string | null {
  const s = localMoment(start, a.tz), e = localMoment(end, a.tz);
  const d = a.days[s.day];
  if (d === null || d === undefined) return null;
  const name = WEEKDAYS[s.day];
  if (d === "off") return `The owner is unavailable on ${name} (${a.tz}): plan this slot on another day.`;
  // The end may fall exactly at midnight of the next day: that is minute 1440 of the start's day.
  const endMin = e.date === s.date ? e.min : e.min === 0 && end - start <= 86_400_000 ? 1440 : null;
  if (endMin === null || s.min < d[0] || endMin > d[1])
    return `On ${name} the owner is available ${hhmm(d[0])}–${hhmm(d[1])} (${a.tz}) only: plan this slot inside that window, or on another day.`;
  return null;
}

const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

/** The availability as a bot reads it: one line per day, in the owner's local time. */
export function describeAvailability(a: Availability): string {
  if (a.days.every((d) => d === null)) return `The owner has not given their availability yet (time zone ${a.tz}).`;
  return [`Owner availability, local time ${a.tz}:`, ...WEEKDAYS.map((w, i) => {
    const d = a.days[i];
    return `- ${w}: ${d === null ? "not given" : d === "off" ? "unavailable" : `${hhmm(d[0])}–${hhmm(d[1])}`}`;
  })].join("\n");
}

/** The last re-plannings a bot made (task_schedule notes start with "due " or "slot "; the owner's own changes start
 * with "owner "), on the tasks the owner can see in their list: what « Dernière réorganisation » shows. */
export function recentReplans(owner: string, limit = 8) {
  const mine = new Map(records(owner).map((r) => [r.id, r]));
  if (!mine.size) return [];
  return q.all<{ task: string; at: number; note: string }>(
    `SELECT task,at,note FROM task_history WHERE state='plan' AND (note LIKE 'due %' OR note LIKE 'slot %')
     AND task IN (SELECT value FROM json_each(?)) ORDER BY id DESC LIMIT ?`, JSON.stringify([...mine.keys()]), limit,
  ).map((h) => ({ task: h.task, title: mine.get(h.task)!.title, bot: mine.get(h.task)!.bot, at: h.at, start: mine.get(h.task)!.start }));
}

export function registerAvailability<E extends { Variables: { user: UserRecord } }>(api: Hono<E>) {
  api.get("/continuity/availability", (c) => c.json({ ...availabilityOf(c.get("user").id), recent: recentReplans(c.get("user").id) }));
  api.put("/continuity/availability", async (c) => {
    const user = c.get("user"), b = await body(c);
    if (!Array.isArray(b.days) || b.days.length !== 7) return fail(400, "Give the seven days, Monday first.");
    for (const d of b.days) { const p = dayProblem(d); if (p) return fail(400, p); }
    const tz = b.tz === undefined ? availabilityOf(user.id).tz : b.tz;
    if (!validZone(tz)) return fail(400, "Unknown time zone.");
    const saved = saveAvailability(user.id, b.days as DayAvailability[], tz);
    audit(user.id, "system", "Owner updated availability");
    return c.json(saved);
  });
}
