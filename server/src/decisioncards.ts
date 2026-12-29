import { q } from "./db.js";
import type { Card } from "./shared.js";
import { approvals, bots, now, type BotRecord } from "./store.js";

/** A card is a projection, not the authority of a durable approval, goal or task. Reconcile before listing it. */
export function decisionCardCurrent(bot: BotRecord, seq: number, card: Card): boolean {
  const pending = (id: string, subject: BotRecord, approvalSeq?: number) => {
    const a = approvals.byId(id);
    return !!a && a.status === "pending" && a.userId === subject.userId && a.botId === subject.id
      && a.generation === subject.generation && (approvalSeq === undefined || a.seq === approvalSeq);
  };
  if (card.type === "approval") return card.status === "pending" && pending(card.approvalId, bot, seq);
  if (card.type === "goal") return card.status === "proposed" && !!q.get(
    "SELECT 1 FROM bot_goals WHERE id=? AND bot_id=? AND user_id=? AND generation=? AND card_seq=? AND status='proposed'",
    card.goalId, bot.id, bot.userId, bot.generation, seq);
  if (card.type === "task") {
    if (card.state !== "waiting" || !q.get(
      "SELECT 1 FROM bg_tasks WHERE id=? AND bot_id=? AND helper_id=? AND generation=? AND card_seq=? AND state='waiting'",
      card.taskId, bot.id, card.helperId, bot.generation, seq)) return false;
    if (!card.approval) return !!card.question;
    const helper = bots.byId(card.helperId);
    return !!helper && helper.userId === bot.userId && helper.parentId === bot.id && pending(card.approval.approvalId, helper);
  }
  if (card.type === "takeover" || card.type === "pastedsecret") return card.status === "pending" && card.expiresAt > now();
  return true;
}
