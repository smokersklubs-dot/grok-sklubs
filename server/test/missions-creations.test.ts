import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Missions and Créations (docs/experience/MISSIONS-CREATIONS.md): CRUD, isolation between accounts and workspace members,
// revision and version conflicts (409), immutable versions referencing existing files, the resolver of stable links, the
// live `work` events with revisions, the bots' tools and the automatic links of a turn working for a mission, decisions
// joined from approvals, board tasks brought in as missions.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-missions-"));
process.env.SESSION_SECRET = "test-secret-test-secret-missions-1";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "mscript:mscript-1";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { resolveInWorkspace } = await import("../src/computer.js");
const { subscribe } = await import("../src/bus.js");
const { linkDecision } = await import("../src/missions.js");
const { approvals, bots, rows } = await import("../src/store.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { WorkServerEvent } from "../src/missiontypes.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const textOf = (blocks: Block[]) => blocks.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? b.content.map((c) => (c.type === "text" ? c.text : "")).join(" ") : "")).join("\n");
const results: string[] = [];
const use = (name: string, input: Record<string, unknown>): TurnResult => ({ content: [{ type: "tool_use", id: `t_${Math.random().toString(36).slice(2, 9)}`, name, input }], stopReason: "tool_use", model: "mscript-1", usage });
registerProvider({
  id: "mscript", label: "Missions script", models: ["mscript-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const said = textOf(last.content);
    if (last.content.some((b) => b.type === "tool_result")) { results.push(said); return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "mscript-1", usage }; }
    let m: RegExpExecArray | null;
    if ((m = /MISSION (.+)/.exec(said))) return use("mission_create", { title: m[1], goal: "Write the brochure", budget_usd: 5, approvals: "ask_first" });
    if ((m = /PROGRESS (\d+)/.exec(said))) return use("mission_update", { progress: Number(m[1]), note: "half way" });
    if ((m = /FILE (\S+)/.exec(said))) return use("file_save", { filename: m[1], content: "draft text" });
    if ((m = /VERSION (\S+) (\S+)(?: (\S+))?/.exec(said))) return use("creation_save_version", { title: m[2], kind: "document", files: [m[1]], summary: "a version", ...(m[3] ? { creation_id: m[2], base_version_id: m[3] === "none" ? undefined : m[3] } : {}), sources: [{ url: "https://example.org/source", title: "Source" }] });
    if ((m = /RENDER (\S+)/.exec(said))) return use("creation_render", { title: "Affiche", stage: "build", path: m[1], note: "first" });
    return { content: [{ type: "text", text: "hello" }], stopReason: "end", model: "mscript-1", usage };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith("sklubot")) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (id: string) => until(async () => !(await call("a", "GET", "/bots")).json.live[id]?.running, "idle");
const say = async (id: string, text: string) => { const before = results.length; await call("a", "POST", `/bots/${id}/messages`, { text }); await until(() => results.length > before, `turn ${text}`); await idle(id); };
const put = (botId: string, rel: string, data: string) => { const full = resolveInWorkspace(botId, rel); mkdirSync(path.dirname(full), { recursive: true }); writeFileSync(full, data); };

const ids: Record<string, string> = {};
const events: Record<string, WorkServerEvent[]> = { a: [], b: [] };

test("setup: A with a bot and a chat, B a stranger, V a viewer of A's workspace with the bot shared", async () => {
  ids.userA = (await call("a", "POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-1", locale: "fr" })).json.user.id;
  ids.userB = (await call("b", "POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-2" })).json.user.id;
  ids.userV = (await call("v", "POST", "/auth/signup", { email: "viewer@example.com", name: "Viewer", password: "password-3" })).json.user.id;
  ids.bot = (await call("a", "GET", "/bots")).json.bots[0].id;
  ids.helper = (await call("a", "POST", "/bots", { name: "Helper" })).json.bot.id;
  ids.botB = (await call("b", "GET", "/bots")).json.bots[0].id;
  await call("a", "POST", `/bots/${ids.bot}/messages`, { text: "hello there" });
  await until(async () => (await call("a", "GET", `/bots/${ids.bot}/rows`)).json.rows.some((r: any) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming), "reply");
  await idle(ids.bot);
  const ws = (await call("a", "POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  const inv = (await call("a", "POST", `/workspaces/${ws}/invites`, { email: "viewer@example.com", role: "viewer" })).json.invite;
  assert.equal((await call("v", "POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") })).status, 200);
  assert.equal((await call("a", "PUT", `/bots/${ids.bot}/share`, { workspaceId: ws, access: "all" })).status, 200);
  subscribe(ids.userA, (e) => { if ((e as any).type === "work") events.a.push(e as unknown as WorkServerEvent); });
  subscribe(ids.userB, (e) => { if ((e as any).type === "work") events.b.push(e as unknown as WorkServerEvent); });
});

