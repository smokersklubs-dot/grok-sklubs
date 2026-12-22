import { getLive } from "./bus.js";
import { config } from "./config.js";
import { q } from "./db.js";
import { tr } from "./i18n.js"; import { intlOf } from "./lang/index.js";
import { accountHasRoom, claimPlace, dropClaim, linuxScreen, serverPlacesFor, setAccountCap, setAccountWaitNotice, setLentNotice, setOperatorCheck, type AccountWait } from "./linux.js";
import type { Locale } from "./shared.js";
import { bots, rows, users, type BotRecord } from "./store.js";

/**
 * D-23 (docs/release/RECETTE.md), owner's decision « 1 ordinateur par compte »: outside hosted mode the MAX_DESKTOPS
 * computers used to be common to every account, so one account whose bots all worked made another account wait 90 s,
 * then "all computers busy". Now each account keeps at most MAX_DESKTOPS_PER_ACCOUNT computers awake (1 by default; the
 * bots that share one computer count once), on top of MAX_DESKTOPS for the server: linux.ts accountRoom.
 *
 * The server's owner and its operators (same rule as hosted.ts isOperator: the oldest account, or users.server_role =
 * 'operator') get MAX_DESKTOPS_PER_ACCOUNT_OPERATOR instead — MAX_DESKTOPS by default, i.e. exempt; set it to 1 to treat
 * them like everyone. In hosted mode, the plan's computers awake (hosted.ts awakeLimitFor) apply too: the stricter wins.
 *
 * This file says it in the person's language: a line in the waiting bot's chat (who uses the account's computer, the
 * place in line), and, past COMPUTER_WAIT_SEC, a card with the remedies — wait (the bot goes on by itself as soon as the
 * account's computer is free), stop the other bot's task, or press Continue later. Never a dead end: nothing is stopped.
 */

/** Same rule as hosted.ts isOperator (not imported: hosted.ts loads computer.ts, which loads this file). */
export function isServerOperator(userId: string): boolean {
  const owner = q.get<{ id: string }>("SELECT id FROM users ORDER BY created_at ASC, rowid ASC LIMIT 1")?.id ?? null;
  if (userId === owner) return true;
  return q.get<{ server_role: string }>("SELECT server_role FROM users WHERE id = ?", userId)?.server_role === "operator";
}
/**
 * How many computers this account may keep awake at once (linux.ts ignores a share of MAX_DESKTOPS or more, and null).
 * An id that is no account (the server's own desk test, desktest.ts, with its two invented bots at once) has no share.
 */
export const accountCap = (userId: string): number | null => {
  if (!q.get("SELECT 1 FROM users WHERE id = ?", userId)) return null;
  return isServerOperator(userId) ? config.maxDesktopsPerAccountOperator : config.maxDesktopsPerAccount;
};
setAccountCap(accountCap);
setOperatorCheck(isServerOperator);

const nameOf = (id: string, locale: Locale) => bots.byId(id)?.name ?? tr(locale, "another bot of this account");
const listOf = (ids: string[], locale: Locale) => {
  const names = [...new Set(ids)].map((id) => nameOf(id, locale));
  if (!names.length) return tr(locale, "another bot of this account");
  return names.length === 1 ? names[0] : new Intl.ListFormat(intlOf(locale), { type: "conjunction" }).format(names);
};
const waited = (ms: number) => { const s = Math.max(1, Math.round(ms / 1000)); return s < 60 ? `${s} s` : `${Math.round(s / 60)} min`; };

export const waitTiming = { announceAfterMs: 2_000 };

export function accountWaitLine(locale: Locale, holders: string[], ahead: string[]): string {
  const h = listOf(holders, locale);
  if (!ahead.length) return tr(locale, "This account's computer is being used by {holders} (this server gives each account its own share of computers). I am waiting for my turn (next in line). I will go on by myself as soon as it is free.", { holders: h });
  return tr(locale, "This account's computer is being used by {holders} (this server gives each account its own share of computers). I am waiting for my turn: number {position} in line, behind {ahead}. I will go on by myself as soon as it is free.", { holders: h, position: ahead.length + 1, ahead: listOf(ahead, locale) });
}

