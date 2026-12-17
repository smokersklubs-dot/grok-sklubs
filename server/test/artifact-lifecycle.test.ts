import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

/**
 * ART-11: the life of an installed app, through the routes the app window reads (AppMode.tsx: `/pages/:token/versions`
 * for the owner, `/pages/:token/collaboration` for a guest) and the real tools the model calls. Fictitious quote data.
 *   - the installed link (sklubot://app/<token>, /?app=<token>) keeps its token across updates and restores;
 *   - after artifact_update, the owner's window and the guest's window both get the new version, data untouched;
 *   - a restore brings the old code back as a new version, data untouched; history keeps every version;
 *   - revoking the guest closes the app for them (404 on both routes, the window shows "not available");
 *   - deleting the app removes its records, values and grants;
 *   - the model is told that saved data outlives the code and must stay readable by the next version.
 */
const origin = "https://bots.example.test";
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-art11-"));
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
const { pageTools } = await import("../src/agent/pagetools.js");
const { artifactUpdateTool } = await import("../src/artifacts/update.js");
const { artifactGuidance } = await import("../src/artifacts/sdk.js");
const { reactArtifactTools } = await import("../src/agent/reactartifact-tools.js");
const { workspaces } = await import("../src/workspaces.js");
const { q } = await import("../src/db.js");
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

const V1 = "<!doctype html><html><body><h1>Devis v1 (fictif)</h1><script>window.sklubot&&window.sklubot.records('quotes').list()</script></body></html>";

