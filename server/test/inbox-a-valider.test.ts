import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « À valider » (inboxroutes.ts): every card waiting for the owner across all their bots, newest first — approvals,
// questions, other cards that wait — and now also a background task's card that waits on an approval or a question.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-inbox-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEMO_MODE = "1";
delete process.env.MAX_BOTS;

const { api } = await import("../src/routes.js");
const { bots, rows } = await import("../src/store.js");
const { inboxKind } = await import("../src/inboxroutes.js");
import type { Card } from "../src/shared.js";

const jars: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}

const approval = (id: string, extra: Partial<Extract<Card, { type: "approval" }>> = {}): Card => ({ type: "approval", approvalId: id, title: `Accord ${id}`, detail: "", tool: "mail_send", source: "Mail", status: "pending", ...extra });
const task = (state: "waiting" | "running", extra: Record<string, unknown> = {}): Card => ({ type: "task", taskId: "t1", helperId: "h1", title: "Ranger les factures", state, steps: 2, ...extra }) as Card;

test("the kinds: pending cards, and a background task only while it waits on an approval or a question", () => {
  assert.equal(inboxKind(approval("a")), "approval");
  assert.equal(inboxKind(approval("a", { status: "allowed" })), null);
  assert.equal(inboxKind({ type: "question", question: "Quel jour ?", options: ["Lundi"], status: "pending" }), "question");
  assert.equal(inboxKind({ type: "secret", name: "K", reason: "", host: "", header: "", prefix: "", status: "pending" }), "other");
  assert.equal(inboxKind(task("waiting", { approval: { approvalId: "x", title: "Supprimer", detail: "" } })), "approval");
  assert.equal(inboxKind(task("waiting", { question: "Lequel ?" })), "question");
  assert.equal(inboxKind(task("running", { approval: { approvalId: "x", title: "Supprimer", detail: "" } })), null);
  assert.equal(inboxKind(task("waiting")), null);
});

test("GET /inbox gathers every bot's waiting cards, newest first, and never another account's", async () => {
  await call("POST", "/auth/signup", { email: "inbox@example.com", password: "password-123", locale: "fr" });
  await call("POST", "/auth/signup", { email: "other@example.com", password: "password-234", locale: "fr" }, "b");
  const one = (await call("POST", "/bots", { name: "Juno" })).json.bot;
  const two = (await call("POST", "/bots", { name: "Max" })).json.bot;
  const theirs = (await call("POST", "/bots", { name: "Autre" }, "b")).json.bot;
  rows.append(bots.byId(one.id)!, { kind: "card", card: approval("ap-1") });
  rows.append(bots.byId(one.id)!, { kind: "card", card: approval("ap-done", { status: "denied" }) });
  rows.append(bots.byId(two.id)!, { kind: "card", card: task("waiting", { approval: { approvalId: "ap-task", title: "Déplacer 3 fichiers", detail: "" } }) });
  rows.append(bots.byId(two.id)!, { kind: "card", card: task("running") });
  rows.append(bots.byId(theirs.id)!, { kind: "card", card: approval("ap-other") });
  const r = await call("GET", "/inbox");
  assert.equal(r.status, 200);
  const ids = r.json.items.map((i: { card: Card }) => (i.card.type === "approval" ? i.card.approvalId : i.card.type === "task" ? i.card.approval?.approvalId : "?"));
  assert.deepEqual(ids.sort(), ["ap-1", "ap-task"]);
  assert.equal(r.json.counts.approval, 2);
  assert.ok(r.json.items.every((i: { botName: string }) => i.botName === "Juno" || i.botName === "Max"));
  assert.ok(r.json.items[0].createdAt >= r.json.items[1].createdAt, "newest first");
});
