import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough, Writable } from "node:stream";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { createLocalCodexHost, createLocalQualificationHost, expectedLocalClaudeArgs, expectedLocalCodexArgs, nativeClaudeUsage, nativeUsage } from "../src/evaluation/local-host.js";
import type { BotRecord } from "../src/store.js";

const bot = { id: "fixture-worker", userId: "fixture-owner", model: "codex:fixture-model", effort: "low" } as BotRecord;
const claudeBot = { ...bot, model: "claude-code:fixture-claude" };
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
async function fixture(t: { after: (fn: () => Promise<void>) => void }, onInput?: (child: any, text: string) => void, autoClose = true, registered = bot) {
  const dir = await mkdtemp(join(tmpdir(), "eval-host-test-"));
  const launches: any[] = [];
  const local = createLocalQualificationHost(dir, registered.userId, { launch(command, args, options) {
    const child = fakeChild(onInput, autoClose); launches.push({ command, args, options, child }); return child;
  } });
  local.authorize(registered);
  t.after(async () => { await local.close(); await rm(dir, { recursive: true, force: true }); });
  return { local, dir, launches };
}
const invoke = (local: ReturnType<typeof createLocalCodexHost>, signal = new AbortController().signal, lines: string[] = []) =>
  local.host.exec(bot, expectedLocalCodexArgs(bot), {}, "/tmp", "Only fixture data", signal, line => lines.push(line));
const claudeUsage = { input_tokens: 100, cache_creation_input_tokens: 30, cache_read_input_tokens: 20, output_tokens: 10 };
const claudeResult = { type: "result", subtype: "success", is_error: false, result: '{"final":"done"}', usage: claudeUsage };
async function invokeClaude(local: ReturnType<typeof createLocalQualificationHost>, signal = new AbortController().signal, lines: string[] = []) {
  await local.host.writeFile(claudeBot.id, "/root/.sklubot/side-prompt.md", "Fixture system prompt");
  return local.host.exec(claudeBot, expectedLocalClaudeArgs(claudeBot), { IS_SANDBOX: "1" }, "/tmp", "Only fixture data", signal, line => lines.push(line));
}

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

test("Codex rejects duplicate terminal events without replacing the first known token counters", async t => {
  for (const duplicate of [
    { type: "turn.completed", usage: { input_tokens: 1, cached_input_tokens: 0, output_tokens: 1 } },
    { type: "turn.failed", error: { message: "PRIVATE_LATE_ERROR" } },
  ]) {
    const { local, launches } = await fixture(t, child => finish(child, [...completed, duplicate] as any));
    const lines: string[] = [];
    assert.equal((await invoke(local, undefined, lines)).code, 1);
    const trace = local.traces()[0];
    assert.equal(trace.terminal, "failed");
    assert.equal(trace.failure, "duplicate_terminal");
    assert.deepEqual(trace.usage, { inputTokens: 100, cachedTokens: 20, outputTokens: 10 });
    assert.equal(trace.events.filter(event => event.type === "turn.completed").length, 1);
    assert.equal(JSON.parse(lines.at(-1)!).type, "turn.failed");
    assert.equal(launches[0].child.kills[0], "SIGTERM");
    assert.doesNotMatch(JSON.stringify({ trace, lines }), /PRIVATE_LATE_ERROR/);
  }
});

