import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-13 (temps réel) : quand les données PARTAGÉES d'une application changent, le propriétaire et les invités qui y ont
 * accès MAINTENANT reçoivent un avis sur le bus d'événements existant ; jamais un inconnu ni un invité dont l'accès a été
 * retiré. L'avis ne contient jamais les données. Une donnée personnelle ne prévient que la même personne.
 * Vraies routes, vrai SQLite, vrai bus (données fictives).
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art13-"));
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
const { publishPage } = await import("../src/agent/pagetools.js");
const { workspaces } = await import("../src/workspaces.js");
const { subscribe } = await import("../src/bus.js");
const { initComputer } = await import("../src/computer.js");
await initComputer();

function account(name: string) {
  const user = users.create(name + "@example.test", name, "unused-test-hash", "fr");
  const bot = bots.create(user.id, { name: "Devis" });
  const seen: any[] = [];
  subscribe(user.id, e => { if (e.type === "artifactData") seen.push(e); });
  return { user, bot, seen, cookie: `${SESSION_COOKIE}=${createSession(user.id).token}` };
}
async function call(cookie: string, url: string, method = "GET", data?: unknown) {
  const r = await api.request(url, { method, headers: { cookie, origin, host: "bots.example.test", "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, text };
}

test("ART-13: a shared change notifies the owner and current guests only, never with the data", async () => {
  const owner = account("Alice"), guest = account("Bob"), revoked = account("Chloe"), stranger = account("Eve");
  const r = publishPage({ name: "artifact-planning", title: "Planning (fictif)", html: "<h1>Planning</h1>", visibility: "private" }, owner, true);
  assert.ok(!r.isError, r.content);
  const page = pages.forPath(owner.bot.id, "artifacts/artifact-planning.html", origin)!;
  const ws = workspaces.create(owner.user.id, "Atelier");
  for (const m of [guest, revoked]) {
    q.run("INSERT INTO workspace_members(workspace_id,user_id,role,created_at) VALUES (?,?,'member',?)", ws.id, m.user.id, Date.now());
    assert.equal((await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: m.user.id, role: "contributor" })).status, 200);
  }
  assert.equal((await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: revoked.user.id, role: null })).status, 200);
  const everyone = [owner, guest, revoked, stranger];
  const clear = () => { for (const a of everyone) a.seen.length = 0; };
  const counts = () => everyone.map(a => a.seen.length);
  const SECRET_MARK = "Rendez-vous-fictif-7781";
  const noData = () => { for (const a of everyone) for (const e of a.seen) {
    assert.ok(!JSON.stringify(e).includes(SECRET_MARK), "the notice never carries the data");
    assert.deepEqual(Object.keys(e).filter(k => !["type", "token", "scope", "collection", "revision"].includes(k)), []);
  } };

  // A shared value (PUT /data/shared) written by the guest.
  const v = await call(guest.cookie, `/pages/${page.token}/data/shared`, "PUT", { value: { note: SECRET_MARK }, revision: 0 });
  assert.equal(v.status, 200, v.text);
  assert.deepEqual(counts(), [1, 1, 0, 0]);
  assert.deepEqual(owner.seen[0], { type: "artifactData", token: page.token, scope: "shared", revision: 1 });
  noData(); clear();

  // A stale write is refused and notifies nobody.
  assert.equal((await call(owner.cookie, `/pages/${page.token}/data/shared`, "PUT", { value: { note: "stale" }, revision: 0 })).status, 409);
  assert.deepEqual(counts(), [0, 0, 0, 0]);

  // Shared records: create, update, delete, batch, import.
  const S = `/pages/${page.token}/records/shared`;
  const c1 = await call(owner.cookie, `${S}/rdv`, "POST", { id: "r1", value: { label: SECRET_MARK } });
  assert.equal(c1.status, 201, c1.text);
  assert.deepEqual(counts(), [1, 1, 0, 0]);
  assert.deepEqual(guest.seen[0], { type: "artifactData", token: page.token, scope: "shared", collection: "rdv", revision: 1 });
  noData(); clear();
  assert.equal((await call(guest.cookie, `${S}/rdv/r1`, "PUT", { value: { label: SECRET_MARK + "b" }, revision: 1 })).status, 200);
  assert.deepEqual(owner.seen, [{ type: "artifactData", token: page.token, scope: "shared", collection: "rdv", revision: 2 }]);
  assert.deepEqual(counts(), [1, 1, 0, 0]); clear();
  assert.equal((await call(guest.cookie, `${S}/rdv/r1`, "PUT", { value: { label: "x" }, revision: 1 })).status, 409);
  assert.deepEqual(counts(), [0, 0, 0, 0]);
  const b = await call(owner.cookie, `${S}/_batch`, "POST", { ops: [
    { op: "create", collection: "rdv", id: "r2", value: { label: SECRET_MARK } },
    { op: "create", collection: "salles", id: "s1", value: { label: SECRET_MARK } },
  ] });
  assert.equal(b.status, 200, b.text);
  assert.deepEqual(guest.seen.map(e => e.collection).sort(), ["rdv", "salles"]);
  assert.deepEqual(counts(), [2, 2, 0, 0]); noData(); clear();
  const imp = await call(guest.cookie, `${S}/_import`, "POST", { collections: { salles: [{ id: "s2", value: { label: SECRET_MARK } }] } });
  assert.equal(imp.status, 200, imp.text);
  assert.deepEqual(owner.seen, [{ type: "artifactData", token: page.token, scope: "shared", collection: "salles" }]);
  assert.deepEqual(counts(), [1, 1, 0, 0]); noData(); clear();
  assert.equal((await call(guest.cookie, `${S}/_import`, "POST", { collections: { salles: [{ id: "s2", value: { label: "déjà là" } }] } })).json.added, 0);
  assert.deepEqual(counts(), [0, 0, 0, 0], "an import that adds nothing notifies nobody");
  assert.equal((await call(owner.cookie, `${S}/rdv/r2?revision=1`, "DELETE")).status, 200);
  assert.deepEqual(counts(), [1, 1, 0, 0]);
  assert.deepEqual(guest.seen[0], { type: "artifactData", token: page.token, scope: "shared", collection: "rdv" });
  clear();

  // The stranger and the revoked guest cannot write either (and nothing is sent).
  for (const a of [stranger, revoked]) assert.equal((await call(a.cookie, `${S}/rdv`, "POST", { value: { label: "x" } })).status, 404);
  assert.deepEqual(counts(), [0, 0, 0, 0]);

  // Personal data: only the same person (their other tabs and devices).
  assert.equal((await call(guest.cookie, `/pages/${page.token}/data/personal`, "PUT", { value: { mine: SECRET_MARK }, revision: 0 })).status, 200);
  assert.deepEqual(counts(), [0, 1, 0, 0]);
  assert.deepEqual(guest.seen[0], { type: "artifactData", token: page.token, scope: "personal", revision: 1 });
  clear();
  assert.equal((await call(owner.cookie, `/pages/${page.token}/records/personal/notes`, "POST", { id: "n1", value: { t: SECRET_MARK } })).status, 201);
  assert.deepEqual(counts(), [1, 0, 0, 0]);
  noData(); clear();

  // Access removed now: the next shared change no longer reaches that guest.
  assert.equal((await call(owner.cookie, `/pages/${page.token}/collaboration`, "POST", { userId: guest.user.id, role: null })).status, 200);
  assert.equal((await call(owner.cookie, `${S}/rdv`, "POST", { id: "r3", value: { label: "après retrait" } })).status, 201);
  assert.deepEqual(counts(), [1, 0, 0, 0]);
});
