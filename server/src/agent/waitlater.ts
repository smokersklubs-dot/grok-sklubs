import { q } from "../db.js";
import { tr } from "../i18n.js";
import type { ToolSpec } from "../llm/index.js";
import { nextRun, isValidTimezone } from "../cron.js";
import { intlOf } from "../lang/index.js";
import { bots, clip, rows, settings } from "../store.js";
import type { Turn } from "./loop.js";
import type { BuiltinTool, ToolContext } from "./tools.js";

/**
 * L97 — « repasse plus tard »: wait_until, a bounded wait that frees the bot meanwhile (backlog A-FAIRE L97; behaviour from
 * the Agent Zero and OMB audits, our own code).
 *
 * A bot that had to wait for something slow (a build, a delivery, a reply, a page that updates) either polled in a loop,
 * burning steps, or stopped and forgot. wait_until ends the turn at once — the conversation's lane is free for other work
 * and the owner's messages — and wakes the bot IN THE SAME CONVERSATION after the delay, with its own reason, as a queued
 * follow-up (so its history and context are kept). Bounds: MIN..MAX_MINUTES per wait and at most MAX_CHAIN waits in a
 * row in one conversation (a message from the owner starts a new count). The wake is on disk (wake_later), so a restart
 * does not lose it; a wake for a bot that is gone is dropped. The follow-up carries the turn's origin and outside-content
 * mark, so it never gets more rights than the turn that asked for it.
 */
q.run("CREATE TABLE IF NOT EXISTS wake_later (id INTEGER PRIMARY KEY AUTOINCREMENT, bot_id TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0, due_at INTEGER NOT NULL, reason TEXT NOT NULL, origin TEXT NOT NULL DEFAULT '', tainted INTEGER NOT NULL DEFAULT 0, depth INTEGER NOT NULL DEFAULT 0, spend TEXT, chain INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL)");

export const MIN_MINUTES = 1;
export const MAX_MINUTES = 360;
export const MAX_CHAIN = 6;
/** OBT-043 (docs/cleanroom/11-openbot.md): at most this many waits open for one bot at a time. */
export const MAX_OPEN_WAITS = 20;
/** « Réveille-toi à 9 h » / « demain 14 h 30 »: a wake at a clock time, in the owner's time zone, at most this far ahead. */
export const MAX_AT_DAYS = 7;

/** The owner's time zone (Settings → Profile), else UTC. */
export function ownerZone(userId: string): string {
  let tz = "";
  try { tz = settings.profile(userId).timezone; } catch { /* no settings row yet */ }
  return tz && isValidTimezone(tz) ? tz : "UTC";
}

/**
 * When a clock time asked for falls: "HH:MM" is the next time that clock shows (today or tomorrow), "YYYY-MM-DD HH:MM"
 * that exact day. Read in the owner's time zone, daylight-saving changes included (cron.ts walks the local calendar).
 * Returns the instant, or an error the bot can act on (bad format, past, beyond MAX_AT_DAYS).
 */
export function resolveWakeAt(at: string, tz: string, now = Date.now()): { due: number } | { error: string } {
  const m = /^\s*(?:(\d{4})-(\d{1,2})-(\d{1,2})[ T])?(\d{1,2})[:hH](\d{2})\s*$/.exec(at);
  if (!m) return { error: 'at must look like "14:30" or "2026-12-08 09:00".' };
  const [, y, mo, d, h, mi] = m;
  const hour = +h, minute = +mi;
  if (hour > 23 || minute > 59) return { error: "That clock time does not exist." };
  const expr = y ? `${minute} ${hour} ${+d} ${+mo} *` : `${minute} ${hour} * * *`;
  const due = nextRun(expr, tz, now - 60_000);
  if (due === null || due <= now) return { error: "That time is already past. Give a time to come." };
  if (y) {
    // nextRun gives the next year's date for a day already gone: check the year asked for.
    const year = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric" }).format(new Date(due));
    if (+year !== +y) return { error: "That time is already past. Give a time to come." };
  }
  if (due - now > MAX_AT_DAYS * 24 * 3600_000) return { error: `At most ${MAX_AT_DAYS} days ahead. For something that comes back regularly, propose a routine instead.` };
  return { due };
}

