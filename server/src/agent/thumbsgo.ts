import { q } from "../db.js";
import { rows, type BotRecord } from "../store.js";
import type { Row } from "../shared.js";
import { tr } from "../i18n.js";
import { localeOfBot, noticeIn } from "./compactplus.js";
import { enqueue, runningThreads } from "./loop.js";

/**
 * Sweep report OpenMausBot (« 👍 / 👎 = réponse »): a 👍 on the bot's LAST message, when that message proposes to do
 * something (« Veux-tu que je l'envoie ? », « Je peux préparer le devis, je lance ? », « Shall I book it? »), relaunches
 * the bot as « oui, vas-y ». Anywhere else a 👍 stays feedback only (the bot reads it at its next turn, routes.ts).
 *
 * What it is NOT: an approval. The relaunch is a system turn, not words of the owner, so it cannot ground an action
 * (grounding.ts counts only what the owner typed or said): every action the bot then tries goes through the same
 * approvals and the deterministic floor as always, and a waiting approval or question card is never answered by a 👍.
 * Conditions, all checked here: an agent's own reply (not a teammate's, not a routine's), finished, the latest message
 * of its chat or thread, nothing waiting after it (no pending card), the bot not working in that thread. Our own code.
 */
export const THUMBS_GO_TEXT = "[The user reacted 👍 to your last message, which proposed to do something: take it as « yes, go ahead » and do what you proposed. This is not an approval: anything that needs the user's approval still asks for it as usual.]";

/** Whether a reply ends with a proposal to act (its last paragraph asks whether to go ahead). */
export function endsWithProposal(text: string): boolean {
  const last = text.replace(/```[\s\S]*?```/g, " ").trim().split(/\n\s*\n/).pop()?.trim() ?? "";
  if (!/[?？]\s*[*_)»"]*\s*$/u.test(last)) return false;
  const s = last.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  return [
    /\b(veux|voulez|souhaites|souhaitez|preferes)[- ](tu|vous)\b.*\b(que je|que l'on|qu'on|je)\b/, /\b(je|j')\s*(peux|pourrais|m'en occupe|lance|envoie|continue|commence|prepare|reserve|publie)\b/,
    /\b(on y va|je lance|je continue|je m'en occupe|c'est parti|je fais|je m'y mets|je valide)\b/, /\b(dois-je|est-ce que je|faut-il que je)\b/,
    /\b(shall|should|can|may) i\b/, /\b(do|would) you (like|want) me to\b/, /\bwant me to\b/, /\b(go ahead|proceed)\b/,
  ].some((r) => r.test(s));
}

/** Why a 👍 on this row does not relaunch the bot, or null when it does. */
export function thumbsGoBlock(bot: BotRecord, row: Row, busy: number[]): string | null {
  const b = row.body;
  if (bot.kind !== "agent" || b.kind !== "message" || b.role !== "assistant" || b.origin || b.streaming || b.deleted) return "not a reply of this bot";
  const thread = row.thread ?? 0;
  if (busy.includes(thread)) return "busy";
  const later = rows.recentMessages(bot.id, bot.generation, 3, thread).filter((m) => m.seq > row.seq);
  if (later.length) return "not the latest message";
  const waiting = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND generation = ? AND thread = ? AND seq > ? AND kind = 'card' AND json_extract(body, '$.card.status') = 'pending'", bot.id, bot.generation, thread, row.seq)?.n ?? 0;
  if (waiting) return "a card waits";
  if (!endsWithProposal(b.text)) return "no proposal";
  return null;
}

/** 👍 just put on `row`: relaunch the bot when its last message proposed something. Returns whether it did. */
export function thumbsGo(bot: BotRecord, row: Row): boolean {
  if (thumbsGoBlock(bot, row, runningThreads(bot.id))) return false;
  const thread = row.thread ?? 0;
  noticeIn(bot, thread, tr(localeOfBot(bot), "👍 — {bot} goes ahead with what it proposed. Anything that needs your yes will still ask.", { bot: bot.name }));
  enqueue(bot.id, { kind: "system", text: THUMBS_GO_TEXT, thread: thread || undefined, origin: "user", resumeOf: "steps" });
  return true;
}