test("missions: create from a message, read, change, revision conflict 409, links, activity, events", async () => {
  const bad = await call("a", "POST", "/missions", { title: "", botId: ids.bot });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "Donne un titre à la mission.", "refusals in the reader's language");
  assert.equal((await call("a", "POST", "/missions", { title: "X", botId: ids.botB })).status, 400, "another account's bot is refused");

  const made = await call("a", "POST", "/missions", { title: "Brochure", goal: "Two pages", botId: ids.bot, helpers: [ids.helper], origin: { botId: ids.bot, seq: 1 }, constraints: { budgetUsd: 12.5, deadline: "2026-12-20T18:00+01:00", approvals: "ask_first" } });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const m = made.json.mission;
  ids.mission = m.id;
  assert.match(m.id, /^mis_/);
  assert.equal(m.status, "draft");
  assert.equal(m.rev, 1);
  assert.deepEqual(m.helperIds, [ids.helper]);
  assert.deepEqual(m.constraints, { budgetUsd: 12.5, deadline: Date.parse("2026-12-20T18:00+01:00"), approvals: "ask_first" });
  assert.equal(m.origin.kind, "conversation");
  assert.deepEqual(m.origin.target, { botId: ids.bot, generation: 1, thread: 0, seq: 1 });
  assert.ok(m.links.some((l: any) => l.kind === "message" && l.target?.seq === 1));
  assert.equal(m.activity[0].text, "Mission créée : « Brochure ».");
  assert.ok(events.a.some((e) => e.object === "mission" && e.id === m.id && e.change === "created" && e.rev === 1));

  const before = events.a.length;
  const up = await call("a", "PATCH", `/missions/${m.id}`, { status: "running", progress: 40, progressNote: "outline done", expectedRev: 1 });
  assert.equal(up.status, 200, JSON.stringify(up.json));
  assert.equal(up.json.mission.status, "running");
  assert.equal(up.json.mission.progress, 40);
  assert.equal(up.json.mission.rev, 3, "one revision per change (state, progress)");
  const evs = events.a.slice(before).filter((e) => e.id === m.id);
  assert.deepEqual(evs.map((e) => [e.change, e.rev]), [["status", 2], ["progress", 3]]);

  const stale = await call("a", "PATCH", `/missions/${m.id}`, { title: "Old view", expectedRev: 1 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "revision_conflict");
  assert.equal(stale.json.mission.rev, 3);
  assert.equal(stale.json.mission.title, "Brochure", "nothing was written");
  assert.equal((await call("a", "PATCH", `/missions/${m.id}`, { status: "flying" })).status, 400);

  const linked = await call("a", "POST", `/missions/${m.id}/links`, { kind: "source", ref: "https://example.org/brief", label: "Brief" });
  assert.equal(linked.status, 200);
  const src = linked.json.mission.links.find((l: any) => l.kind === "source");
  assert.ok(src);
  assert.equal((await call("a", "POST", `/missions/${m.id}/links`, { kind: "source", ref: "javascript:alert(1)" })).status, 400);
  assert.equal((await call("a", "POST", `/missions/${m.id}/links`, { kind: "decision", ref: "apr_not_mine" })).status, 400);
  assert.equal((await call("a", "DELETE", `/missions/${m.id}/links/${src.id}`)).json.mission.links.some((l: any) => l.kind === "source"), false);
  const origin = linked.json.mission.links.find((l: any) => l.kind === "conversation");
  assert.equal((await call("a", "DELETE", `/missions/${m.id}/links/${origin.id}`)).status, 400, "the origin stays linked");

  const act = await call("a", "GET", `/missions/${m.id}/activity?limit=3`);
  assert.equal(act.json.events.length, 3);
  const older = await call("a", "GET", `/missions/${m.id}/activity?before=${act.json.events[2].id}`);
  assert.ok(older.json.events.every((e: any) => e.id < act.json.events[2].id));
  assert.throws(() => q.run("UPDATE work_events SET text = 'x' WHERE object_id = ?", m.id), /cannot be edited/);

  const list = await call("a", "GET", "/missions?open=1");
  assert.ok(list.json.missions.some((x: any) => x.id === m.id));
  assert.equal((await call("a", "GET", "/missions?status=done")).json.missions.some((x: any) => x.id === m.id), false);
});

