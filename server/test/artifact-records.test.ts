import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-10: structured records per app (fictitious quote-book data), through the real routes and SQLite:
 * create / read / update / delete with revisions, text search, field filters, sort and pagination past 1,000 entries,
 * collections listing, an all-or-nothing batch, quotas, secret refusal, JSON export and import, account isolation,
 * shared data read-only for a viewer, a guest's own personal records, and their removal when access is revoked.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art10-"));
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
const { q, db } = await import("../src/db.js");
const { publishPage } = await import("../src/agent/pagetools.js");
const { workspaces } = await import("../src/workspaces.js");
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

test("ART-10: a quote app's structured records, end to end", async () => {
  const owner = account("Alice"), guest = account("Bob"), stranger = account("Eve");
  const r = publishPage({ name: "artifact-devis", title: "Devis (fictif)", html: "<h1>Devis</h1>", visibility: "private" }, owner, true);
  assert.ok(!r.isError, r.content);
  const page = pages.forPath(owner.bot.id, "artifacts/artifact-devis.html", origin)!;
  const P = `/pages/${page.token}/records/personal`, S = `/pages/${page.token}/records/shared`;

  // Create, read, update with revision, conflict, delete.
  const c1 = await call(owner.cookie, `${P}/clients`, "POST", { id: "alpha", value: { name: "Client Alpha (fictif)", city: "Lyon", vip: true } });
  assert.equal(c1.status, 201, c1.text);
  assert.deepEqual([c1.json.id, c1.json.revision], ["alpha", 1]);
  assert.equal((await call(owner.cookie, `${P}/clients`, "POST", { id: "alpha", value: { name: "dup" } })).status, 409, "an existing id is never overwritten by a create");
  const auto = await call(owner.cookie, `${P}/clients`, "POST", { value: { name: "Client Bêta (fictif)", city: "Paris", vip: false } });
  assert.equal(auto.status, 201);
  assert.match(auto.json.id, /^[A-Za-z0-9_-]{1,64}$/);
  const up = await call(owner.cookie, `${P}/clients/alpha`, "PUT", { value: { name: "Client Alpha (fictif)", city: "Lyon", vip: true, phone: "0400000000" }, revision: 1 });
  assert.deepEqual([up.status, up.json.revision], [200, 2]);
  assert.equal((await call(owner.cookie, `${P}/clients/alpha`, "PUT", { value: { name: "stale" }, revision: 1 })).status, 409, "a stale revision never overwrites");
  assert.equal((await call(owner.cookie, `${P}/clients/alpha`)).json.value.phone, "0400000000");
  assert.equal((await call(owner.cookie, `${P}/clients/${auto.json.id}?revision=1`, "DELETE")).status, 200);
  assert.equal((await call(owner.cookie, `${P}/clients/${auto.json.id}`)).status, 404);

  // Search, filters, sort and pagination beyond 1,000 entries.
  const insert = db.prepare("INSERT INTO artifact_records(page,principal,scope,collection,id,revision,payload,created_at,updated_at) VALUES(?,?,?,?,?,1,?,?,?)");
  q.tx(() => { for (let i = 0; i < 1200; i++) insert.run(page.token, owner.user.id, "personal", "quotes", `q${String(i).padStart(4, "0")}`, JSON.stringify({ client: i % 3 === 0 ? "alpha" : "beta", total: i, status: i === 1199 ? "Signé été" : "draft" }), 1000 + i, 1000 + i); });
  const first = await call(owner.cookie, `${P}/quotes?limit=100`);
  assert.deepEqual([first.json.total, first.json.records.length, first.json.hasMore, first.json.records[0].id], [1200, 100, true, "q1199"]);
  const deep = await call(owner.cookie, `${P}/quotes?limit=100&offset=1100&dir=asc&order=created`);
  assert.deepEqual([deep.json.records[0].id, deep.json.records.length, deep.json.hasMore], ["q1100", 100, false]);
  assert.deepEqual((await call(owner.cookie, `${P}/quotes?q=${encodeURIComponent("signé ÉTÉ")}`)).json.records.map((x: any) => x.id), [], "case-insensitive on ASCII only (SQLite lower)");
  assert.deepEqual((await call(owner.cookie, `${P}/quotes?q=${encodeURIComponent("Signé été")}`)).json.records.map((x: any) => x.id), ["q1199"]);
  assert.equal((await call(owner.cookie, `${P}/quotes?where.client=alpha&limit=1`)).json.total, 400);
  assert.equal((await call(owner.cookie, `${P}/quotes?where.total=42`)).json.records[0].id, "q0042");
  assert.equal((await call(owner.cookie, `${P}/clients?where.vip=true`)).json.total, 1);
  assert.equal((await call(owner.cookie, `${P}/quotes?where.bad%20field=1`)).json.total, 1200, "an invalid field name is ignored, never injected");
  assert.deepEqual((await call(owner.cookie, P)).json.collections, [{ name: "clients", count: 1 }, { name: "quotes", count: 1200 }]);

  // Batch: all or nothing.
  const okBatch = await call(owner.cookie, `${P}/_batch`, "POST", { ops: [
    { op: "create", collection: "invoices", id: "f1", value: { quote: "q0001", amount: 291 } },
    { op: "update", collection: "clients", id: "alpha", revision: 2, value: { name: "Client Alpha (fictif)", city: "Lyon", vip: false } },
  ] });
  assert.equal(okBatch.status, 200, okBatch.text);
  const failed = await call(owner.cookie, `${P}/_batch`, "POST", { ops: [
    { op: "create", collection: "invoices", id: "f2", value: { amount: 1 } },
    { op: "update", collection: "clients", id: "alpha", revision: 2, value: { name: "stale" } },
  ] });
  assert.equal(failed.status, 409);
  assert.equal((await call(owner.cookie, `${P}/invoices/f2`)).status, 404, "the first change of a failed batch is rolled back");
  assert.equal((await call(owner.cookie, `${P}/clients/alpha`)).json.value.vip, false);

  // Limits and secrets.
  assert.equal((await call(owner.cookie, `${P}/notes`, "POST", { value: "é".repeat(40000) })).status, 413);
  assert.equal((await call(owner.cookie, `${P}/notes`, "POST", { value: { apiKey: "x" } })).status, 400);
  assert.equal((await call(owner.cookie, `${P}/notes`, "POST", { value: ["sk-" + "0".repeat(24)] })).status, 400);
  assert.equal((await call(owner.cookie, `${P}/9bad`, "POST", { value: 1 })).status, 400);
  assert.equal((await call(owner.cookie, `${P}/notes`, "POST", { id: "../x", value: 1 })).status, 400);

  // Export and import (backup and restore).
  const backup = await call(owner.cookie, `${P}/_export`);
  assert.equal(backup.json.format, "sklubot-records-1");
  assert.equal(backup.json.collections.quotes.length, 1200);
  q.run("DELETE FROM artifact_records WHERE page=? AND collection='invoices'", page.token);
  const restored = await call(owner.cookie, `${P}/_import`, "POST", { collections: { invoices: backup.json.collections.invoices.map((e: any) => ({ id: e.id, value: e.value })), clients: [{ id: "alpha", value: { x: 1 } }] } });
  assert.deepEqual(restored.json, { added: 1, skipped: 1 }, "an existing entry is never replaced by an import");
  assert.equal((await call(owner.cookie, `${P}/invoices/f1`)).json.value.amount, 291);

  // Isolation: another account sees nothing and cannot write.
  for (const url of [P, `${P}/quotes`, `${P}/clients/alpha`, `${P}/_export`]) assert.equal((await call(stranger.cookie, url)).status, 404, url);
  assert.equal((await call(stranger.cookie, `${P}/clients`, "POST", { value: 1 })).status, 404);

  // Shared data: the owner writes; a viewer reads it but cannot write; a guest's personal records are their own.
  assert.equal((await call(owner.cookie, `${S}/tariffs`, "POST", { id: "transport", value: { perKm: 1.2 } })).status, 201);
  const ws = workspaces.create(owner.user.id, "Atelier");
  q.run("INSERT INTO workspace_members(workspace_id,user_id,role,created_at) VALUES (?,?,'member',?)", ws.id, guest.user.id, Date.now());
  assert.equal((await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: guest.user.id, role: "viewer" })).status, 200);
  assert.equal((await call(guest.cookie, `${S}/tariffs/transport`)).json.value.perKm, 1.2);
  assert.equal((await call(guest.cookie, `${S}/tariffs`, "POST", { value: 1 })).status, 403);
  assert.equal((await call(guest.cookie, `${P}/quotes`)).json.total, 0, "the owner's personal records are not the guest's");
  assert.equal((await call(guest.cookie, `${P}/mine`, "POST", { id: "n1", value: { note: "à moi" } })).status, 201);
  await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: guest.user.id, role: "editor" });
  assert.equal((await call(guest.cookie, `${S}/tariffs/transport`, "PUT", { value: { perKm: 1.3 }, revision: 1 })).status, 200, "an editor may change shared data");
  // Revoked: the guest's personal records go, the shared ones stay.
  await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: guest.user.id, role: null });
  assert.equal(Number(q.get("SELECT count(*) AS n FROM artifact_records WHERE principal=?", guest.user.id)?.n), 0);
  assert.equal((await call(owner.cookie, `${S}/tariffs/transport`)).json.value.perKm, 1.3);
  assert.equal((await call(guest.cookie, `${S}/tariffs/transport`)).status, 404);
});
