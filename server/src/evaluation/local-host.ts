import { spawn as spawnProcess, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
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

export interface NativeCallEvidence {
  sequence: number; botId: string; requestedModel: string; inputHash: string;
  startedAt: string; finishedAt: string | null; exitCode: number | null;
  terminal: "pending" | "completed" | "failed"; failure: string | null;
  runtimeStorage: "temporary-state-and-logs";
  usage: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens"> | null;
  diagnostics: { stderrClassification: string | null; stderrBytes: number; stdoutBytes: number; subsystems: string[] };
  events: Array<Record<string, unknown>>;
}
type Launch = (command: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; detached: boolean }) => ChildProcessWithoutNullStreams;

/** Exact command emitted by engineAsk(..., true), checked before any process starts. */
export function expectedLocalCodexArgs(bot: Pick<BotRecord, "model" | "effort">): string[] {
  if (!/^codex:[A-Za-z0-9._/-]+$/.test(bot.model)) throw Error("A local qualification requires an explicit Codex model reference.");
  const model = bot.model.slice(6);
  return ["codex", "exec", "--json", "--skip-git-repo-check", "--ephemeral", "--sandbox", "read-only", "--ignore-user-config",
    ...RESTRICTIONS.flatMap(v => ["-c", v]), ...(model === "default" ? [] : ["--model", model]),
    ...(bot.effort && EFFORTS.has(bot.effort) ? ["-c", `model_reasoning_effort="${bot.effort}"`] : []), "-"];
}

export function nativeUsage(value: unknown): NativeCallEvidence["usage"] {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const i = v.input_tokens, o = v.output_tokens, c = v.cached_input_tokens;
  return tokens(i) && tokens(o) && tokens(c) && c <= i ? { inputTokens: i, outputTokens: o, cachedTokens: c } : null;
}
function errorClass(value: unknown): string {
  const text = typeof value === "string" ? value : "";
  if (/not logged in|unauthori[sz]ed|authentication|\b401\b/i.test(text)) return "authentication";
  if (/quota|usage.limit|out.of.credit/i.test(text)) return "quota";
  if (/rate.limit|\b429\b/i.test(text)) return "rate_limit";
  if (/model.{0,50}(not found|not supported|unavailable)|unsupported.model/i.test(text)) return "model_unavailable";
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
 * Dedicated local qualification computer. It only accepts the isolated Codex side-request command.
 * Authentication is reused by Codex itself; this host never reads, copies or serializes credentials.
 * This is a real subprocess host, not a Docker computer and not the full application's tool loop.
 */
export function createLocalCodexHost(root: string, ownerId: string, options: { launch?: Launch } = {}) {
  const allowed = new Map<string, BotRecord>();
  const active = new Map<string, { child: ChildProcessWithoutNullStreams; closed: Promise<void>; stop: () => void }>();
  const evidence: NativeCallEvidence[] = [];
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
    expectedLocalCodexArgs(bot);
    allowed.set(bot.id, { ...bot });
  };
  const host: EngineHost = {
    async ensure(bot) { assertBot(bot); await mkdir(directory(bot.id), { recursive: true, mode: 0o700 }); },
    async ready(bot) { assertBot(bot); },
    awake(id) { return !closed && allowed.has(id); },
    machineOf(id) { return `local-qualification:${id}`; },
    hold(bot) { assertBot(bot); return () => {}; },
    async writeFile() { throw Error("Local Codex qualification does not expose host file writes."); },
    async kill(id) { const running = active.get(id); if (running) { running.stop(); await running.closed; } },
    async exec(bot, args, env, cwd, input, signal, onLine) {
      const registered = assertBot(bot);
      signal.throwIfAborted();
      if (cwd !== "/tmp" || Object.keys(env).length || JSON.stringify(args) !== JSON.stringify(expectedLocalCodexArgs(registered))) throw Error("Only the isolated Codex qualification command is allowed.");
      if (input.length > 500_000 || active.has(bot.id)) throw Error("Qualification input or process limit exceeded.");
      await mkdir(directory(bot.id), { recursive: true, mode: 0o700 });
      const state = resolve(root, ".runtime", bot.id, "state"), logs = resolve(root, ".runtime", bot.id, "logs");
      await Promise.all([mkdir(state, { recursive: true, mode: 0o700 }), mkdir(logs, { recursive: true, mode: 0o700 })]);
      signal.throwIfAborted();
      const item: NativeCallEvidence = { sequence: evidence.length + 1, botId: bot.id, requestedModel: bot.model, inputHash: sha(input),
        startedAt: new Date().toISOString(), finishedAt: null, exitCode: null, terminal: "pending", failure: null, usage: null,
        runtimeStorage: "temporary-state-and-logs",
        diagnostics: { stderrClassification: null, stderrBytes: 0, stdoutBytes: 0, subsystems: [] }, events: [] };
      evidence.push(item);
      let child: ChildProcessWithoutNullStreams;
      // These documented settings relocate only transient state/logs. CODEX_HOME, authentication
      // and managed requirements remain untouched. No caller-supplied configuration is accepted.
      const argv = [...args.slice(1, -1), "-c", `sqlite_home=${JSON.stringify(state)}`, "-c", `log_dir=${JSON.stringify(logs)}`, "-"];
      try { child = launch("codex", argv, { cwd: directory(bot.id), env: process.env, detached: process.platform !== "win32" }); }
      catch { item.terminal = "failed"; item.failure = "spawn_failed"; item.finishedAt = new Date().toISOString(); throw Error("Could not start the local Codex process."); }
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
        onLine(JSON.stringify({ type: "turn.failed", error: { message: "Qualification protocol refused the CLI output." } }));
        stop();
      };
      const consume = (line: string) => {
        if (!line.trim() || item.failure) return;
        if (line.length > MAX_LINE || item.events.length >= MAX_EVENTS) { fail("output_limit"); return; }
        let event: any;
        try { event = JSON.parse(line); } catch { fail("invalid_event"); return; }
        if (!event || typeof event !== "object" || typeof event.type !== "string") { fail("invalid_event"); return; }
        let safe: Record<string, unknown>;
        if (event.type === "item.started" || event.type === "item.updated" || event.type === "item.completed") {
          const type = event.item?.type;
          if (type === "agent_message") {
            if (typeof event.item.text !== "string" || event.item.text.length > 64_000) { fail("output_limit"); return; }
            safe = { type: event.type, item: { type, text: event.item.text } };
          } else if (type === "reasoning" || type === "todo_list") {
            safe = { type: event.type, itemType: type }; // Do not store private reasoning text.
          } else { item.events.push({ type: event.type, itemType: String(type ?? "unknown").slice(0, 60), refused: true }); fail("native_tool_forbidden"); return; }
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
    async close() { closed = true; const running = [...active.values()]; running.forEach(v => v.stop()); await Promise.all(running.map(v => v.closed)); },
  };
}
