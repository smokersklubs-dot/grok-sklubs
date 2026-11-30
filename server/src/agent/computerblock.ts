import { tr } from "../i18n.js";
import type { Locale } from "../shared.js";
import { rows, type BotRecord } from "../store.js";
import type { ToolOutput } from "./tools.js";

/**
 * Load fix 7 (docs/CAPACITE.md, problème 7): a tool that could not get a computer — every computer busy
 * (linux.ts ComputersBusyError), or no room on the disk for a new one (computerguard.ts ComputerDiskFullError) — no longer
 * ends in the model repeating Docker's English words inside a reply in another language. The person gets one card in
 * their language with Continue (the remedy: try again once a computer or some disk is free), the turn stops there,
 * and the step line says it in a few translated words. Nothing done so far is lost.
 */
const BLOCKED = new Set(["ComputersBusyError", "ComputerDiskFullError"]);
export const isComputerBlocked = (err: unknown): boolean => BLOCKED.has(String((err as Error)?.name ?? ""));

export const BUSY_CARD = "All the computers of this server are busy with other work right now, so mine could not start. Nothing was stopped. Tell me to continue in a few minutes.";
export const DISK_CARD = "The server's disk is almost full ({mb} MB free), so I could not get a computer to work on. Nothing was lost. Free some space on the server (or ask its owner to), then press Continue.";

/** The short words next to the failed step. */
export function blockedSummary(locale: Locale, err: unknown): string | null {
  if (!isComputerBlocked(err)) return null;
  return (err as Error).name === "ComputersBusyError" ? tr(locale, "all computers are busy") : tr(locale, "the server's disk is almost full");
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
    if (e.name === "ComputersBusyError") rows.append(turn.bot, { kind: "notice", tone: "warn", text: tr(loc, BUSY_CARD), action: { kind: "continue", status: "pending", reason: "busy" } }, turn.thread || undefined);
    else rows.append(turn.bot, { kind: "notice", tone: "warn", text: tr(loc, DISK_CARD, { mb: e.freeMb ?? 0 }), action: { kind: "continue", status: "pending" } }, turn.thread || undefined);
  }
  return {
    content: `Tool error: ${e.message} The user already sees a card about this in their own language, with a Continue button: do not repeat this error and do not try again now. Stop here.`,
    isError: true, endTurn: true, summary: blockedSummary(loc, err) ?? undefined,
  };
}
