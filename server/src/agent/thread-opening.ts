import { clip, rows, type BotRecord } from "../store.js";
import { branchContext } from "./editmessage.js";
import { outsiderOf } from "./outsiders.js";

/** What the model is told about the thread it answers in, the first time it speaks there. */
export function threadOpening(bot: BotRecord, thread: number): string {
  const parent = rows.get(bot.id, bot.generation, thread);
  if (!parent || parent.body.kind !== "message") return "[This is a thread: a side conversation in your chat.]";
  const who = parent.body.role === "user" ? (parent.body.origin?.kind === "bot" ? parent.body.origin.name : "the user") : "you";
  return `${outsiderOf(bot, thread) ? "" : branchContext(bot, thread)}[This is a thread: a side conversation on one message of your chat, written by ${who}. Keep to that subject; the main chat goes on separately. The message:]\n${clip(parent.body.text || "(a file)", 3000)}`;
}
