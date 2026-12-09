import { config } from "../config.js";
import { q } from "../db.js";
import { hm, planAllows, PLAN_FEATURE_REFUSAL } from "../hosted.js";
import { tr } from "../i18n.js";
import { intlOf } from "../lang/index.js";
import { mediaAvailable } from "../media.js";
import { accounts, type AccountRecord } from "../native/accounts.js";
import { eventStart, gcalEvents, isAllDay, outlookEvents } from "../native/tools.js";
import { netGate } from "../netpolicy.js";
import { audit, bots, clip, newId, rows, settings, users, type BotRecord } from "../store.js";
import { meetingLink, PLATFORM_LABEL, type MeetingPlatform } from "./links.js";
import { meetings } from "./session.js";
import type { ScheduledMeeting, ScheduledStatus } from "./types.js";

/**
 * Spec 09 V1-020 — « rejoins la réunion de 14 h » (docs/EXTENSIONS.md « Bot en réunion »).
 *
 *  - Later joins. The owner's approval card of meeting_join shows the time; the join is then kept here
 *    (meeting_bot_scheduled), so a server restart loses nothing. A sweep every 30 seconds starts each one a minute
 *    before its time, after checking again that the plan still includes meetings (planAllows), that the bot still
 *    exists, still has its meeting tools (computer family on, the server's media) and may still reach the link (network
 *    policy). Any refusal is told in the conversation the request came from; nothing is joined. A join more than 30
 *    minutes late (the server was off) is not made. The owner lists and cancels them in the meeting dialog or in chat.
 *  - The meeting from the calendar. meeting_find reads the owner's connected Google Calendar or Outlook accounts with
 *    the existing calendar code (native/tools.ts gcalEvents, outlookEvents) and takes the meeting link out of each
 *    event: Google's `hangoutLink` and `conferenceData.entryPoints[].uri` of type "video" (Events resource,
 *    https://developers.google.com/workspace/calendar/api/v3/reference/events#resource), Outlook's
 *    `onlineMeeting.joinUrl` (onlineMeetingInfo resource, https://learn.microsoft.com/en-us/graph/api/resources/onlinemeetinginfo),
 *    else a link written in the place or the description. Only links meetingLink() accepts are offered. Several events
 *    match: the bot asks which one.
 */
q.run(`CREATE TABLE IF NOT EXISTS meeting_bot_scheduled (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, bot_id TEXT NOT NULL, thread INTEGER NOT NULL DEFAULT 0,
  platform TEXT NOT NULL, url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL, max_minutes INTEGER, allow_paid INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL, reason TEXT, created_at INTEGER NOT NULL, done_at INTEGER)`);
q.run("CREATE INDEX IF NOT EXISTS meeting_bot_scheduled_due ON meeting_bot_scheduled (status, at)");

const MINUTE = 60_000;
/** It joins this long before the time (opening the page and the lobby take a moment). */
export const LEAD_MS = MINUTE;
/** Later than this after its time (the server was off), a join is not made. */
export const LATE_MS = 30 * MINUTE;
/** A time sooner than this is a join right now. */
export const SOON_MS = 2 * MINUTE;
export const MAX_AHEAD_MS = 30 * 24 * 60 * MINUTE;
export const MAX_WAITING = 10;

let planCheck: (userId: string) => boolean = (userId) => planAllows(userId, "meetings");
/** V1-002 « réunions » switch of the account's plan, on every join (tools.ts, the sweep below). */
export const meetingsAllowed = (userId: string) => planCheck(userId);
/** Tests only. */
export const setPlanCheck = (f: ((userId: string) => boolean) | null) => { planCheck = f ?? ((userId) => planAllows(userId, "meetings")); };

const toScheduled = (r: any): ScheduledMeeting => ({ id: r.id, botId: r.bot_id, platform: r.platform, url: r.url, title: r.title, at: r.at, maxMinutes: r.max_minutes ?? 0, allowPaid: !!r.allow_paid, status: r.status, reason: r.reason ?? null, createdAt: r.created_at });

