import { tr } from "../i18n.js";
import type { Locale } from "../shared.js";
import { rows, type BotRecord } from "../store.js";
import type { ToolOutput } from "./tools.js";
import { accountBusyCard, lendCard, lendWhenFree, resumeInLine, resumeWhenFree } from "../accountcomputers.js";
import type { AccountComputerBusyError } from "../linux.js";

/**
 * Load fix 7 (docs/CAPACITE.md, problème 7): a tool that could not get a computer — every computer busy
 * (linux.ts ComputersBusyError), or no room on the disk for a new one (computerguard.ts ComputerDiskFullError) — no longer
 * ends in the model repeating Docker's English words inside a reply in another language. The person gets one card in
 * their language with Continue (the remedy: try again once a computer or some disk is free), the turn stops there,
 * and the step line says it in a few translated words. Nothing done so far is lost.
 */
const BLOCKED = new Set(["ComputersBusyError", "ComputerDiskFullError"]);
export const isComputerBlocked = (err: unknown): boolean => BLOCKED.has(String((err as Error)?.name ?? ""));

export const BUSY_CARD = "All the computers of this server are busy with other work right now, so mine could not start. Nothing was stopped and nothing is lost. I will go on by myself as soon as one is free. You can also press Continue later.";
/** Hosted mode: the free plan's share of the server's computers is taken (linux.ts FreePlanBusyError). */
export const FREE_BUSY_CARD = "The computers this service keeps for the free plan are all busy right now, so mine could not start. Nothing was stopped and nothing is lost. I will go on by myself as soon as one is free. You can also press Continue later.";
export const DISK_CARD = "The server's disk is almost full ({mb} MB free), so I could not get a computer to work on. Nothing was lost. Free some space on the server (or ask its owner to), then press Continue.";

/** D-23 (accountcomputers.ts): the account's own computer is busy with another of its bots (not the whole server). */
const accountBusy = (err: unknown): err is AccountComputerBusyError => (err as { account?: unknown })?.account === true;

/** The short words next to the failed step. */
export function blockedSummary(locale: Locale, err: unknown): string | null {
  if (!isComputerBlocked(err)) return null;
  if (accountBusy(err)) return tr(locale, "the account's computer is busy");
  return (err as Error).name === "ComputersBusyError" ? tr(locale, "all computers are busy") : tr(locale, "the server's disk is almost full");
}

/**
 * The card for a computer that could not start because every one was busy (agent/loop.ts, for a whole turn, and
 * blockedToolOutput, for a tool): the server's, or — D-23 — the account's own, which names the bot using it. Either way
 * the work goes on by itself once one is free (accountcomputers.ts, one bot per place on the server); Continue is there too.
 */
export function postBusyNotice(bot: BotRecord, locale: Locale, err: unknown, thread?: number) {
  // A customer held up by the operator's extra computers (linux.ts LendPendingError): one is lent to it once its task ends.
  const lend = (err as { lendSoon?: unknown })?.lendSoon === true;
  const text = accountBusy(err) ? accountBusyCard(locale, err.holders) : lend ? lendCard(locale) : tr(locale, (err as { freePlan?: unknown })?.freePlan === true ? FREE_BUSY_CARD : BUSY_CARD);
  const row = rows.append(bot, { kind: "notice", tone: "warn", text, action: { kind: "continue", status: "pending", reason: "busy" } }, thread || undefined);
  if (accountBusy(err)) resumeWhenFree(bot, row.seq);
  else if (lend) lendWhenFree(bot, row.seq);
  else resumeInLine(bot, row.seq);
}

/** Cards already posted, per turn (one card per turn, however many calls hit it). */
const posted = new WeakSet<object>();

/** For a computer that could not be had: posts the card (once per turn) and returns the tool's answer that ends the turn; else null. */
export function blockedToolOutput(turn: { bot: BotRecord; user: { locale: Locale }; thread?: number }, err: unknown): ToolOutput | null {
  if (!isComputerBlocked(err)) return null;
  const e = err as Error & { freeMb?: number };
  const loc = turn.user.locale;
  if (!posted.has(turn)) {
    posted.add(turn);
    if (e.name === "ComputersBusyError") postBusyNotice(turn.bot, loc, err, turn.thread);
    else rows.append(turn.bot, { kind: "notice", tone: "warn", text: tr(loc, DISK_CARD, { mb: e.freeMb ?? 0 }), action: { kind: "continue", status: "pending" } }, turn.thread || undefined);
  }
  return {
    content: `Tool error: ${e.message} The user already sees a card about this in their own language, with a Continue button: do not repeat this error and do not try again now. Stop here.`,
    isError: true, endTurn: true, summary: blockedSummary(loc, err) ?? undefined,
  };
}