test("ART-11: an installed app follows updates and restores, keeps its data and closes on revocation", async () => {
  const owner = account("Alice"), guest = account("Bob");
  const ctx = { bot: owner.bot, user: owner.user, thread: 0 } as any;
  const create = pageTools.find((t) => t.spec.name === "artifact_create")!;
  const created = await create.run({ title: "Devis packaging (fictif)", html: V1 }, ctx);
  assert.ok(!created.isError, String(created.content));
  const name = /artifact-[A-Za-z0-9_-]+/.exec(String(created.content))![0];
  const page = pages.forPath(owner.bot.id, `artifacts/${name}.html`, origin)!;
  const token = page.token, P = `/pages/${token}`;

  // The app window (AppMode.tsx) for the owner: the first entry of the version list, while it is the current one.
  const ownerWindow = async () => { const v = ok(await call(owner.cookie, `${P}/versions`)).json; assert.equal(v.artifact, true); return v.versions[0]; };
  const first = await ownerWindow();
  assert.equal(first.current, true);

  ok(await call(owner.cookie, `${P}/records/personal/quotes`, "POST", { id: "q1", value: { client: "Alpha (fictif)", total: 318.5 } }), 201);
  ok(await call(owner.cookie, `${P}/records/shared/tarifs`, "POST", { id: "boite", value: { prix: 1.25 } }), 201);
  const ws = workspaces.create(owner.user.id, "Atelier devis (fictif)");
  q.run("INSERT INTO workspace_members(workspace_id,user_id,role,created_at) VALUES (?,?,'member',?)", ws.id, guest.user.id, Date.now());
  ok(await call(owner.cookie, `${P}/collaboration`, "POST", { userId: guest.user.id, role: "viewer" }));
  const guestWindow = async () => ok(await call(guest.cookie, `${P}/collaboration`)).json;
  const g1 = await guestWindow();
  assert.equal(g1.role, "viewer");
  assert.equal(g1.version, first.id);

  // Update from the chat: one new version, same token, both windows move to it, data untouched.
  const updated = await artifactUpdateTool.run({ name, changes: [{ path: "index.html", edits: [{ find: "Devis v1 (fictif)", replace: "Devis v2 (fictif) — total en haut" }] }] }, ctx);
  assert.ok(!updated.isError, String(updated.content));
  assert.equal(pages.forPath(owner.bot.id, `artifacts/${name}.html`, origin)!.token, token, "the installed link stays valid");
  const second = await ownerWindow();
  assert.notEqual(second.id, first.id);
  assert.equal(second.current, true);
  assert.notEqual(second.preview, first.preview, "the owner's window loads the new version's preview");
  assert.match(ok(await call(owner.cookie, `${P}/export`)).text, /Devis v2 \(fictif\)/);
  const g2 = await guestWindow();
  assert.equal(g2.version, second.id, "the guest's window loads the new version too");
  assert.notEqual(g2.preview, g1.preview);
  assert.equal(ok(await call(owner.cookie, `${P}/records/personal/quotes/q1`)).json.value.total, 318.5, "personal data kept by the update");
  assert.equal(ok(await call(guest.cookie, `${P}/records/shared/tarifs/boite`)).json.value.prix, 1.25, "shared data kept by the update");

  // Roll back: the first version's code comes back as a third version; history keeps all three; data untouched.
  ok(await call(owner.cookie, `${P}/versions/${first.id}/restore`, "POST", { expectedVersionId: second.id }));
  const third = await ownerWindow();
  assert.ok(third.id !== first.id && third.id !== second.id && third.current);
  assert.equal(ok(await call(owner.cookie, `${P}/versions`)).json.versions.length, 3);
  // ART-14 (#292): an export carries the offline runtime as one leading <script data-sklubot-standalone>; apart from it,
  // the restored export is exactly the first version.
  const exported = ok(await call(owner.cookie, `${P}/export`)).text, standalone = /<script data-sklubot-standalone>[\s\S]*?<\/script>/;
  assert.ok(standalone.test(exported), "the export carries the offline runtime (ART-14)");
  assert.equal(exported.replace(standalone, ""), V1);
  assert.equal((await guestWindow()).version, third.id);
  assert.equal(ok(await call(owner.cookie, `${P}/records/personal/quotes/q1`)).json.value.total, 318.5, "personal data kept by the restore");
  assert.equal(ok(await call(owner.cookie, `${P}/records/shared/tarifs/boite`)).json.value.prix, 1.25, "shared data kept by the restore");
  // A restore against a stale version is refused instead of silently replacing a newer one.
  assert.equal((await call(owner.cookie, `${P}/versions/${second.id}/restore`, "POST", { expectedVersionId: second.id })).status, 409);

  // Revocation: the guest's installed window can no longer load anything.
  ok(await call(owner.cookie, `${P}/collaboration`, "POST", { userId: guest.user.id, role: null }));
  for (const url of [`${P}/collaboration`, `${P}/versions`, `${P}/records/shared/tarifs`, `${P}/data/shared`])
    assert.equal((await call(guest.cookie, url)).status, 404, url);
  assert.deepEqual(ok(await call(guest.cookie, "/artifact-invitations")).json.artifacts, []);
  // The owner's window and data are unaffected.
  assert.equal((await ownerWindow()).id, third.id);
  assert.equal(ok(await call(owner.cookie, `${P}/records/personal/quotes`)).json.total, 1);

  // Deletion by the owner: the app and all its data go, for everyone; nothing is left behind in the database.
  ok(await call(owner.cookie, `${P}/data/personal`, "PUT", { value: { tva: 20 }, revision: 0 }));
  ok(await call(owner.cookie, P, "DELETE"));
  for (const url of [`${P}/versions`, `${P}/records/personal/quotes`, `${P}/data/personal`, `${P}/collaboration`])
    assert.equal((await call(owner.cookie, url)).status, 404, url);
  for (const table of ["artifact_records", "artifact_values", "artifact_grants"])
    assert.equal(q.get<{ n: number }>(`SELECT count(*) n FROM ${table} WHERE page=?`, token)!.n, 0, table);
});

test("ART-11: the model is told that saved data outlives the code and must stay readable by the next version", () => {
  assert.match(artifactGuidance, /Saved data outlives the code/);
  assert.match(artifactGuidance, /keep existing collection and field names/);
  assert.match(artifactGuidance, /Never drop or rename saved data silently/);
});