test("isolation: a stranger sees nothing; a viewer only with shared chats, read-only", async () => {
  for (const [method, url] of [["GET", `/missions/${ids.mission}`], ["PATCH", `/missions/${ids.mission}`], ["GET", `/missions/${ids.mission}/activity`], ["POST", `/missions/${ids.mission}/links`], ["GET", `/resolve?ref=mission:${ids.mission}`]] as const) {
    assert.equal((await call("b", method, url, method === "GET" ? undefined : { title: "pwned", kind: "source", ref: "https://x.example" })).status, 404, `${method} ${url}`);
  }
  assert.equal((await call("b", "GET", "/missions")).json.missions.length, 0);
  assert.equal(events.b.length, 0, "no event reaches another account");
  // The viewer: the bot's chats are private by default → the mission is not theirs to read.
  assert.equal((await call("v", "GET", `/missions/${ids.mission}`)).status, 404);
  q.run("INSERT INTO member_chat_mode (bot_id, mode) VALUES (?, 'shared') ON CONFLICT(bot_id) DO UPDATE SET mode = 'shared'", ids.bot);
  const seen = await call("v", "GET", `/missions/${ids.mission}`);
  assert.equal(seen.status, 200);
  assert.deepEqual(seen.json.mission.access, { canEdit: false, owner: false });
  assert.ok((await call("v", "GET", "/missions")).json.missions.some((x: any) => x.id === ids.mission));
  assert.equal((await call("v", "PATCH", `/missions/${ids.mission}`, { title: "viewer edit" })).status, 403);
  assert.equal((await call("v", "POST", "/missions", { title: "Mine", botId: ids.bot })).status, 400, "a viewer cannot talk to the bot, so cannot give it missions");
  q.run("UPDATE member_chat_mode SET mode = 'private' WHERE bot_id = ?", ids.bot);
});

