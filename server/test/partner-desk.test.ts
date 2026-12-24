import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Bureau partagé » (partnerdesk.ts): two people in one workspace, a rule per subject (auto / ask / never), fictional data.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-partner-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { send, decide, inbox, findPartner, isNeverSubject } = await import("../src/partnerdesk.js");
const { partnerTools } = await import("../src/agent/tools-partner.js");

function person(email: string, name: string) {
  const u = users.create(email, name, hashPassword("password123"), "en");
  return { id: u.id, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` };
}
async function call(method: string, url: string, who: { cookie: string }, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who.cookie, origin: "https://sklubot.example", host: "sklubot.example" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

const lea = person("lea@example.com", "Léa");
const wei = person("wei@example.com", "Wei");
const rival = person("rival@example.com", "Rival");
const ws = (await call("POST", "/workspaces", lea, { name: "Packaging FR-CN" })).json.workspace;
const other = (await call("POST", "/workspaces", rival, { name: "Autre équipe" })).json.workspace;
q.run("INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, 'member', ?)", ws.id, wei.id, Date.now());

test("by default a subject asks first; the owner decides rules, a member cannot", async () => {
  assert.equal(decide(ws.id, "commandes").rule, "ask");
  assert.equal((await call("PUT", `/workspaces/${ws.id}/share-rules`, wei, { subject: "commandes", rule: "auto" })).status, 403);
  const r = await call("PUT", `/workspaces/${ws.id}/share-rules`, lea, { subject: "Commandes", rule: "auto" });
  assert.equal(r.status, 200);
  assert.equal(r.json.rule.subject, "commandes");
  assert.equal(decide(ws.id, "commandes").rule, "auto");
  assert.equal((await call("GET", `/workspaces/${ws.id}/share-rules`, wei)).json.rules[0].rule, "auto");
});

test("margin, costs, passwords and keys never leave and cannot be loosened; secrets are refused whatever the subject", async () => {
  for (const s of ["marge", "Marge sur le devis", "coût interne", "mot de passe du site", "api key", "Internal cost"]) assert.ok(isNeverSubject(s), s);
  assert.ok(!isNeverSubject("commandes"));
  const loosen = await call("PUT", `/workspaces/${ws.id}/share-rules`, lea, { subject: "marge", rule: "auto" });
  assert.equal(loosen.status, 400);
  const r = send({ workspaceId: ws.id, fromUser: lea.id, toUser: wei.id, subject: "marge", text: "40 % sur le coût", approved: true });
  assert.equal(r.status, "refused");
  const secret = send({ workspaceId: ws.id, fromUser: lea.id, toUser: wei.id, subject: "commandes", text: "le mot de passe est " + ["sk", "abcdefghijklmnopqrstuvwxyz0123456789ABCD"].join("-"), approved: true });
  assert.equal(secret.status, "refused");
  assert.equal(inbox(wei.id, false).length, 0, "nothing arrived");
});

test("auto goes through; ask needs the sender's approval; the partner reads it as information", async () => {
  const a = send({ workspaceId: ws.id, fromUser: lea.id, toUser: wei.id, subject: "commandes", text: "Commande 12 : 500 boîtes, échantillon validé.", approved: false });
  assert.equal(a.status, "shared");
  const ask = send({ workspaceId: ws.id, fromUser: lea.id, toUser: wei.id, subject: "devis client", text: "Devis 819 €", approved: false });
  assert.equal(ask.status, "refused");
  const ok = send({ workspaceId: ws.id, fromUser: lea.id, toUser: wei.id, subject: "devis client", text: "Devis 819 €", approved: true });
  assert.equal(ok.status, "shared");
  const got = inbox(wei.id, true);
  assert.deepEqual(got.map((i) => i.subject).sort(), ["commandes", "devis client"]);
  assert.ok(got.every((i) => i.fromName === "Léa"));
  assert.equal(inbox(lea.id, false).length, 0, "the sender's own items are not in their inbox");
  const desk = (await call("GET", `/workspaces/${ws.id}/desk`, lea)).json.items;
  assert.ok(desk.some((i: { status: string; text: string }) => i.status === "refused" && i.text === ""), "refusals are logged without their text");
});

test("only people of the workspace: strangers get 404, nobody reaches another workspace's people", async () => {
  assert.equal((await call("GET", `/workspaces/${ws.id}/desk`, rival)).status, 404);
  assert.equal((await call("POST", `/workspaces/${ws.id}/desk`, rival, { subject: "commandes", text: "x" })).status, 404);
  assert.throws(() => findPartner(lea.id, "rival@example.com"), /No teammate/);
  assert.throws(() => send({ workspaceId: other.id, fromUser: lea.id, toUser: null, subject: "commandes", text: "x", approved: true }));
  assert.equal(findPartner(lea.id, "wei@example.com").userId, wei.id);
  assert.equal(findPartner(lea.id, "Wei").workspaceId, ws.id);
});

test("the bot's tools: auto needs no card, ask shows a card, never is refused; the inbox is marked as outside", async () => {
  const share = partnerTools.find((t) => t.spec.name === "partner_share")!;
  const inb = partnerTools.find((t) => t.spec.name === "partner_inbox")!;
  assert.equal(inb.outside, true);
  const real = (await call("POST", "/bots", lea, { name: "Muse" })).json.bot as { id: string };
  assert.ok(real?.id);
  const ctx = { botId: real.id, tainted: false };
  assert.equal(share.gate!({ to: "Wei", subject: "commandes", text: "ok" }, ctx), null);
  const card = share.gate!({ to: "Wei", subject: "devis client", text: "Devis 819 €" }, ctx);
  assert.ok(card && card.strict && card.once && card.vars.who === "Wei");
  assert.ok(share.gate!({ to: "Wei", subject: "commandes", text: "ok" }, { ...ctx, tainted: true }), "a careful turn always asks");
  assert.equal(share.gate!({ to: "Wei", subject: "marge", text: "40 %" }, ctx), null, "never: no card, run refuses");
});
