/**
 * « Mode nuit » — the night shift and the morning summary (Settings → Check-ins « Points quotidiens », web NightShift.tsx).
 *
 * The owner picks a night window (default 22:00 → 07:00, in their time zone: profile, else check-ins', else UTC —
 * usagecaps.ts userTimezone). While the night shift is on:
 *  - a scheduled or one-off routine marked « la nuit » (routineoptions.ts `night`) that falls due outside the window is
 *    not run then: it is recorded as skipped (« attend la nuit ») and set for the start of the next window
 *    (routinepacing.ts, kind "night"; several start 10 minutes apart). Heavy routines (`heavy`) wait the same way when
 *    « Le travail lourd aussi » is on (default), for the bots chosen (none chosen: the whole team). A run started by
 *    hand never waits; webhooks and app triggers are never held (their data would be lost);
 *  - at the summary time (default 07:00) the team's main bot — or each bot, for its own part — posts « Résumé de 7 h »:
 *    what was finished since the window opened (the « Aujourd'hui » collection, today.ts doneOf: routine runs, tasks,
 *    goals, background tasks, jobs, changed files…), the routines that failed, and how many things wait for the owner.
 *    An in-app message, and a push (kind "digest") when push is on and nothing holds it. Once per local day: the day is
 *    marked before anything is posted, so a slow push never sends twice. No model call: the text is put together here.
 *
 *   GET  /night-shift            NightShiftView
 *   PUT  /night-shift            Partial<NightShiftSettings> → NightShiftView
 *   POST /night-shift/preview    { title, text } — the summary as it would read now (nothing posted)
 */
import type { Context, Hono } from "hono";
import { localParts, nextRun } from "./cron.js";
import { q } from "./db.js";
import { colon, localizeVars } from "./lang/index.js";
import { fail } from "./routeinput.js";
import type { RoutineRecord } from "./routines.js";
import { routineOptions } from "./routineoptions.js";
import type { Locale } from "./shared.js";
import { bots, rows, users, type BotRecord, type UserRecord } from "./store.js";
import { doneOf, needsOf, scopeOf } from "./today.js";
import { userTimezone } from "./usagecaps.js";

q.run(`CREATE TABLE IF NOT EXISTS night_shift (
  user_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, start_min INTEGER NOT NULL DEFAULT 1320, end_min INTEGER NOT NULL DEFAULT 420,
  summary_min INTEGER NOT NULL DEFAULT 420, heavy INTEGER NOT NULL DEFAULT 1, who TEXT NOT NULL DEFAULT 'lead', push INTEGER NOT NULL DEFAULT 1,
  bot_ids TEXT NOT NULL DEFAULT '[]', last_summary TEXT)`);

export interface NightShiftSettings {
  enabled: boolean; start: string; end: string; summaryAt: string;
  /** Heavy routines wait for the night too (of `botIds`, or of the whole team when empty). */
  heavy: boolean; botIds: string[];
  /** "lead": the main bot posts one summary for the team; "each": each bot posts its own part. */
  who: "lead" | "each"; push: boolean;
}
export interface NightShiftView extends NightShiftSettings { timezone: string; inNight: boolean; nextStart: number | null }
export const NIGHT_DEFAULTS: NightShiftSettings = { enabled: false, start: "22:00", end: "07:00", summaryAt: "07:00", heavy: true, botIds: [], who: "lead", push: true };

const pad = (n: number) => String(n).padStart(2, "0");
const hhmm = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
const minutesOf = (s: string): number | null => { const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(s.trim()); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };

interface Row { enabled: number; start_min: number; end_min: number; summary_min: number; heavy: number; who: string; push: number; bot_ids: string; last_summary: string | null }
const rowOf = (userId: string) => q.get<Row>("SELECT * FROM night_shift WHERE user_id = ?", userId);