test("ART-11: an update that stops naming a collection with saved entries is flagged to the model, nothing deleted", async () => {
  const owner = account("Carol");
  const ctx = { bot: owner.bot, user: owner.user, thread: 0 } as any;
  const create = pageTools.find((t) => t.spec.name === "artifact_create")!;
  const html = "<!doctype html><html><body><h1>Devis</h1><script>const q=window.sklubot&&window.sklubot.records('quotes');</script></body></html>";
  const made = await create.run({ title: "Devis (fictif)", html }, ctx);
  const name = /artifact-[A-Za-z0-9_-]+/.exec(JSON.stringify(made.content))![0];
  const page = pages.forPath(owner.bot.id, `artifacts/${name}.html`, origin)!;
  const P = `/pages/${page.token}`;
  ok(await call(owner.cookie, `${P}/records/personal/quotes`, "POST", { id: "q1", value: { total: 318.5 } }), 201);
  ok(await call(owner.cookie, `${P}/records/shared/quotes`, "POST", { id: "q2", value: { total: 120 } }), 201);
  const text = (r: any) => JSON.stringify(r.content);

  // Same collection name: no note.
  const kept = await artifactUpdateTool.run({ name, changes: [{ path: "index.html", edits: [{ find: "<h1>Devis</h1>", replace: "<h1>Devis v2</h1>" }] }] }, ctx);
  assert.ok(!kept.isError);
  assert.doesNotMatch(text(kept), /Saved data check/);

  // Renamed in the code: the model is told at once, with the count; the entries stay.
  const renamed = await artifactUpdateTool.run({ name, changes: [{ path: "index.html", edits: [{ find: "records('quotes')", replace: "records('devis')" }] }] }, ctx);
  assert.ok(!renamed.isError);
  assert.match(text(renamed), /Saved data check: \\"quotes\\" \(2 saved entries\) still holds data, but the new code no longer names it\. Nothing was deleted/);
  assert.equal(ok(await call(owner.cookie, `${P}/records/personal/quotes`)).json.total, 1, "nothing was deleted");

  // Named again (reading the old collection too): no note.
  const fixed = await artifactUpdateTool.run({ name, changes: [{ path: "index.html", edits: [{ find: "records('devis')", replace: "records('devis'),old=window.sklubot&&window.sklubot.records(\"quotes\")" }] }] }, ctx);
  assert.ok(!fixed.isError);
  assert.doesNotMatch(text(fixed), /Saved data check/);
});

test("ART-11: the same check after a React app update", async () => {
  const owner = account("Dan");
  const ctx = { bot: owner.bot, user: owner.user, thread: 0, depth: 0, signal: AbortSignal.timeout(60000) } as any;
  const app = (col: string) => [{ path: "App.tsx", content: `export default function App(){const q=(window as any).sklubot?.records("${col}");return <h1>Devis</h1>}` }];
  const created = await reactArtifactTools.find((t) => t.spec.name === "artifact_react_create")!.run({ title: "Devis React (fictif)", files: app("quotes") }, ctx);
  assert.equal(created.isError, undefined, String(created.content));
  const page = pages.list(owner.user.id, origin).find((p) => p.path.startsWith("artifacts/artifact-react-"))!;
  const name = path.basename(page.path, ".html");
  ok(await call(owner.cookie, `/pages/${page.token}/records/personal/quotes`, "POST", { id: "q1", value: { total: 1 } }), 201);
  const update = reactArtifactTools.find((t) => t.spec.name === "artifact_react_update")!;
  const v1 = (await call(owner.cookie, `/pages/${page.token}/versions`)).json.versions[0].id;
  const renamed = await update.run({ name, expectedVersionId: v1, files: app("devis") }, ctx);
  assert.equal(renamed.isError, undefined, String(renamed.content));
  assert.match(String(renamed.content), /Saved data check: "quotes" \(1 saved entry\) still holds data/);
  const v2 = (await call(owner.cookie, `/pages/${page.token}/versions`)).json.versions[0].id;
  const back = await update.run({ name, expectedVersionId: v2, files: app("quotes") }, ctx);
  assert.equal(back.isError, undefined, String(back.content));
  assert.doesNotMatch(String(back.content), /Saved data check/);
});