/** A clock time for the owner, in their language and time zone ("UTC" said when they set none). */
function clock(at: number, locale: string, tz: string, withDay: boolean): string {
  const f = new Intl.DateTimeFormat(intlOf(locale as never), { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(withDay ? { weekday: "short", day: "numeric", month: "short" } : {}) });
  return f.format(new Date(at)) + (tz === "UTC" ? " UTC" : "");
}

/** The chain length of the conversation's waits: the last wake's chain + 1 when this turn is itself a wake, else 1. */
const chains = new Map<string, number>();
const chainKey = (botId: string, thread: number) => `${botId}~${thread}`;

export function scheduleWake(o: { botId: string; thread: number; minutes: number; reason: string; origin?: string; tainted?: boolean; depth?: number; spend?: string; chain: number; due?: number }, at = Date.now()): number {
  const due = o.due ?? at + o.minutes * 60_000;
  return Number(q.run("INSERT INTO wake_later (bot_id, thread, due_at, reason, origin, tainted, depth, spend, chain, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", o.botId, o.thread, due, clip(o.reason, 400), o.origin ?? "", o.tainted ? 1 : 0, o.depth ?? 0, o.spend ?? null, o.chain, at).lastInsertRowid);
}

export const WAKE_PREFIX = "[You asked to be woken up here";
const wakeText = (reason: string, minutes: number) => `${WAKE_PREFIX} after about ${minutes} min. Your reason: ${reason}]\nCheck now whether what you were waiting for has happened, and carry on with the work. If it still has not, you may wait again with wait_until, or tell the user where things stand.`;

/** Wakes that are due (or all of them with `now` far ahead, for tests): each one queued once, then forgotten. */
export async function fireDueWakes(now = Date.now()): Promise<number> {
  const due = q.all<{ id: number; bot_id: string; thread: number; due_at: number; created_at: number; reason: string; origin: string; tainted: number; depth: number; spend: string | null; chain: number }>("SELECT * FROM wake_later WHERE due_at <= ? ORDER BY due_at", now);
  if (!due.length) return 0;
  const { enqueue } = await import("./loop.js");
  for (const w of due) {
    q.run("DELETE FROM wake_later WHERE id = ?", w.id);
    const bot = bots.byId(w.bot_id);
    if (!bot || bot.kind !== "agent") continue;
    chains.set(chainKey(bot.id, w.thread), w.chain);
    enqueue(bot.id, { kind: "system", text: wakeText(w.reason, Math.round((w.due_at - w.created_at) / 60_000)), thread: w.thread || undefined, tainted: !!w.tainted || undefined, depth: w.depth, origin: w.origin || "system", ...(w.spend ? { spendScope: w.spend } : {}) });
  }
  return due.length;
}

/** The owner wrote in this conversation: the next wait starts a new chain. */
export const resetWaitChain = (botId: string, thread: number) => { chains.delete(chainKey(botId, thread)); };
/** Waits planned for this bot (the chat lists them; "Tout arrêter" may drop them). */
export const plannedWakes = (botId: string) => q.all<{ id: number; thread: number; due_at: number; reason: string }>("SELECT id, thread, due_at, reason FROM wake_later WHERE bot_id = ? ORDER BY due_at", botId);
/** OBT-043 « Annuler » on one planned wait: it will not wake the bot. False when it already fired or is not this bot's. */
export const dropWake = (botId: string, id: number) => Number(q.run("DELETE FROM wake_later WHERE id = ? AND bot_id = ?", id, botId).changes) > 0;
export const dropWakes = (botId: string) => Number(q.run("DELETE FROM wake_later WHERE bot_id = ?", botId).changes);

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });

