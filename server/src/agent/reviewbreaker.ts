import { tr } from "../i18n.js";
import { rows } from "../store.js";
import { userWordsFor } from "./grounding.js";
import type { Turn } from "./loop.js";

/**
 * Coupe-circuit du relecteur automatique (mode « auto »). Idée tirée du comportement décrit par andrewyng/openworker
 * (MIT), écrite ici sans son code.
 *
 * In "auto" mode the reviewer model lets actions through without asking. When the owner refuses BREAKER_REFUSALS
 * approval cards in a row in one conversation, the bot is evidently heading somewhere they do not want: the reviewer is
 * paused there, and every action that needs a decision goes to the owner on a card — as in "always ask" — until the owner
 * writes in that conversation again (their message resets it). An approval they grant resets the count too. Only an
 * action the rules already allow, or one they already refuse, is unaffected: the breaker never lets more through.
 * Kept in memory: a restart of the server lifts the pause (it only ever makes the bot ask more, never less).
 */
export const BREAKER_REFUSALS = 3;

interface State { refusals: number; lastAt: number; trippedAt: number | null }
const states = new Map<string, State>();
const keyOf = (botId: string, thread: number) => `${botId}~${thread}`;

/**
 * The owner answered an approval card in this conversation. Refusals count "in a row" only while the owner has not
 * written in between (lastOwnerWordAt: their latest message here). Returns true when this refusal just paused the reviewer.
 */
export function noteOwnerAnswer(botId: string, thread: number, allowed: boolean, lastOwnerWordAt: number | null = null, at = Date.now()): boolean {
  const k = keyOf(botId, thread);
  if (allowed) { states.delete(k); return false; }
  const prev = states.get(k);
  const s = prev && !(lastOwnerWordAt !== null && lastOwnerWordAt > prev.lastAt) ? prev : { refusals: 0, lastAt: at, trippedAt: null };
  s.refusals += 1;
  s.lastAt = at;
  const tripped = s.trippedAt === null && s.refusals >= BREAKER_REFUSALS;
  if (tripped) s.trippedAt = at;
  states.set(k, s);
  return tripped;
}

/** Whether the reviewer is paused in this conversation. A message the owner wrote after the pause lifts it. */
export function reviewerPaused(botId: string, thread: number, lastOwnerWordAt: number | null): boolean {
  const k = keyOf(botId, thread);
  const s = states.get(k);
  if (!s || s.trippedAt === null) return false;
  if (lastOwnerWordAt !== null && lastOwnerWordAt > s.trippedAt) { states.delete(k); return false; }
  return true;
}

/** Called where the owner's answer to a card is read (loop.ts): counts it and, in "auto" mode, says so once. */
export function ownerAnswered(turn: Pick<Turn, "bot" | "user" | "thread">, allowed: boolean): void {
  const thread = turn.thread ?? 0;
  const words = userWordsFor(turn.bot, thread);
  const last = words.length ? Math.max(...words.map((w) => w.at)) : null;
  if (!noteOwnerAnswer(turn.bot.id, thread, allowed, last) || turn.bot.autonomy !== "auto") return;
  rows.append(turn.bot, { kind: "notice", tone: "warn", text: tr(turn.user.locale, "You refused {n} actions in a row: I stop deciding alone here and ask you for each action until your next message.", { n: BREAKER_REFUSALS }) }, thread || undefined);
}

/** The card's reason while paused. */
export const pausedWhy = (locale: string) => tr(locale, "You refused {n} actions in a row in this conversation: I ask you for each one until your next message.", { n: BREAKER_REFUSALS });

/** For tests. */
export const resetBreakers = () => states.clear();
