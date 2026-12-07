import { spawn as spawnProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { EngineHost } from "../agent/engine.js";
import type { BotRecord } from "../store.js";
import type { TurnUsage } from "../llm/types.js";

const MAX_OUTPUT = 1_000_000, MAX_LINE = 128_000, MAX_EVENTS = 1000;
const tokens = (n: unknown): n is number => typeof n === "number" && Number.isSafeInteger(n) && n >= 0;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const EFFORTS = new Set(["low", "medium", "high", "xhigh"]);
const RESTRICTIONS = ["features.shell_tool=false", "features.unified_exec=false", "features.apps=false", "features.plugins=false", 'web_search="disabled"'];
const SIDE_PROMPT = "/root/.sklubot/side-prompt.md";
// Documented evaluation-harness mode (Claude Code >= 2.1.248). Managed policy still applies.
// --tools does not cover MCP tools, so the additional deny rule is deliberate.
const CLAUDE_RESTRICTIONS = ["--restricted", "--disallowedTools", "*", "--disable-slash-commands", "--settings", '{"disableAllHooks":true}'];

export interface NativeCallEvidence {
  sequence: number; botId: string; requestedModel: string; inputHash: string;
  startedAt: string; finishedAt: string | null; exitCode: number | null;
  terminal: "pending" | "completed" | "failed"; failure: string | null;
  runtimeStorage: "temporary-state-and-logs" | "temporary-prompt-no-session-persistence";
  systemHash?: string;
  usage: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens"> | null;
  diagnostics: { stderrClassification: string | null; stderrBytes: number; stdoutBytes: number; subsystems: string[] };
  events: Array<Record<string, unknown>>;
}
type Launch = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; detached: boolean }) => ChildProcessWithoutNullStreams;