/** A time in the owner's own time zone (their profile; else UTC, said). */
export function whenText(userId: string, at: number, locale = users.localeOf(userId)): string {
  const tz = settings.profile(userId).timezone;
  try { if (tz) return new Date(at).toLocaleString(intlOf(locale), { timeZone: tz, dateStyle: "medium", timeStyle: "short" }); } catch { /* unknown zone: UTC below */ }
  return `${new Date(at).toLocaleString(intlOf(locale), { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC`;
}

/** A time the bot gave (ISO 8601 with offset), or why not. */
export function readTime(raw: unknown, at = Date.now()): { at: number } | { error: string } {
  const text = String(raw ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(text)) return { error: "Give the time as an ISO 8601 date and time with its offset, e.g. 2030-01-31T14:00:00+01:00." };
  const t = new Date(text).getTime();
  if (Number.isNaN(t)) return { error: "Give the time as an ISO 8601 date and time with its offset, e.g. 2030-01-31T14:00:00+01:00." };
  if (t < at - LATE_MS) return { error: "That time is already past." };
  if (t > at + MAX_AHEAD_MS) return { error: "A meeting can be planned at most 30 days ahead." };
  return { at: t };
}

export const scheduled = {
  list(userId: string, botId: string): ScheduledMeeting[] {
    return q.all("SELECT * FROM meeting_bot_scheduled WHERE user_id = ? AND bot_id = ? AND (status = 'waiting' OR done_at > ?) ORDER BY status = 'waiting' DESC, at LIMIT 20", userId, botId, Date.now() - 2 * 86_400_000).map(toScheduled);
  },
  waiting(botId: string): ScheduledMeeting[] { return q.all("SELECT * FROM meeting_bot_scheduled WHERE bot_id = ? AND status = 'waiting' ORDER BY at", botId).map(toScheduled); },
  get(userId: string, id: string): ScheduledMeeting | null { const r = q.get("SELECT * FROM meeting_bot_scheduled WHERE id = ? AND user_id = ?", id, userId); return r ? toScheduled(r) : null; },

  /** Keeps a join the OWNER approved for later (the caller checked who asks and the link). Returns it, or an English problem. */
  add(bot: BotRecord, o: { platform: MeetingPlatform; url: string; at: number; title?: string; thread?: number; maxMinutes?: number; allowPaid?: boolean }): ScheduledMeeting | string {
    if (scheduled.waiting(bot.id).length >= MAX_WAITING) return `At most ${MAX_WAITING} meetings can wait for this bot: cancel one first.`;
    if (scheduled.waiting(bot.id).some((x) => x.url === o.url && Math.abs(x.at - o.at) < 5 * MINUTE)) return "This meeting is already planned at that time.";
    const id = newId("mts");
    q.run("INSERT INTO meeting_bot_scheduled (id, user_id, bot_id, thread, platform, url, title, at, max_minutes, allow_paid, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'waiting', ?)",
      id, bot.userId, bot.id, o.thread ?? 0, o.platform, o.url, clip(String(o.title ?? "").replace(/\s+/g, " ").trim(), 120), o.at, Number.isInteger(o.maxMinutes) ? (o.maxMinutes as number) : null, o.allowPaid ? 1 : 0, Date.now());
    audit(bot.userId, "computer", `${bot.name} will join a ${PLATFORM_LABEL[o.platform]} meeting on ${new Date(o.at).toISOString()}`, bot.id);
    return scheduled.get(bot.userId, id)!;
  },
  /** The owner cancels a join that still waits. False: no such waiting join of theirs. */
  cancel(userId: string, id: string): boolean {
    return q.run("UPDATE meeting_bot_scheduled SET status = 'cancelled', done_at = ? WHERE id = ? AND user_id = ? AND status = 'waiting'", Date.now(), id, userId).changes > 0;
  },
};

