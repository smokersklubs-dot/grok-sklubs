import { channelStore } from "../channelstore.js";
import { q } from "../db.js";
import { audit, bots, clip, newId, now } from "../store.js";
import { reminderAccount } from "../voice/remindercall.js";
import { e164, TelephonyError, type TwilioCreds } from "./twilio.js";

/**
 * What the telephony channels keep (docs/TELEPHONIE.md). A bot's number and Twilio account are its channel row
 * (`bot_channels`, kind "twilio", channelstore.ts); the account-wide rest is in the tables of migration 52: the owner's
 * rules for calls and SMS (hours, caps, recording, their own number), the do-not-call list, who replied STOP, and a log
 * of every call and message, in or out, with its estimated cost.
 */

// ── A bot's line (its "twilio" channel) ─────────────────────────────────────────────────────────────────────────────
/** The sealed part of a bot's Twilio channel. */
export interface TwilioSecret { username: string; secret: string; authToken: string | null }
/** The plain part (no secret): the number, what it is used for, the owner's linked mobile. */
export interface TwilioInfo {
  accountSid: string; number: string; numberSid: string; sms: boolean; voice: boolean;
  ownerNumber: string | null; linkCode: string | null; webhooksSet: boolean; error: string | null;
}
export interface PhoneLine { botId: string; userId: string; number: string; sms: boolean; voice: boolean }

/** The bot's own line for a kind of use, or null. */
export function lineOf(botId: string, use?: "voice" | "sms"): PhoneLine | null {
  const i = channelStore.info<TwilioInfo>(botId, "twilio");
  const bot = i ? bots.byId(botId) : null;
  if (!i || !bot || (use && !i[use])) return null;
  return { botId, userId: bot.userId, number: i.number, sms: i.sms, voice: i.voice };
}
/** Whose line this number is (an incoming call or SMS names the number it was sent to). */
export function lineByNumber(number: string): PhoneLine | null {
  if (!number) return null;
  for (const id of channelStore.botsWith("twilio")) if (channelStore.info<TwilioInfo>(id, "twilio")?.number === number) return lineOf(id);
  return null;
}
/** The Twilio account of a bot's line (sealed in its channel row), or null. */
export function lineCreds(botId: string): TwilioCreds | null {
  const c = channelStore.get<TwilioSecret, TwilioInfo>(botId, "twilio");
  if (!c?.secret?.secret) return null;
  return { accountSid: c.info.accountSid, username: c.secret.username, secret: c.secret.secret, authToken: c.secret.authToken ?? (c.secret.username.startsWith("AC") ? c.secret.secret : null) };
}
/** The lines of an account's bots (Settings → Telephony shows them). */
export function linesOf(userId: string): PhoneLine[] {
  return channelStore.botsWith("twilio").map((id) => lineOf(id)).filter((l): l is PhoneLine => !!l && l.userId === userId);
}

// ── Rules ────────────────────────────────────────────────────────────────────────────────────────────────────────────
export interface PhoneRules {
  /** Your own number: transfers, approval calls. Empty: the reminder calls' one, else the mobile you linked to a bot's line. */
  ownerNumber: string;
  /** Calls and SMS to other people only on these days (1 = Monday … 7 = Sunday) and hours, in this time zone. */
  timezone: string; days: number[]; start: string; end: string;
  maxCallsPerDay: number; maxSmsPerDay: number; maxCallMinutes: number;
  /** Spend cap for a calendar month, in cents of your Twilio currency, from the estimates below. 0: no cap. */
  monthlyCapCents: number; costPerMinuteCents: number; costPerSmsCents: number;
  /** "off": never recorded (the transcript is kept); "announce": recorded, and the call says so at the start. */
  recording: "off" | "announce";
  /** Incoming calls: "assistant" — the bot talks; "message" — the bot only takes a message. */
  inbound: "assistant" | "message";
  transfer: boolean;
  /** Ring your phone when an approval waits (answer « oui » / « non », or 1 / 2), after this many minutes. */
  approvalCalls: boolean; approvalCallDelayMin: number;
  /** SMS sent from your linked mobile count as you (commands, messages to the bot). Off by default: a sender's number can be faked. */
  ownerSmsCommands: boolean;
}
export const DEFAULT_RULES: PhoneRules = {
  ownerNumber: "", timezone: "Europe/Paris", days: [1, 2, 3, 4, 5], start: "10:00", end: "20:00",
  maxCallsPerDay: 10, maxSmsPerDay: 20, maxCallMinutes: 10, monthlyCapCents: 2000, costPerMinuteCents: 15, costPerSmsCents: 8,
  recording: "off", inbound: "assistant", transfer: true, approvalCalls: false, approvalCallDelayMin: 3, ownerSmsCommands: false,
};
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const validZone = (z: string) => { try { new Intl.DateTimeFormat("en", { timeZone: z }); return true; } catch { return false; } };

