/**
 * « À valider » — keyboard answers on a waiting card (in the chat and in the « À valider » list), our own rules:
 *
 *   Entrée  → allow once (an approval, or a background task's approval);
 *   Échap   → refuse (an approval) or skip (a question);
 *   1 … 9   → pick that answer of a simple question (one choice, no sub-questions).
 *
 * Never with a modifier key, and never while typing in a field (a corrected draft, a code, an answer). Enter never
 * approves what cannot be undone or looks like a payment, nor a card that needs a two-factor code: those take a click.
 * "Always allow" is never given by a key.
 */
import type { Card, Row } from "../types";

export type CardKeyAction = { kind: "accept" } | { kind: "refuse" } | { kind: "option"; index: number } | null;
export interface KeyPress { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean }

/** Words of a payment or money transfer, in the tool's name or the card's title (on top of the server's « irreversible »). */
export const PAYMENT_WORDS = /pay(?:ment|out)?\b|paiement|payer|checkout|purchase|achat|acheter|charge|invoice|facture|virement|transfer|refund|rembours|stripe|paypal|subscription|abonnement|order|commande/i;

/** The approval a card waits on (an approval card, or a background task's card), with what decides whether Enter may allow it. */
export function waitingApproval(card: Card): { approvalId: string; title: string; tool: string; irreversible: boolean } | null {
  if (card.type === "approval") return card.status === "pending" ? { approvalId: card.approvalId, title: card.title, tool: card.tool, irreversible: !!card.irreversible } : null;
  if (card.type === "task" && card.state === "waiting" && card.approval) return { approvalId: card.approval.approvalId, title: card.approval.title, tool: "", irreversible: !!card.approval.irreversible };
  return null;
}

/**
 * The card of the main chat the bot waits on, the last thing that happened there: its row, or null. Which cards wait is
 * the « À valider » list's rule (server/src/inboxroutes.ts inboxKind); once the person wrote or said something after it,
 * that is their answer.
 */
export function cardWaiting(rows: readonly Row[]): number | null {
  for (let i = rows.length - 1; i >= 0; i--) {
    const { body, seq, thread } = rows[i];
    if (thread) continue;
    if (body.kind === "message" && body.role === "user") return null;
    if (body.kind === "card" && (body.card.type === "task" ? body.card.state === "waiting" : "status" in body.card && body.card.status === "pending")) return seq;
  }
  return null;
}

/** Whether Enter may allow this card once: not irreversible, not a payment, no code to type. */
export function enterMayAllow(card: Card, needsCode = false): boolean {
  const a = waitingApproval(card);
  return !!a && !a.irreversible && !needsCode && !PAYMENT_WORDS.test(`${a.tool} ${a.title}`);
}

/**
 * A question answered by one click on one of its choices: not several choices, not several questions, not a plan to
 * approve, and not a question whose answer leads to something that cannot be undone (those are answered in the chat).
 */
export function simpleQuestion(card: Card): string[] | null {
  if (card.type !== "question" || card.status !== "pending" || card.multiple || card.questions?.length || card.plan || card.irreversible) return null;
  return card.options.length ? card.options : null;
}

/** Whether the key came from a place where the person types (then it is theirs, never a card's shortcut). */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  return !!el && (el.isContentEditable === true || ["INPUT", "TEXTAREA", "SELECT"].includes(String(el.tagName ?? "").toUpperCase()));
}

/** What a key does on a card, or null (nothing: the key keeps its usual meaning). */
export function cardKeyAction(card: Card, e: KeyPress, opts: { typing?: boolean; needsCode?: boolean } = {}): CardKeyAction {
  if (opts.typing || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (waitingApproval(card)) {
    if (e.key === "Escape") return { kind: "refuse" };
    if (e.key === "Enter" && !e.shiftKey && enterMayAllow(card, opts.needsCode)) return { kind: "accept" };
    return null;
  }
  const options = simpleQuestion(card);
  if (options) {
    if (e.key === "Escape") return { kind: "refuse" };
    const n = /^[1-9]$/.test(e.key) ? Number(e.key) - 1 : -1;
    if (n >= 0 && n < options.length) return { kind: "option", index: n };
  }
  return null;
}

/** The hint under a card: which keys work on it (keys of the dictionary). */
export function keyHintOf(card: Card, needsCode = false): "cardKeys.both" | "cardKeys.refuseOnly" | "cardKeys.question" | null {
  if (waitingApproval(card)) return enterMayAllow(card, needsCode) ? "cardKeys.both" : "cardKeys.refuseOnly";
  return simpleQuestion(card) ? "cardKeys.question" : null;
}
