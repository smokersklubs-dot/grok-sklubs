import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Annotations ancrées (annotations.ts): pinned notes on a bot's files/pages, masked at write time, readable by
// the bot through its annotations tool; author-or-owner resolves/removes, strangers see nothing.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-annotations-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { annotationsText } = await import("../src/annotations.js");

const SECRET = "sk-proj-fake-for-tests-abcdefghijklmnop0123";
const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const stranger = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });
const dir = resolveInWorkspace(bot.id, "atelier");
mkdirSync(dir, { recursive: true });
writeFileSync(path.join(dir, "devis.txt"), "Devis 2026\n");
q.run("INSERT INTO pages (token, bot_id, user_id, title, path, created_at) VALUES (?, ?, ?, ?, ?, ?)",
  "page-token-123456", bot.id, owner.id, "Accueil atelier", "index.html", Date.now());

async function call(method: string, url: string, who: typeof owner | null, body?: unknown) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}

test("annotation lifecycle: add (masked), list by target, resolve, delete", async () => {
  const created = await call("POST", `/bots/${bot.id}/annotations`, owner,
    { targetKind: "file", targetRef: "atelier/devis.txt", anchor: "ligne 2", body: `Vérifier le total avec la clé ${SECRET}` });
  assert.equal(created.status, 200, created.text);
  const ann = created.json.annotation;
  assert.equal(ann.targetKind, "file");
  assert.equal(ann.anchor, "ligne 2");
  assert.ok(!ann.body.includes(SECRET), "secret masked at write time");
  assert.match(ann.body, /secret removed/);

  const listed = await call("GET", `/bots/${bot.id}/annotations?kind=file&ref=${encodeURIComponent("atelier/devis.txt")}`, owner);
  assert.equal(listed.status, 200);
  assert.equal(listed.json.annotations.length, 1);
  assert.equal(listed.json.annotations[0].id, ann.id);
  assert.match(annotationsText(bots.byId(bot.id)!), /Vérifier le total/);

  const resolved = await call("PATCH", `/bots/${bot.id}/annotations/${ann.id}`, owner, { resolved: true });
  assert.equal(resolved.status, 200, resolved.text);
  assert.ok(resolved.json.annotation.resolvedAt > 0);
  const reopened = await call("PATCH", `/bots/${bot.id}/annotations/${ann.id}`, owner, { resolved: false });
  assert.equal(reopened.json.annotation.resolvedAt, null);

  const removed = await call("DELETE", `/bots/${bot.id}/annotations/${ann.id}`, owner);
  assert.equal(removed.status, 200, removed.text);
  assert.equal((await call("GET", `/bots/${bot.id}/annotations`, owner)).json.annotations.length, 0);
});

test("guards: page target must exist for this bot, traversal and bad input refused, strangers see nothing", async () => {
  const page = await call("POST", `/bots/${bot.id}/annotations`, owner,
    { targetKind: "page", targetRef: "page-token-123456", body: "Le titre est trop long" });
  assert.equal(page.status, 200, page.text);
  assert.equal((await call("POST", `/bots/${bot.id}/annotations`, owner, { targetKind: "page", targetRef: "page-token-654321", body: "?" })).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/annotations`, owner, { targetKind: "file", targetRef: "../secret.txt", body: "?" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/annotations`, owner, { targetKind: "autre", targetRef: "x", body: "?" })).status, 400);
  assert.equal((await call("POST", `/bots/${bot.id}/annotations`, owner, { targetKind: "file", targetRef: "atelier/devis.txt", body: "  " })).status, 400);
  assert.equal((await call("GET", `/bots/${bot.id}/annotations`, stranger)).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/annotations`, stranger, { targetKind: "file", targetRef: "atelier/devis.txt", body: "?" })).status, 404);
  assert.equal((await call("GET", `/bots/${bot.id}/annotations`, null)).status, 401);
});