export function phoneRules(userId: string): PhoneRules {
  const r = q.get<{ rules: string }>("SELECT rules FROM phone_rules WHERE user_id = ?", userId);
  let saved: Partial<PhoneRules> = {};
  try { saved = r ? JSON.parse(r.rules) : {}; } catch { /* defaults */ }
  return { ...DEFAULT_RULES, ...saved };
}

/** The owner's own number: the one in the rules, else the reminder calls' one, else the mobile linked to one of their bots' lines. */
export function ownerNumberOf(userId: string): string {
  const set = phoneRules(userId).ownerNumber || reminderAccount(userId)?.to;
  if (set) return set;
  for (const l of linesOf(userId)) { const o = channelStore.info<TwilioInfo>(l.botId, "twilio")?.ownerNumber; if (o) return o; }
  return "";
}

export function savePhoneRules(userId: string, b: Record<string, unknown>): PhoneRules {
  const cur = phoneRules(userId);
  const next: PhoneRules = { ...cur };
  const int = (v: unknown, min: number, max: number, fallback: number) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
  if (b.ownerNumber !== undefined) {
    const n = b.ownerNumber === "" ? "" : e164(b.ownerNumber);
    if (b.ownerNumber !== "" && !n) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
    next.ownerNumber = n;
  }
  if (b.timezone !== undefined) { if (typeof b.timezone !== "string" || !validZone(b.timezone)) throw new TelephonyError(400, "This time zone is not known."); next.timezone = b.timezone; }
  if (b.days !== undefined) next.days = Array.isArray(b.days) ? [...new Set(b.days.map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort() : cur.days;
  for (const k of ["start", "end"] as const) if (b[k] !== undefined) { if (typeof b[k] !== "string" || !HHMM.test(b[k] as string)) throw new TelephonyError(400, "Write the hours as HH:MM, for example 10:00."); next[k] = b[k] as string; }
  if (next.start >= next.end) throw new TelephonyError(400, "The end of the hours must come after their start.");
  if (b.maxCallsPerDay !== undefined) next.maxCallsPerDay = int(b.maxCallsPerDay, 0, 200, cur.maxCallsPerDay);
  if (b.maxSmsPerDay !== undefined) next.maxSmsPerDay = int(b.maxSmsPerDay, 0, 500, cur.maxSmsPerDay);
  if (b.maxCallMinutes !== undefined) next.maxCallMinutes = int(b.maxCallMinutes, 1, 60, cur.maxCallMinutes);
  if (b.monthlyCapCents !== undefined) next.monthlyCapCents = int(b.monthlyCapCents, 0, 1_000_000, cur.monthlyCapCents);
  if (b.costPerMinuteCents !== undefined) next.costPerMinuteCents = int(b.costPerMinuteCents, 0, 1000, cur.costPerMinuteCents);
  if (b.costPerSmsCents !== undefined) next.costPerSmsCents = int(b.costPerSmsCents, 0, 1000, cur.costPerSmsCents);
  if (b.recording !== undefined) next.recording = b.recording === "announce" ? "announce" : "off";
  if (b.inbound !== undefined) next.inbound = b.inbound === "message" ? "message" : "assistant";
  if (b.approvalCallDelayMin !== undefined) next.approvalCallDelayMin = int(b.approvalCallDelayMin, 0, 120, cur.approvalCallDelayMin);
  for (const k of ["transfer", "approvalCalls", "ownerSmsCommands"] as const) if (b[k] !== undefined) next[k] = b[k] === true;
  q.run("INSERT INTO phone_rules (user_id, rules, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET rules = excluded.rules, updated_at = excluded.updated_at", userId, JSON.stringify(next), now());
  audit(userId, "apps", "Call and SMS rules changed");
  return next;
}

// ── Do-not-call list and opt-outs ────────────────────────────────────────────────────────────────────────────────────
export const dnc = {
  list: (userId: string) => q.all<{ number: string; note: string; created_at: number }>("SELECT number, note, created_at FROM phone_dnc WHERE user_id = ? ORDER BY created_at DESC LIMIT 1000", userId).map((r) => ({ number: r.number, note: r.note, createdAt: r.created_at })),
  add(userId: string, raw: unknown, note: unknown = "") {
    const number = e164(raw);
    if (!number) throw new TelephonyError(400, "Write the phone numbers in international form, for example +33612345678.");
    q.run("INSERT INTO phone_dnc (user_id, number, note, created_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id, number) DO UPDATE SET note = excluded.note", userId, number, clip(String(note ?? ""), 120), now());
    return number;
  },
  remove: (userId: string, number: string) => q.run("DELETE FROM phone_dnc WHERE user_id = ? AND number = ?", userId, number).changes > 0,
  has: (userId: string, number: string) => !!q.get("SELECT 1 FROM phone_dnc WHERE user_id = ? AND number = ?", userId, number),
};

export type OptChannel = "sms" | "whatsapp_cloud";
export const optOuts = {
  add: (userId: string, channel: OptChannel, number: string) => q.run("INSERT OR IGNORE INTO phone_optouts (user_id, channel, number, created_at) VALUES (?, ?, ?, ?)", userId, channel, number, now()),
  remove: (userId: string, channel: OptChannel, number: string) => q.run("DELETE FROM phone_optouts WHERE user_id = ? AND channel = ? AND number = ?", userId, channel, number),
  has: (userId: string, channel: OptChannel, number: string) => !!q.get("SELECT 1 FROM phone_optouts WHERE user_id = ? AND channel = ? AND number = ?", userId, channel, number),
};

/** STOP and its usual forms (Twilio's default opt-out keywords, and the French ones the CNIL and carriers use). */
export const STOP_WORDS = new Set(["stop", "stopall", "unsubscribe", "cancel", "end", "quit", "arret", "arrêt", "stop sms", "desinscription", "désinscription"]);
export const START_WORDS = new Set(["start", "unstop", "yes"]);

// ── Log ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
export type LogChannel = "call" | "sms" | "whatsapp_cloud";
export interface PhoneLogEntry {
  id: string; botId: string | null; channel: LogChannel; direction: "in" | "out"; kind: string; peer: string; line: string; purpose: string;
  status: string; summary: string; durationS: number; costCents: number; createdAt: number; endedAt: number | null;
}
type LogRow = { id: string; bot_id: string | null; channel: LogChannel; direction: "in" | "out"; kind: string; peer: string; line: string; purpose: string; status: string; summary: string; duration_s: number; cost_cents: number; created_at: number; ended_at: number | null; provider_sid: string | null; user_id: string; call_id: string | null };
const toLog = (r: LogRow): PhoneLogEntry => ({ id: r.id, botId: r.bot_id, channel: r.channel, direction: r.direction, kind: r.kind, peer: r.peer, line: r.line, purpose: r.purpose, status: r.status, summary: r.summary, durationS: r.duration_s, costCents: r.cost_cents, createdAt: r.created_at, endedAt: r.ended_at });

export const phoneLog = {
  add(userId: string, e: { botId: string | null; channel: LogChannel; direction: "in" | "out"; kind: string; peer: string; line?: string; purpose?: string; status: string; sid?: string | null; costCents?: number }, t = now()): string {
    const id = newId("pl");
    q.run("INSERT INTO phone_log (id, user_id, bot_id, channel, direction, kind, peer, line, purpose, status, provider_sid, cost_cents, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, userId, e.botId, e.channel, e.direction, e.kind, e.peer, e.line ?? "", clip(e.purpose ?? "", 300), e.status, e.sid ?? null, e.costCents ?? 0, t);
    return id;
  },
  update(id: string, p: { status?: string; sid?: string; callId?: string; summary?: string; durationS?: number; costCents?: number; ended?: boolean }) {
    const cur = q.get<LogRow>("SELECT * FROM phone_log WHERE id = ?", id);
    if (!cur) return;
    q.run("UPDATE phone_log SET status = ?, provider_sid = ?, call_id = ?, summary = ?, duration_s = ?, cost_cents = ?, ended_at = ? WHERE id = ?",
      p.status ?? cur.status, p.sid ?? cur.provider_sid, p.callId ?? cur.call_id, p.summary !== undefined ? clip(p.summary, 400) : cur.summary, p.durationS ?? cur.duration_s,
      p.costCents ?? cur.cost_cents, p.ended ? now() : cur.ended_at, id);
  },
  bySid: (sid: string) => { const r = q.get<LogRow>("SELECT * FROM phone_log WHERE provider_sid = ?", sid); return r ? { ...toLog(r), userId: r.user_id, callId: r.call_id } : null; },
  list: (userId: string, limit = 50) => q.all<LogRow>("SELECT * FROM phone_log WHERE user_id = ? ORDER BY created_at DESC LIMIT ?", userId, Math.min(200, Math.max(1, limit))).map(toLog),
};

// ── May this person be contacted now? ────────────────────────────────────────────────────────────────────────────────
const DAY = 86_400_000;
/** Day of week (1 = Monday) and "HH:MM" in a time zone. */
export function localClock(t: number, zone: string): { day: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(t));
  const get = (k: string) => parts.find((p) => p.type === k)?.value ?? "";
  const day = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  return { day, hhmm: `${get("hour")}:${get("minute")}` };
}
export const withinHours = (r: PhoneRules, t: number) => { const c = localClock(t, r.timezone); return r.days.includes(c.day) && c.hhmm >= r.start && c.hhmm < r.end; };

function monthStart(t: number) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
export const spentThisMonth = (userId: string, t = now()) => q.get<{ c: number | null }>("SELECT SUM(cost_cents) AS c FROM phone_log WHERE user_id = ? AND created_at >= ?", userId, monthStart(t))!.c ?? 0;
const sentToday = (userId: string, channel: LogChannel, t: number) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM phone_log WHERE user_id = ? AND channel = ? AND direction = 'out' AND kind != 'approval' AND status NOT IN ('refused') AND created_at > ?", userId, channel, t - DAY)!.n;

/**
 * Why `number` may not be called / sent an SMS / a WhatsApp message by a bot now, in English (translated where shown), or
 * null. `estimateCents`: what this one would cost at most. The owner's own number skips the hours (their own choice), and
 * so does an answer in a conversation the person started (`ignoreHours`).
 */
export function refusalFor(userId: string, number: string, channel: LogChannel, estimateCents: number, t = now(), opts: { ignoreHours?: boolean } = {}): string | null {
  const r = phoneRules(userId);
  const own = number === ownerNumberOf(userId);
  if (!own && dnc.has(userId, number)) return "This number is on your do-not-call list.";
  if (channel !== "call" && optOuts.has(userId, channel, number)) return "This person replied STOP: they receive nothing more from your bots.";
  if (!own && !opts.ignoreHours && channel !== "whatsapp_cloud" && !withinHours(r, t)) return "Outside the hours you allow for calls and SMS (Settings → Telephony).";
  if (channel === "call" && sentToday(userId, "call", t) >= r.maxCallsPerDay) return "The day's cap of calls is reached (Settings → Telephony).";
  if (channel === "sms" && sentToday(userId, "sms", t) >= r.maxSmsPerDay) return "The day's cap of SMS is reached (Settings → Telephony).";
  if (r.monthlyCapCents > 0 && spentThisMonth(userId, t) + estimateCents > r.monthlyCapCents) return "This month's spending cap for calls and SMS would be passed (Settings → Telephony).";
  return null;
}
