/**
 * « Semaine » — the routines of the whole team on one week (web RoutineWeek.tsx, Réglages du bot → Routines → Semaine).
 *
 *   GET /routines/week?from=<ms>&days=7 → { from, end, slots: [{ routineId, botId, name, at, night }], events: [...] }
 *
 * `slots`: each run of a scheduled or one-off routine between `from` and `end` (the same times as the calendar feed,
 * routineical.ts runTimes), on the account's own bots that are not paused. `events`: the routines that wait for
 * something instead of a time (a webhook, a Stripe payment, a watched page, a new e-mail or message, an event about to
 * start), listed apart with what they wait for. Paused routines are left out. `night`: a heavy routine (routineoptions.ts)
 * that the account's night shift keeps for its night window (nightshift.ts, settings.nightShift: on, « heavy » on, and
 * this bot chosen or no bot chosen) — a run due outside the window waits for it.
 * At most MAX_SLOTS slots: a routine every 15 minutes still fits a week (672), and the rest is cut, never the server.
 */
import type { Hono } from "hono";
import { isPaused } from "./agent/loop.js";
import { runTimes } from "./routineical.js";
import { routineOptions } from "./routineoptions.js";
import { describeRoutine, routines } from "./routines.js";
import { bots, settings, type UserRecord } from "./store.js";

export const MAX_SLOTS = 3000;
const PER_ROUTINE = 700;
const DAY = 86_400_000;

export interface WeekSlot { routineId: string; botId: string; name: string; at: number; night: boolean; /** the routine's own timezone: the week shows its time there, not the browser's (hard test 3: 9 h Paris read 08:00) */ timezone: string }
export interface WeekEvent { routineId: string; botId: string; name: string; trigger: string; describe: string }
export interface RoutineWeek { from: number; end: number; slots: WeekSlot[]; events: WeekEvent[]; cut: boolean }

export function routineWeek(user: Pick<UserRecord, "id" | "locale">, from: number, days = 7): RoutineWeek {
  const end = from + Math.min(31, Math.max(1, Math.round(days))) * DAY;
  const slots: WeekSlot[] = [];
  const events: WeekEvent[] = [];
  const shift = settings.nightShift(user.id);
  const heldAtNight = (botId: string, routineId: string) =>
    shift.enabled && shift.heavy && (!shift.botIds.length || shift.botIds.includes(botId)) && routineOptions(routineId).heavy;
  for (const bot of bots.list(user.id)) {
    if (bot.kind !== "agent" || isPaused(bot)) continue;
    for (const r of routines.forBot(bot.id)) {
      if (!r.enabled) continue;
      if (r.trigger === "cron" || r.trigger === "once") {
        const night = heldAtNight(bot.id, r.id);
        for (const at of runTimes(r, from - 1, end, PER_ROUTINE)) if (at >= from && at < end) slots.push({ routineId: r.id, botId: bot.id, name: r.name, at, night, timezone: r.timezone });
      } else events.push({ routineId: r.id, botId: bot.id, name: r.name, trigger: r.trigger, describe: describeRoutine(r, user.locale) });
    }
  }
  slots.sort((a, b) => a.at - b.at);
  return { from, end, slots: slots.slice(0, MAX_SLOTS), events, cut: slots.length > MAX_SLOTS };
}

type Env = { Variables: { user: UserRecord } };
export function registerRoutineWeekRoutes(api: Hono<Env>) {
  api.get("/routines/week", (c) => {
    const from = Number(c.req.query("from"));
    const days = Number(c.req.query("days") ?? 7);
    return c.json(routineWeek(c.get("user"), Number.isFinite(from) && from > 0 ? from : Date.now(), Number.isFinite(days) ? days : 7), 200, { "cache-control": "no-store" });
  });
}
