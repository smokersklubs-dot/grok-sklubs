// « À valider » — keys on a waiting card (src/lib/cardKeys.ts): Entrée allows once, Échap refuses or skips, 1…9 picks a
// simple question's answer; never while typing, never with a modifier, and Enter never approves what cannot be undone,
// a payment, or a card that needs a two-factor code.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { cardKeyAction, enterMayAllow, isTyping, keyHintOf, simpleQuestion, waitingApproval } from "../src/lib/cardKeys.ts";

const approval = (extra = {}) => ({ type: "approval", approvalId: "ap1", title: "Envoyer le résumé dans Notion", detail: "", tool: "notion_create_page", source: "Notion", status: "pending", ...extra });
const question = (extra = {}) => ({ type: "question", question: "Quel jour ?", options: ["Lundi", "Mardi", "Mercredi"], status: "pending", ...extra });
const task = (extra = {}) => ({ type: "task", taskId: "t1", helperId: "h1", title: "Ranger", state: "waiting", steps: 2, approval: { approvalId: "ap9", title: "Déplacer 3 fichiers", detail: "" }, ...extra });

test("an approval: Enter allows once, Escape refuses; Shift+Enter and other keys do nothing", () => {
  assert.deepEqual(cardKeyAction(approval(), { key: "Enter" }), { kind: "accept" });
  assert.deepEqual(cardKeyAction(approval(), { key: "Escape" }), { kind: "refuse" });
  assert.equal(cardKeyAction(approval(), { key: "Enter", shiftKey: true }), null);
  assert.equal(cardKeyAction(approval(), { key: "a" }), null);
  assert.equal(keyHintOf(approval()), "cardKeys.both");
});

test("never while typing in a field, never with Ctrl / Cmd / Alt, never on an answered card", () => {
  assert.equal(cardKeyAction(approval(), { key: "Enter" }, { typing: true }), null);
  assert.equal(cardKeyAction(approval(), { key: "Escape" }, { typing: true }), null, "Escape in a draft field is the field's");
  for (const mod of ["ctrlKey", "metaKey", "altKey"]) assert.equal(cardKeyAction(approval(), { key: "Enter", [mod]: true }), null, mod);
  assert.equal(cardKeyAction(approval({ status: "allowed" }), { key: "Enter" }), null);
  assert.equal(keyHintOf(approval({ status: "denied" })), null);
  assert.equal(isTyping({ tagName: "TEXTAREA" }), true);
  assert.equal(isTyping({ tagName: "input" }), true);
  assert.equal(isTyping({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(isTyping({ tagName: "LI" }), false);
  assert.equal(isTyping(null), false);
});

test("Enter never approves what cannot be undone, a payment, or a card that needs a code: only Escape works there", () => {
  assert.equal(cardKeyAction(approval({ irreversible: true }), { key: "Enter" }), null);
  assert.deepEqual(cardKeyAction(approval({ irreversible: true }), { key: "Escape" }), { kind: "refuse" });
  assert.equal(keyHintOf(approval({ irreversible: true })), "cardKeys.refuseOnly");
  for (const words of [{ tool: "stripe_create_payment" }, { title: "Payer la facture de 49 €" }, { tool: "shop_checkout" }, { title: "Effectuer le virement" }, { tool: "paypal_send" }])
    assert.equal(enterMayAllow(approval(words)), false, JSON.stringify(words));
  assert.equal(cardKeyAction(approval(), { key: "Enter" }, { needsCode: true }), null, "a two-factor code is typed, then clicked");
  assert.equal(keyHintOf(approval(), true), "cardKeys.refuseOnly");
});

test("a background task's approval answers like an approval card (same id); a running task has no keys", () => {
  assert.deepEqual(waitingApproval(task()), { approvalId: "ap9", title: "Déplacer 3 fichiers", tool: "", irreversible: false });
  assert.deepEqual(cardKeyAction(task(), { key: "Enter" }), { kind: "accept" });
  assert.equal(cardKeyAction(task({ approval: { approvalId: "ap9", title: "Supprimer", detail: "", irreversible: "suppression définitive" } }), { key: "Enter" }), null);
  assert.equal(cardKeyAction(task({ state: "running" }), { key: "Escape" }), null);
});

test("a simple question: 1…9 pick an answer, Escape skips; several choices or several questions take the chat", () => {
  assert.deepEqual(cardKeyAction(question(), { key: "2" }), { kind: "option", index: 1 });
  assert.equal(cardKeyAction(question(), { key: "4" }), null, "no fourth answer");
  assert.equal(cardKeyAction(question(), { key: "0" }), null);
  assert.deepEqual(cardKeyAction(question(), { key: "Escape" }), { kind: "refuse" });
  assert.equal(cardKeyAction(question(), { key: "Enter" }), null, "Enter picks nothing");
  assert.equal(simpleQuestion(question({ multiple: true })), null);
  assert.equal(simpleQuestion(question({ questions: [{ question: "a", options: ["b"] }] })), null);
  assert.equal(simpleQuestion(question({ options: [] })), null);
  assert.equal(simpleQuestion(question({ irreversible: true })), null, "an answer that cannot be undone is given in the chat");
  assert.equal(simpleQuestion(question({ plan: { steps: ["a"], version: 1 } })), null, "a plan is approved in the chat");
  assert.equal(keyHintOf(question()), "cardKeys.question");
  assert.equal(keyHintOf({ type: "secret", name: "K", reason: "", host: "", header: "", prefix: "", status: "pending" }), null);
});
