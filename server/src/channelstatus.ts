/**
 * Nightly l. 179 — small status signs on the owner's own message in Telegram, Slack and Discord: seen and being worked on,
 * done, failed, stopped (our own code; the idea from Nightly Labs OpenBot, behaviour only).
 *
 * When the owner's message from a channel reaches the bot, the service puts « working » on it at once. The next thing the
 * bot puts in its main chat after that message decides the end sign:
 *   - a finished reply (text or files)                                  → done
 *   - an error notice, or a failure card                                → failed
 *   - « Stopped. », a stall notice the bot stopped on, a time-limit stop → stopped
 * An approval or a question it waits on leaves « working » (the work is not over). A sign never set within
 * STATUS_TTL_MS is dropped. Each service sets its own emoji (telegram.ts, slack.ts, discord.ts):
 *   Telegram setMessageReaction (one reaction replaces the bot's previous one; only emoji of Telegram's list,
 *   https://core.telegram.org/bots/api#reactiontypeemoji): 👀 working, 👌 done, 💔 failed, 😴 stopped.
 *   Slack reactions.add / reactions.remove (reactions:write, https://docs.slack.dev/reference/methods/reactions.add/):
 *   eyes, white_check_mark, x, black_square_for_stop.
 *   Discord PUT / DELETE /channels/{id}/messages/{id}/reactions/{emoji}/@me
 *   (https://discord.com/developers/docs/resources/message#create-reaction): 👀 ✅ ❌ ⏹️.
 */
import { subscribe } from "./bus.js";
import { tr } from "./i18n.js";
import type { Locale, Row } from "./shared.js";

export type WorkState = "working" | "done" | "failed" | "stopped";
export const STATUS_TTL_MS = 2 * 3600_000;

export const TELEGRAM_SIGNS: Record<WorkState, string> = { working: "👀", done: "👌", failed: "💔", stopped: "😴" };
export const SLACK_SIGNS: Record<WorkState, string> = { working: "eyes", done: "white_check_mark", failed: "x", stopped: "black_square_for_stop" };
export const DISCORD_SIGNS: Record<WorkState, string> = { working: "👀", done: "✅", failed: "❌", stopped: "⏹️" };

/** What a row of the main chat says about the work the owner's message started; null: nothing yet. */
export function stateFromRow(r: Row, locale: Locale | undefined): Exclude<WorkState, "working"> | null {
  if (r.thread) return null;
  const b = r.body;
  if (b.kind === "message") return b.role === "assistant" && !b.streaming && (!!b.text.trim() || !!b.attachments?.length) ? "done" : null;
  if (b.kind === "card") return b.card.type === "failure" ? "failed" : null;
  if (b.kind !== "notice") return null;
  if (b.action?.kind === "watch" && b.action.status === "stopped") return "stopped";
  if (b.action?.kind === "continue" && b.action.status === "pending" && (b.action.reason === "timeout" || b.action.reason === "gone")) return "stopped";
  if (b.text === tr(locale, "Stopped.")) return "stopped";
  return b.tone === "error" ? "failed" : null;
}

interface Waiting { since: number; afterSeq: number; set: (s: Exclude<WorkState, "working">) => void; locale: Locale | undefined }
const waiting = new Map<string, Waiting[]>();
const watched = new Set<string>();

/**
 * The owner's message (its row `seq` in the bot's main chat) came from a channel: « working » is set now by `set`, the
 * end sign once the work ends. `set` never throws (each service catches its own errors).
 */
export function trackWork(bot: { id: string; userId: string }, seq: number, locale: Locale | undefined, set: (s: WorkState) => void) {
  set("working");
  const list = (waiting.get(bot.id) ?? []).filter((w) => Date.now() - w.since < STATUS_TTL_MS);
  list.push({ since: Date.now(), afterSeq: seq, set, locale });
  waiting.set(bot.id, list.slice(-20));
  if (watched.has(bot.userId)) return;
  watched.add(bot.userId);
  subscribe(bot.userId, (e) => { if (e.type === "rows") for (const r of e.rows) settleFrom(e.botId, r); });
}

/** A row of a bot's conversation: the messages it answers get their end sign. */
export function settleFrom(botId: string, r: Row) {
  const list = waiting.get(botId);
  if (!list?.length) return;
  const state = stateFromRow(r, list[0].locale);
  if (!state) return;
  const left = list.filter((w) => {
    if (r.seq <= w.afterSeq) return true;
    try { w.set(state); } catch { /* the service's own problem */ }
    return false;
  });
  if (left.length) waiting.set(botId, left); else waiting.delete(botId);
}

/** « /stop » typed in a channel: every message still being worked on is marked stopped. */
export function stopAllWork(botId: string) {
  for (const w of waiting.get(botId) ?? []) { try { w.set("stopped"); } catch { /* ignore */ } }
  waiting.delete(botId);
}