/** Exact command emitted by engineAsk(..., true), checked before any process starts. */
export function expectedLocalCodexArgs(bot: Pick<BotRecord, "model" | "effort">): string[] {
  if (!/^codex:[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(bot.model)) throw Error("A local qualification requires an explicit Codex model reference.");
  const model = bot.model.slice(6);
  return ["codex", "exec", "--json", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--ignore-user-config",
    ...RESTRICTIONS.flatMap(v => ["-c", v]), ...(model === "default" ? [] : ["--model", model]),
    ...(bot.effort && EFFORTS.has(bot.effort) ? ["-c", `model_reasoning_effort="${bot.effort}"`] : []), "-"];
}

/** Exact isolated side-request emitted by the production Claude Code engine. */
export function expectedLocalClaudeArgs(bot: Pick<BotRecord, "model" | "effort">): string[] {
  if (!/^claude-code:[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(bot.model)) throw Error("A local qualification requires an explicit Claude Code model reference.");
  const model = bot.model.slice(12);
  return ["claude", "-p", "--output-format", "stream-json", "--verbose", "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--no-session-persistence", "--append-system-prompt-file", SIDE_PROMPT, ...(model === "default" ? [] : ["--model", model]),
    ...(bot.effort && EFFORTS.has(bot.effort) ? ["--effort", bot.effort] : [])];
}
const expectedArgs = (bot: Pick<BotRecord, "model" | "effort">) => bot.model.startsWith("claude-code:") ? expectedLocalClaudeArgs(bot) : expectedLocalCodexArgs(bot);

export function nativeUsage(value: unknown): NativeCallEvidence["usage"] {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const i = v.input_tokens, o = v.output_tokens, c = v.cached_input_tokens;
  return tokens(i) && tokens(o) && tokens(c) && c <= i ? { inputTokens: i, outputTokens: o, cachedTokens: c } : null;
}
/** Claude's ordinary input count excludes cache writes and reads; SKLUBOT's includes both. */
export function nativeClaudeUsage(value: unknown): NativeCallEvidence["usage"] {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const i = v.input_tokens, o = v.output_tokens, c = v.cache_read_input_tokens, w = v.cache_creation_input_tokens;
  if (!tokens(i) || !tokens(o) || !tokens(c) || !tokens(w) || !tokens(i + c + w)) return null;
  return { inputTokens: i + c + w, outputTokens: o, cachedTokens: c };
}
function errorClass(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  if (/not logged in|not authenticated|please run \/login|unauthori[sz]ed|authentication|\b401\b/i.test(text)) return "authentication";
  if (/quota|usage.limit|out.of.credit|billing_error/i.test(text)) return "quota";
  if (/rate.limit|\b429\b/i.test(text)) return "rate_limit";
  if (/model.{0,50}(not[ _]found|not[ _]supported|unavailable)|unsupported.model/i.test(text)) return "model_unavailable";
  if (/unexpected argument|unrecognized (option|argument)|unknown (option|argument)|invalid value.{0,100}--/i.test(text)) return "unsupported_option";
  if (/error (loading|parsing|deserializing) config|failed to (load|parse) (the )?config|invalid config|unknown field|missing field|config profile.{0,80}(not found|does not exist)/i.test(text)) return "configuration_error";
  if (/keyring|keychain|credential.{0,40}(store|load|read|save)|failed to (load|save|read).{0,30}(auth|login)/i.test(text)) return "credential_store_unavailable";
  if (/not (inside|in) a trusted|untrusted (project|workspace)|trust.{0,30}(required|not granted)/i.test(text)) return "workspace_untrusted";
  if (/landlock|seccomp|bwrap|sandbox.{0,80}(unavailable|unsupported|failed|not supported|not permitted)/i.test(text)) return "sandbox_unavailable";
  if (/resource temporarily unavailable|too many open files|cannot allocate memory|out of memory|failed to spawn|cannot fork|os error (11|12|23|24)\b/i.test(text)) return "process_resource_limit";
  if (/permission denied|operation not permitted|read.only file system|os error (1|13|30)\b/i.test(text)) return "permission_denied";
  if (/dns|failed to (lookup|resolve)|name or service not known|name resolution|nodename nor servname/i.test(text)) return "network_dns";
  if (/certificate|\btls\b|\bssl\b|invalid peer|unknown issuer/i.test(text)) return "network_tls";
  if (/proxy|tunnel.{0,40}(failed|error|refused)/i.test(text)) return "network_proxy";
  if (/timed? out|timeout|deadline exceeded/i.test(text)) return "network_timeout";
  if (/error sending request|connection (refused|reset|closed)|network (is )?unreachable|failed to connect|http.{0,20}(500|502|503|504)/i.test(text)) return "network_connection";
  if (/provider.{0,50}(not found|not supported|unavailable)|unknown.{0,30}provider/i.test(text)) return "provider_unavailable";
  return "cli_error";
}
function subsystemTags(text: string): string[] {
  // Fixed vocabulary only: never copy a path, account identifier, command or raw message.
  const patterns: Array<[string, RegExp]> = [
    ["sqlite", /sqlite|state[_ -]?(db|database)/i], ["logs", /\blog(?:s|ging|_dir|_file)?\b|tracing/i],
    ["rollout", /rollout/i], ["history", /history/i], ["session", /session|thread/i],
    ["temporary_files", /temporary|temp(?:file|dir)|arg0/i], ["daemon", /daemon|app.server|socket/i],
    ["shell_snapshot", /shell.snapshot/i], ["skills", /skills?/i], ["plugins", /plugins?/i],
    ["authentication", /auth|credential|keyring|keychain/i], ["configuration", /config|requirements/i],
    ["cache", /cache/i], ["permissions", /permission|not permitted|read.only/i],
    ["network", /request|connect|network|dns|proxy|tls|ssl/i],
  ];
  return patterns.filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
}

/**
 * Dedicated local qualification computer. It only accepts isolated production side-request commands.
 * Authentication is reused by each CLI itself; this host never reads, copies or serializes credentials.
 * This is a real subprocess host, not a Docker computer and not the full application's tool loop.
 */
export function createLocalQualificationHost(root: string, ownerId: string, options: { launch?: Launch } = {}) {
  const allowed = new Map<string, BotRecord>();
  const active = new Map<string, { child: ChildProcessWithoutNullStreams; closed: Promise<void>; stop: () => void }>();
  const evidence: NativeCallEvidence[] = [];
  const prompts = new Map<string, { path: string; hash: string }>();
  let closed = false;
  const launch: Launch = options.launch ?? ((command, args, opts) => spawnProcess(command, args, { ...opts, stdio: ["pipe", "pipe", "pipe"] }));
  const assertBot = (bot: Pick<BotRecord, "id" | "userId" | "model">) => {
    const saved = allowed.get(bot.id);
    if (closed || !saved || bot.userId !== ownerId || saved.model !== bot.model) throw Error("Bot is not registered for this qualification computer.");
    return saved;
  };
  const directory = (id: string) => resolve(root, id);
  const authorize = (bot: BotRecord) => {
    if (closed || bot.userId !== ownerId || !/^[A-Za-z0-9_-]{1,120}$/.test(bot.id)) throw Error("Invalid qualification bot.");
    expectedArgs(bot);
    allowed.set(bot.id, { ...bot });
  };
  const host: EngineHost = {
    async ensure(bot) { assertBot(bot); await mkdir(directory(bot.id), { recursive: true, mode: 0o700 }); },
    async ready(bot) { assertBot(bot); },
    awake(id) { return !closed && allowed.has(id); },
    machineOf(id) { return `local-qualification:${id}`; },
    hold(bot) { assertBot(bot); return () => {}; },
    async writeFile(botId, path, content, encoding) {
      const bot = allowed.get(botId);
      if (!bot || !bot.model.startsWith("claude-code:") || path !== SIDE_PROMPT || encoding !== undefined ||
          typeof content !== "string" || content.length > 500_000 || active.has(botId)) throw Error("Local qualification does not expose arbitrary host file writes.");
      assertBot(bot);
      const promptPath = resolve(root, ".runtime", botId, "side-prompt.md");
      await mkdir(resolve(root, ".runtime", botId), { recursive: true, mode: 0o700 });
      await writeFile(promptPath, content, { mode: 0o600 });
      prompts.set(botId, { path: promptPath, hash: sha(content) });
    },
    async kill(id) { const running = active.get(id); if (running) { running.stop(); await running.closed; } },
    async exec(bot, args, env, cwd, input, signal, onLine) {
      const registered = assertBot(bot);
      const claude = registered.model.startsWith("claude-code:");
      signal.throwIfAborted();
      const validEnv = claude ? Object.keys(env).length === 1 && env.IS_SANDBOX === "1" : Object.keys(env).length === 0;
      if (cwd !== "/tmp" || !validEnv || JSON.stringify(args) !== JSON.stringify(expectedArgs(registered))) throw Error("Only the isolated qualification command is allowed.");
      if (input.length > 500_000 || active.has(bot.id)) throw Error("Qualification input or process limit exceeded.");
      const prompt = claude ? prompts.get(bot.id) : undefined;
      if (claude && !prompt) throw Error("The isolated Claude Code system prompt is missing.");
      await mkdir(directory(bot.id), { recursive: true, mode: 0o700 });
      const state = resolve(root, ".runtime", bot.id, "state"), logs = resolve(root, ".runtime", bot.id, "logs");
      await Promise.all([mkdir(state, { recursive: true, mode: 0o700 }), mkdir(logs, { recursive: true, mode: 0o700 })]);
      signal.throwIfAborted();
      const item: NativeCallEvidence = { sequence: evidence.length + 1, botId: bot.id, requestedModel: bot.model, inputHash: sha(input),
        startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, terminal: "pending", failure: null, usage: null,
        runtimeStorage: claude ? "temporary-prompt-no-session-persistence" : "temporary-state-and-logs",
        ...(prompt ? { systemHash: prompt.hash } : {}),
        diagnostics: { stderrClassification: null, stderrBytes: 0, stdoutBytes: 0, subsystems: [] }, events: [] };
      evidence.push(item);
      let child: ChildProcessWithoutNullStreams;
      // These documented settings relocate only transient state/logs. CODEX_HOME, authentication
      // and managed requirements remain untouched. No caller-supplied configuration is accepted.
      const argv = claude
        ? [...args.slice(1).map(arg => arg === SIDE_PROMPT ? prompt!.path : arg), ...CLAUDE_RESTRICTIONS]
        : [...args.slice(1, -1), "-c", `sqlite_home=${JSON.stringify(state)}`, "-c", `log_dir=${JSON.stringify(logs)}`, "-"];
      if (claude) prompts.delete(bot.id);
      // Do not copy IS_SANDBOX from the container-oriented engine or change HOME/CLI login paths.
      // This is a local restricted CLI, not an operating-system sandbox.
      try { child = launch(claude ? "claude" : "codex", argv, { cwd: directory(bot.id), env: process.env, detached: process.platform !== "win32" }); }
      catch { item.terminal = "failed"; item.failure = "spawn_failed"; item.finishedAt = new Date().toISOString(); throw Error("Could not start the local qualification process."); }
      let killTimer: NodeJS.Timeout | undefined, settled = false, outputBytes = 0, pending = "", stderr = "";
      const decoder = new StringDecoder("utf8");
      const sendSignal = (sig: NodeJS.Signals) => {
        try { if (child.pid && process.platform !== "win32" && !options.launch) process.kill(-child.pid, sig); else child.kill(sig); }
        catch { /* The process may already have exited. */ }
      };
      const stop = () => {
        if (settled || killTimer) return;
        sendSignal("SIGTERM");
        killTimer = setTimeout(() => sendSignal("SIGKILL"), 1000);
        killTimer.unref();
      };
      const fail = (why: string) => {
        item.terminal = "failed"; item.failure ??= why;
        onLine(JSON.stringify(claude ? { type: "result", subtype: "error_during_execution", is_error: true, errors: ["Qualification protocol refused the CLI output."] }
          : { type: "turn.failed", error: { message: "Qualification protocol refused the CLI output." } }));
        stop();
      };
      let claudeError: string | undefined;
      const consumeClaude = (event: any) => {
        if (event.subtype !== undefined && typeof event.subtype !== "string") { fail("invalid_event"); return; }
        let safe: Record<string, unknown>;
        if (event.type === "assistant") {
          if (typeof event.error === "string") {
            // Wait for the terminal result: it may still contain valid consumption counters.
            claudeError = errorClass(event.error);
            safe = { type: "assistant", classification: claudeError };
            item.events.push(safe); onLine(JSON.stringify(safe)); return;
          }
          if (!Array.isArray(event.message?.content)) { fail("invalid_event"); return; }
          const content: Array<Record<string, unknown>> = [];
          for (const block of event.message.content) {
            if (block?.type === "text" && typeof block.text === "string" && block.text.length <= 64_000) content.push({ type: "text", text: block.text });
            else if (block?.type === "thinking" || block?.type === "redacted_thinking") content.push({ type: block.type });
            else { item.events.push({ type: "assistant", refused: true }); fail("native_tool_forbidden"); return; }
          }
          safe = { type: "assistant", message: { content } };
          if (typeof event.message.model === "string" && /^[A-Za-z0-9._:/-]{1,200}$/.test(event.message.model)) safe.model = event.message.model;
        } else if (event.type === "result") {
          if (item.terminal !== "pending") { fail("duplicate_terminal"); return; }
          if (event.deferred_tool_use || event.stop_reason === "tool_use" || (Array.isArray(event.permission_denials) && event.permission_denials.length)) {
            item.events.push({ type: "result", refused: true }); fail("native_tool_forbidden"); return;
          }
          item.usage = nativeClaudeUsage(event.usage);
          if (event.is_error !== false || event.subtype !== "success") {
            const details = [event.result, ...(Array.isArray(event.errors) ? event.errors : [])].filter(v => typeof v === "string").join(" ");
            item.terminal = "failed"; item.failure = claudeError ?? errorClass(details);
            safe = { type: "result", subtype: "error_during_execution", is_error: true, classification: item.failure, usage: item.usage, errors: [item.failure] };
          } else {
            if (typeof event.result !== "string" || !event.result.trim() || event.result.length > 64_000) { fail("invalid_event"); return; }
            item.terminal = "completed";
            safe = { type: "result", subtype: "success", is_error: false, result: event.result, usage: item.usage };
          }
        } else if (event.type === "system" && event.subtype === "init") {
          if ((Array.isArray(event.tools) && event.tools.length) || (Array.isArray(event.mcp_servers) && event.mcp_servers.length)) {
            item.events.push({ type: "system", subtype: "init", refused: true }); fail("native_tools_available"); return;
          }
          safe = { type: "system", subtype: "init" };
          if (typeof event.model === "string" && /^[A-Za-z0-9._:/-]{1,200}$/.test(event.model)) safe.model = event.model;
        } else if (event.type === "user") {
          const content = event.message?.content;
          if (typeof content !== "string" && !Array.isArray(content)) { fail("invalid_event"); return; }
          if (Array.isArray(content)) {
            if (content.some((block: unknown) => !block || typeof block !== "object" || Array.isArray(block) || typeof (block as { type?: unknown }).type !== "string")) {
              fail("invalid_event"); return;
            }
            if (content.some((block: { type: string }) => block.type === "tool_result")) {
              item.events.push({ type: "native_activity", refused: true }); fail("native_tool_forbidden"); return;
            }
          }
          safe = { type: "user" }; // Never persist echoed input or replay content.
        } else if (["tool_progress", "tool_use_summary", "task_started"].includes(event.type) ||
            (event.type === "system" && typeof event.subtype === "string" && /^(hook_|task_|subagent_)/.test(event.subtype)) ||
            (event.type === "stream_event" && ["tool_use", "server_tool_use"].includes(event.event?.content_block?.type))) {
          item.events.push({ type: "native_activity", refused: true }); fail("native_tool_forbidden"); return;
        } else { safe = { type: event.type.slice(0, 80) }; }
        item.events.push(safe); onLine(JSON.stringify(safe));
      };
      const consume = (line: string) => {
        if (!line.trim() || item.failure) return;
        if (line.length > MAX_LINE || item.events.length >= MAX_EVENTS) { fail("output_limit"); return; }
        let event: any;
        try { event = JSON.parse(line); } catch { fail("invalid_event"); return; }
        if (!event || typeof event !== "object" || typeof event.type !== "string") { fail("invalid_event"); return; }
        if (claude) { consumeClaude(event); return; }
        // A stateless Codex request has one terminal event. A later event must not
        // replace its known usage, append a new answer or restart an already finished turn.
        if (item.terminal !== "pending") {
          fail(event.type === "turn.completed" || event.type === "turn.failed" ? "duplicate_terminal" : "event_after_terminal");
          return;
        }
        let safe: Record<string, unknown>;
        if (event.type === "item.started" || event.type === "item.updated" || event.type === "item.completed") {
          const type = event.item?.type;
          if (type === "agent_message") {
            if (typeof event.item.text !== "string" || event.item.text.length > 64_000) { fail("output_limit"); return; }
            safe = { type: event.type, item: { type, text: event.item.text } };
          } else if (type === "reasoning" || type === "todo_list") {
            safe = { type: event.type, itemType: type }; // Do not store private reasoning text.
          } else { item.events.push({ type: event.type, itemType: typeof type === "string" ? type.slice(0, 60) : "unknown", refused: true }); fail("native_tool_forbidden"); return; }
        } else if (event.type === "turn.completed") {
          item.terminal = "completed"; item.usage = nativeUsage(event.usage);
          safe = { type: event.type, usage: item.usage };
        } else if (event.type === "turn.failed" || event.type === "error") {
          const kind = errorClass(event.error?.message ?? event.message);
          safe = { type: event.type, classification: kind };
          if (event.type === "turn.failed") { item.terminal = "failed"; item.failure = kind; }
        } else if (event.type === "thread.started" || event.type === "turn.started") {
          safe = { type: event.type };
          if (typeof event.model === "string") safe.model = event.model.slice(0, 200);
        } else { safe = { type: event.type.slice(0, 80) }; }
        item.events.push(safe);
        // The production collector handles terminal semantics. Only the safe text/event subset is forwarded.
        if (event.type === "error" || event.type === "turn.failed") onLine(JSON.stringify({ type: event.type, error: { message: safe.classification }, message: safe.classification }));
        else onLine(JSON.stringify(safe));
      };
      const aborted = () => { item.failure ??= "aborted"; item.terminal = "failed"; stop(); };
      const completion = new Promise<{ code: number | null; stderr: string }>((resolveDone) => {
        child.stdout.on("data", (chunk: Buffer) => {
          outputBytes += chunk.length;
          item.diagnostics.stdoutBytes = outputBytes;
          if (outputBytes > MAX_OUTPUT) { fail("output_limit"); return; }
          pending += decoder.write(chunk);
          if (pending.length > MAX_LINE && !pending.includes("\n")) { fail("output_limit"); return; }
          let newline;
          while ((newline = pending.indexOf("\n")) >= 0) { const line = pending.slice(0, newline); pending = pending.slice(newline + 1); consume(line); }
        });
        child.stderr.on("data", (chunk: Buffer) => {
          item.diagnostics.stderrBytes += chunk.length;
          if (stderr.length < 16_000) stderr += chunk.toString("utf8").slice(0, 16_000 - stderr.length);
        });
        child.stdin.on("error", () => { /* An early CLI exit may close its input; close/error below owns the outcome. */ });
        child.on("error", () => { item.failure ??= "spawn_failed"; item.terminal = "failed"; });
        child.once("close", (code) => {
          pending += decoder.end(); if (pending) consume(pending);
          settled = true; clearTimeout(killTimer); signal.removeEventListener("abort", aborted); active.delete(bot.id);
          item.exitCode = code; item.finishedAt = new Date().toISOString();
          item.diagnostics.stderrClassification = stderr.trim() ? errorClass(stderr) : null;
          item.diagnostics.subsystems = subsystemTags(stderr);
          if (code !== 0 || item.terminal !== "completed" || item.failure) { item.terminal = "failed"; item.failure ??= code === 0 ? "missing_terminal" : errorClass(stderr); }
          resolveDone({ code: item.terminal === "completed" ? 0 : code || 1, stderr: item.failure ?? "" });
        });
      });
      active.set(bot.id, { child, stop, closed: completion.then(() => {}) });
      signal.addEventListener("abort", aborted, { once: true });
      if (signal.aborted) aborted(); else child.stdin.end(input);
      return completion;
    },
  };
  return { host, authorize,
    traces: () => structuredClone(evidence),
    async settle() { await Promise.all([...active.values()].map(v => v.closed)); },
    async close() { closed = true; prompts.clear(); const running = [...active.values()]; running.forEach(v => v.stop()); await Promise.all(running.map(v => v.closed)); },
  };
}

/** Compatibility name used by the first Codex-only qualification runner. */
export const createLocalCodexHost = createLocalQualificationHost;
