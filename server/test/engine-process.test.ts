import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";

// L'outil d'abonnement dans l'ordinateur du bot (engine.ts), avec un faux `docker` : un Stop appuyé avant le lancement
// empêche le lancement, un tour arrêté ne reçoit plus aucun outil, et une lettre accentuée coupée entre deux morceaux
// reste entière. Le faux docker n'exécute rien : il note les commandes reçues et joue l'outil.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-engine-process-"));
const bin = path.join(dir, "bin"), log = path.join(dir, "docker.log"), effects = path.join(dir, "effects");
mkdirSync(bin);
writeFileSync(path.join(bin, "docker"), `#!/bin/sh
case "$2" in
  -i)
    case "$*" in
      *split-accent*) printf 'r\\303'; sleep 0.3; printf '\\251sum\\303'; sleep 0.3; printf '\\251\\n' ;;
      *) echo tool >> ${log}; printf '{"type":"started"}\\n'; i=0
         while [ $i -lt 30 ]; do [ -f ${dir}/int ] && exit 130; sleep 0.1; i=$((i+1)); done
         echo done >> ${effects}; printf 'ACTION\\n' ;;
    esac ;;
  *) case "$*" in *"kill -INT"*) echo int >> ${log}; : > ${dir}/int ;; esac ;;
esac
`, { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;
process.env.DATA_DIR = path.join(dir, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
process.env.ENGINE_TURN_TIMEOUT_MINUTES = "0"; // no time-limit timer left behind by the turn the last test leaves open
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api, site } = await import("../src/routes.js");
const { engineAsk, runInComputer, setEngineHost, spawnInteractiveInComputer, stopEnginesForShutdown } = await import("../src/agent/engine.js");
const loop = await import("../src/agent/loop.js");
const { endWatch } = await import("../src/agent/watch.js");
const { activeTurns, botQueue, bots } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { serve } = await import("@hono/node-server");
import type { BotRecord } from "../src/store.js";
import type { Bot } from "../src/shared.js";

registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn() { return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; },
});
const http = serve({ fetch: site.fetch, port: 0 }) as unknown as Server;
await new Promise((r) => setTimeout(r, 50));
const port = (http.address() as { port: number }).port;
after(() => { http.closeAllConnections?.(); http.close(); setEngineHost(null); rmSync(dir, { recursive: true, force: true }); });

const launched = () => (existsSync(log) ? readFileSync(log, "utf8").split("\n").filter((l) => l === "tool").length : 0);
const interrupted = () => existsSync(log) && readFileSync(log, "utf8").includes("int\n");
beforeEach(() => { for (const f of [log, effects, path.join(dir, "int")]) rmSync(f, { force: true }); });

const bot = { id: "bot_process", userId: "u" } as BotRecord;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(probe: () => T | undefined | false | null | Promise<T | undefined | false | null>, label: string, tries = 500): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(20); }
  throw new Error(`timed out waiting for ${label}`);
}

test("Stop pressed before the launch: the tool never starts (Claude Code, Codex)", async () => {
  const stop = new AbortController();
  stop.abort();
  const lines: string[] = [];
  const r = await runInComputer(bot, ["claude", "-p"], {}, "/root/files", "do it", stop.signal, (l) => lines.push(l));
  assert.equal(launched(), 0, "nothing was launched");
  assert.equal(existsSync(effects), false, "nothing was done");
  assert.deepEqual(lines, []);
  assert.equal(r.code, null);
});

test("Stop pressed before the launch: an ACP agent never starts either, and its caller is not left waiting", async () => {
  const stop = new AbortController();
  stop.abort();
  const h = spawnInteractiveInComputer(bot, ["opencode", "acp"], {}, "/root/files", stop.signal, () => {});
  h.write("{}\n");
  h.close();
  const r = await h.done;
  assert.equal(launched(), 0);
  assert.equal(existsSync(effects), false);
  assert.equal(r.code, null);
});

