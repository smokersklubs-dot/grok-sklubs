import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import type { EngineHost } from "../src/agent/engine.js";

const data = mkdtempSync(join(tmpdir(), "sklubot-eval-engine-"));
process.env.DATA_DIR = data;
process.env.DB_PATH = join(data, "test.db");
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.HOSTED_MODE = "0";
process.env.SHELL_ENABLED = "0";
process.env.SESSION_SECRET = "evaluation-engine-test-secret-only";

const { engineAsk, setEngineHost, withEngineLock } = await import("../src/agent/engine.js");
const { users, bots } = await import("../src/store.js");
const { db } = await import("../src/db.js");
const owner = users.create("evaluation-engine@example.invalid", "Evaluation", "unused", "en");
const bot = (model: string) => bots.create(owner.id, { name: "Evaluation", model });
const deferred = <T = void>() => {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
};
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const execs: Array<{ args: string[]; cwd: string; input: string }> = [];
const writes: Array<{ path: string; content: string }> = [];
let ensures = 0, holds = 0, releases = 0;
let fake: EngineHost;
beforeEach(() => {
  ensures = 0; holds = 0; releases = 0; execs.length = 0; writes.length = 0;
  fake = {
    ensure: async () => { ensures++; }, ready: async () => {}, awake: () => true, kill: async () => {},
    writeFile: async (_id, path, content) => { writes.push({ path, content }); },
    hold: () => { holds++; return () => { releases++; }; },
    async exec(_bot, args, _env, cwd, input, _signal, onLine) {
      execs.push({ args, cwd, input });
      if (args[0] === "claude") onLine(JSON.stringify({ type: "result", subtype: "success", result: '{"final":"done"}' }));
      else {
        onLine(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: '{"final":"done"}' } }));
        onLine(JSON.stringify({ type: "turn.completed" }));
      }
      return { code: 0, stderr: "" };
    },
  };
  setEngineHost(fake);
});
after(() => { setEngineHost(null); db.close(); rmSync(data, { recursive: true, force: true }); });

test("isolated Claude uses no native tools, an empty MCP configuration and a temporary working directory", async () => {
  const b = bot("claude-code:chosen-model");
  assert.equal(await engineAsk(b, "Fixture system", "Fixture prompt", true, { timeoutMs: 1000 }), '{"final":"done"}');
  const { args, cwd, input } = execs[0];
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.ok(args.includes("--strict-mcp-config"));
  assert.deepEqual(JSON.parse(args[args.indexOf("--mcp-config") + 1]), { mcpServers: {} });
  assert.ok(args.includes("--no-session-persistence"));
  assert.equal(args[args.indexOf("--model") + 1], "chosen-model");
  assert.equal(args.includes("--resume"), false);
  assert.equal(args.includes("--permission-mode"), false);
  assert.equal(cwd, "/tmp");
  assert.equal(input, "Fixture prompt");
  assert.equal(writes[0].content, "Fixture system");
  assert.equal(holds, releases);
});

test("isolated Codex disables native execution, apps, plugins and web search and keeps the selected model", async () => {
  await engineAsk(bot("codex:chosen-codex"), "Fixture system", "Fixture prompt", true, { timeoutMs: 1000 });
  const { args, cwd, input } = execs[0];
  for (const flag of ["--ephemeral", "--ignore-user-config", "features.shell_tool=false", "features.unified_exec=false", "features.apps=false", "features.plugins=false", 'web_search="disabled"']) assert.ok(args.includes(flag), flag);
  assert.equal(args[args.indexOf("--sandbox") + 1], "read-only");
  assert.equal(args[args.indexOf("--model") + 1], "chosen-codex");
  assert.equal(args.some((a) => /mcp_servers\.|resume|bypass/.test(a)), false);
  assert.equal(cwd, "/tmp");
  assert.equal(input, "Fixture system\n\nFixture prompt");
  assert.equal(execs.length, 1);
});

test("existing callers keep their default helper mode and string return", async () => {
  assert.equal(await engineAsk(bot("claude-code:sonnet"), "system", "prompt"), '{"final":"done"}');
  assert.equal(execs[0].cwd, "/root");
  assert.equal(execs[0].args.includes("--strict-mcp-config"), false);
});

test("invalid limits and an already cancelled request do not even wake the computer", async () => {
  const b = bot("codex:chosen");
  for (const timeoutMs of [0, -1, 0.5, 180001, NaN, Infinity]) await assert.rejects(engineAsk(b, "s", "p", true, { timeoutMs }), /timeout must/);
  const ctrl = new AbortController(); ctrl.abort(new Error("cancel before setup"));
  await assert.rejects(engineAsk(b, "s", "p", true, { signal: ctrl.signal }), /cancel before setup/);
  assert.equal(ensures, 0); assert.equal(holds, 0); assert.equal(execs.length, 0);
});

test("a setup timeout returns promptly and never dispatches when setup later completes", async () => {
  const setup = deferred();
  fake.ensure = async () => { ensures++; await setup.promise; };
  await assert.rejects(engineAsk(bot("codex:chosen"), "s", "p", true, { timeoutMs: 10 }), /timed out/);
  setup.resolve(); await tick();
  assert.equal(holds, 0); assert.equal(execs.length, 0);
});

test("a hold obtained after cancellation is released and no model starts", async () => {
  const holding = deferred<() => void>();
  fake.hold = async () => { holds++; return holding.promise; };
  await assert.rejects(engineAsk(bot("codex:chosen"), "s", "p", true, { timeoutMs: 10 }), /timed out/);
  holding.resolve(() => { releases++; }); await tick();
  assert.equal(holds, 1); assert.equal(releases, 1); assert.equal(execs.length, 0);
});