export const waitTools: BuiltinTool[] = [{
  spec: {
    name: "wait_until",
    description: `Come back later: end your turn now and be woken up in this same conversation, with your reason. Give either minutes (${MIN_MINUTES} to ${MAX_MINUTES}) or at, a clock time in the user's own time zone ("14:30" = the next time the clock shows it, or "2026-12-08 09:00"), at most ${MAX_AT_DAYS} days ahead — use at when the user says "at 9", "tomorrow morning", "tonight". Use it when you must wait for something slow (a build, a delivery, an email reply, a page that updates) or when the user asks you to come back at a given time, instead of checking again and again. Meanwhile you are free for other work and the user's messages. Tell the user in one sentence what you are waiting for before calling it. For something that must come back regularly, propose a routine instead.`,
    inputSchema: obj({ minutes: { type: "integer", description: `How long to wait, ${MIN_MINUTES}-${MAX_MINUTES}` }, at: { type: "string", description: `Or a clock time in the user's time zone: "HH:MM" or "YYYY-MM-DD HH:MM", within ${MAX_AT_DAYS} days` }, reason: { type: "string", description: "What you are waiting for and what you will do then" } }, ["reason"]),
  },
  activity: "waiting", label: "Coming back later",
  async run(a: Record<string, any>, c: ToolContext) {
    const reason = String(a.reason ?? "").trim();
    if (!reason) return { content: "Say what you are waiting for.", isError: true };
    const nowMs = Date.now();
    const tz = ownerZone(c.user.id);
    const atText = typeof a.at === "string" ? a.at.trim() : "";
    let minutes: number, due: number;
    if (atText) {
      const r = resolveWakeAt(atText, tz, nowMs);
      if ("error" in r) return { content: r.error, isError: true };
      due = r.due;
      minutes = Math.max(1, Math.round((due - nowMs) / 60_000));
    } else {
      minutes = Math.round(Number(a.minutes));
      if (!Number.isFinite(minutes) || minutes < MIN_MINUTES || minutes > MAX_MINUTES) return { content: `Give minutes between ${MIN_MINUTES} and ${MAX_MINUTES}, or a clock time with at.`, isError: true };
      due = nowMs + minutes * 60_000;
    }
    const thread = c.thread ?? 0;
    const turn = (c.turn ?? null) as Pick<Turn, "spendKey"> | null;
    const woken = c.origin !== "user" && chains.get(chainKey(c.bot.id, thread));
    const chain = woken ? woken + 1 : 1;
    if (chain > MAX_CHAIN) return { content: `You already waited ${MAX_CHAIN} times in a row in this conversation. Do not wait again: tell the user where things stand and what you are waiting for.`, isError: true, summary: "too many waits" };
    if (plannedWakes(c.bot.id).length >= MAX_OPEN_WAITS) return { content: `You already have ${MAX_OPEN_WAITS} waits open. Do not open another: tell the user what you are waiting for.`, isError: true, summary: "too many waits" };
    scheduleWake({ botId: c.bot.id, thread, minutes, reason, origin: c.origin, tainted: c.tainted, depth: c.depth, spend: turn?.spendKey, chain, due }, nowMs);
    const loc = c.user.locale;
    const sameDay = clock(due, "en", tz, true).slice(0, 10) === clock(nowMs, "en", tz, true).slice(0, 10);
    const time = clock(due, loc, tz, false);
    const text = atText && !sameDay
      ? tr(loc, "⏰ I will come back to this on {when}: {reason}", { when: clock(due, loc, tz, true), reason: clip(reason, 200) })
      : tr(loc, "⏰ I will come back to this in {min} min (around {time}): {reason}", { min: minutes, time, reason: clip(reason, 200) });
    rows.append(c.bot, { kind: "notice", tone: "info", text }, thread || undefined);
    const whenForBot = new Intl.DateTimeFormat("en-GB", { timeZone: tz, dateStyle: "medium", timeStyle: "short" }).format(new Date(due));
    return { content: `Done: you will be woken up here at ${whenForBot} (${tz}), in about ${minutes} minutes. End your turn now.`, summary: atText ? tr(loc, "back at {time}", { time }) : tr(loc, "back in {min} min", { min: minutes }), endTurn: true };
  },
}];

// The wake-up clock: every 30 s (not in tests, which call fireDueWakes themselves).
if (!process.env.NO_SCHEDULER) setInterval(() => { void fireDueWakes().catch((err) => console.error("[wake later]", err)); }, 30_000).unref();