/** One wait of one bot for its account's computer: a line in its chat once the wait gets long, closed at the end. */
class AccountWaitNotice implements AccountWait {
  private seq: number | null = null;
  private generation = 0;
  private last = "";
  private readonly locale: Locale;
  private readonly startedAt = Date.now();
  constructor(private readonly bot: BotRecord) { this.locale = users.localeOf(bot.userId); }
  waiting(holders: string[], ahead: string[]) {
    if (Date.now() - this.startedAt < waitTiming.announceAfterMs) return;
    const text = accountWaitLine(this.locale, holders, ahead);
    if (text === this.last) return;
    this.last = text;
    try {
      if (this.seq === null) { const row = rows.append(this.bot, { kind: "notice", tone: "info", text }); this.seq = row.seq; this.generation = row.generation; }
      else rows.rewrite(this.bot, this.generation, this.seq, { kind: "notice", tone: "info", text });
    } catch { /* the bot was deleted while it waited */ }
  }
  private close(text: string, tone: "info" | "warn") {
    if (this.seq === null) return;
    try { rows.rewrite(this.bot, this.generation, this.seq, { kind: "notice", tone, text }); } catch { /* gone */ }
  }
  got() { this.close(tr(this.locale, "I waited {time} for this account's computer; it is my turn now, I am going on.", { time: waited(Date.now() - this.startedAt) }), "info"); }
  gaveUp() { this.close(tr(this.locale, "This account's computer was still in use after {time}: I stopped waiting.", { time: waited(Date.now() - this.startedAt) }), "warn"); }
}
setAccountWaitNotice((botIds) => {
  // A shared computer serves several bots: the one waiting is not known here (its card still comes with the error).
  const bot = botIds.length === 1 ? bots.byId(botIds[0]) : null;
  return bot ? new AccountWaitNotice(bot) : null;
});

export const ACCOUNT_BUSY_CARD = "{holders} is using this account's computer for a task right now (this server gives each account its own share of computers), so mine could not start. Nothing was stopped and nothing is lost. You can wait: I will go on by myself as soon as it is free. You can also stop the task of {holders} (open it and press Stop), or press Continue later.";
export const accountBusyCard = (locale: Locale, holders: string[]) => tr(locale, ACCOUNT_BUSY_CARD, { holders: listOf(holders, locale) });

// ── "I will go on by myself as soon as it is free" ───────────────────────────────────────────────────────────────
/** agent/loop.ts continueAfterStepLimit, wired in index.ts (as if the person pressed Continue; once per card). */
let resume: (bot: BotRecord, seq: number) => boolean = () => false;
export const setAccountResume = (fn: typeof resume) => { resume = fn; };
/** For tests: how often a card looks whether the account's computer is free, and for how long at most. */
export const resumeTiming = { stepMs: 3_000, maxMs: 12 * 3_600_000 };
const watching = new Map<string, ReturnType<typeof setInterval>>();

const threadOf = (bot: BotRecord, seq: number) => rows.get(bot.id, bot.generation, seq)?.thread ?? 0;
/** The bot is at work in this conversation: the person wrote again, or pressed Continue on another card. */
function atWork(botId: string, thread: number): boolean {
  const l = getLive(botId);
  return l.tasks ? l.tasks.some((t) => t.running && t.thread === thread) : l.running && (l.thread ?? 0) === thread;
}
/** It got its computer that way and worked in this conversation since the card: doing it again would do (and cost) it twice. */
const wentOn = (bot: BotRecord, seq: number, thread: number) => linuxScreen.isOpen(bot.id)
  && !!q.get("SELECT 1 FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND seq > ? AND kind = 'step' AND json_extract(body, '$.status') = 'done' LIMIT 1", bot.id, bot.generation, thread, seq);

/**
 * After the card (row `seq`): the bot's work goes on by itself once `ready` (by default: its account has room), unless
 * Continue was pressed or it went on otherwise. `ended` is told once, with whether the work went on. False when this card
 * is already watched.
 */
