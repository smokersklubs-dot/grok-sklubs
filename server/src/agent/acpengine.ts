/**
 * ACP engines (2026-12-13): a bot whose model is `acp:<agent>` runs an external coding agent that speaks
 * the Agent Client Protocol (https://agentclientprotocol.com) over its stdin/stdout, inside the bot's own
 * Linux computer, and reaches Ollobu's tools through the same MCP endpoint as Claude Code and Codex.
 *
 * The wire is JSON-RPC 2.0, newline-delimited: initialize → session/new (cwd + the sklubot MCP server over
 * HTTP, when the agent advertises mcpCapabilities.http) → session/prompt, with session/update notifications
 * (message chunks, thought chunks, tool calls) streaming back into the turn's Transcript.
 *
 * Safety shape (the point of the exercise):
 *  - The client advertises NO fs and NO terminal capability: the agent cannot read/write files or run
 *    commands through us; its own internal tools are what they are, but the gated paths stay Ollobu's
 *    (shell_run, file_save, web_fetch… are MCP tools, with the usual approvals in agent/mcp.ts).
 *  - session/request_permission is answered by kind, never by the agent's wording: read/think/edit/move/
 *    search may be allowed once; execute/delete/fetch/switch_mode/other are refused once, so commands and
 *    network actions keep going through Ollobu's own approval-gated tools. allow_always is never chosen
 *    for the agent's own tools (the agent owns remembered decisions; we never grant them).
 *  - If the agent cannot speak MCP over HTTP, the turn stops BEFORE any work (the same rule as Claude
 *    Code's « tools did not join », L24): a bot never works without memory, vault and approvals unnoticed.
 *
 * Sessions resume when the agent supports it (2026-12-13, v2): session/resume when advertised, else
 * session/load with its history replay suppressed from the transcript; a fresh session (system prompt plus
 * the stored conversation, session-rebuild.ts rebuiltContext, same privacy rules) when neither works or
 * the saved session is gone. The saved session id lives in engine_sessions, scoped per agent.
 * The agent binary must exist in the bot's computer (installed by whoever manages that computer); a missing
 * binary is reported with its install hint instead of a raw shell error.
 */
import { botBaseUrl } from "../linux.js";
import { tr } from "../i18n.js";
import { clip } from "../store.js";
import type { BotRecord } from "../store.js";
import type { Turn } from "./loop.js";
import { rebuiltContext } from "./session-rebuild.js";
import { watchOutput, watchProgress } from "./watch.js";

export interface AcpAgent { label: string; provider: string; command: string[]; install: string }
/** The ACP agents Ollobu knows how to launch (commands checked against each tool's ACP documentation). */
export const ACP_AGENTS: Record<string, AcpAgent> = {
  opencode: { label: "OpenCode", provider: "OpenCode (ACP)", command: ["opencode", "acp"], install: "npm i -g opencode-ai@1.19.6" },
  gemini: { label: "Gemini", provider: "Gemini (ACP)", command: ["gemini", "--acp"], install: "npm i -g @google/gemini-cli" },
  copilot: { label: "Copilot", provider: "Copilot (ACP)", command: ["copilot", "--acp", "--stdio"], install: "npm i -g @github/copilot" },
};
export function acpAgentOf(ref: string): (AcpAgent & { id: string }) | null {
  const id = ref.slice(ref.indexOf(":") + 1);
  const a = ACP_AGENTS[id];
  return a ? { id, ...a } : null;
}

/** The slice of the engine Transcript an ACP turn drives (agent/engine.ts, structural). */
export interface AcpTranscript {
  text(delta: string): void;
  message(text: string): void;
  stepStart(id: string, raw: string, args: Record<string, unknown>): void;
  stepEnd(id: string, ok: boolean, raw: string): void;
  notice(text: string): void;
  turnEnded(): void;
  caption: { push(text: string): void };
  failed: boolean;
  fatal: boolean;
  switched: boolean;
}

