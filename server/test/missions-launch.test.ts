import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Missions → moteur natif (server/src/missionlaunch.ts, docs/product/FINAL-PIXEL-CLOSE-OWNER-ACCEPTANCE.md:31):
// « en cours » confie la mission à son bot par le chemin du tableau (objectif + tour durable dans bot_queue), une seule
// fois ; un brouillon ne lance rien ; ni un état réenregistré, ni une requête rejouée, ni une reprise après redémarrage
// n'envoient une seconde consigne ; un autre compte ne peut pas faire travailler le bot. Modèle scénarisé hors ligne.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mlaunch-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS", "HOSTED_MODE"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const { launchMission, launchOf } = await import("../src/missionlaunch.js");
const { missionRow } = await import("../src/missionroutes.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
import type { Block, LlmProvider, TurnRequest, TurnResult } from "../src/llm/types.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const textOf = (b: Block[]) => b.filter((x) => x.type === "text").map((x) => (x as { text: string }).text).join("\n");

// ── Scripted model: save a real local fixture, verify mission completion, then close the goal ─────────
const briefsSeen: string[] = [];
let calls = 0;
const scripted: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    calls++;
    const last = req.messages[req.messages.length - 1];
    const hasResult = last.content.some((b) => b.type === "tool_result");
    const said = textOf(last.content);
    const previous = req.messages.flatMap(m => m.content).filter(b => b.type === "tool_use").at(-1);
    const allText = req.messages.map(m => textOf(m.content)).join("\n");
    const missionId = /\(id (mis_[^)]+)\)/.exec(allText)?.[1];
    const ref = `reports/${missionId}.txt`;
    let content: Block[];
    if (!hasResult && said.includes("entrusted to you by the owner")) {
      briefsSeen.push(said);
      content = [{ type: "tool_use", id: `c${calls}`, name: "file_save", input: { filename: ref, content: "Fictitious local report with checked sources" } }];
    } else if (hasResult && missionId && previous?.type === "tool_use" && previous.name === "file_save") {
      content = [{ type: "tool_use", id: `c${calls}`, name: "mission_update", input: { missionId, status: "done", link: { kind: "file", ref } } }];
    } else if (hasResult && missionId && previous?.type === "tool_use" && previous.name === "mission_update") {
      content = [{ type: "tool_use", id: `c${calls}`, name: "goal_update", input: { status: "complete", summary: "Mission report written", evidence: "report checked" } }];
    } else content = [{ type: "text", text: "OK" }];
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: req.model, usage: { inputTokens: 10, outputTokens: 5, cachedTokens: 0 } };
  },
};
registerProvider(scripted);

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test" };
  if (jars[who]) headers.cookie = jars[who];
  const res = await api.request(url, { method, headers, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const A = (m: string, u: string, b?: unknown) => call("a", m, u, b);
const B = (m: string, u: string, b?: unknown) => call("b", m, u, b);

/** Briefs queued for a mission (durable queue rows) and launches recorded in its activity. */
const queued = (missionId: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_queue WHERE trigger LIKE ?", `%(id ${missionId})%`)!.n;
const events = (missionId: string, kind: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM work_events WHERE object_kind = 'mission' AND object_id = ? AND kind = ?", missionId, kind)!.n;
const missionGoals = (botId: string) => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_goals WHERE bot_id = ? AND origin = 'mission'", botId)!.n;
async function until(ok: () => boolean, ms = 15_000) {
  const end = Date.now() + ms;
  while (!ok()) { if (Date.now() > end) throw new Error("timed out"); await sleep(25); }
}

let userA = "";
let botA = "";
let botB = "";
let missionId = "";

test("setup: two accounts, each with its own bot", async () => {
  userA = (await A("POST", "/auth/signup", { email: "alice@launch.example", name: "Alice", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  botA = (await A("POST", "/bots", { name: "Launch Bot" })).json.bot.id;
  await B("POST", "/auth/signup", { email: "bob@launch.example", name: "Bob", password: "mot-de-passe-test", acceptTerms: true });
  botB = (await B("POST", "/bots", { name: "Bob Bot" })).json.bot.id;
  assert.ok(userA && botA && botB);
});

test("a draft mission starts nothing", async () => {
  const created = await A("POST", "/missions", { title: "Write the launch report", goal: "One page, sources listed", botId: botA });
  assert.equal(created.status, 201, created.text);
  missionId = created.json.mission.id;
  assert.equal(created.json.mission.status, "draft");
  assert.equal(created.json.mission.launch, null);
  await sleep(200);
  assert.equal(queued(missionId), 0);
  assert.equal(events(missionId, "launched"), 0);
  assert.equal(missionGoals(botA), 0);
  assert.equal(briefsSeen.length, 0);
});

test("« en cours » sends exactly one brief to the responsible bot, with the mission and its link", async () => {
  const ran = await A("PATCH", `/missions/${missionId}`, { status: "running", expectedRev: 1 });
  assert.equal(ran.status, 200, ran.text);
  assert.equal(ran.json.mission.rev, 2, "the launch does not bump the revision the client holds");
  const launch = ran.json.mission.launch;
  assert.ok(launch, "the mission says it was entrusted");
  assert.equal(launch.botId, botA);
  assert.ok(launch.target.thread > 0, "in its own thread of the bot's conversation");
  assert.equal(queued(missionId), 1);
  assert.equal(events(missionId, "launched"), 1);
  assert.equal(missionGoals(botA), 1);
  await until(() => briefsSeen.length >= 1);
  const brief = briefsSeen[0];
  assert.match(brief, /Write the launch report/);
  assert.match(brief, /One page, sources listed/);
  assert.ok(brief.includes(`https://bots.example.test/missions/${missionId}`), brief);
  // The conversation is linked: the activity shows the launch, and the goal's end comes back to the mission.
  await until(() => events(missionId, "agent_goal") >= 1);
  const detail = await A("GET", `/missions/${missionId}`);
  const kinds = detail.json.mission.activity.map((e: any) => e.kind);
  assert.ok(kinds.includes("launched") && kinds.includes("agent_goal"), kinds.join(","));
  assert.equal(detail.json.mission.status, "done", "only after a real saved result was attached");
  assert.ok(detail.json.mission.activity.some((e:any)=>e.kind==="agent_goal"&&e.data.status==="complete"));
  assert.ok(detail.json.mission.links.some((l: any) => l.kind === "conversation" && l.target?.botId === botA));
  assert.ok(detail.json.mission.links.some((l: any) => l.kind === "execution" && l.ref.startsWith("goal:")));
});

test("no second brief: same state saved again, other edits, a replayed request, a restart", async () => {
  const before = briefsSeen.length;
  const again = await A("PATCH", `/missions/${missionId}`, { status: "running" });
  assert.equal(again.status, 200, again.text);
  const edit = await A("PATCH", `/missions/${missionId}`, { title: "Write the launch report (v2)", progress: 10 });
  assert.equal(edit.status, 200, edit.text);
  const replay = await A("PATCH", `/missions/${missionId}`, { status: "running" });
  assert.equal(replay.status, 200, replay.text);
  // After a restart the process holds nothing in memory: the launch is read back from the database.
  const fresh = missionRow(missionId)!;
  const out = launchMission(users.byId(userA)!, fresh, true);
  assert.deepEqual(out, { launched: false, reason: "already" });
  assert.ok(launchOf(missionId, botA));
  await sleep(300);
  assert.equal(queued(missionId), 1);
  assert.equal(events(missionId, "launched"), 1);
  assert.equal(missionGoals(botA), 1);
  assert.equal(briefsSeen.length, before);
});

test("a mission created directly « en cours » is entrusted at once, once", async () => {
  const created = await A("POST", "/missions", { title: "Sort the inbox", botId: botA, status: "running" });
  assert.equal(created.status, 201, created.text);
  const id = created.json.mission.id;
  assert.ok(created.json.mission.launch);
  assert.equal(queued(id), 1);
  assert.equal(events(id, "launched"), 1);
  await until(() => briefsSeen.some((b) => b.includes("Sort the inbox")));
});

test("another account cannot make the bot work", async () => {
  const before = briefsSeen.length;
  const draft = await A("POST", "/missions", { title: "Private plan", botId: botA });
  const id = draft.json.mission.id;
  const patched = await B("PATCH", `/missions/${id}`, { status: "running" });
  assert.equal(patched.status, 404, "a stranger does not even see the mission");
  const viaCreate = await B("POST", "/missions", { title: "Use Alice's bot", botId: botA, status: "running" });
  assert.equal(viaCreate.status, 404, "nor can it name Alice's bot as responsible");
  // A mission of A's account whose responsible bot belongs to B (never reachable through the API): refused, said once.
  q.run("UPDATE missions SET bot_id = ? WHERE id = ?", botB, id);
  const forced = await A("PATCH", `/missions/${id}`, { status: "running" });
  assert.equal(forced.status, 200, forced.text);
  assert.equal(forced.json.mission.launch, null);
  assert.equal(events(id, "launch_skipped"), 1);
  await A("PATCH", `/missions/${id}`, { status: "running" });
  assert.equal(events(id, "launch_skipped"), 1, "saving the same state again adds nothing");
  await sleep(200);
  assert.equal(queued(id), 0);
  assert.equal(missionGoals(botB), 0);
  assert.equal(briefsSeen.length, before);
});

test("no responsible agent: nothing is sent and the activity says why", async () => {
  const draft = await A("POST", "/missions", { title: "Orphan mission", botId: botA });
  const id = draft.json.mission.id;
  q.run("UPDATE missions SET bot_id = 'bot_gone' WHERE id = ?", id);
  const ran = await A("PATCH", `/missions/${id}`, { status: "running" });
  assert.equal(ran.status, 200, ran.text);
  assert.equal(ran.json.mission.launch, null);
  const skipped = ran.json.mission.activity.find((e: any) => e.kind === "launch_skipped");
  assert.equal(skipped?.data.reason, "no_agent");
  assert.equal(queued(id), 0);
});