export const nightShift = {
  get(userId: string): NightShiftSettings {
    const r = rowOf(userId);
    if (!r) return { ...NIGHT_DEFAULTS };
    let ids: string[] = [];
    try { const v = JSON.parse(r.bot_ids) as unknown; if (Array.isArray(v)) ids = v.filter((x): x is string => typeof x === "string"); } catch { /* none */ }
    return { enabled: !!r.enabled, start: hhmm(r.start_min), end: hhmm(r.end_min), summaryAt: hhmm(r.summary_min), heavy: !!r.heavy, botIds: ids, who: r.who === "each" ? "each" : "lead", push: !!r.push };
  },
  /** Saves what is given (checked); returns the English reason when something is refused. */
  set(userId: string, patch: Record<string, unknown>): NightShiftSettings | string {
    const cur = nightShift.get(userId);
    const time = (k: "start" | "end" | "summaryAt"): number | null => (patch[k] === undefined ? minutesOf(cur[k]) : typeof patch[k] === "string" ? minutesOf(patch[k] as string) : null);
    const start = time("start"), end = time("end"), summary = time("summaryAt");
    if (start === null || end === null || summary === null) return "Write the times as HH:MM, for example 22:00.";
    if (start === end) return "The night must start and end at different times.";
    const own = new Set(bots.list(userId).filter((b) => b.kind === "agent" && !b.parentId).map((b) => b.id));
    const ids = patch.botIds === undefined ? cur.botIds : Array.isArray(patch.botIds) ? [...new Set(patch.botIds.filter((x): x is string => typeof x === "string" && own.has(x)))].slice(0, 100) : null;
    if (!ids) return "Choose the bots from your team.";
    const flag = (k: "enabled" | "heavy" | "push") => (typeof patch[k] === "boolean" ? patch[k] as boolean : cur[k]);
    const who = patch.who === "each" || patch.who === "lead" ? patch.who : cur.who;
    q.run(`INSERT INTO night_shift (user_id, enabled, start_min, end_min, summary_min, heavy, who, push, bot_ids) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, start_min = excluded.start_min, end_min = excluded.end_min, summary_min = excluded.summary_min,
      heavy = excluded.heavy, who = excluded.who, push = excluded.push, bot_ids = excluded.bot_ids`,
      userId, flag("enabled") ? 1 : 0, start, end, summary, flag("heavy") ? 1 : 0, who, flag("push") ? 1 : 0, JSON.stringify(ids));
    return nightShift.get(userId);
  },
};

/** Minutes since local midnight at `t`. */
const localMinutes = (t: number, tz: string) => { const p = localParts(t, tz); return p.hour * 60 + p.minute; };
/** Whether `t` is inside the night window (it may cross midnight: 22:00 → 07:00). */
export function inNight(s: Pick<NightShiftSettings, "start" | "end">, t: number, tz: string): boolean {
  const m = localMinutes(t, tz), a = minutesOf(s.start)!, b = minutesOf(s.end)!;
  return a < b ? m >= a && m < b : m >= a || m < b;
}
/** The next time the window opens after `t` (a daily schedule at the start time, in the owner's zone). */
export function nextNightStart(s: Pick<NightShiftSettings, "start">, t: number, tz: string): number | null {
  const a = minutesOf(s.start)!;
  return nextRun(`${a % 60} ${Math.floor(a / 60)} * * *`, tz, t);
}

export function nightView(userId: string, t = Date.now()): NightShiftView {
  const s = nightShift.get(userId), tz = userTimezone(userId);
  return { ...s, timezone: tz, inNight: inNight(s, t, tz), nextStart: nextNightStart(s, t, tz) };
}

/**
 * fireRoutine (scheduler.ts): when this run should wait for the night, the time it should start; null to run now.
 * Only scheduled and one-off routines, never a run started by hand.
 */
