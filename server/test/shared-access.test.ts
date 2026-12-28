import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// A bot shared to a workspace, seen by the people who do not own it: which files a creation may carry for them, what a
// mission link may point to, and what is left when a person or a bot's owner leaves the workspace.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-shared-access-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;
delete process.env.AUX_MODEL;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { insertCreationVersion } = await import("../src/missionroutes.js");
const { createIssueJob } = await import("../src/githubissues.js");
const { makeFolder, saveText } = await import("../src/botfileops.js");
import type { VersionFile } from "../src/missiontypes.js";

async function call(as: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: as, origin: "https://sklubot.example", host: "sklubot.example" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const person = (email: string, name: string) => { const u = users.create(email, name, hashPassword("mot-de-passe-test"), "en"); return { id: u.id, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` }; };
const alice = person("alice@example.com", "Alice"), bob = person("bob@example.com", "Bob"), dave = person("dave@example.com", "Dave"), eve = person("eve@example.com", "Eve");
const bot = bots.create(alice.id, { name: "Ada" });
let wsId = "";
async function join(who: { id: string; cookie: string }, role: string, ws = wsId) {
  const inv = (await call(alice.cookie, "POST", `/workspaces/${ws}/invites`, { email: users.byId(who.id)!.email, role })).json.invite;
  assert.equal((await call(who.cookie, "POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") })).status, 200);
}

test("setup: Alice shares her bot with Bob (member) and Dave (admin)", async () => {
  wsId = (await call(alice.cookie, "POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  await join(bob, "member"); await join(dave, "admin");
  assert.equal((await call(alice.cookie, "PUT", `/bots/${bot.id}/share`, { workspaceId: wsId, access: "all" })).status, 200);
});

test("a creation version saved by someone who does not own the bot carries only files the creation already has", async () => {
  makeFolder(bot.id, "uploads"); makeFolder(bot.id, "site");
  saveText(bot.id, "uploads/salaries.csv", "Paul;SECRET-3200", null);
  saveText(bot.id, "site/index.html", "<p>first</p>", null);
  for (const who of [bob, dave]) {
    const cre = (await call(who.cookie, "POST", "/creations", { botId: bot.id, title: `Page of ${who.id}` })).json.creation;
    const add = (files: unknown[], baseVersionId: string | null = null) => call(who.cookie, "POST", `/creations/${cre.id}/versions`, { baseVersionId, files });
    // The same answer whether the file exists or not, however it is written.
    const [there, missing] = [await add(["uploads/salaries.csv"]), await add(["uploads/nothing.csv"])];
    assert.equal(there.status, 404); assert.deepEqual(there.json, missing.json); assert.ok(!("available" in there.json));
    assert.equal((await add([{ kind: "library", path: "./uploads/salaries.csv" }])).status, 404);
    assert.equal((await add([])).status, 201, "a version without a file is theirs to write");
    // The bot adds a page: from then on they may keep it in their versions, exactly as the bot recorded it.
    const cur = (await call(who.cookie, "GET", `/creations/${cre.id}`)).json.creation.currentVersionId;
    const { createHash } = await import("node:crypto");
    const digest = createHash("sha256").update("<p>first</p>").digest("hex");
    const file: VersionFile = { kind: "library", path: "site/index.html", name: "index.html", bytes: 12, digest };
    const made = insertCreationVersion({ creationId: cre.id, baseVersionId: cur, summary: "by the bot", files: [file], sources: [], author: { kind: "bot", id: bot.id, name: "Ada" } });
    assert.ok("ok" in made);
    const kept = await add(["site/index.html"], made.version.id);
    assert.equal(kept.status, 201, kept.text);
    assert.equal(kept.json.version.files[0].digest, digest, "the bot's record, not the request's");
    assert.equal((await add([{ path: "site/index.html", digest: "0".repeat(64) }], kept.json.version.id)).status, 404);
    assert.equal((await add(["site/index.html", "uploads/salaries.csv"], kept.json.version.id)).status, 404);
    const text = await call(who.cookie, "GET", `/creations/${cre.id}/versions/${kept.json.version.id}/text?path=site/index.html`);
    assert.equal(text.json.text, "<p>first</p>");
    // Going back to an earlier version still works.
    assert.equal((await call(who.cookie, "POST", `/creations/${cre.id}/versions/${made.version.id}/restore`, { baseVersionId: kept.json.version.id })).status, 201);
    // A version already in the database with a file the person added: its text is not theirs, nor whether it exists.
    q.run("INSERT INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, author_name, summary, files, sources, created_at) VALUES (?, ?, 90, NULL, 'user', ?, 'x', '', ?, '[]', 1)", `crv_old_${who.id}`, cre.id, who.id, JSON.stringify([{ kind: "library", path: "uploads/salaries.csv", name: "salaries.csv", bytes: 0, digest: null }]));
    const old = `/creations/${cre.id}/versions/crv_old_${who.id}`;
    const read = await call(who.cookie, "GET", `${old}/text?path=uploads/salaries.csv`);
    assert.equal(read.status, 404, read.text);
    assert.equal((await call(who.cookie, "GET", old)).json.version.files[0].available, false);
    // The owner reads and adds any file of their bot, as before.
    assert.equal((await call(alice.cookie, "GET", `${old}/text?path=uploads/salaries.csv`)).json.text, "Paul;SECRET-3200");
    assert.equal((await call(alice.cookie, "GET", old)).json.version.files[0].available, true);
  }
  const mine = (await call(alice.cookie, "POST", "/creations", { botId: bot.id, title: "Mine" })).json.creation;
  assert.equal((await call(alice.cookie, "POST", `/creations/${mine.id}/versions`, { baseVersionId: null, files: ["uploads/salaries.csv"] })).status, 201);
});

test("opening a long creation reads its history once, whoever opens it", async () => {
  const cre = (await call(bob.cookie, "POST", "/creations", { botId: bot.id, title: "Long history" })).json.creation;
  const files = JSON.stringify(["a", "b", "c"].map((n) => ({ kind: "library", path: `site/${n}.html`, name: `${n}.html`, bytes: 1, digest: "a".repeat(64) })));
  for (let n = 1; n <= 30; n++) q.run("INSERT INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, author_name, summary, files, sources, created_at) VALUES (?, ?, ?, NULL, 'bot', ?, 'x', '', ?, '[]', 1)", `crv_long_${n}`, cre.id, n, bot.id, files);
  const all = q.all;
  let reads = 0;
  q.all = ((sql: string, ...args: never[]) => { if (/creation_versions/.test(sql)) reads++; return all(sql, ...args); }) as typeof q.all;
  try {
    for (const who of [alice, bob]) {
      reads = 0;
      const r = await call(who.cookie, "GET", `/creations/${cre.id}`);
      assert.equal(r.json.creation.versions.length, 30);
      assert.ok(reads > 0 && reads < 10, `${reads} reads for 30 versions of 3 files`);
    }
  } finally { q.all = all; }
});

test("a mission links only to a decision of a bot the person can see", async () => {
  const other = bots.create(alice.id, { name: "Private" });
  for (const [id, b] of [["apr_shared", bot.id], ["apr_private", other.id]]) q.run("INSERT INTO approvals (id, bot_id, user_id, seq, generation, tool, status, created_at) VALUES (?, ?, ?, 1, 1, 'send_mail', 'pending', 1)", id, b, alice.id);
  const eves = bots.create(eve.id, { name: "Eve's" });
  const link = async (who: { cookie: string }, botId: string, ref: string) => {
    const m = (await call(who.cookie, "POST", "/missions", { title: "Launch", botId })).json.mission;
    return call(who.cookie, "POST", `/missions/${m.id}/links`, { kind: "decision", ref });
  };
  const none = await link(eve, eves.id, "apr_nothing");
  assert.equal(none.status, 404);
  for (const [who, botId, ref] of [[eve, eves.id, "apr_shared"], [eve, eves.id, "apr_private"], [bob, bot.id, "apr_private"]] as const) {
    const r = await link(who, botId, ref);
    assert.equal(r.status, 404, `${ref}: ${r.text}`);
    assert.deepEqual(r.json, none.json);
  }
  assert.equal((await link(alice, bot.id, "apr_private")).status, 201);
  assert.equal((await link(bob, bot.id, "apr_shared")).status, 201);
});

test("a bot stops being shared when its owner leaves the workspace or is removed from it", async () => {
  const seen = async (who: { cookie: string }) => ((await call(who.cookie, "GET", "/bots")).json.bots as any[]).map((b) => b.id);
  const fay = person("fay@example.com", "Fay"), gus = person("gus@example.com", "Gus");
  await join(fay, "member"); await join(gus, "member");
  for (const [who, by, words] of [[fay, fay, "left"], [gus, alice, "removed"]] as const) {
    const mine = bots.create(who.id, { name: `Bot of ${who.id}` }), kept = bots.create(who.id, { name: "Never shared" });
    const other = (await call(who.cookie, "POST", "/workspaces", { name: "Elsewhere" })).json.workspace.id;
    const elsewhere = bots.create(who.id, { name: "Shared elsewhere" });
    assert.equal((await call(who.cookie, "PUT", `/bots/${mine.id}/share`, { workspaceId: wsId, access: "all", approvals: "owner_or_admins" })).status, 200);
    assert.equal((await call(who.cookie, "PUT", `/bots/${elsewhere.id}/share`, { workspaceId: other, access: "all" })).status, 200);
    q.run("INSERT INTO member_prefs (id, bot_id, user_id, workspace_id, text, source, created_at, updated_at) VALUES (?, ?, ?, ?, 'short answers', 'member', 1, 1)", `pref_${who.id}`, mine.id, bob.id, wsId);
    assert.ok((await seen(bob)).includes(mine.id));
    assert.equal((await call(by.cookie, "DELETE", `/workspaces/${wsId}/members/${who.id}`)).status, 200);
    for (const p of [bob, dave, alice]) {
      assert.ok(!(await seen(p)).includes(mine.id), "out of their list");
      assert.equal((await call(p.cookie, "GET", `/bots/${mine.id}/rows`)).status, 404);
      assert.equal((await call(p.cookie, "POST", `/bots/${mine.id}/messages`, { text: "hello" })).status, 404);
    }
    const own = ((await call(who.cookie, "GET", "/bots")).json.bots as any[]).find((b) => b.id === mine.id);
    assert.equal(own.sharing, null, "their owner keeps it, private");
    assert.equal(((await call(who.cookie, "GET", "/bots")).json.bots as any[]).find((b) => b.id === elsewhere.id).sharing.workspaceId, other, "a share in another workspace stays");
    assert.equal(q.get("SELECT 1 FROM member_prefs WHERE bot_id = ?", mine.id), undefined, "what the bot kept about the others goes");
    const log = (await call(alice.cookie, "GET", `/workspaces/${wsId}/admin`)).json;
    assert.ok(log.audit.some((e: any) => e.kind === "share" && e.text.includes(mine.name)), `in the workspace's log (${words})`);
    assert.ok(!JSON.stringify(log.audit).includes(kept.name));
    // A share left by an earlier departure gives nothing either, and does not come back with the person.
    q.run("INSERT INTO bot_shares (bot_id, workspace_id, access, members, approvals, created_at) VALUES (?, ?, 'all', '[]', 'owner_or_admins', 1)", mine.id, wsId);
    assert.ok(!(await seen(bob)).includes(mine.id));
    assert.equal((await call(dave.cookie, "GET", `/bots/${mine.id}/rows`)).status, 404);
    // Nor does it hold back what its owner does with a private bot: this gets past « a private chat, please » to the next check.
    assert.throws(() => createIssueJob(bots.byId(mine.id)!, mine.id, "acme/site", 1, ""), /autre bot de ton compte/);
    await join(who, "member");
    assert.ok(!(await seen(bob)).includes(mine.id), "coming back shares nothing by itself");
    assert.equal((await call(who.cookie, "PUT", `/bots/${mine.id}/share`, { workspaceId: wsId, access: "all" })).status, 200);
    assert.ok((await seen(bob)).includes(mine.id), "sharing it again works");
    assert.throws(() => createIssueJob(bots.byId(mine.id)!, mine.id, "acme/site", 1, ""), /discussion privée/);
  }
});