/** One running ACP agent process inside the bot's computer (engine.ts builds it from the EngineHost). */
export interface AcpLaunch {
  write(text: string): void;
  close(): void;
  done: Promise<{ code: number | null; stderr: string }>;
}
export type AcpLauncher = (args: string[], env: Record<string, string>, onLine: (line: string) => void) => AcpLaunch | null;

/** Where the saved ACP session id lives (engine.ts builds it from engine_sessions, scoped per agent). */
export interface AcpSessions {
  of(): string | null;
  save(id: string): void;
  drop(): void;
}

/** Tool kinds the agent may do once with its own tools; everything else goes through Ollobu's MCP tools. */
const ALLOW_ONCE_KINDS = new Set(["read", "think", "edit", "move", "search"]);
export function acpPermissionChoice(toolCall: { kind?: string }, options: { optionId: string; kind: string }[]): string | null {
  const wanted = ALLOW_ONCE_KINDS.has(toolCall?.kind ?? "") ? "allow_once" : "reject_once";
  if (!Array.isArray(options) || options.length > 64) return null;
  const ids = new Set<string>();
  let choice: string | null = null;
  for (const o of options) {
    if (!o || typeof o.optionId !== "string" || !o.optionId || o.optionId.length > 1024 || ids.has(o.optionId)) return null;
    ids.add(o.optionId);
    if (o.kind === wanted && choice === null) choice = o.optionId;
  }
  return choice;
}

const contentText = (c: any): string => {
  if (!c || typeof c !== "object") return "";
  if (c.type === "text" && typeof c.text === "string") return c.text;
  if (c.type === "content") return contentText(c.content);
  return "";
};
const toolSummary = (u: any): string => {
  const parts = (Array.isArray(u?.content) ? u.content : []).map(contentText).filter(Boolean);
  return clip(parts.join("\n").trim(), 300);
};