export function nightDeferral(r: Pick<RoutineRecord, "id" | "trigger">, bot: BotRecord, byHand: boolean, t = Date.now()): number | null {
  if (byHand || (r.trigger !== "cron" && r.trigger !== "once")) return null;
  const s = nightShift.get(bot.userId);
  if (!s.enabled) return null;
  const o = routineOptions(r.id);
  const wants = o.night || (s.heavy && o.heavy && (!s.botIds.length || s.botIds.includes(bot.parentId ?? bot.id)));
  if (!wants) return null;
  const tz = userTimezone(bot.userId);
  return inNight(s, t, tz) ? null : nextNightStart(s, t, tz);
}

const FR: Record<string, string> = {
  "Summary at {time}": "Résumé de {time}",
  "Overnight ({from} → {to}), here is what was done:": "Cette nuit ({from} → {to}), voici ce qui a été fait :",
  "Quiet night: nothing ran.": "Nuit calme : rien n'a tourné.",
  "Done ({n})": "Fait ({n})",
  "Failed": "En échec",
  "Waiting for you in Today: {n}.": "En attente de toi dans Aujourd'hui : {n}.",
  "{hour}:00": "{hour} h",
  "{hour}:{minute}": "{hour} h {minute}",
  "Nothing waits for you.": "Rien ne t'attend.",
  "and {n} more": "et {n} de plus",
  "Write the times as HH:MM, for example 22:00.": "Écris les heures sous la forme HH:MM, par exemple 22:00.",
  "The night must start and end at different times.": "La nuit doit commencer et finir à des heures différentes.",
  "Choose the bots from your team.": "Choisis les bots dans ton équipe.",
};
const tx = (loc: Locale, en: string, vars: Record<string, string | number> = {}) => localizeVars(loc, en, FR, vars);

interface BotPart { bot: BotRecord; done: string[]; failed: string[] }
export interface NightSummary { title: string; text: string; parts: BotPart[]; waiting: number; quiet: boolean }

/** "7 h", "7 h 30" in French, "7:00" in English: the time in the summary's title. */
const timeLabel = (loc: Locale, min: number) => tx(loc, min % 60 ? "{hour}:{minute}" : "{hour}:00", { hour: Math.floor(min / 60), minute: pad(min % 60) });

/** What happened since the window opened, by bot. */
export function buildNightSummary(userId: string, t = Date.now()): NightSummary {
  const s = nightShift.get(userId), tz = userTimezone(userId), loc = users.localeOf(userId);
  const m = localMinutes(t, tz), a = minutesOf(s.start)!;
  const since = t - ((((m - a) % 1440) + 1440) % 1440 || 1440) * 60_000;
  const scope = scopeOf(userId);
  const parts = new Map<string, BotPart>();
  const partOf = (b: BotRecord) => { let p = parts.get(b.id); if (!p) parts.set(b.id, (p = { bot: b, done: [], failed: [] })); return p; };
  for (const c of doneOf(userId, scope, since, t)) if (!c.shared) partOf(c.top).done.push(c.item.title);
  for (const f of q.all<{ bot_id: string; name: string }>(`SELECT r.bot_id, r.name FROM routine_runs x JOIN routines r ON r.id = x.routine_id JOIN bots b ON b.id = r.bot_id
      WHERE b.user_id = ? AND x.status = 'error' AND x.at >= ? AND x.at < ?`, userId, since, t)) {
    const bot = scope.own.get(f.bot_id) ?? bots.byId(f.bot_id);
    if (bot) partOf(bot).failed.push(f.name);
  }
  const waiting = needsOf(userId, scope, t).length;
  const title = tx(loc, "Summary at {time}", { time: timeLabel(loc, minutesOf(s.summaryAt)!) });
  const list = [...parts.values()];
  const lines = list.map((p) => partLine(p, loc));
  const quiet = !list.length;
  const text = [`**${title}**`, quiet ? tx(loc, "Quiet night: nothing ran.") : tx(loc, "Overnight ({from} → {to}), here is what was done:", { from: s.start, to: hhmm(m) }), ...lines, "",
    waiting ? tx(loc, "Waiting for you in Today: {n}.", { n: waiting }) : tx(loc, "Nothing waits for you.")].join("\n");
  return { title, text, parts: list, waiting, quiet };
}