test("Stop pressed while the tool works still interrupts it", async () => {
  const stop = new AbortController();
  const lines: string[] = [];
  const run = runInComputer(bot, ["claude", "-p"], {}, "/root/files", "do it", stop.signal, (l) => lines.push(l));
  await until(() => lines.length, "the tool started");
  stop.abort();
  const r = await run;
  assert.equal(launched(), 1);
  assert.equal(interrupted(), true);
  assert.equal(existsSync(effects), false);
  assert.equal(r.code, 130);
});

test("an accented letter cut between two pieces of the output stays whole, in both kinds of run", async () => {
  const lines: string[] = [];
  await runInComputer(bot, ["split-accent"], {}, "/root/files", "", new AbortController().signal, (l) => lines.push(l));
  assert.deepEqual(lines, ["résumé"]);
  const acp: string[] = [];
  await spawnInteractiveInComputer(bot, ["split-accent"], {}, "/root/files", new AbortController().signal, (l) => acp.push(l)).done;
  assert.deepEqual(acp, ["résumé"]);
});

// ── A whole turn: Stop while the computer gets ready, then a tool call that arrives after the stop ──
let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: JSON.parse((await res.text()) || "null") };
}
async function mcp(botId: string, token: string, name: string, args: Record<string, unknown>) {
  const res = await fetch(`http://127.0.0.1:${port}/mcp/${botId}`, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const raw = await res.text();
  const msg = JSON.parse(raw.trim().startsWith("{") ? raw : raw.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).pop() ?? "{}");
  return { text: (msg.result?.content ?? []).map((c: { text?: string }) => c.text ?? "").join(" ") as string, isError: !!msg.result?.isError };
}
async function engineBot(name: string): Promise<Bot> {
  if (!cookie) await call("POST", "/auth/signup", { email: "process@example.com", password: "password-123", locale: "fr" });
  const made: Bot = (await call("POST", "/bots", { name })).json.bot;
  assert.equal((await call("PATCH", `/bots/${made.id}`, { model: "claude-code:sonnet", fallbackModels: [] })).status, 200);
  return made;
}
const saved = async (id: string) => ((await call("GET", `/bots/${id}/files`)).json.entries as { name: string; kind?: string }[]).map((f) => f.name).filter((n) => n.endsWith(".md"));

test("a whole turn stopped while its files are written ends without the tool ever running", async () => {
  let stopped = false;
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => false, kill: async () => {},
    writeFile: async (id, file) => { if (file.endsWith("mcp.json") && !stopped) { stopped = true; loop.interrupt(id); } },
    exec: runInComputer,
  });
  const b = await engineBot("Vite");
  await call("POST", `/bots/${b.id}/messages`, { text: "supprime tout" });
  await until(() => stopped && !loop.isBusy(b.id), "the stopped turn ended");
  assert.equal(launched(), 0, "the tool never ran");
  assert.equal(existsSync(effects), false);
});

test("a stopped turn takes no more tool calls, even from a tool that is still winding down", async () => {
  let token = "", late: { text: string; isError: boolean } | null = null, before: { text: string; isError: boolean } | null = null;
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => false, kill: async () => {},
    writeFile: async (_id, file, content) => { if (file.endsWith("mcp.json")) token = /Bearer ([0-9a-f]+)/.exec(content)![1]; },
    async exec(b, _args, _env, _cwd, _input, signal) {
      before = await mcp(b.id, token, "file_save", { filename: "avant.md", content: "x" });
      loop.interrupt(b.id);
      assert.equal(signal.aborted, true);
      late = await mcp(b.id, token, "file_save", { filename: "apres.md", content: "x" });
      return { code: 130, stderr: "" };
    },
  });
  const b = await engineBot("Têtu");
  await call("POST", `/bots/${b.id}/messages`, { text: "écris deux fichiers" });
  await until(() => late && !loop.isBusy(b.id), "the late call was answered");
  assert.equal(before!.isError, false, before!.text);
  assert.equal(late!.isError, true, "refused");
  assert.deepEqual(await saved(b.id), ["avant.md"], "nothing was saved after the stop");
});

// ── The server stops or restarts under a subscription turn ──
const cutOff = (id: string, text: string) => {
  const job = botQueue.add(id, { kind: "user", text })!;
  botQueue.start(job);
  activeTurns.begin(id);
  return job;
};

