import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { after, test } from "node:test";

// Pilotage v2 (botapi.ts / botmcp.ts, 2026-12-13): from outside, a bot key can also list the
// bot's board tasks, add + launch one, list its missions, and pause/resume it — same scopes (read/write/tasks),
// never approvals, deletion, settings or another bot. The headless CLI (scripts/sklubot.mjs) drives the same REST
// surface and server/src/mcpbridge.ts bridges MCP over stdio; both run here as real subprocesses against a real
// local HTTP server.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-pilotage-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "apiscript:api-1";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const SERVER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."); // subprocesses run src/... relative to the server root, whatever the caller's cwd
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { apiLimits } = await import("../src/botapi.js");
const { RateWindow } = await import("../src/hardening.js");
const { Client } = await import("@modelcontextprotocol/sdk/client/index.js");
const { StreamableHTTPClientTransport } = await import("@modelcontextprotocol/sdk/client/streamableHttp.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

let toolSeq = 0;
registerProvider({
  id: "apiscript", label: "Api script", models: ["api-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
    const last = req.messages[req.messages.length - 1];
    if (last.content.some((b) => b.type === "tool_result")) {
      return { content: [{ type: "text", text: "Fait." }] as Block[], stopReason: "end", model: "api-1", usage };
    }
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    // A board task's brief ([Board task “…”, workboard.ts): complete the goal with evidence, like a real bot.
    const boardTitle = [...req.messages.map((x) => x.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n")).join("\n").matchAll(/\[Board task “([^”]+)”/g)].pop()?.[1];
    if (boardTitle) {
      return {
        content: [{ type: "tool_use", id: `u${++toolSeq}`, name: "goal_update", input: { status: "complete", summary: `${boardTitle} livré`, evidence: "rapport.md écrit" } }] as Block[],
        stopReason: "tool_use", model: "api-1", usage,
      };
    }
    const words = said.split("\n").filter((l) => l.trim() && !l.startsWith("[")).pop() ?? "";
    const text = `Reply to: ${words}`;
    req.onText?.(text);
    return { content: [{ type: "text", text }] as Block[], stopReason: "end", model: "api-1", usage };
  },
});

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string | null, method: string, url: string, body?: unknown, extra: Record<string, string> = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", ...extra };
  if (who && jars[who]) headers.cookie = jars[who];
  const res = await api.request(url, { method, headers, body: body === undefined || method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, text, json };
}
const key = (secret: string, method: string, url: string, body?: unknown, extra: Record<string, string> = {}) =>
  call(null, method, url, body, { authorization: `Bearer ${secret}`, ...extra });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(fn: () => Promise<boolean> | boolean, what: string, ms = 15000) {
  const end = Date.now() + ms;
  for (;;) { if (await fn()) return; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await sleep(50); }
}
const resetLimits = () => { apiLimits.perAddress = new RateWindow(600, 60_000); apiLimits.perKey = new RateWindow(600, 60_000); apiLimits.writes = new RateWindow(600, 60_000); };

let userA = "";
let botId = "";
let otherBotId = "";
let fullSecret = "";
let readSecret = "";

test("setup: account, two bots, a full key and a read-only key", async () => {
  resetLimits();
  userA = (await call("a", "POST", "/auth/signup", { email: "a@pilot.example", name: "Alice", password: "mot-de-passe-test" })).json.user.id;
  botId = (await call("a", "POST", "/bots", { name: "Pilote" })).json.bot.id;
  otherBotId = (await call("a", "POST", "/bots", { name: "Autre" })).json.bot.id;
  assert.ok(botId && otherBotId);
  fullSecret = (await call("a", "POST", `/bots/${botId}/api-keys`, { name: "Pilotage", scopes: ["read", "write", "tasks"] })).json.secret;
  readSecret = (await call("a", "POST", `/bots/${botId}/api-keys`, { name: "Lecture", scopes: ["read"] })).json.secret;
  assert.ok(fullSecret && readSecret);
});

test("REST: create + launch a board task through the key, list it until done; idempotent replay", async () => {
  resetLimits();
  const made = await key(fullSecret, "POST", "/v1/bot/board-tasks", { title: "Tâche externe", priority: 2 }, { "idempotency-key": "pilot-board-1" });
  assert.equal(made.status, 202, made.text);
  assert.equal(made.json.task.botId, botId);
  assert.equal(made.json.launched, true);
  const replay = await key(fullSecret, "POST", "/v1/bot/board-tasks", { title: "Tâche externe", priority: 2 }, { "idempotency-key": "pilot-board-1" });
  assert.equal(replay.json.replayed, true);
  assert.equal(replay.json.task.id, made.json.task.id, "the retry does not create a second task");
  await until(async () => {
    const list = await key(fullSecret, "GET", "/v1/bot/board-tasks");
    return list.json.tasks.find((t: any) => t.id === made.json.task.id)?.state === "done";
  }, "the board task to finish on its bot");
  const refused = await key(readSecret, "POST", "/v1/bot/board-tasks", { title: "Nope" });
  assert.equal(refused.status, 403);
  assert.equal(refused.json.code, "scope");
  const bad = await key(fullSecret, "POST", "/v1/bot/board-tasks", { title: "" });
  assert.equal(bad.status, 400);
});

test("REST: missions of this bot only", async () => {
  resetLimits();
  const t = Date.now();
  q.run(
    "INSERT INTO missions (id, user_id, created_by, title, status, bot_id, created_at, updated_at) VALUES ('mis_pilot_1', ?, ?, 'Mission pilote', 'running', ?, ?, ?)",
    userA, userA, botId, t, t,
  );
  q.run(
    "INSERT INTO missions (id, user_id, created_by, title, status, bot_id, created_at, updated_at) VALUES ('mis_pilot_2', ?, ?, 'Mission de l autre', 'draft', ?, ?, ?)",
    userA, userA, otherBotId, t, t,
  );
  const list = await key(fullSecret, "GET", "/v1/bot/missions");
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.json.missions.map((m: any) => m.id), ["mis_pilot_1"], "only the key bot's missions");
  assert.equal(list.json.missions[0].status, "running");
});

test("REST: pause refuses work, resume releases it; a read-only key cannot pause", async () => {
  resetLimits();
  assert.equal((await key(readSecret, "POST", "/v1/bot/pause", {})).status, 403);
  const pausedRes = await key(fullSecret, "POST", "/v1/bot/pause", {});
  assert.equal(pausedRes.status, 202, pausedRes.text);
  assert.equal(pausedRes.json.paused, true);
  const info = await key(fullSecret, "GET", "/v1/bot");
  assert.equal(info.json.bot.paused, true);
  const blocked = await key(fullSecret, "POST", "/v1/bot/messages", { text: "pendant la pause" });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.json.code, "paused");
  const resumed = await key(fullSecret, "POST", "/v1/bot/resume", {});
  assert.equal(resumed.json.paused, false);
});

test("MCP: the new tools exist for a full key, list_* only for a read key, pause works", async () => {
  resetLimits();
  const connect = async (secret: string) => {
    const client = new Client({ name: "pilotage-test", version: "1.0.0" });
    const transport = new StreamableHTTPClientTransport(new URL("https://bots.example.test/v1/mcp"), {
      requestInit: { headers: { authorization: `Bearer ${secret}` } },
      fetch: (url, init) => api.request(new URL(String(url)).pathname, init as RequestInit),
    });
    await client.connect(transport);
    return client;
  };
  const client = await connect(fullSecret);
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of ["list_board_tasks", "create_board_task", "list_missions", "pause_bot", "resume_bot"]) assert.ok(names.includes(n), `${n} listed`);
  const made = await client.callTool({ name: "create_board_task", arguments: { title: "Tâche MCP externe" } });
  assert.ok(!made.isError, JSON.stringify(made));
  const madeJson = JSON.parse((made.content as any)[0].text);
  assert.equal(madeJson.task.botId, botId);
  const missions = await client.callTool({ name: "list_missions", arguments: {} });
  assert.ok(JSON.parse((missions.content as any)[0].text).missions.some((m: any) => m.id === "mis_pilot_1"));
  const pausedRes = await client.callTool({ name: "pause_bot", arguments: {} });
  assert.equal(JSON.parse((pausedRes.content as any)[0].text).paused, true);
  const resumedRes = await client.callTool({ name: "resume_bot", arguments: {} });
  assert.equal(JSON.parse((resumedRes.content as any)[0].text).paused, false);
  await client.close();

  const ro = await connect(readSecret);
  const roNames = (await ro.listTools()).tools.map((t) => t.name);
  assert.ok(roNames.includes("list_board_tasks") && roNames.includes("list_missions"));
  assert.ok(!roNames.includes("create_board_task") && !roNames.includes("pause_bot"), "narrower key, narrower tools");
  const refused = await ro.callTool({ name: "pause_bot", arguments: {} });
  assert.equal(refused.isError, true);
  await ro.close();
});