test("creations: versions referencing library files, conflict 409 with the latest, immutable, restore, availability", async () => {
  put(ids.bot, "docs/brochure.md", "v1");
  const made = await call("a", "POST", "/creations", { botId: ids.bot, title: "Brochure", kind: "document", missionId: ids.mission });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const c = made.json.creation;
  ids.creation = c.id;
  assert.equal(c.status, "draft");
  assert.equal(c.missionId, ids.mission);
  assert.equal(c.currentVersionId, null);
  assert.equal((await call("a", "POST", "/creations", { botId: ids.bot, title: "X", kind: "spaceship" })).status, 400);

  const v1 = await call("a", "POST", `/creations/${c.id}/versions`, { summary: "first draft", files: [{ path: "docs/brochure.md" }], sources: [{ kind: "url", ref: "https://example.org/a", title: "A" }] });
  assert.equal(v1.status, 201, JSON.stringify(v1.json));
  ids.v1 = v1.json.version.id;
  assert.equal(v1.json.version.n, 1);
  assert.equal(v1.json.version.files[0].kind, "library");
  assert.equal(v1.json.version.files[0].bytes, 2);
  assert.match(v1.json.version.files[0].digest, /^[0-9a-f]{64}$/);
  put(ids.bot, "docs/brochure.md", "v2 text");
  const v2 = await call("a", "POST", `/creations/${c.id}/versions`, { baseVersionId: ids.v1, summary: "second", files: ["docs/brochure.md"] });
  assert.equal(v2.status, 201);
  ids.v2 = v2.json.version.id;
  assert.equal(v2.json.version.baseVersionId, ids.v1);
  assert.equal(v2.json.creation.currentVersionId, ids.v2);

  // Someone still on v1 saves: refused, with the latest; nothing written.
  const stale = await call("a", "POST", `/creations/${c.id}/versions`, { baseVersionId: ids.v1, summary: "lost update", files: ["docs/brochure.md"] });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.code, "version_conflict");
  assert.equal(stale.json.latest.id, ids.v2);
  assert.equal((await call("a", "GET", `/creations/${c.id}`)).json.creation.versionCount, 2);
  const none = await call("a", "POST", `/creations/${c.id}/versions`, { summary: "no base", files: ["docs/brochure.md"] });
  assert.equal(none.status, 409, "no base while versions exist is a conflict too");

  assert.equal((await call("a", "POST", `/creations/${c.id}/versions`, { baseVersionId: ids.v2, summary: "escape", files: ["../../etc/passwd"] })).status, 400);
  assert.equal((await call("a", "POST", `/creations/${c.id}/versions`, { baseVersionId: ids.v2, summary: "nothing", files: [] })).status, 400);
  assert.throws(() => q.run("UPDATE creation_versions SET summary = 'x' WHERE id = ?", ids.v1), /cannot be changed/);

  const one = await call("a", "GET", `/creations/${c.id}/versions/${ids.v1}`);
  assert.equal(one.json.version.files[0].available, true);
  rmSync(resolveInWorkspace(ids.bot, "docs/brochure.md"));
  assert.equal((await call("a", "GET", `/creations/${c.id}/versions/${ids.v1}`)).json.version.files[0].available, false, "a missing file is said, never hidden");

  const restored = await call("a", "POST", `/creations/${c.id}/versions/${ids.v1}/restore`, { baseVersionId: ids.v2 });
  assert.equal(restored.status, 201);
  assert.equal(restored.json.version.n, 3);
  assert.deepEqual(restored.json.version.files.map((f: any) => f.digest), v1.json.version.files.map((f: any) => f.digest));
  assert.equal((await call("a", "POST", `/creations/${c.id}/versions/${ids.v1}/restore`, { baseVersionId: ids.v2 })).status, 409);

  const detail = (await call("a", "GET", `/creations/${c.id}`)).json.creation;
  assert.deepEqual(detail.versions.map((v: any) => v.n), [3, 2, 1]);
  assert.ok(detail.sources.some((s: any) => s.ref === "https://example.org/a"));
  const st = await call("a", "PATCH", `/creations/${c.id}`, { status: "review", expectedRev: detail.rev });
  assert.equal(st.json.creation.status, "review");
  assert.equal((await call("a", "PATCH", `/creations/${c.id}`, { status: "approved", expectedRev: detail.rev })).status, 409);

  const mission = (await call("a", "GET", `/missions/${ids.mission}`)).json.mission;
  assert.ok(mission.creations.some((x: any) => x.id === c.id));
  assert.ok(mission.links.some((l: any) => l.kind === "creation" && l.ref === c.id));
  assert.ok(events.a.some((e) => e.object === "creation" && e.change === "version" && e.versionId === ids.v2));

  const cat = await call("a", "GET", `/creations?missionId=${ids.mission}&q=broch`);
  assert.deepEqual(cat.json.creations.map((x: any) => x.id), [c.id]);
  for (const [method, url] of [["GET", `/creations/${c.id}`], ["PATCH", `/creations/${c.id}`], ["POST", `/creations/${c.id}/versions`], ["GET", `/creations/${c.id}/versions/${ids.v1}`], ["GET", `/resolve?ref=version:${ids.v1}`]] as const) {
    assert.equal((await call("b", method, url, method === "GET" ? undefined : { status: "published", files: ["x"] })).status, 404, `${method} ${url}`);
  }
  assert.equal((await call("b", "GET", "/creations")).json.creations.length, 0);
});

