import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Qui peut demander quoi à qui » (agent/askmatrix.ts, Settings → Team): the ask rule of askrules.ts read out for every
// pair of the account's bots, with whom to go through, the helpers' queue, and nothing from another account.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-askmatrix-"));
process.env.SESSION_SECRET = "askmatrix-secret-askmatrix-secret-xx";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots } = await import("../src/store.js");
const { askRefusal } = await import("../src/agent/askrules.js");

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", password: "password-123", locale: "en" }, "b");
const main = (await call("GET", "/bots")).json.bots.find((b: { primary: boolean }) => b.primary);
const make = async (name: string) => (await call("POST", "/bots", { name })).json.bot as { id: string; name: string };
const ventes = (await call("POST", "/sections", { name: "Ventes" })).json.section;
const compta = (await call("POST", "/sections", { name: "Compta" })).json.section;
const lea = await make("Léa"), max = await make("Max"), zoe = await make("Zoé");
q.run("UPDATE bots SET section_id = ? WHERE id IN (?, ?)", ventes.id, lea.id, max.id);
q.run("UPDATE bots SET section_id = ? WHERE id = ?", compta.id, zoe.id);
const strangerBot = (await call("GET", "/bots", undefined, "b")).json.bots[0];

test("open (default): every bot may ask every other; the main bot comes first", async () => {
  const m = (await call("GET", "/team/ask-matrix")).json;
  assert.equal(m.mode, "open");
  assert.equal(m.bots[0].id, main.id);
  assert.deepEqual(m.bots.map((b: { id: string }) => b.id).sort(), [main.id, lea.id, max.id, zoe.id].sort());
  assert.ok(!m.bots.some((b: { id: string }) => b.id === strangerBot.id), "never another account's bot");
  for (const from of m.bots) for (const to of m.bots) if (from.id !== to.id) assert.deepEqual(m.cells[from.id][to.id], { ok: true, via: null });
  assert.equal(m.maxHelpers, 4);
  assert.equal(m.queued, 0);
});

test("hierarchy: same section yes, across sections through the lead, the main bot always; same answer as the real check", async () => {
  await call("PUT", "/team/ask-policy", { mode: "hierarchy" });
  await call("PUT", `/sections/${ventes.id}/lead`, { botId: max.id });
  const m = (await call("GET", "/team/ask-matrix")).json;
  assert.equal(m.mode, "hierarchy");
  assert.deepEqual(m.cells[lea.id][max.id], { ok: true, via: null }, "same section");
  assert.deepEqual(m.cells[lea.id][zoe.id], { ok: false, via: max.id }, "Léa goes through Max, the lead of Ventes");
  assert.deepEqual(m.cells[max.id][zoe.id], { ok: true, via: null }, "leads talk to each other (Zoé leads Compta alone)");
  assert.deepEqual(m.cells[lea.id][main.id], { ok: true, via: null });
  assert.deepEqual(m.cells[main.id][zoe.id], { ok: true, via: null });
  assert.ok(m.bots.find((b: { id: string; lead: boolean }) => b.id === max.id).lead);
  assert.ok(!m.bots.find((b: { id: string; lead: boolean }) => b.id === lea.id).lead);
  for (const from of m.bots) for (const to of m.bots) {
    if (from.id === to.id) continue;
    assert.equal(m.cells[from.id][to.id].ok, askRefusal(bots.byId(from.id)!, bots.byId(to.id)!) === null, `${from.name} → ${to.name}`);
  }
  assert.match(askRefusal(bots.byId(lea.id)!, bots.byId(zoe.id)!)!, /Ask Max, who can pass it on/, "the refusal names the same bot");
});

test("waiting helpers are counted for this account only", async () => {
  q.run("INSERT INTO helper_queue (parent_id, goal, depth, tainted, created_at) VALUES (?, 'x', 0, 0, ?), (?, 'y', 0, 0, ?)", lea.id, Date.now(), strangerBot.id, Date.now());
  assert.equal((await call("GET", "/team/ask-matrix")).json.queued, 1);
  assert.equal((await call("GET", "/team/ask-matrix", undefined, "b")).json.queued, 1);
  assert.equal((await call("GET", "/team/ask-matrix", undefined, "b")).json.mode, "open", "each account has its own rule");
});