function close(id: string, status: ScheduledStatus, reason: string | null) { q.run("UPDATE meeting_bot_scheduled SET status = ?, reason = ?, done_at = ? WHERE id = ?", status, reason, Date.now(), id); }

/** One sweep: every join whose time has come is started, or refused with the reason told in its conversation. */
export function scheduledSweep(at = Date.now()): string[] {
  const started: string[] = [];
  const due = q.all<any>("SELECT * FROM meeting_bot_scheduled WHERE status = 'waiting' AND at <= ? ORDER BY at LIMIT 50", at + LEAD_MS);
  for (const r of due) {
    // Claimed first: a second sweep (or server) never starts it twice.
    if (q.run("UPDATE meeting_bot_scheduled SET status = 'started', done_at = ? WHERE id = ? AND status = 'waiting'", Date.now(), r.id).changes === 0) continue;
    try {
    const s = toScheduled(r);
    const bot = bots.byId(s.botId);
    if (!bot || bot.userId !== r.user_id || bot.kind !== "agent") { close(s.id, "failed", "bot_gone"); continue; }
    const loc = users.localeOf(bot.userId);
    const label = PLATFORM_LABEL[s.platform];
    const vars = { meeting: label, when: whenText(bot.userId, s.at, loc), title: s.title || label };
    const say = (english: string, extra: Record<string, string> = {}) => rows.append(bot, { kind: "message", role: "assistant", text: tr(loc, english, { ...vars, ...extra }) }, r.thread || undefined);
    const refuse = (reason: string, english: string, extra: Record<string, string> = {}) => { close(s.id, "failed", reason); say(english, extra); };
    if (at - s.at > LATE_MS) { refuse("missed", "I did not join the {meeting} meeting « {title} » planned for {when}: the server was off at that time, and it is now too late."); continue; }
    if (!meetingsAllowed(bot.userId)) { refuse("plan", "I did not join the {meeting} meeting « {title} » planned for {when}: {why}", { why: hm(loc, PLAN_FEATURE_REFUSAL.meetings) }); continue; }
    if (!mediaAvailable() || bot.disabledTools.includes("computer")) { refuse("not_allowed", "I did not join the {meeting} meeting « {title} » planned for {when}: meetings are switched off for me now."); continue; }
    const link = meetingLink(s.url);
    const net = link.ok ? netGate(bot, link.url, "meeting_join") : "bad link";
    if (!link.ok || net) { refuse("network", "I did not join the {meeting} meeting « {title} » planned for {when}: its link is no longer allowed for me."); continue; }
    say("It is time: I am joining the {meeting} meeting « {title} » planned for {when}.");
    const m = meetings.start(bot, { platform: link.platform, url: link.url, thread: r.thread || undefined, maxMinutes: s.maxMinutes || undefined, allowPaid: s.allowPaid });
    if (typeof m === "string") { close(s.id, "failed", "busy"); say(m); continue; }
    started.push(s.id);
    } catch (err) {
      // One planned join that fails never stops the others: it is closed as failed (never retried twice) and logged.
      console.error("[meeting-bot] planned", r.id, (err as Error)?.message ?? err);
      try { q.run("UPDATE meeting_bot_scheduled SET status = 'failed', reason = 'error', done_at = ? WHERE id = ? AND status = 'started'", Date.now(), r.id); } catch { /* logged above */ }
    }
  }
  return started;
}

let timer: ReturnType<typeof setInterval> | null = null;
/** Every 30 seconds; not under NO_SCHEDULER (tests call scheduledSweep themselves). */
export function startScheduledMeetings() {
  if (timer || config.schedulerOff) return;
  timer = setInterval(() => { try { scheduledSweep(); } catch (err) { console.error("[meeting-bot] planned", (err as Error)?.message ?? err); } }, 30_000);
  timer.unref?.();
}