test("resolver: mission, creation, version, decision, message — the exact place, for those allowed only", async () => {
  const bot = bots.byId(ids.bot)!;
  const card = rows.append(bot, { kind: "card", card: { type: "approval", approvalId: "apr_resolve_1", title: "Send the brochure", detail: "", tool: "send_email", source: "", status: "pending" } } as any);
  approvals.create(bot.id, bot.userId, card.generation, card.seq, "send_email", "apr_resolve_1");
  linkDecision("apr_resolve_1", "Send the brochure");
  const m = (await call("a", "GET", `/missions/${ids.mission}`)).json.mission;
  assert.equal(m.pendingDecisions, 1);
  assert.equal(m.state, "decision", "an approval waiting shows « décision requise »");
  assert.equal(m.status, "running");
  assert.deepEqual(m.decisions[0].target, { botId: ids.bot, generation: card.generation, thread: 0, seq: card.seq });

  const dec = await call("a", "GET", "/resolve?ref=decision:apr_resolve_1");
  assert.equal(dec.status, 200);
  assert.deepEqual(dec.json, { ref: "decision:apr_resolve_1", kind: "decision", path: "/decisions/apr_resolve_1", conversation: { botId: ids.bot, generation: card.generation, thread: 0, seq: card.seq }, missionId: ids.mission, creationId: null, versionId: null, decision: { approvalId: "apr_resolve_1", status: "pending" } });
  approvals.resolve("apr_resolve_1", "denied");
  assert.equal((await call("a", "GET", "/resolve?ref=decision:apr_resolve_1")).json.decision.status, "denied", "a resolved decision shows its current state");
  assert.equal((await call("a", "GET", `/missions/${ids.mission}`)).json.mission.state, "running");

  const mis = await call("a", "GET", `/resolve?ref=mission:${ids.mission}`);
  assert.equal(mis.json.path, `/missions/${ids.mission}`);
  assert.deepEqual(mis.json.conversation, { botId: ids.bot, generation: 1, thread: 0, seq: 1 });
  const cre = await call("a", "GET", `/resolve?ref=creation:${ids.creation}`);
  assert.equal(cre.json.missionId, ids.mission);
  assert.match(cre.json.versionId, /^crv_/);
  const ver = await call("a", "GET", `/resolve?ref=version:${ids.v2}`);
  assert.equal(ver.json.path, `/creations/${ids.creation}/versions/${ids.v2}`);
  const msg = await call("a", "GET", `/resolve?ref=message:${ids.bot}:1:1`);
  assert.equal(msg.json.path, `/conversations/${ids.bot}/1/1`);
  assert.equal(msg.json.missionId, ids.mission);
  for (const ref of ["decision:apr_resolve_1", `message:${ids.bot}:1:1`, "mission:mis_nope", "nonsense", `creation:${ids.creation}`]) assert.equal((await call("b", "GET", `/resolve?ref=${encodeURIComponent(ref)}`)).status, 404, ref);
  assert.equal((await call("v", "GET", `/resolve?ref=message:${ids.bot}:1:1`)).status, 404, "a viewer does not open the owner's private chat");
});