function partLine(p: BotPart, loc: Locale): string {
  const uniq = [...new Set(p.done)];
  const shown = uniq.slice(0, 4).join(", ") + (uniq.length > 4 ? ` ${tx(loc, "and {n} more", { n: uniq.length - 4 })}` : "");
  const c = colon(loc);
  const bits = [uniq.length ? `${tx(loc, "Done ({n})", { n: p.done.length })}${c}${shown}` : "", p.failed.length ? `${tx(loc, "Failed")}${c}${[...new Set(p.failed)].join(", ")}` : ""].filter(Boolean);
  return `- ${p.bot.name}${c}${bits.join(" · ")}`;
}

export type NightPush = (userId: string, title: string, body: string, botId: string) => Promise<unknown>;

/**
 * Posts the morning summaries due at `t` (the scheduler calls it every minute; up to 4 minutes late still counts).
 * Returns the accounts it went to (tests).
 */
export async function runNightSummaries(t: number, push: NightPush): Promise<string[]> {
  const sent: string[] = [];
  for (const { user_id: userId } of q.all<{ user_id: string }>("SELECT user_id FROM night_shift WHERE enabled = 1")) {
    const r = rowOf(userId);
    if (!r || !users.byId(userId)) continue;
    const tz = userTimezone(userId);
    const p = localParts(t, tz);
    const late = p.hour * 60 + p.minute - r.summary_min;
    const key = `${p.year}-${pad(p.month)}-${pad(p.day)}`;
    if (late < 0 || late > 4 || r.last_summary === key) continue;
    if (Number(q.run("UPDATE night_shift SET last_summary = ? WHERE user_id = ? AND COALESCE(last_summary, '') != ?", key, userId, key).changes) !== 1) continue;
    await postSummary(userId, t, push);
    sent.push(userId);
  }
  return sent;
}

/** The summary in the chat of the main bot (or of each bot that worked), and one push. */
async function postSummary(userId: string, t: number, push: NightPush) {
  const s = nightShift.get(userId), loc = users.localeOf(userId);
  const sum = buildNightSummary(userId, t);
  const lead = bots.primary(userId) ?? bots.list(userId).find((b) => b.kind === "agent" && !b.parentId);
  if (!lead) return;
  if (s.who === "each" && !sum.quiet) {
    for (const part of sum.parts) rows.append(part.bot, { kind: "message", role: "assistant", text: `**${sum.title}**\n${partLine(part, loc)}` });
  } else rows.append(lead, { kind: "message", role: "assistant", text: sum.text });
  if (s.push && !sum.quiet) {
    const body = sum.parts.map((p) => partLine(p, loc).replace(/^- /, "")).join(" · ").slice(0, 180); // the push: one line
    await push(userId, sum.title, body, lead.id).catch(() => 0);
  }
}

type Env = { Variables: { user: UserRecord } };
export function registerNightShiftRoutes(api: Hono<Env>) {
  const loc = (c: Context<Env>) => c.get("user").locale;
  api.get("/night-shift", (c) => c.json(nightView(c.get("user").id), 200, { "cache-control": "no-store" }));
  api.put("/night-shift", async (c) => {
    const patch = await c.req.json().catch(() => ({})) as Record<string, unknown>;
    const r = nightShift.set(c.get("user").id, patch && typeof patch === "object" ? patch : {});
    if (typeof r === "string") return fail(400, tx(loc(c), r));
    return c.json(nightView(c.get("user").id));
  });
  api.post("/night-shift/preview", (c) => { const s = buildNightSummary(c.get("user").id); return c.json({ title: s.title, text: s.text }); });
}