// ── The meeting from the calendar ─────────────────────────────────────────────────────────────────────────────────
export interface CalendarMeeting { title: string; start: number; end: number | null; url: string | null; platform: MeetingPlatform | null; account: string }
export type CalendarSource = (userId: string, from: Date, to: Date) => Promise<{ events: CalendarMeeting[]; accounts: number; errors: string[] }>;

const URL_RE = /https:\/\/[^\s<>"'()\[\]]+/g;
/** The first joinable meeting link of an event: the service's own field first, then a link in its place or text. */
export function meetingLinkOf(app: string, e: any): { url: string; platform: MeetingPlatform } | null {
  const fields: unknown[] = app === "outlook"
    ? [e?.onlineMeeting?.joinUrl, e?.location?.displayName, e?.bodyPreview]
    : [e?.hangoutLink, ...((e?.conferenceData?.entryPoints ?? []) as any[]).filter((p) => p?.entryPointType === "video").map((p) => p?.uri), e?.location, e?.description];
  for (const f of fields) {
    if (typeof f !== "string") continue;
    for (const raw of f.match(URL_RE) ?? []) {
      const l = meetingLink(raw.replace(/[.,;:!?]+$/, ""));
      if (l.ok) return { url: l.url, platform: l.platform };
    }
  }
  return null;
}

const realSource: CalendarSource = async (userId, from, to) => {
  const list = accounts.ready(userId).filter((a: AccountRecord) => a.app === "gcalendar" || a.app === "outlook");
  const events: CalendarMeeting[] = [], errors: string[] = [];
  for (const acc of list) {
    try {
      const found = acc.app === "outlook" ? await outlookEvents(acc, from, to, 50) : await gcalEvents(acc, from, to, 50);
      for (const e of found) {
        if (isAllDay(acc, e) || e.status === "cancelled" || e.isCancelled) continue;
        const start = eventStart(acc, e);
        if (!start) continue;
        const end = eventStart(acc, { start: e.end });
        const link = meetingLinkOf(acc.app, e);
        events.push({ title: clip(String((acc.app === "outlook" ? e.subject : e.summary) ?? "").replace(/\s+/g, " ").trim(), 160), start: start.getTime(), end: end?.getTime() ?? null, url: link?.url ?? null, platform: link?.platform ?? null, account: acc.name });
      }
    } catch (err) { errors.push(`${acc.name}: ${clip((err as Error).message, 160)}`); }
  }
  return { events, accounts: list.length, errors };
};
let source: CalendarSource = realSource;
/** Tests only. */
export const setCalendarSource = (s: CalendarSource | null) => { source = s ?? realSource; };

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");

/** The calendar events that match a time and/or words of the title, the nearest first. */
export async function findMeetings(bot: BotRecord, o: { query?: string; at?: number }, clock = Date.now()): Promise<{ matches: CalendarMeeting[]; noLink: number; accounts: number; errors: string[] }> {
  const from = new Date(o.at ? o.at - 3 * 60 * MINUTE : clock - 30 * MINUTE);
  const to = new Date(o.at ? o.at + 3 * 60 * MINUTE : clock + 7 * 24 * 60 * MINUTE);
  const got = await source(bot.userId, from, to);
  const words = norm(String(o.query ?? "")).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 2);
  let list = got.events.filter((e) => words.every((w) => norm(e.title).includes(w)));
  if (o.at) {
    const t = o.at;
    const near = list.filter((e) => (e.start <= t && (e.end ?? e.start + 60 * MINUTE) > t) || Math.abs(e.start - t) <= 30 * MINUTE);
    if (near.length) list = near;
    list.sort((a, b) => Math.abs(a.start - t) - Math.abs(b.start - t));
  } else list.sort((a, b) => a.start - b.start);
  const matches = list.filter((e) => e.url).slice(0, 8);
  return { matches, noLink: list.filter((e) => !e.url).length, accounts: got.accounts, errors: got.errors };
}
