import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { mkdtemp, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createLocalCodexHost, expectedLocalCodexArgs, nativeUsage } from "../src/evaluation/local-host.js";
import type { BotRecord } from "../src/store.js";

const bot = { id: "fixture-worker", userId: "fixture-owner", model: "codex:fixture-model", effort: "low" } as BotRecord;
const tick = () => new Promise<void>(r => setImmediate(r));
const completed = [
  { type: "thread.started", thread_id: "private-thread-do-not-store" },
  { type: "item.completed", item: { id: "item-1", type: "agent_message", text: '{"final":"done"}' } },
  { type: "turn.completed", usage: { input_tokens: 100, cached_input_tokens: 20, output_tokens: 10 } },
];

function fakeChild(onInput?: (child: any, text: string) => void, autoClose = true) {
  const child = new EventEmitter() as any;
  child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kills = []; let input = "";
  child.stdin = new Writable({ write(chunk, _encoding, done) { input += chunk.toString(); done(); }, final(done) { done(); queueMicrotask(() => onInput?.(child, input)); } });
  child.kill = (signal: string) => { child.kills.push(signal); if (autoClose) queueMicrotask(() => child.emit("close", null)); return true; };
  return child;
}
function finish(child: any, events = completed, code = 0) {
  child.stdout.write(events.map(v => JSON.stringify(v)).join("\n") + "\n");
  child.emit("close", code);
}
async function fixture(t: { after: (fn: () => Promise<void>) => void }, onInput?: (child: any, text: string) => void, autoClose = true) {
  const dir = await mkdtemp(join(tmpdir(), "eval-host-test-"));
  const launches: any[] = [];
  const local = createLocalCodexHost(dir, bot.userId, { launch(command, args, options) {
    const child = fakeChild(onInput, autoClose); launches.push({ command, args, options, child }); return child;
  } });
  local.authorize(bot);
  t.after(async () => { await local.close(); await rm(dir, { recursive: true, force: true }); });
  return { local, dir, launches };
}
const invoke = (local: ReturnType<typeof createLocalCodexHost>, signal = new AbortController().signal, lines: string[] = []) =>
  local.host.exec(bot, expectedLocalCodexArgs(bot), {}, "/tmp", "Only fixture data", signal, line => lines.push(line));

test("the real host command is strict, tool-disabled and rooted in the dedicated bot directory", async t => {
  const { local, launches, dir } = await fixture(t, (child, input) => { assert.equal(input, "Only fixture data"); finish(child); });
  const lines: string[] = [];
  await local.host.ensure(bot);
  assert.deepEqual(await invoke(local, undefined, lines), { code: 0, stderr: "" });
  assert.equal(launches.length, 1);
  assert.equal(launches[0].command, "codex");
  assert.deepEqual(launches[0].args, [...expectedLocalCodexArgs(bot).slice(1, -1),
    "-c", `sqlite_home=${JSON.stringify(resolve(dir, ".runtime", bot.id, "state"))}`,
    "-c", `log_dir=${JSON.stringify(resolve(dir, ".runtime", bot.id, "logs"))}`, "-"]);
  assert.equal(launches[0].options.cwd, resolve(dir, bot.id));
  assert.equal(launches[0].options.env, process.env, "Codex reuses authentication itself; the bridge does not read it");
  const trace = local.traces()[0];
  assert.equal(trace.terminal, "completed");
  assert.equal(trace.runtimeStorage, "temporary-state-and-logs");
  assert.deepEqual(trace.usage, { inputTokens: 100, outputTokens: 10, cachedTokens: 20 });
  assert.match(trace.inputHash, /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(trace), /private-thread|item-1/);
  assert.equal(JSON.parse(lines[1]).item.text, '{"final":"done"}');
});

test("unregistered bots, arbitrary commands, cwd overrides, environment injection and host writes are rejected", async t => {
  const { local, launches } = await fixture(t);
  await assert.rejects(local.host.ensure({ ...bot, id: "other" }), /not registered/);
  assert.throws(() => local.authorize({ ...bot, userId: "other-owner" }), /Invalid qualification/);
  assert.throws(() => expectedLocalCodexArgs({ ...bot, model: "codex:m;touch-file" }), /explicit Codex/);
  for (const [args, env, cwd] of [
    [["sh", "-c", "echo unsafe"], {}, "/tmp"],
    [[...expectedLocalCodexArgs(bot), "--dangerously-bypass-approvals-and-sandbox"], {}, "/tmp"],
    [expectedLocalCodexArgs(bot), { HOME: "/other" }, "/tmp"],
    [expectedLocalCodexArgs(bot), {}, "/root"],
  ] as [string[], Record<string, string>, string][]) await assert.rejects(local.host.exec(bot, args, env, cwd, "fixture", new AbortController().signal, () => {}), /Only the isolated/);
  await assert.rejects(local.host.writeFile(bot.id, "/etc/passwd", "unsafe"), /does not expose/);
  assert.equal(launches.length, 0);
});

test("native tool events fail the call and never enter saved evidence with executable content", async t => {
  const { local, launches } = await fixture(t, child => child.stdout.write(JSON.stringify({ type: "item.started", item: { type: "command_execution", command: "SECRET_HOST_COMMAND" } }) + "\n"));
  const answer = await invoke(local);
  assert.equal(answer.code, 1);
  assert.equal(local.traces()[0].failure, "native_tool_forbidden");
  assert.equal(launches[0].child.kills[0], "SIGTERM");
  assert.doesNotMatch(JSON.stringify(local.traces()), /SECRET_HOST_COMMAND/);
});