test("after a restart, the tool left at work is stopped before the same work starts again, and side requests wait too", async () => {
  const order: string[] = [];
  let freed: () => void = () => {};
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => true, writeFile: async () => {},
    kill: async () => { order.push("kill"); await new Promise<void>((r) => { freed = r; }); order.push("killed"); },
    async exec(_b, args, _env, _cwd, _input, _signal, onLine) {
      order.push(args.includes("--no-session-persistence") ? "side request" : "tool");
      onLine(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "fait" }] } }));
      onLine(JSON.stringify({ type: "result", result: "fait", usage: {} }));
      return { code: 0, stderr: "" };
    },
  });
  const b = await engineBot("Revenant");
  const job = cutOff(b.id, "range mes fichiers");
  loop.recoverInterruptedTurns();
  const side = engineAsk(bots.byId(b.id)!, "s", "p");
  await sleep(300);
  assert.deepEqual(order, ["kill"], "nothing starts while the old tool may still be at work");
  freed();
  await side;
  await until(() => botQueue.status(job) === "done", "the turn picked back up");
  assert.deepEqual(order.slice(0, 2), ["kill", "killed"]);
  assert.equal(order.filter((x) => x === "kill").length, 1);
  assert.equal(order.filter((x) => x === "tool").length, 1, "the work ran once");
});

test("a bot on an API model has no tool to stop after a restart", async () => {
  let kills = 0;
  setEngineHost({ ensure: async () => {}, ready: async () => {}, awake: () => true, writeFile: async () => {}, kill: async () => { kills++; }, exec: async () => ({ code: 0, stderr: "" }) });
  const b: Bot = (await call("POST", "/bots", { name: "Simple" })).json.bot;
  const job = cutOff(b.id, "bonjour");
  loop.recoverInterruptedTurns();
  await until(() => botQueue.status(job) === "done", "picked back up");
  assert.equal(kills, 0);
});

test("the bot was moved to an API model during that turn: the tool it had started is stopped all the same", async () => {
  let kills = 0;
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => true, writeFile: async () => {}, kill: async () => { kills++; },
    async exec(_b, _args, _env, _cwd, _input, _signal, onLine) {
      onLine(JSON.stringify({ type: "system", subtype: "init", session_id: "s-1" }));
      onLine(JSON.stringify({ type: "result", result: "fait", session_id: "s-1", usage: {} }));
      return { code: 0, stderr: "" };
    },
  });
  const b = await engineBot("Changeant");
  await call("POST", `/bots/${b.id}/messages`, { text: "commence" });
  await until(() => !loop.isBusy(b.id), "a first turn");
  const job = cutOff(b.id, "range mes fichiers");
  assert.equal((await call("PATCH", `/bots/${b.id}`, { model: "script:script-1" })).status, 200);
  loop.recoverInterruptedTurns();
  await until(() => botQueue.status(job) === "done", "picked back up");
  assert.equal(kills, 1);
});

test("a clean stop of the server stops the tool too, and leaves its turn for the restart to pick up", async () => {
  let ended: () => void = () => {}, running = false;
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => true, writeFile: async () => {},
    kill: async () => { ended(); },
    exec: async () => { running = true; await new Promise<void>((r) => { ended = r; }); return { code: 143, stderr: "" }; },
  });
  const b = await engineBot("Veilleur");
  await call("POST", `/bots/${b.id}/messages`, { text: "long travail" });
  await until(() => running, "the tool is at work");
  assert.equal(await stopEnginesForShutdown(), 1);
  await sleep(200);
  assert.ok(activeTurns.leftover().some((t) => t.bot_id === b.id), "still marked under way");
  assert.deepEqual(botQueue.unfinished().filter((r) => r.bot_id === b.id).map((r) => r.status), ["running"]);
  const said = q.all<{ body: string }>("SELECT body FROM rows WHERE bot_id = ? AND kind IN ('notice', 'card')", b.id);
  assert.deepEqual(said, [], "no failure is shown for a stop of the server");
  endWatch({ botId: b.id }); // this process does not exit as the server would: its watch would keep the test file open
});
