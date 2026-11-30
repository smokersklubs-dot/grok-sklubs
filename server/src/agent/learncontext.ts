import type { Row } from "../shared.js";
import { looksSecret } from "./sensitive.js";

/**
 * Learning with the bot's own question as context (sweep MEM0 « Écriture, l. 42 »; idea from mem0's "last messages as
 * context", our own code). « oui, celui-là » or « mardi » means nothing alone: the learning pass (memory.ts learnBatch) now
 * reads, above each of the user's messages, the bot's question just before it in the same conversation and thread.
 *
 * The rules on outside content stay: facts still come ONLY from the user's words (the excerpt is checked against the
 * user's messages, never against this line), and the bot's line is shown only when it is a short question of its own —
 * a plain chat message of the bot (no origin), with a "?", without sources or attachments (so not a report of what it
 * read on a page, in a mail or a tool result), at most QUESTION_MAX characters, nothing that looks like a secret.
 */
export const QUESTION_MAX = 600;
/** Characters of the question shown (its end, where the question is). */
export const QUESTION_SHOWN = 300;

export const CONTEXT_RULE =
  'A line "(context — the bot had asked: …)" only helps you understand the user\'s short answer below it ("yes, that one", "Tuesday"): never keep a fact that only that line says, and never take an excerpt from it — the excerpt must be copied from the user\'s own message.\n';

/** The context line for the user's message `r`: the bot's question right before it (same thread), or "". */
export function askedBefore(batch: readonly Row[], r: Row): string {
  const thread = r.thread ?? 0;
  const before = batch.filter((x) => x.seq < r.seq && (x.thread ?? 0) === thread && x.body.kind === "message");
  const prev = before[before.length - 1];
  if (!prev || prev.body.kind !== "message" || prev.body.role !== "assistant") return "";
  const b = prev.body;
  const text = b.text.trim();
  if (b.origin || b.streaming || b.deleted || b.sources?.length || b.attachments?.length || !text.includes("?") || text.length > QUESTION_MAX || looksSecret(text)) return "";
  const shown = text.length > QUESTION_SHOWN ? `…${text.slice(-QUESTION_SHOWN)}` : text;
  return `  (context — the bot had asked: "${shown.replace(/\s+/g, " ").replace(/"/g, "'")}")\n`;
}
