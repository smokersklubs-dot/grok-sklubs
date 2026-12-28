import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Missions et Créations (missionroutes.ts, docs/experience/MISSIONS-CREATIONS.md §3–6):
// CRUD with optimistic revisions, links and live decisions, immutable creation versions with
// 409 conflicts, the stable-reference resolver, board-task conversion, isolation B = stranger.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mc-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { rows, bots } = await import("../src/store.js");
const { SESSION_COOKIE } = await import("../src/auth.js");

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string | null, method: string, url: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test" };
  if (who) headers.cookie = jars[who];
  const res = await api.request(url, {
    method, headers,
    body: body === undefined || method === "GET" || method === "HEAD" ? undefined : JSON.stringify(body),
  });
  const set = res.headers.get("set-cookie");
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const A = (m: string, u: string, b?: unknown) => call("a", m, u, b);
const B = (m: string, u: string, b?: unknown) => call("b", m, u, b);

let userA = "";
let botId = "";
let missionId = "";
let creationId = "";
let version1 = "";
let approvalId = "";

test("setup: A signs up and creates her bot", async () => {
  userA = (await call("a", "POST", "/auth/signup", { email: "alice@mc.example", name: "Alice", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  assert.ok(userA);
  botId = (await A("POST", "/bots", { name: "MC Bot" })).json.bot.id;
  assert.ok(botId);
});

test("missions: create, list and detail carry the wire shape", async () => {
  const created = await A("POST", "/missions", { title: "Write the report", goal: "A short report", botId, constraints: { budgetUsd: 5 } });
  assert.equal(created.status, 201, created.text);
  const m = created.json.mission;
  missionId = m.id;
  assert.equal(m.status, "draft");
  assert.equal(m.state, "draft");
  assert.equal(m.statusSource, "own");
  assert.equal(m.rev, 1);
  assert.equal(m.constraints.budgetUsd, 5);
  assert.deepEqual(m.access, { canEdit: true, owner: true });
  const listed = await A("GET", "/missions?open=1");
  assert.ok(listed.json.missions.some((x: any) => x.id === missionId), listed.text);
  const filtered = await A("GET", "/missions?status=done");
  assert.equal(filtered.json.missions.length, 0);
});

test("missions: patch honours expectedRev with a 409 carrying the latest", async () => {
  const ok = await A("PATCH", `/missions/${missionId}`, { status: "running", expectedRev: 1 });
  assert.equal(ok.status, 200, ok.text);
  assert.equal(ok.json.mission.status, "running");
  assert.equal(ok.json.mission.rev, 2);
  const stale = await A("PATCH", `/missions/${missionId}`, { progress: 50, expectedRev: 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "revision_conflict");
  assert.equal(stale.json.mission.rev, 2);
});

test("missions: a linked pending approval surfaces as a decision state, read live", async () => {
  q.run(
    "INSERT INTO approvals (id, bot_id, user_id, seq, generation, tool, status, created_at) VALUES ('apr_mc1', ?, ?, 42, 1, 'send_mail', 'pending', ?)",
    botId, userA, Date.now(),
  );
  approvalId = "apr_mc1";
  const linked = await A("POST", `/missions/${missionId}/links`, { kind: "decision", ref: approvalId, label: "Send the mail" });
  assert.equal(linked.status, 201, linked.text);
  const again = await A("POST", `/missions/${missionId}/links`, { kind: "decision", ref: approvalId, label: "Send the mail" });
  assert.equal(again.status, 200, "the same link is recorded once");
  const detail = await A("GET", `/missions/${missionId}`);
  assert.equal(detail.json.mission.state, "decision");
  assert.equal(detail.json.mission.pendingDecisions, 1);
  assert.equal(detail.json.mission.decisions[0].status, "pending");
  assert.equal(detail.json.mission.decisions[0].target.seq, 42);
  q.run("UPDATE approvals SET status = 'approved', resolved_at = ? WHERE id = ?", Date.now(), approvalId);
  const after = await A("GET", `/missions/${missionId}`);
  assert.equal(after.json.mission.state, "running", "resolved approvals no longer drive the shown state");
  const removed = await A("DELETE", `/missions/${missionId}/links/${detail.json.mission.links.find((l: any) => l.kind === "decision").id}`);
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.mission.links.some((l: any) => l.kind === "decision"), false);
});

test("missions: activity records creation, status and link changes", async () => {
  const act = await A("GET", `/missions/${missionId}/activity`);
  const kinds = act.json.events.map((e: any) => e.kind);
  assert.ok(kinds.includes("created") && kinds.includes("status") && kinds.includes("linked"), kinds.join(","));
});

test("creations: create, save versions with base conflict, restore", async () => {
  const created = await A("POST", "/creations", { botId, title: "Launch note", kind: "document", missionId });
  assert.equal(created.status, 201, created.text);
  creationId = created.json.creation.id;
  assert.equal(created.json.creation.status, "draft");
  assert.equal(created.json.creation.versionCount, 0);
  const v1 = await A("POST", `/creations/${creationId}/versions`, { baseVersionId: null, summary: "First draft", files: [{ path: "notes/launch.md" }] });
  assert.equal(v1.status, 201, v1.text);
  version1 = v1.json.version.id;
  assert.equal(v1.json.version.n, 1);
  const conflict = await A("POST", `/creations/${creationId}/versions`, { baseVersionId: null, files: [] });
  assert.equal(conflict.status, 409);
  assert.equal(conflict.json.code, "version_conflict");
  assert.equal(conflict.json.latest.id, version1);
  const v2 = await A("POST", `/creations/${creationId}/versions`, { baseVersionId: version1, summary: "Second", files: [{ path: "notes/launch2.md" }] });
  assert.equal(v2.status, 201, v2.text);
  const restored = await A("POST", `/creations/${creationId}/versions/${version1}/restore`, { baseVersionId: v2.json.version.id });
  assert.equal(restored.status, 201, restored.text);
  assert.equal(restored.json.version.n, 3);
  assert.deepEqual(restored.json.version.files.map((f: any) => f.path), ["notes/launch.md"], "restore copies the old version’s files");
  const detail = await A("GET", `/creations/${creationId}`);
  assert.equal(detail.json.creation.versionCount, 3);
  assert.equal(detail.json.creation.missionId, missionId);
  const listed = await A("GET", `/creations?missionId=${missionId}`);
  assert.ok(listed.json.creations.some((c: any) => c.id === creationId));
  const goal = await A("GET", `/missions/${missionId}`);
  assert.equal(goal.json.mission.creationCount, 1);
});

test("resolve: every stable reference kind, after access control", async () => {
  const mission = await A("GET", `/resolve?ref=${encodeURIComponent("mission:" + missionId)}`);
  assert.equal(mission.json.kind, "mission");
  assert.equal(mission.json.path, "/missions/" + missionId);
  const creation = await A("GET", `/resolve?ref=${encodeURIComponent("creation:" + creationId)}`);
  assert.equal(creation.json.kind, "creation");
  assert.equal(creation.json.missionId, missionId);
  const version = await A("GET", `/resolve?ref=${encodeURIComponent("version:" + version1)}`);
  assert.equal(version.json.path, `/creations/${creationId}/versions/${version1}`);
  const row = rows.append(bots.byId(botId)!, { kind: "message", role: "user", text: "provenance hello" });
  q.run("UPDATE approvals SET generation = ?, seq = ? WHERE id = ?", row.generation, row.seq, approvalId);
  const decision = await A("GET", `/resolve?ref=${encodeURIComponent("decision:" + approvalId)}`);
  assert.equal(decision.status, 200, decision.text);
  assert.equal(decision.json.decision.status, "approved", "a resolved decision renders with its live state");
  assert.equal(decision.json.conversation.seq, row.seq);
  const message = await A("GET", `/resolve?ref=${encodeURIComponent(`message:${botId}:${row.generation}:${row.seq}`)}`);
  assert.equal(message.status, 200, message.text);
  assert.deepEqual(message.json.conversation, { botId, generation: row.generation, seq: row.seq, thread: 0 });
  assert.equal(message.json.path, `/conversations/${botId}/${row.generation}/${row.seq}`);
});

test("conversions: a board task reads as its mission until changed here; renders become versions", async () => {
  const at = Date.now();
  q.run(
    `INSERT INTO board_tasks (id, user_id, title, description, bot_id, priority, state, acceptance, armed, thread, note, summary, batch, created_at, updated_at, started_at, ended_at)
     VALUES ('taskmc1', ?, 'Board job', 'from the board', ?, 3, 'running', 'auto', 0, 0, '', '', '', ?, ?, ?, NULL)`,
    userA, botId, at, at, at,
  );
  const listed = await A("GET", "/missions?status=running");
  const conv = listed.json.missions.find((m: any) => m.id === "mis_bt_taskmc1");
  assert.ok(conv, listed.text);
  assert.equal(conv.statusSource, "board");
  assert.equal(conv.origin.kind, "board");
  const patched = await A("PATCH", "/missions/mis_bt_taskmc1", { status: "done" });
  assert.equal(patched.json.mission.statusSource, "own", "a manual change detaches the mission from the board");
  assert.ok(patched.json.mission.endedAt);

  q.run(
    "INSERT INTO creations (id, bot_id, slug, title, stage, generation, seq, created_at, updated_at) VALUES ('cre_traj1', ?, 'traj-one', 'Trajectory one', 'ready', 1, 5, ?, ?)",
    botId, at, at,
  );
  const ins = q.run(
    "INSERT INTO creation_renders (creation_id, n, stage, kind, name, path, digest, bytes, note, created_at) VALUES ('cre_traj1', 1, 'ready', 'image', 'shot.png', 'shots/shot.png', 'abc123', 10, 'first shot', ?)",
    at,
  );
  const detail = await A("GET", "/creations/cre_traj1");
  assert.equal(detail.status, 200, detail.text);
  assert.equal(detail.json.creation.status, "review", "a ready trajectory reads as in review");
  assert.equal(detail.json.creation.kind, "image");
  assert.equal(detail.json.creation.currentVersionId, "crv_r" + ins.lastInsertRowid);
  assert.equal(detail.json.creation.versions[0].n, 1);
  assert.equal(detail.json.creation.versions[0].files[0].kind, "render");
  assert.equal(detail.json.creation.cover.media, "image");
});

test("isolation: a stranger sees none of it (404 everywhere, empty lists)", async () => {
  const signupB = await call("b", "POST", "/auth/signup", { email: "bob@mc.example", name: "Bob", password: "mot-de-passe-test", acceptTerms: true });
  assert.equal(signupB.status, 200, signupB.text);
  assert.equal((await B("GET", `/missions/${missionId}`)).status, 404);
  assert.equal((await B("PATCH", `/missions/${missionId}`, { status: "done" })).status, 404);
  assert.equal((await B("GET", "/missions")).json.missions.length, 0);
  assert.equal((await B("GET", `/creations/${creationId}`)).status, 404);
  assert.equal((await B("POST", "/missions", { title: "Sneaky", botId })).status, 404);
  assert.equal((await B("GET", `/resolve?ref=${encodeURIComponent("mission:" + missionId)}`)).status, 404);
  assert.equal((await B("GET", `/resolve?ref=${encodeURIComponent("decision:" + approvalId)}`)).status, 404);
});

test("atelier: a version's text file reads as that version recorded it", async () => {
  const { createHash } = await import("node:crypto");
  const first = "<h1>Boîtes en carton recyclé</h1>";
  await A("POST", `/bots/${botId}/files/folder`, { path: "site" });
  const w1 = await A("PUT", `/bots/${botId}/files/text`, { path: "site/index.html", text: first, base: null });
  assert.equal(w1.status, 200, w1.text);
  const cr = await A("POST", "/creations", { botId, title: "Page d'accueil (essai)", kind: "code" });
  const id = cr.json.creation.id;
  const digest = createHash("sha256").update(first).digest("hex");
  const v = await A("POST", `/creations/${id}/versions`, { baseVersionId: cr.json.creation.currentVersionId ?? null, files: [{ kind: "library", path: "site/index.html", digest }] });
  const vid = v.json.version?.id ?? v.json.latest?.id;
  const saved = v.json.version ? vid : (await A("POST", `/creations/${id}/versions`, { baseVersionId: vid, files: [{ kind: "library", path: "site/index.html", digest }] })).json.version.id;
  const now1 = await A("GET", `/creations/${id}/versions/${saved}/text?path=${encodeURIComponent("site/index.html")}`);
  assert.equal(now1.status, 200, now1.text);
  assert.deepEqual([now1.json.text, now1.json.exact], [first, true]);
  // The library file changes afterwards: the version still reads its own text, kept in the file's history.
  const w2 = await A("PUT", `/bots/${botId}/files/text`, { path: "site/index.html", text: "<h1>Autre</h1>", base: w1.json.version });
  assert.equal(w2.status, 200, w2.text);
  const later = await A("GET", `/creations/${id}/versions/${saved}/text?path=${encodeURIComponent("site/index.html")}`);
  assert.deepEqual([later.json.text, later.json.exact, later.json.libraryVersion], [first, true, w2.json.version]);
  assert.equal((await A("GET", `/creations/${id}/versions/${saved}/text?path=other.html`)).status, 404);
  assert.equal((await B("GET", `/creations/${id}/versions/${saved}/text?path=${encodeURIComponent("site/index.html")}`)).status, 404);
});

test("atelier: « Nouvelle création » then its first version written from the Atelier (fictitious text)", async () => {
  // The web Atelier's empty state (web/src/components/AtelierFirstVersion.tsx): the new création has no version; the
  // first file is written to the library's root with no base, then pinned as version 1 on no base with its digest.
  const cr = await A("POST", "/creations", { botId, title: "Fiche d'essai fictive", kind: "document" });
  assert.equal(cr.status, 201, cr.text);
  const id = cr.json.creation.id;
  assert.equal(cr.json.creation.currentVersionId, null);
  assert.equal(cr.json.creation.versionCount, 0);
  const text = "# Fiche d'essai fictive\n\nPremier paragraphe écrit dans l'atelier.\n";
  const w = await A("PUT", `/bots/${botId}/files/text`, { path: "fiche-essai.md", text, base: null });
  assert.equal(w.status, 200, w.text);
  // A name already taken in the library is refused when written with no base: nothing is overwritten.
  const again = await A("PUT", `/bots/${botId}/files/text`, { path: "fiche-essai.md", text: "autre", base: null });
  assert.equal(again.status, 409, again.text);
  const v = await A("POST", `/creations/${id}/versions`, { baseVersionId: null, summary: "Première version", files: [{ kind: "library", path: "fiche-essai.md", name: "fiche-essai.md", bytes: w.json.size, digest: w.json.version }] });
  assert.equal(v.status, 201, v.text);
  assert.equal(v.json.version.n, 1);
  assert.equal(v.json.creation.currentVersionId, v.json.version.id);
  assert.equal(v.json.creation.versionCount, 1);
  const detail = await A("GET", `/creations/${id}`);
  assert.equal(detail.json.creation.versions[0].files[0].path, "fiche-essai.md");
  assert.equal(detail.json.creation.versions[0].files[0].available, true);
  const read = await A("GET", `/creations/${id}/versions/${v.json.version.id}/text?path=${encodeURIComponent("fiche-essai.md")}`);
  assert.deepEqual([read.json.text, read.json.exact], [text, true]);
  // A second « first version » on no base is a conflict carrying the latest, never a second version 1.
  const dup = await A("POST", `/creations/${id}/versions`, { baseVersionId: null, files: ["fiche-essai.md"] });
  assert.equal(dup.status, 409);
  assert.equal(dup.json.latest.id, v.json.version.id);
  assert.equal((await B("POST", `/creations/${id}/versions`, { baseVersionId: v.json.version.id, files: ["fiche-essai.md"] })).status, 404, "a stranger cannot add a version");
});
