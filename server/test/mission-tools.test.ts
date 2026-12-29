import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// §7 bot tools (agent/missiontools.ts) + automatic links (agent/missionlinks.ts): the bot creates
// and updates its mission from its conversation, saves creation versions with base conflicts,
// links creations, and its tool calls, approval questions and renders land in the mission trail.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mtools-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { bots, users, rows, approvals } = await import("../src/store.js");
const { missionTools } = await import("../src/agent/missiontools.js");
const { pageTools, publishPage } = await import("../src/agent/pagetools.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { creationTools, creations: traj } = await import("../src/agent/creations.js");
const { addJournal } = await import("../src/journal.js");
const { workspaceOf } = await import("../src/computer.js");
import type { ToolContext } from "../src/agent/tools.js";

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

let userA = "";
let botId = "";
let bot2Id = "";
let missionId = "";
let creationId = "";
const ctx = (): ToolContext => ({
  bot: bots.byId(botId)!,
  user: users.byId(userA)!,
  depth: 0,
  signal: AbortSignal.timeout(30_000),
  thread: 0,
  origin: "user",
});
const toolOf = (name: string) => missionTools.find((t) => t.spec.name === name)!;
const jsonOf = (content: unknown): any => {
  const s = String(content);
  return JSON.parse(s.slice(s.indexOf("{")));
};

test("setup: A signs up with two bots", async () => {
  userA = (await call("a", "POST", "/auth/signup", { email: "alice@mtools.example", name: "Alice", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  assert.ok(userA);
  botId = (await A("POST", "/bots", { name: "Tools Bot" })).json.bot.id;
  bot2Id = (await A("POST", "/bots", { name: "Other Bot" })).json.bot.id;
  assert.ok(botId && bot2Id);
});

test("mission_create then mission_update (explicit, default-turn and no-op)", async () => {
  const made = await toolOf("mission_create").run({ title: "Ship the thing", goal: "done when shipped", constraints: { budgetUsd: 3 } }, ctx());
  assert.ok(!made.isError, JSON.stringify(made.content));
  const summary = jsonOf(made.content).mission ?? jsonOf(made.content);
  missionId = summary.id;
  assert.ok(missionId);
  assert.equal(summary.origin.kind, "conversation");
  assert.equal(summary.origin.target.botId, botId);
  const detail = await A("GET", `/missions/${missionId}`);
  assert.equal(detail.json.mission.origin.kind, "conversation");

  const noop = await toolOf("mission_update").run({}, ctx());
  assert.ok(!noop.isError, JSON.stringify(noop.content));
  assert.match(String(noop.content), /nothing changed/);
  const before = (await A("GET", `/missions/${missionId}`)).json.mission.rev;

  const updated = await toolOf("mission_update").run({ progress: 40, progressNote: "halfway" }, ctx());
  assert.ok(!updated.isError, JSON.stringify(updated.content));
  const after = (await A("GET", `/missions/${missionId}`)).json.mission;
  assert.equal(after.progress, 40);
  assert.equal(after.rev, before + 1);

  const bogus = await toolOf("mission_update").run({ missionId: "mis_nope", progress: 1 }, ctx());
  assert.equal(bogus.isError, true);
});

test("creation_save_version: create, append on the current base, stale base refused with the latest id", async () => {
  const created = await toolOf("creation_save_version").run(
    { title: "Launch note", kind: "document", files: [{ path: "notes/a.md" }], summary: "v1" },
    ctx(),
  );
  assert.ok(!created.isError, JSON.stringify(created.content));
  const first = jsonOf(created.content);
  creationId = first.creation.id;
  const v1 = first.version.id;
  assert.equal(first.version.n, 1);

  const stale = await toolOf("creation_save_version").run(
    { creationId, baseVersionId: null, files: [{ path: "notes/b.md" }] },
    ctx(),
  );
  assert.equal(stale.isError, true);
  assert.match(String(stale.content), new RegExp(v1));

  const second = await toolOf("creation_save_version").run(
    { creationId, baseVersionId: v1, files: [{ path: "notes/b.md" }], summary: "v2" },
    ctx(),
  );
  assert.ok(!second.isError, JSON.stringify(second.content));
  assert.equal(jsonOf(second.content).version.n, 2);

  // Another bot's creation is not in this bot's library.
  const other = await A("POST", "/creations", { botId: bot2Id, title: "Not yours" });
  const refused = await toolOf("creation_save_version").run(
    { creationId: other.json.creation.id, files: [{ path: "notes/a.md" }] },
    ctx(),
  );
  assert.equal(refused.isError, true);
});

test("creation_link: mission link, status, and a source recorded as a new version", async () => {
  const linked = await toolOf("creation_link").run({ creationId, missionId }, ctx());
  assert.ok(!linked.isError, JSON.stringify(linked.content));
  const detail = await A("GET", `/creations/${creationId}`);
  assert.equal(detail.json.creation.missionId, missionId);

  const sourced = await toolOf("creation_link").run(
    { creationId, source: { kind: "url", ref: "https://example.com/spec", title: "Spec" }, status: "review" },
    ctx(),
  );
  assert.ok(!sourced.isError, JSON.stringify(sourced.content));
  const after = await A("GET", `/creations/${creationId}`);
  assert.equal(after.json.creation.status, "review");
  assert.equal(after.json.creation.versionCount, 3, "adding a source records a new version");
  assert.deepEqual(after.json.creation.sources, [{ kind: "url", ref: "https://example.com/spec", title: "Spec" }]);
  assert.equal(after.json.creation.versions[0].n, 3, "versions read newest first");
});

test("automatic links: tool calls note the mission activity, approvals become decisions, renders join the mission", async () => {
  const bot = bots.byId(botId)!;
  addJournal({
    userId: userA, botId, tool: "screen_view", label: "Looking at the screen", decision: "words",
    status: "done", origin: "user", generation: bot.generation, thread: 0,
  });
  const act = await A("GET", `/missions/${missionId}/activity`);
  assert.ok(act.json.events.some((e: any) => e.kind === "tool" && e.text.includes("Looking at the screen")), JSON.stringify(act.json.events));

  const row = rows.append(bot, { kind: "message", role: "user", text: "please send it" });
  const approval = approvals.create(botId, userA, row.generation, row.seq, "send_mail");
  const detail = await A("GET", `/missions/${missionId}`);
  assert.ok(detail.json.mission.decisions.some((d: any) => d.approvalId === approval.id), JSON.stringify(detail.json.mission.decisions));

  const ws = workspaceOf(botId);
  mkdirSync(ws, { recursive: true });
  writeFileSync(path.join(ws, "poster.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]));
  const render = creationTools[0].run({ title: "Poster", stage: "build", path: "poster.png", note: "first" }, ctx());
  const rendered = await render;
  assert.ok(!rendered.isError, JSON.stringify(rendered.content));
  const poster = traj.bySlug(botId, "poster");
  assert.ok(poster);
  assert.equal(q.get<{ mission_id: string | null }>("SELECT mission_id FROM creations WHERE id = ?", poster.id)?.mission_id, missionId);
});

test("automatic links: a published page, an artifact, an edit and a saved file join the mission (once each)", async () => {
  const c = ctx();
  const linksOf = async () => (await A("GET", `/missions/${missionId}`)).json.mission.links as any[];

  const publish = pageTools.find((t) => t.spec.name === "page_publish")!;
  const pub = await publish.run(
    { name: "mission-report", title: "Mission report", html: "<html><head><title>Report</title></head><body>HELLO</body></html>" },
    c,
  );
  assert.ok(!pub.isError, JSON.stringify(pub.content));
  let links = await linksOf();
  const pageLinks = () => links.filter((l) => l.kind === "page");
  assert.equal(pageLinks().length, 1, JSON.stringify(links));
  assert.equal(pageLinks()[0].label, "Mission report");

  // An artifact (a private page under artifacts/) joins the same way.
  const art = publishPage({ name: "artifact-mission-test", title: "Mission artifact", html: "<html><body>ART</body></html>", visibility: "private" }, c, true);
  assert.ok(!art.isError, art.content);
  links = await linksOf();
  assert.equal(pageLinks().length, 2, JSON.stringify(links));
  assert.ok(pageLinks().some((l) => l.label === "Mission artifact"));

  // Editing the page does not duplicate its link.
  const edit = pageTools.find((t) => t.spec.name === "page_edit")!;
  const ed = await edit.run({ name: "mission-report", edits: [{ find: "HELLO", replace: "BONJOUR" }] }, c);
  assert.ok(!ed.isError, JSON.stringify(ed.content));
  links = await linksOf();
  assert.equal(pageLinks().length, 2, "an edit keeps the single link");

  // A file saved into the library joins as a file link (its library path).
  const save = builtinTools().find((t) => t.spec.name === "file_save")!;
  const sv = await save.run({ filename: "reports/mission-notes.md", content: "# Notes\n" }, c);
  assert.ok(!sv.isError, JSON.stringify(sv.content));
  links = await linksOf();
  const fileLink = links.find((l) => l.kind === "file");
  assert.ok(fileLink, JSON.stringify(links));
  assert.ok(String(fileLink.ref).endsWith("reports/mission-notes.md"), fileLink.ref);

  const act = await A("GET", `/missions/${missionId}/activity`);
  assert.ok(act.json.events.some((e: any) => e.kind === "linked"), JSON.stringify(act.json.events));
});