test("CLI + bridge: real subprocesses against a real local server — scripts/sklubot.mjs commands and the stdio MCP bridge; a bad key fails", async () => {
  resetLimits();
  const { serve } = await import("@hono/node-server");
  const { Hono } = await import("hono");
  const app = new Hono();
  app.route("/api", api); // like index.ts: the real prefix the CLI calls
  const srv = serve({ fetch: app.fetch as any, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((r) => srv.once("listening", () => r()));
  const port = (srv.address() as { port: number }).port;
  const base = `http://127.0.0.1:${port}`;
  const exec = promisify(execFile);
  const CLI = path.resolve(import.meta.dirname, "../../scripts/sklubot.mjs");
  const cli = (args: string[], secret: string) =>
    exec(process.execPath, [CLI, ...args], {
      cwd: SERVER_DIR,
      env: { ...process.env, SKLUBOT_URL: base, SKLUBOT_KEY: secret },
      timeout: 120_000,
    });
  try {
    const who = JSON.parse((await cli(["whoami"], fullSecret)).stdout);
    assert.equal(who.bot.id, botId);
    const seq = Number((await cli(["send", "Bonjour depuis la CLI"], fullSecret)).stdout.trim());
    assert.ok(Number.isInteger(seq) && seq > 0, "send prints the seq");
    const waited = JSON.parse((await cli(["wait", String(seq), "--timeout", "15"], fullSecret)).stdout);
    assert.equal(waited.status, "done");
    assert.match(waited.reply, /Reply to: Bonjour depuis la CLI/);
    const viaBoard = JSON.parse((await cli(["board", "Tâche CLI externe", "--priority", "2"], fullSecret)).stdout);
    assert.equal(viaBoard.task.botId, botId);
    assert.equal(viaBoard.launched, true);
    const tasks = JSON.parse((await cli(["board-tasks"], fullSecret)).stdout);
    assert.ok(tasks.tasks.length >= 3, "the REST, MCP and CLI board tasks are listed");
    const missions = JSON.parse((await cli(["missions"], fullSecret)).stdout);
    assert.ok(missions.missions.some((m: any) => m.id === "mis_pilot_1"));
    const pausedRes = JSON.parse((await cli(["pause"], fullSecret)).stdout);
    assert.equal(pausedRes.paused, true);
    const resumedRes = JSON.parse((await cli(["resume"], fullSecret)).stdout);
    assert.equal(resumedRes.paused, false);
    await assert.rejects(() => cli(["whoami"], "sk_bot_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"));
  } finally {
    srv.close();
  }
  // Reopen for the bridge (same server shape, fresh port).
  const srv2 = serve({ fetch: app.fetch as any, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((r) => srv2.once("listening", () => r()));
  const base2 = `http://127.0.0.1:${(srv2.address() as { port: number }).port}`;
  try {
    const { StdioClientTransport } = await import("@modelcontextprotocol/sdk/client/stdio.js");
    const bridgeClient = new Client({ name: "bridge-test", version: "1.0.0" });
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ["--import", "tsx", "src/mcpbridge.ts"],
      cwd: SERVER_DIR,
      env: { ...process.env, SKLUBOT_URL: base2, SKLUBOT_API_KEY: fullSecret },
    });
    await bridgeClient.connect(transport);
    try {
      const names = (await bridgeClient.listTools()).tools.map((t) => t.name);
      assert.ok(names.includes("pause_bot") && names.includes("create_board_task"), `bridge tools: ${names.join(",")}`);
      const p = await bridgeClient.callTool({ name: "pause_bot", arguments: {} });
      assert.equal(JSON.parse((p.content as any)[0].text).paused, true);
      const r = await bridgeClient.callTool({ name: "resume_bot", arguments: {} });
      assert.equal(JSON.parse((r.content as any)[0].text).paused, false);
    } finally {
      await bridgeClient.close();
    }
  } finally {
    srv2.close();
  }
});

after(() => {
  // nothing global to undo: this file's server was closed above
});