export function resumeWhenFree(bot: BotRecord, seq: number, ready = () => accountHasRoom(bot.userId), ended?: (resumed: boolean) => void): boolean {
  const id = `${bot.id}:${seq}`;
  if (watching.has(id)) return false;
  const until = Date.now() + resumeTiming.maxMs, thread = threadOf(bot, seq);
  const timer = setInterval(() => {
    try {
      if (Date.now() > until || !bots.byId(bot.id) || wentOn(bot, seq, thread)) { stop(false); return; }
      if (atWork(bot.id, thread) || !ready()) return;
      const live = bots.byId(bot.id);
      stop(!!live && resume(live, seq));
    } catch (err) { stop(false); console.error("[account computer]", err); }
  }, resumeTiming.stepMs);
  timer.unref?.();
  watching.set(id, timer);
  return true;
  function stop(resumed: boolean) { clearInterval(timer); watching.delete(id); ended?.(resumed); }
}
/** For tests: the cards still waiting to go on by themselves. */
export const resumeWatches = () => watching.size;

// ── Every computer of the server busy: the cards go on one at a time ─────────────────────────────────────────────
/** The bots whose card waits for a place on the server, in the order they came. */
const line = new Map<string, { bot: BotRecord; thread: number }>();
/** The ones that just went on, by bot: a place is kept for each until its computer is awake (or `until`). */
const goingOn = new Map<string, { userId: string; until: number }>();
/** The card allowed to go on now: the first in line whose account has room, one per free place (never all of them for one place). */
function nextInLine(): string | null {
  for (const [botId, g] of goingOn) if (g.until < Date.now() || linuxScreen.isOpen(botId)) goingOn.delete(botId);
  for (const [id, { bot, thread }] of line) {
    if (atWork(bot.id, thread) || [...goingOn.values()].some((g) => g.userId === bot.userId) || !accountHasRoom(bot.userId)) continue;
    if (serverPlacesFor(bot.userId) > goingOn.size) return id;
  }
  return null;
}
/** After the card (row `seq`) of a computer that found no place on the server: its work goes on by itself, in its turn. */
export function resumeInLine(bot: BotRecord, seq: number, ended?: (resumed: boolean) => void): boolean {
  const id = `${bot.id}:${seq}`;
  if (line.has(id)) return false;
  line.set(id, { bot, thread: threadOf(bot, seq) });
  return resumeWhenFree(bot, seq, () => nextInLine() === id, (resumed) => {
    line.delete(id);
    if (resumed) goingOn.set(bot.id, { userId: bot.userId, until: Date.now() + lendTiming.graceMs });
    ended?.(resumed);
  });
}

// ── Owner's decision « Je garde les 4, mais si un client a besoin, je partage » (linux.ts serverRoom) ─────────────────
/** The operator's line when one of its idle computers was put to sleep for a customer: nothing about that customer. */
export const LENT_LINE = "One of your computers was lent to a customer who needed it: it was idle, so it went to sleep (its files are kept). It wakes again by itself when you need it.";
setLentNotice((botIds) => {
  const bot = botIds.map((id) => bots.byId(id)).find((b): b is BotRecord => !!b);
  if (!bot) return;
  try { rows.append(bot, { kind: "notice", tone: "info", text: tr(users.localeOf(bot.userId), LENT_LINE) }); } catch { /* the bot was deleted */ }
});

/** A customer's card when every computer is busy and an operator's extra one will be lent to it once its task ends. */
export const LEND_CARD = "All the computers of this server are busy right now, so mine could not start. Nothing was stopped and nothing is lost. One of them will be lent to me as soon as its current task ends: I will go on by myself then. You can also press Continue later.";
export const lendCard = (locale: Locale) => tr(locale, LEND_CARD);
/** For tests: how long the customer keeps its place ahead of the operator once its work went on (until its computer wakes). */
export const lendTiming = { graceMs: 120_000 };
/** After that card: the customer keeps its place ahead of the operator's extra computers and goes on by itself once one is free. */
export function lendWhenFree(bot: BotRecord, seq: number) {
  const id = `lend:${bot.id}:${seq}`;
  claimPlace(id, bot.userId);
  const started = resumeInLine(bot, seq, (resumed) => (resumed ? claimPlace(id, bot.userId, Date.now() + lendTiming.graceMs) : dropClaim(id)));
  if (!started) dropClaim(id);
}