test("Codex rejects a restarted turn, late answer or native activity after its successful terminal event", async t => {
  for (const late of [
    { type: "turn.started", model: "PRIVATE_LATE_MODEL" },
    { type: "item.completed", item: { type: "agent_message", text: "PRIVATE_LATE_ANSWER" } },
    { type: "item.started", item: { type: "command_execution", command: "PRIVATE_LATE_COMMAND" } },
  ]) {
    const { local } = await fixture(t, child => finish(child, [...completed, late] as any));
    const lines: string[] = [];
    assert.equal((await invoke(local, undefined, lines)).code, 1);
    const trace = local.traces()[0];
    assert.equal(trace.failure, "event_after_terminal");
    assert.deepEqual(trace.usage, { inputTokens: 100, cachedTokens: 20, outputTokens: 10 });
    assert.doesNotMatch(JSON.stringify({ trace, lines }), /PRIVATE_LATE_/);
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

test("Claude routes the production command to a private temporary prompt with all native tools disabled", { skip: process.platform === "win32" ? "Windows host: Windows does not keep the 0600 file mode" : false }, async t => {
  const { local, launches, dir } = await fixture(t, (child, input) => {
    assert.equal(input, "Only fixture data");
    finish(child, [
      { type: "system", subtype: "init", tools: [], mcp_servers: [], session_id: "PRIVATE_SESSION", cwd: "/PRIVATE_HOME", model: "fixture-claude" },
      { type: "assistant", message: { id: "PRIVATE_MESSAGE", model: "fixture-claude", content: [{ type: "thinking", thinking: "PRIVATE_REASONING", signature: "PRIVATE_SIGNATURE" }, { type: "text", text: '{"final":"done"}' }] } },
      { ...claudeResult, session_id: "PRIVATE_SESSION", total_cost_usd: 2.5 },
    ] as any);
  }, true, claudeBot);
  const lines: string[] = [];
  assert.deepEqual(await invokeClaude(local, undefined, lines), { code: 0, stderr: "" });
  const launched = launches[0], args = launched.args;
  assert.equal(launched.command, "claude");
  assert.equal(args[args.indexOf("--model") + 1], "fixture-claude");
  assert.equal(args[args.indexOf("--tools") + 1], "");
  assert.equal(args[args.indexOf("--disallowedTools") + 1], "*");
  for (const flag of ["--restricted", "--disable-slash-commands", "--strict-mcp-config", "--no-session-persistence"]) assert.ok(args.includes(flag), flag);
  assert.equal(args.some((a: string) => /bypass|skip-permissions|--resume|--continue/.test(a)), false);
  assert.deepEqual(JSON.parse(args[args.indexOf("--settings") + 1]), { disableAllHooks: true });
  const prompt = args[args.indexOf("--append-system-prompt-file") + 1];
  assert.equal(prompt, resolve(dir, ".runtime", bot.id, "side-prompt.md"));
  assert.equal(await readFile(prompt, "utf8"), "Fixture system prompt");
  assert.equal((await stat(prompt)).mode & 0o777, 0o600);
  assert.equal(launched.options.env, process.env, "the CLI keeps its authentication and managed policies without copying credentials or the container sandbox marker");
  assert.equal(launched.options.cwd, resolve(dir, bot.id));
  const trace = local.traces()[0];
  assert.equal(trace.runtimeStorage, "temporary-prompt-no-session-persistence");
  assert.match(trace.systemHash!, /^[a-f0-9]{64}$/);
  assert.deepEqual(trace.usage, { inputTokens: 150, cachedTokens: 20, outputTokens: 10 });
  assert.equal(JSON.parse(lines.at(-1)!).result, '{"final":"done"}');
  assert.doesNotMatch(JSON.stringify({ trace, lines }), /PRIVATE_|total_cost_usd|Fixture system prompt/);
});

test("Claude accepts only the registered bot's system-prompt write and exact production argv/environment", async t => {
  const { local, launches } = await fixture(t, undefined, true, claudeBot);
  const call = (args = expectedLocalClaudeArgs(claudeBot), env: Record<string, string> = { IS_SANDBOX: "1" }) =>
    local.host.exec(claudeBot, args, env, "/tmp", "Fixture", new AbortController().signal, () => {});
  await assert.rejects(call(), /system prompt is missing/);
  for (const [id, path, encoding] of [["other", "/root/.sklubot/side-prompt.md", undefined], [bot.id, "/etc/passwd", undefined], [bot.id, "/root/.sklubot/side-prompt.md", "base64"]] as const) {
    await assert.rejects(local.host.writeFile(id, path, "Fixture", encoding), /does not expose/);
  }
  await local.host.writeFile(bot.id, "/root/.sklubot/side-prompt.md", "Fixture system");
  await assert.rejects(call([...expectedLocalClaudeArgs(claudeBot), "--dangerously-skip-permissions"]), /Only the isolated/);
  await assert.rejects(call(undefined, {}), /Only the isolated/);
  await assert.rejects(call(undefined, { IS_SANDBOX: "1", HOME: "/other" }), /Only the isolated/);
  assert.throws(() => expectedLocalClaudeArgs({ ...claudeBot, model: "claude-code:sonnet;command" }), /explicit Claude Code/);
  assert.throws(() => expectedLocalClaudeArgs({ ...claudeBot, model: "claude-code:--dangerously-skip-permissions" }), /explicit Claude Code/);
  assert.equal(launches.length, 0);
});

test("Claude native tools, MCP, hooks and delegated activity fail without storing their inputs", async t => {
  const hostileEvents = [
    { type: "system", subtype: "init", tools: ["Bash"], mcp_servers: [], cwd: "PRIVATE_DETAIL" },
    { type: "system", subtype: "init", tools: [], mcp_servers: [{ name: "PRIVATE_DETAIL", status: "connected" }] },
    { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", input: { command: "PRIVATE_DETAIL" } }] } },
    { type: "stream_event", event: { type: "content_block_start", content_block: { type: "server_tool_use", name: "PRIVATE_DETAIL" } } },
    { type: "system", subtype: "hook_started", command: "PRIVATE_DETAIL" },
    { type: "task_started", description: "PRIVATE_DETAIL" },
    { type: "user", message: { content: [{ type: "tool_result", content: "PRIVATE_DETAIL" }] } },
    { ...claudeResult, permission_denials: [{ tool_name: "Bash", tool_input: { command: "PRIVATE_DETAIL" } }] },
    { ...claudeResult, deferred_tool_use: { name: "Bash", input: { command: "PRIVATE_DETAIL" } } },
  ];
  for (const event of hostileEvents) {
    const { local, launches } = await fixture(t, child => child.stdout.write(JSON.stringify(event) + "\n"), true, claudeBot);
    assert.equal((await invokeClaude(local)).code, 1);
    assert.match(local.traces()[0].failure!, /^native_tool/);
    assert.equal(launches[0].child.kills[0], "SIGTERM");
    assert.doesNotMatch(JSON.stringify(local.traces()), /PRIVATE_DETAIL/);
  }
});

test("malformed Claude user content and subtype fail safely inside the stream parser", async t => {
  for (const event of [
    { type: "user", message: { content: { some: "PRIVATE_DETAIL" } } },
    { type: "user", message: { content: null } },
    { type: "user", message: { content: [null] } },
    { type: "user", message: { content: ["PRIVATE_DETAIL"] } },
    { type: "user" },
    { type: "system", subtype: { toString: "PRIVATE_DETAIL" } },
  ]) {
    const { local, launches } = await fixture(t, child => child.stdout.write(JSON.stringify(event) + "\n"), true, claudeBot);
    assert.equal((await invokeClaude(local)).code, 1);
    assert.equal(local.traces()[0].failure, "invalid_event");
    assert.equal(launches[0].child.kills[0], "SIGTERM");
    assert.doesNotMatch(JSON.stringify(local.traces()), /PRIVATE_DETAIL/);
  }
});

test("Claude terminal errors keep valid known usage and discard raw diagnostics and earlier apparent success", async t => {
  const { local } = await fixture(t, child => {
    child.stderr.write("PRIVATE_STDERR authentication detail");
    finish(child, [
      { type: "assistant", message: { content: [{ type: "text", text: '{"final":"earlier response"}' }] } },
      { type: "assistant", error: "authentication_failed", message: { content: [{ type: "text", text: "PRIVATE_ERROR_DETAIL" }] } },
      { ...claudeResult, subtype: "error_during_execution", is_error: true, result: "authentication failed: PRIVATE_RESULT", errors: ["PRIVATE_ERROR"] },
    ] as any, 1);
  }, true, claudeBot);
  const lines: string[] = [];
  assert.equal((await invokeClaude(local, undefined, lines)).code, 1);
  const trace = local.traces()[0];
  assert.equal(trace.failure, "authentication");
  assert.deepEqual(trace.usage, { inputTokens: 150, cachedTokens: 20, outputTokens: 10 });
  assert.equal(JSON.parse(lines.at(-1)!).is_error, true);
  assert.doesNotMatch(JSON.stringify({ trace, lines }), /PRIVATE_/);
});

test("Claude needs a single valid successful terminal event and a zero exit code", async t => {
  for (const scenario of ["missing", "duplicate", "empty", "bad-status", "exit-error"] as const) {
    const { local } = await fixture(t, child => {
      if (scenario === "missing") finish(child, []);
      if (scenario === "duplicate") finish(child, [claudeResult, claudeResult] as any);
      if (scenario === "empty") finish(child, [{ ...claudeResult, result: "" }] as any);
      if (scenario === "bad-status") finish(child, [{ ...claudeResult, is_error: undefined }] as any);
      if (scenario === "exit-error") finish(child, [claudeResult] as any, 1);
    }, true, claudeBot);
    assert.equal((await invokeClaude(local)).code, 1, scenario);
    assert.equal(local.traces()[0].terminal, "failed", scenario);
  }
});

test("Claude cancellation never dispatches an already aborted call and waits for active subprocess exit", async t => {
  const { local, launches } = await fixture(t, undefined, false, claudeBot);
  await assert.rejects(invokeClaude(local, AbortSignal.abort(new Error("cancel before"))), /cancel before/);
  assert.equal(launches.length, 0);
  const controller = new AbortController();
  let finished = false;
  const running = invokeClaude(local, controller.signal).then(result => { finished = true; return result; });
  while (!launches.length) await tick();
  controller.abort(); await tick();
  assert.equal(finished, false);
  await assert.rejects(local.host.writeFile(bot.id, "/root/.sklubot/side-prompt.md", "new prompt"), /does not expose/);
  assert.deepEqual(launches[0].child.kills, ["SIGTERM"]);
  launches[0].child.emit("close", null);
  assert.equal((await running).code, 1);
  assert.equal(local.traces()[0].failure, "aborted");
});

test("Claude usage requires complete safe counters including cache writes and reads", () => {
  for (const value of [null, {}, { input_tokens: 1, output_tokens: 2 }, { ...claudeUsage, cache_read_input_tokens: -1 },
    { ...claudeUsage, cache_creation_input_tokens: 0.1 }, { ...claudeUsage, input_tokens: Number.MAX_SAFE_INTEGER }]) assert.equal(nativeClaudeUsage(value), null);
  assert.deepEqual(nativeClaudeUsage({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 }), { inputTokens: 0, outputTokens: 0, cachedTokens: 0 });
});
