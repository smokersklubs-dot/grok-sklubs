import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-14: an app reused as a template (« Nouvelle création » → « À partir de mes applications »), through the existing
 * POST /pages/:token/duplicate. Fictitious quote data. The copy carries the code only: no single value, no record,
 * no comment, no grant. Another account cannot copy it, nor can the owner copy into someone else's agent.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art14-tpl-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = origin;
process.env.EMAIL_VERIFICATION = "0";
delete process.env.PAGES_ORIGIN;
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { bots, users, pages } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { pageTools } = await import("../src/agent/pagetools.js");
const { initComputer } = await import("../src/computer.js");
await initComputer();

function account(name: string) {
  const user = users.create(name + "@example.test", name, "unused-test-hash", "fr");
  const bot = bots.create(user.id, { name: "Devis" });
  return { user, bot, cookie: `${SESSION_COOKIE}=${createSession(user.id).token}` };
}
async function call(cookie: string, url: string, method = "GET", data?: unknown) {
  const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}
const ok = <T extends { status: number; text: string }>(r: T, status = 200) => { assert.equal(r.status, status, r.text.slice(0, 300)); return r; };
const APP = "<!doctype html><html><body><h1>Devis (fictif)</h1><script>window.sklubot&&window.sklubot.records('quotes').list()</script></body></html>";

test("ART-14: one's own app reused as a template is a private copy of the code, without any data", async () => {
  const owner = account("Alice"), stranger = account("Eve");
  const second = bots.create(owner.user.id, { name: "Atelier 2" });
  const create = pageTools.find((t) => t.spec.name === "artifact_create")!;
  const made = await create.run({ title: "Devis packaging (fictif)", html: APP }, { bot: owner.bot, user: owner.user, thread: 0 } as any);
  assert.ok(!made.isError, String(made.content));
  const name = /artifact-[A-Za-z0-9_-]+/.exec(JSON.stringify(made.content))![0];
  const src = pages.forPath(owner.bot.id, `artifacts/${name}.html`, origin)!;
  const P = `/pages/${src.token}`;
  ok(await call(owner.cookie, `${P}/data/personal`, "PUT", { value: { tva: 20 }, revision: 0 }));
  ok(await call(owner.cookie, `${P}/records/personal/quotes`, "POST", { id: "q1", value: { client: "Alpha (fictif)", total: 318.5 } }), 201);
  ok(await call(owner.cookie, `${P}/records/shared/tarifs`, "POST", { id: "boite", value: { prix: 1.25 } }), 201);
  ok(await call(owner.cookie, `${P}/comments`, "POST", { text: "Commentaire (fictif)" }));

  const copy = ok(await call(owner.cookie, `${P}/duplicate`, "POST", { botId: second.id })).json;
  assert.equal(copy.botId, second.id, "into the agent chosen in the dialog");
  assert.equal(copy.title, "Devis packaging (fictif) (copie)", "the copy is named in the owner's language (fr)");
  assert.notEqual(copy.token, src.token);
  const C = `/pages/${copy.token}`;
  assert.equal(ok(await call(owner.cookie, `${C}/export`)).text.replace(/<script data-sklubot-standalone>[\s\S]*?<\/script>/, ""), APP, "the code, unchanged");
  assert.equal(ok(await call(owner.cookie, `${C}/versions`)).json.versions.length, 1, "a fresh history");
  assert.equal(ok(await call(owner.cookie, `${C}/data/personal`)).json.value, null);
  assert.equal(ok(await call(owner.cookie, `${C}/records/personal/quotes`)).json.total, 0);
  assert.equal(ok(await call(owner.cookie, `${C}/records/shared/tarifs`)).json.total, 0);
  const info = ok(await call(owner.cookie, `${C}/collaboration`)).json;
  assert.deepEqual([info.comments.length, info.members.length], [0, 0], "no comments, no access copied");
  for (const table of ["artifact_values", "artifact_records", "artifact_comments", "artifact_grants"])
    assert.equal(q.get<{ n: number }>(`SELECT count(*) n FROM ${table} WHERE page=?`, copy.token)!.n, 0, table);
  // The source keeps everything.
  assert.equal(ok(await call(owner.cookie, `${P}/records/personal/quotes`)).json.total, 1);

  // An English account keeps « (copy) ».
  q.run("UPDATE users SET locale='en' WHERE id=?", owner.user.id);
  assert.equal(ok(await call(owner.cookie, `${P}/duplicate`, "POST", { botId: second.id })).json.title, "Devis packaging (fictif) (copy)");

  // Not someone else's app, not into someone else's agent.
  assert.equal((await call(stranger.cookie, `${P}/duplicate`, "POST", { botId: stranger.bot.id })).status, 404);
  assert.equal((await call(owner.cookie, `${P}/duplicate`, "POST", { botId: stranger.bot.id })).status, 404);
});
