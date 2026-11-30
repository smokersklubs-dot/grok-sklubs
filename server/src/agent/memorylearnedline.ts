import { tr } from "../i18n.js";
import { clip, rows, users, type BotRecord } from "../store.js";

/**
 * Memory panel (sweep reports DS-Bot / Hermes): when the bot learns a NEW note by itself (the background pass after a
 * conversation, memory.ts), one short line says so in its chat — what it kept, and where to see or remove it (Settings →
 * Memory, or the bot's Memory tab). A note the owner asked for (memory_save) already shows as a step of the turn. Nothing
 * when nothing new was learned. Our own code.
 */
export function noteLearnedLine(bot: BotRecord, added: string[]): void {
  if (!added.length || bot.kind !== "agent") return;
  const loc = users.localeOf(bot.userId);
  const first = clip(added[0].replace(/\s+/g, " ").trim(), 120);
  const text = added.length === 1
    ? tr(loc, "🧠 New note learned: “{text}”. You can see it, change it or remove it in the bot’s Memory.", { text: first })
    : tr(loc, "🧠 {n} new notes learned, such as “{text}”. You can see them, change them or remove them in the bot’s Memory.", { n: added.length, text: first });
  rows.append(bot, { kind: "notice", tone: "info", text });
}