test("cancelling while queued removes the request without breaking another engine's lock", async () => {
  const b = bot("codex:chosen"), occupied = deferred(), started = deferred();
  const first = withEngineLock(b, 0, async () => { started.resolve(); await occupied.promise; });
  await started.promise;
  const ctrl = new AbortController();
  const asking = engineAsk(b, "s", "p", true, { signal: ctrl.signal, timeoutMs: 1000 });
  await tick(); ctrl.abort(new Error("cancel queue"));
  await assert.rejects(asking, /cancel queue/);
  assert.equal(releases, 1); assert.equal(execs.length, 0);
  let nextStarted = false;
  const next = withEngineLock(b, 0, async () => { nextStarted = true; });
  await tick(); assert.equal(nextStarted, false);
  occupied.resolve(); await first; await next;
  assert.equal(nextStarted, true); assert.equal(execs.length, 0);
});

test("an expired lock waiter cannot let a later request overtake its running predecessor", async () => {
  const b = bot("codex:chosen"), occupied = deferred(), started = deferred();
  const first = withEngineLock(b, 0, async () => { started.resolve(); await occupied.promise; });
  await started.promise;
  await assert.rejects(withEngineLock(b, 10, async () => { assert.fail("expired request started"); }), /busy/);
  let nextStarted = false;
  const next = withEngineLock(b, 0, async () => { nextStarted = true; });
  await tick(); assert.equal(nextStarted, false);
  occupied.resolve(); await first; await next;
  assert.equal(nextStarted, true);
});

test("abort reaches a running CLI and the lock/hold stay until that process exits", async () => {
  const b = bot("codex:chosen"), running = deferred(), aborted = deferred(), exited = deferred();
  fake.exec = async (_bot, _args, _env, _cwd, _input, signal) => {
    signal.addEventListener("abort", () => aborted.resolve(), { once: true });
    running.resolve(); await exited.promise;
    return { code: 130, stderr: "" };
  };
  const ctrl = new AbortController();
  const asking = engineAsk(b, "s", "p", true, { signal: ctrl.signal, timeoutMs: 1000 });
  const cancelled = assert.rejects(asking, /cancel generation/);
  await running.promise;
  let nextStarted = false;
  const next = withEngineLock(b, 0, async () => { nextStarted = true; });
  ctrl.abort(new Error("cancel generation")); await aborted.promise; await tick();
  await cancelled;
  assert.equal(nextStarted, false); assert.equal(releases, 0);
  exited.resolve(); await next; await tick();
  assert.equal(nextStarted, true); assert.equal(releases, 1);
});

test("request deadline aborts execution even without a caller signal", async () => {
  let sawAbort = false;
  fake.exec = async (_b, _a, _e, _c, _i, signal) => {
    await new Promise<void>((resolve) => signal.addEventListener("abort", () => { sawAbort = true; resolve(); }, { once: true }));
    return { code: 130, stderr: "" };
  };
  await assert.rejects(engineAsk(bot("codex:chosen"), "s", "p", true, { timeoutMs: 10 }), /timed out/);
  await tick();
  assert.equal(sawAbort, true); assert.equal(releases, 1);
});

test("cancellation while preparing the prompt cannot dispatch a model", async () => {
  const ctrl = new AbortController();
  fake.writeFile = async () => { ctrl.abort(new Error("cancel preparation")); };
  await assert.rejects(engineAsk(bot("claude-code:chosen"), "s", "p", true, { signal: ctrl.signal }), /cancel preparation/);
  assert.equal(execs.length, 0); assert.equal(releases, 1);
});

test("cancellation returns during a pending prompt write and keeps its lock until preparation settles", async () => {
  const b = bot("claude-code:chosen"), writing = deferred(), written = deferred();
  fake.writeFile = async () => { writing.resolve(); await written.promise; };
  const ctrl = new AbortController();
  const asking = engineAsk(b, "s", "p", true, { signal: ctrl.signal, timeoutMs: 1000 });
  const cancelled = assert.rejects(asking, /cancel write/);
  await writing.promise;
  let nextStarted = false;
  const next = withEngineLock(b, 0, async () => { nextStarted = true; });
  ctrl.abort(new Error("cancel write")); await cancelled; await tick();
  assert.equal(nextStarted, false); assert.equal(releases, 0);
  written.resolve(); await next; await tick();
  assert.equal(execs.length, 0); assert.equal(releases, 1);
});

test("terminal engine failure overrides an earlier plausible answer without fallback", async () => {
  for (const model of ["codex:chosen", "claude-code:chosen"]) {
    let attempts = 0;
    fake.exec = async (_b, args, _e, _c, _i, _s, line) => {
      attempts++;
      if (args[0] === "codex") {
        line('{"type":"item.completed","item":{"type":"agent_message","text":"done"}}');
        line('{"type":"turn.failed","error":{"message":"usage_limit_reached private-marker"}}');
      } else {
        line('{"type":"assistant","message":{"content":[{"type":"text","text":"done"}]}}');
        line('{"type":"result","is_error":true,"result":"usage_limit_reached private-marker"}');
      }
      return { code: 1, stderr: "private-marker" };
    };
    await assert.rejects(engineAsk(bot(model), "s", "p", true), (error: Error) => {
      assert.match(error.message, /Quota/); assert.doesNotMatch(error.message, /private-marker/); return true;
    });
    assert.equal(attempts, 1);
  }
});