test("reasoning and raw error details are omitted while failures remain visible", async t => {
  const { local } = await fixture(t, child => {
    child.stderr.write("private-key=DO_NOT_SAVE raw account path /home/private");
    finish(child, [
      { type: "item.completed", item: { type: "reasoning", text: "PRIVATE_REASONING" } },
      { type: "error", message: "authentication failed for private-key=DO_NOT_SAVE" },
      { type: "turn.failed", error: { message: "authentication failed for private-key=DO_NOT_SAVE" } },
    ], 1);
  });
  assert.equal((await invoke(local)).code, 1);
  const traces = local.traces();
  assert.equal(traces[0].failure, "authentication");
  assert.doesNotMatch(JSON.stringify(traces), /PRIVATE_REASONING|DO_NOT_SAVE|\/home\/private/);
});

test("startup failures have useful allowlisted diagnostics without preserving raw stderr", async t => {
  for (const [message, classification] of [
    ["Error loading config: bad field", "configuration_error"],
    ["unexpected argument '--secret-option' found", "unsupported_option"],
    ["failed to load credentials from keyring", "credential_store_unavailable"],
    ["sandbox unavailable: Landlock cannot start", "sandbox_unavailable"],
    ["Resource temporarily unavailable (os error 11)", "process_resource_limit"],
    ["Permission denied (os error 13)", "permission_denied"],
    ["DNS resolution failed", "network_dns"],
    ["TLS certificate unknown issuer", "network_tls"],
    ["Proxy tunnel failed", "network_proxy"],
    ["request timed out", "network_timeout"],
    ["error sending request: connection reset", "network_connection"],
  ]) {
    const { local } = await fixture(t, child => { child.stderr.write(`${message}: SECRET_PRIVATE_DETAIL`); child.emit("close", 1); });
    assert.equal((await invoke(local)).code, 1);
    const trace = local.traces()[0];
    assert.equal(trace.failure, classification);
    assert.equal(trace.diagnostics.stderrClassification, classification);
    assert.ok(trace.diagnostics.stderrBytes > 0);
    assert.equal(trace.diagnostics.stdoutBytes, 0);
    assert.doesNotMatch(JSON.stringify(trace), /SECRET_PRIVATE_DETAIL|secret-option/);
  }
  const { local } = await fixture(t, child => { child.stderr.write("Error creating SQLite state DB under /private/SECRET_HOME: Permission denied"); child.emit("close", 1); });
  await invoke(local);
  assert.deepEqual(local.traces()[0].diagnostics.subsystems, ["sqlite", "permissions"]);
  assert.doesNotMatch(JSON.stringify(local.traces()), /SECRET_HOME|\/private/);
});

test("cancelled calls do not dispatch and active calls keep ownership until the subprocess closes", async t => {
  const { local, launches } = await fixture(t, undefined, false);
  await assert.rejects(invoke(local, AbortSignal.abort(new Error("cancel before"))), /cancel before/);
  assert.equal(launches.length, 0);
  const controller = new AbortController();
  let finished = false;
  const running = invoke(local, controller.signal).then(result => { finished = true; return result; });
  while (!launches.length) await tick();
  controller.abort(); await tick();
  assert.equal(finished, false);
  assert.deepEqual(launches[0].child.kills, ["SIGTERM"]);
  await assert.rejects(invoke(local), /process limit/);
  launches[0].child.emit("close", null);
  assert.equal((await running).code, 1);
  assert.equal(local.traces()[0].failure, "aborted");
});

test("missing terminal events, malformed events and excessive output cannot produce a successful call", async t => {
  for (const scenario of ["missing", "malformed", "oversized"] as const) {
    const { local } = await fixture(t, child => {
      if (scenario === "missing") finish(child, completed.slice(0, 2));
      else if (scenario === "malformed") child.stdout.write("not JSON\n");
      else child.stdout.write("x".repeat(1_000_001));
    });
    assert.equal((await invoke(local)).code, 1);
    assert.equal(local.traces()[0].terminal, "failed");
    assert.equal(local.traces()[0].failure, { missing: "missing_terminal", malformed: "invalid_event", oversized: "output_limit" }[scenario]);
  }
});

test("native token usage requires complete valid counters and snapshots cannot mutate evidence", async t => {
  for (const value of [null, {}, { input_tokens: 1, output_tokens: 1 }, { input_tokens: 1, output_tokens: -1, cached_input_tokens: 0 }, { input_tokens: 1, output_tokens: 1, cached_input_tokens: 2 }]) assert.equal(nativeUsage(value), null);
  assert.deepEqual(nativeUsage({ input_tokens: 0, output_tokens: 0, cached_input_tokens: 0 }), { inputTokens: 0, outputTokens: 0, cachedTokens: 0 });
  const { local } = await fixture(t, child => finish(child));
  await invoke(local);
  const snapshot = local.traces(); snapshot[0].events.length = 0; snapshot[0].usage!.inputTokens = 0;
  assert.equal(local.traces()[0].events.length, 3);
  assert.equal(local.traces()[0].usage!.inputTokens, 100);
});