test("tools: mission_create, mission_update, creation_save_version (conflict told to the bot), automatic links", async () => {
  const bot = bots.byId(ids.bot)!;
  await say(ids.bot, "MISSION Launch plan");
  assert.match(results.at(-1)!, /Mission mis_\w+ “Launch plan”: running\. Mission ceiling: \$5\.00.*ask the owner before any outside action/);
  const mid = /Mission (mis_\w+)/.exec(results.at(-1)!)![1];
  const m = (await call("a", "GET", `/missions/${mid}`)).json.mission;
  assert.equal(m.botId, ids.bot);
  assert.equal(m.activity.at(-1).actor.kind, "bot");
  assert.ok(m.links.some((l: any) => l.kind === "conversation" && l.target?.botId === ids.bot));

  await say(ids.bot, "PROGRESS 50");
  assert.match(results.at(-1)!, /running, 50 % \(half way\)/);
  await say(ids.bot, "FILE notes/plan.md");
  const after = (await call("a", "GET", `/missions/${mid}`)).json.mission;
  assert.ok(after.links.some((l: any) => l.kind === "file" && l.ref === "notes/plan.md"), "a file saved while working for the mission is linked");
  assert.ok(after.activity.some((e: any) => e.kind === "tool" && e.data.tool === "file_save"));

  await say(ids.bot, "VERSION notes/plan.md Plan");
  assert.match(results.at(-1)!, /Version 1 of “Plan” saved \(creation (cre_\w+), version (crv_\w+), mission mis_\w+\)/);
  const [, cid, vid] = /creation (cre_\w+), version (crv_\w+)/.exec(results.at(-1)!)!;
  const c = (await call("a", "GET", `/creations/${cid}`)).json.creation;
  assert.equal(c.missionId, mid);
  assert.equal(c.versions[0].author.kind, "bot");
  assert.deepEqual(c.versions[0].origin && { botId: c.versions[0].origin.botId, thread: c.versions[0].origin.thread }, { botId: ids.bot, thread: 0 });
  assert.ok(c.sources.some((s: any) => s.ref === "https://example.org/source"));
  // The owner saves meanwhile; the bot, still on its version, is told and nothing is saved.
  const own = await call("a", "POST", `/creations/${cid}/versions`, { baseVersionId: vid, summary: "owner edit", files: ["notes/plan.md"] });
  assert.equal(own.status, 201);
  await say(ids.bot, `VERSION notes/plan.md ${cid} ${vid}`);
  assert.match(results.at(-1)!, new RegExp(`Not saved: version 2 \\(${own.json.version.id}, by Owner: “owner edit”\\) is newer`));
  assert.equal((await call("a", "GET", `/creations/${cid}`)).json.creation.versionCount, 2);

  // creation_render also makes a version, linked to the mission of the conversation.
  put(ids.bot, "renders/poster.png", "png-bytes");
  await say(ids.bot, "RENDER renders/poster.png");
  const traj = q.get<{ id: string; current_version_id: string; mission_id: string }>("SELECT id, current_version_id, mission_id FROM creations WHERE bot_id = ? AND title = 'Affiche'", bot.id)!;
  assert.match(traj.current_version_id, /^crv_r\d+$/);
  assert.equal(traj.mission_id, mid);
  const tv = (await call("a", "GET", `/creations/${traj.id}/versions/${traj.current_version_id}`)).json.version;
  assert.equal(tv.files[0].kind, "render");
  assert.equal(tv.files[0].available, true);

  // Another account's mission cannot be touched by this bot.
  const other = (await call("b", "POST", "/missions", { title: "B's", botId: ids.botB })).json.mission;
  const { missionTools } = await import("../src/agent/missiontools.js");
  const upd = missionTools.find((t) => t.spec.name === "mission_update")!;
  const out = await upd.run({ mission_id: other.id, progress: 99 }, { bot, user: { id: bot.userId } as any, depth: 0, signal: new AbortController().signal });
  assert.equal(out.isError, true);
  assert.equal((await call("b", "GET", `/missions/${other.id}`)).json.mission.progress, null);
});

test("board tasks are missions: brought in when read, state followed until changed by hand", async () => {
  const t = Date.now();
  q.run("INSERT INTO board_tasks (id, user_id, title, description, bot_id, state, created_at, updated_at) VALUES ('bt_one', ?, 'Board card', 'From the board', ?, 'waiting', ?, ?)", ids.userA, ids.bot, t, t);
  const list = (await call("a", "GET", "/missions")).json.missions;
  const m = list.find((x: any) => x.id === "mis_bt_bt_one");
  assert.ok(m, "the card became a mission");
  assert.equal(m.status, "waiting");
  assert.equal(m.statusSource, "board");
  assert.equal(m.origin.kind, "board");
  q.run("UPDATE board_tasks SET state = 'review' WHERE id = 'bt_one'");
  const now = (await call("a", "GET", "/missions/mis_bt_bt_one")).json.mission;
  assert.equal(now.status, "decision", "« à relire » is a decision for the owner");
  assert.ok(now.links.some((l: any) => l.kind === "execution" && l.ref === "board:bt_one"));
  await call("a", "PATCH", "/missions/mis_bt_bt_one", { status: "paused" });
  q.run("UPDATE board_tasks SET state = 'running' WHERE id = 'bt_one'");
  const kept = (await call("a", "GET", "/missions/mis_bt_bt_one")).json.mission;
  assert.equal(kept.status, "paused");
  assert.equal(kept.statusSource, "own");
  assert.equal((await call("b", "GET", "/missions/mis_bt_bt_one")).status, 404);
});