export async function acpTurn(turn: Turn, t: AcpTranscript, prompt: string, system: string, token: string, launch: AcpLauncher | null, sessions: AcpSessions): Promise<void> {
  const { bot } = turn;
  const agent = acpAgentOf(bot.model);
  const fail = (text: string) => { t.notice(text); t.fatal = true; };
  if (!agent) { fail(tr(turn.user.locale, "This bot's ACP agent is not one Ollobu knows. Pick another ACP agent or model.")); return; }
  // Its own tools cannot be taken from it: it does not answer someone outside (outsiders.ts); the backup model does.
  if (turn.outside) { fail(tr(turn.user.locale, "An ACP agent keeps its own access to my computer, so it does not answer people from outside. Choose another model for me, or a backup model.")); return; }
  if (!launch) { fail(tr(turn.user.locale, "This computer cannot run an ACP agent yet.")); return; }

  let seq = 0;
  let sessionId = "";
  let loading = false;
  let activePromptId: number | null = null;
  const seenPermissionIds = new Set<number | string>();
  const validSession = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 1024 && !/[\x00-\x1f\x7f]/.test(id);
  const active = (params: any) => !!sessionId && activePromptId !== null && !loading && !turn.signal.aborted && !t.switched && params?.sessionId === sessionId;
  const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();
  let proc: AcpLaunch | null = null;
  const send = (obj: unknown) => { try { proc?.write(`${JSON.stringify(obj)}\n`); } catch { /* the process is gone */ } };
  const request = (method: string, params: unknown, timeoutMs = 0): Promise<any> => {
    if (turn.signal.aborted || t.switched) return Promise.reject(new Error("turn cancelled"));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      if (method === "session/prompt") activePromptId = id;
      const rejectPending = (reason: string) => {
        if (activePromptId === id) activePromptId = null;
        if (pending.delete(id)) reject(new Error(reason));
      };
      send({ jsonrpc: "2.0", id, method, params });
      if (timeoutMs > 0) setTimeout(() => {
        rejectPending(`${method} timed out`);
      }, timeoutMs).unref();
      // A process that dies mid-request (a missing binary exits at once) must not hold the turn hostage.
      proc?.done.then(() => {
        rejectPending("agent exited");
      }, () => rejectPending("agent exited"));
    });
  };
  const respond = (id: number | string, result: unknown) => send({ jsonrpc: "2.0", id, result });
  const respondError = (id: number | string, code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });

  const onLine = (line: string) => {
    let m: any;
    try { m = JSON.parse(line); } catch { return; }
    if (typeof m?.id === "number" && (m.result !== undefined || m.error !== undefined) && !m.method) {
      const p = pending.get(m.id);
      if (p) {
        pending.delete(m.id);
        if (activePromptId === m.id) activePromptId = null;
        watchProgress(bot.id);
        if (m.error) p.reject(new Error(String(m.error.message ?? "ACP error")));
        else p.resolve(m.result);
      }
      return;
    }
    if (typeof m?.method !== "string") return;
    const requestId = Number.isSafeInteger(m.id) || (typeof m.id === "string" && m.id.length > 0 && m.id.length <= 1024);
    if (m.method === "session/request_permission" && requestId) {
      const fresh = seenPermissionIds.size < 4096 && !seenPermissionIds.has(m.id);
      if (fresh) seenPermissionIds.add(m.id);
      const permitted = fresh && active(m.params);
      if (permitted) watchProgress(bot.id);
      const choice = permitted ? acpPermissionChoice(m.params?.toolCall ?? {}, m.params?.options) : null;
      respond(m.id, choice ? { outcome: { outcome: "selected", optionId: choice } } : { outcome: { outcome: "cancelled" } });
      return;
    }
    if (requestId) { respondError(m.id, -32601, "not available"); return; } // fs/terminal/elicitation: not advertised, not served
    if (m.method !== "session/update" || m.id !== undefined || !active(m.params)) return;
    const u = m.params?.update;
    if (!u || typeof u !== "object") return;
    if (loading) return; // session/load replay: history the agent already has, never re-streamed into the chat
    watchProgress(bot.id);
    watchOutput(bot.id);
    if (u.sessionUpdate === "agent_message_chunk") {
      const text = contentText(u.content);
      if (text) t.text(text);
    } else if (u.sessionUpdate === "agent_thought_chunk") {
      const text = contentText(u.content);
      if (text) t.caption.push(text);
    } else if (u.sessionUpdate === "tool_call") {
      const args = u.rawInput && typeof u.rawInput === "object" && !Array.isArray(u.rawInput) ? (u.rawInput as Record<string, unknown>) : {};
      t.stepStart(String(u.toolCallId ?? ""), String(u.name ?? u.title ?? "tool"), args);
      if (u.status === "completed") t.stepEnd(String(u.toolCallId ?? ""), true, toolSummary(u));
      else if (u.status === "failed") t.stepEnd(String(u.toolCallId ?? ""), false, toolSummary(u));
    } else if (u.sessionUpdate === "tool_call_update") {
      if (u.status === "completed") t.stepEnd(String(u.toolCallId ?? ""), true, toolSummary(u));
      else if (u.status === "failed") t.stepEnd(String(u.toolCallId ?? ""), false, toolSummary(u));
    }
  };

  proc = launch(agent.command, {}, onLine);
  if (!proc) { fail(tr(turn.user.locale, "This computer cannot run an ACP agent yet.")); return; }
  const onAbort = () => {
    activePromptId = null;
    for (const [id, p] of pending) { pending.delete(id); p.reject(new Error("turn cancelled")); }
    if (sessionId) send({ jsonrpc: "2.0", method: "session/cancel", params: { sessionId } });
  };
  turn.signal.addEventListener("abort", onAbort, { once: true });

  let failure = "";
  let stopReason = "";
  let promptStage = false;
  try {
    const init = await request("initialize", {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: "sklubot", version: "1.0.0" },
    }, 30_000);
    if (turn.signal.aborted || t.switched) return;
    if (init?.protocolVersion !== 1) throw new Error(`protocol version ${String(init?.protocolVersion ?? "?")}`);
    if (init?.agentCapabilities?.mcpCapabilities?.http !== true) {
      fail(tr(turn.user.locale, "My Ollobu tools (memory, vault, approvals) cannot join {agent} (it does not speak MCP over HTTP), so I stopped before doing anything without them. Pick another agent or model for this bot.", { agent: agent.label }));
      return;
    }
    const mcpServers = [{
      type: "http", name: "sklubot",
      url: `${botBaseUrl()}/mcp/${encodeURIComponent(bot.id)}`,
      headers: [{ name: "Authorization", value: `Bearer ${token}` }],
    }];
    // Resume the saved session when the agent supports it (resume without replay, else load with replay
    // suppressed above); a saved id the agent has forgotten falls back to a fresh session, said nowhere —
    // the rebuilt history below carries the context either way.
    let resumed = false;
    const stored = sessions.of();
    const saved = validSession(stored) ? stored : null;
    if (stored && !saved) sessions.drop();
    const caps = init?.agentCapabilities ?? {};
    if (saved && caps.sessionCapabilities?.resume) {
      try {
        await request("session/resume", { sessionId: saved, cwd: "/root/files", mcpServers }, 60_000);
        sessionId = saved;
        resumed = true;
      } catch { sessions.drop(); }
    }
    if (!resumed && saved && caps.loadSession === true) {
      loading = true;
      try {
        await request("session/load", { sessionId: saved, cwd: "/root/files", mcpServers }, 60_000);
        sessionId = saved;
        resumed = true;
      } catch { sessions.drop(); } finally { loading = false; }
    }
    if (!sessionId) {
      const ses = await request("session/new", { cwd: "/root/files", mcpServers }, 60_000);
      if (!validSession(ses?.sessionId)) throw new Error("invalid session id");
      sessionId = ses.sessionId;
      sessions.save(sessionId);
    }
    if (turn.signal.aborted || t.switched) return;
    const history = resumed ? "" : rebuiltContext(turn, prompt);
    const full = [system, history ? `Conversation so far:\n${history}` : "", prompt].filter(Boolean).join("\n\n");
    promptStage = true;
    const res = await request("session/prompt", { sessionId, prompt: [{ type: "text", text: full }] });
    stopReason = String(res?.stopReason ?? "");
  } catch (err) {
    failure = (err as Error).message;
    if (promptStage && !turn.signal.aborted) sessions.drop(); // the agent died mid-turn: its saved session is gone with it
  } finally {
    activePromptId = null;
    turn.signal.removeEventListener("abort", onAbort);
    proc.close();
    await Promise.race([proc.done, new Promise((r) => setTimeout(r, 3_000))]);
  }
  if (turn.signal.aborted || t.switched) return;
  const done = await proc.done.catch(() => ({ code: null as number | null, stderr: "" }));
  const notInstalled = done.code === 127 || /command not found|no such file or directory/i.test(done.stderr);
  if (notInstalled) {
    fail(tr(turn.user.locale, "The ACP agent {agent} is not installed on my computer: install it there (for example: {install}) or pick another model for this bot.", { agent: agent.label, install: agent.install }));
    return;
  }
  if (failure) {
    fail(tr(turn.user.locale, "The ACP agent {agent} stopped without answering ({why}).", { agent: agent.label, why: clip(failure, 200) }));
    return;
  }
  if (stopReason === "end_turn" || stopReason === "") { t.turnEnded(); return; }
  fail(tr(turn.user.locale, "The ACP agent {agent} stopped ({reason}).", { agent: agent.label, reason: clip(stopReason, 120) }));
}