test("lot B-UI: the missions of one conversation, a creation's cover, the resolver's paths served as the app", async () => {
  const gen = bots.byId(ids.bot)!.generation;
  const here = (await call("a", "GET", `/missions?conversation=${encodeURIComponent(`${ids.bot}:1`)}`)).json.missions.map((x: any) => x.id);
  assert.ok(here.includes(ids.mission), "the mission made from a message of that conversation");
  assert.equal(here.includes("mis_bt_bt_one"), false, "a board card without a link to the chat is not");
  assert.deepEqual((await call("a", "GET", `/missions?conversation=${encodeURIComponent(`${ids.bot}:${gen + 50}`)}`)).json.missions, []);
  assert.deepEqual((await call("a", "GET", "/missions?conversation=nonsense")).json.missions, []);
  assert.deepEqual((await call("b", "GET", `/missions?conversation=${encodeURIComponent(`${ids.bot}:1`)}`)).json.missions, [], "another account sees none");

  const poster = (await call("a", "GET", "/creations?q=Affiche")).json.creations[0];
  assert.equal(poster.cover?.kind, "render");
  assert.equal(poster.cover?.media, "image", "a picture render is the catalogue's thumbnail");
  put(ids.bot, "docs/memo.md", "words");
  const memo = (await call("a", "POST", "/creations", { botId: ids.bot, title: "Memo", kind: "document" })).json.creation;
  await call("a", "POST", `/creations/${memo.id}/versions`, { summary: "text", files: ["docs/memo.md"] });
  assert.equal((await call("a", "GET", "/creations?q=Memo")).json.creations[0].cover, null, "a text file has no thumbnail");

  const { isWorkPath, parseWorkPath, workPathOf } = await import("../src/clientshared/workpaths.js");
  for (const p of [`/missions/${ids.mission}`, `/creations/${ids.creation}`, `/creations/${ids.creation}/versions/${ids.v1}`, "/decisions/apr_1", `/conversations/${ids.bot}/1/12`]) {
    assert.ok(isWorkPath(p), p);
    assert.equal(workPathOf(parseWorkPath(p)!), p);
  }
  for (const p of ["/missions", "/missions/a/b", "/creations/x/versions", "/conversations/b/x/1", "/missions/..%2Fetc", "/admin"]) assert.equal(isWorkPath(p), false, p);
});

test("lot C Atelier: a version's text as it was recorded, then the Atelier's save (library write + version on its base)", async () => {
  put(ids.bot, "atelier/index.html", "<h1>one</h1>");
  const cr = (await call("a", "POST", "/creations", { botId: ids.bot, title: "Atelier page", kind: "code" })).json.creation;
  const v1 = (await call("a", "POST", `/creations/${cr.id}/versions`, { summary: "first", files: ["atelier/index.html"] })).json.version;
  const read1 = await call("a", "GET", `/creations/${cr.id}/versions/${v1.id}/text?path=atelier/index.html`);
  assert.equal(read1.status, 200);
  assert.equal(read1.json.text, "<h1>one</h1>");
  assert.equal(read1.json.exact, true);
  // The Atelier writes the file with the library's version as its base, then saves a version on v1.
  const w = await call("a", "PUT", `/bots/${ids.bot}/files/text`, { path: "atelier/index.html", text: "<h1>two</h1>", base: read1.json.libraryVersion });
  assert.equal(w.status, 200);
  const v2 = (await call("a", "POST", `/creations/${cr.id}/versions`, { baseVersionId: v1.id, summary: "edited in the Atelier", files: ["atelier/index.html"] })).json.version;
  assert.equal(v2.n, 2);
  // v1's text is still found (the copy the save kept), v2's is the file now.
  const old = (await call("a", "GET", `/creations/${cr.id}/versions/${v1.id}/text?path=atelier/index.html`)).json;
  assert.deepEqual([old.text, old.exact], ["<h1>one</h1>", true], "the old text comes back from the kept copy");
  assert.equal((await call("a", "GET", `/creations/${cr.id}/versions/${v2.id}/text?path=atelier/index.html`)).json.text, "<h1>two</h1>");
  // A stale base: the version is refused (409) with the latest, nothing is written.
  const stale = await call("a", "POST", `/creations/${cr.id}/versions`, { baseVersionId: v1.id, summary: "late", files: ["atelier/index.html"] });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.latest.id, v2.id);
  // Owner only, and only files of that version.
  assert.equal((await call("b", "GET", `/creations/${cr.id}/versions/${v1.id}/text?path=atelier/index.html`)).status, 404);
  assert.equal((await call("a", "GET", `/creations/${cr.id}/versions/${v1.id}/text?path=../../etc/passwd`)).status, 404);
});
