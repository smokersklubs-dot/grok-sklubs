import { request } from "node:http";
import { textMethodBrief } from "./agent/methodbriefs.js";
import { performance } from "node:perf_hooks";
import { chooseModel, ContaboPilotError, PILOT_DEFAULT_MODEL, validateConfig, type PilotConfig } from "./contabo-pilot.js";
import { pilotModel, pilotModels } from "./contabo-chat.js";
import { streamCompletion } from "./contabo-chat-stream.js";
import { PRIVATE_COMPANION_WORKSPACE, HISTORY_TURNS, OrchestratorError, orchestratorCapabilities, orchestratorTurn, readOrchestratorConfig, type OrchestratorConfig } from "./contabo-orchestrator.js";
import { isOperator, ownerAccountId } from "./hosted.js";
import { qwenBudgetContext, qwenReplyBudget } from "./qwen-models.js";
import { localize } from "./lang/index.js";
import { appendProvider, ProviderError, QWEN_PRIVATE_ID, type Block, type ChatMessage, type LlmProvider, type TurnRequest, type TurnResult } from "./llm/index.js";
import { parseToolCalls, toolBrief, ToolCallStreamFilter, TOOL_CLOSE, TOOL_OPEN } from "./qwen-tools.js";

/**
 * « Qwen (serveur privé) »: the owner's self-hosted Qwen (service qwen4-pilote: llama.cpp + the "sklubot-qwen-gateway"
 * container, repository smokersklubs-dot/contabo, gateway/server.py and compose.coolify.yaml) as a model of production
 * Ollobu. docs/intelligence/QWEN-PRIVE.md.
 *
 * - Found by itself: by default the gateway is looked for at its documented internal name `qwen-gateway`, port 8000, on
 *   the Docker network shared with it (`sklubot-qwen-private`). QWEN_GATEWAY_HOST / QWEN_GATEWAY_PORT override it,
 *   QWEN_GATEWAY_HOST=off switches it off. The gateway refuses any call without its Bearer token (GATEWAY_TOKEN, at least
 *   32 characters): Ollobu reads the same value from QWEN_GATEWAY_TOKEN. Without it the gateway can still be detected
 *   (GET /healthz needs no token) and the picker says exactly what is missing.
 * - Who may use it: the instance owner (oldest account) and the operators he named, and their bots. Other accounts
 *   (customers in hosted mode) only with QWEN_PRIVATE_FOR_CUSTOMERS=1: the server's CPU is limited (4 threads, one
 *   request at a time, a few tokens per second) and a busy engine makes every other user wait.
 * - Cost: 0 per message (usage line "reported" at 0 $); the public price of the same model is kept as the equivalent
 *   cost (equivcost.ts).
 * - What the gateway accepts (gateway/server.py): only system/user/assistant messages with text content, `max_tokens`
 *   ≤ its MAX_TOKENS (32768), `stream`, and `chat_template_kwargs.enable_thinking`; no native tools, no images, one
 *   request at a time (429 otherwise). The engine serves each model at its full trained context (compose.coolify.yaml
 *   global `--ctx-size 262144` + KV cache q8_0, preset 1048576 for the 35B in engine-models.ini). Tools therefore
 *   travel as text (qwen-tools.ts): declared in the system prompt, called with `<tool_call>` blocks, answered with
 *   `<tool_response>` messages, and judged/run by the usual agent loop. The history is cut to the model's window.
 * - Never a dead end: a gateway that does not answer fails the call at once (not retried on the same model), and the
 *   turn goes on with the usual backup models (agent/reliability.ts modelChain). A busy gateway is retried (429).
 * - Through the central intelligence (D02, SKLUBOT AI OS): when CONTABO_ORCHESTRATOR_HOST is set (with
 *   CONTABO_ORCHESTRATOR_TOKEN, this application's client key), every Qwen turn becomes a job of the central
 *   orchestrator (contabo-orchestrator.ts) instead of a direct gateway call: one priority queue shared with the other
 *   applications and missions, the application's permissions and daily budget, the bot's system prompt sent as the
 *   application's `instructions`, closing the stream cancels the job. Nothing else changes for the bots. Without it,
 *   the direct gateway path above stays.
 */
export { QWEN_PRIVATE_ID };
export { QWEN_MODEL_CONTEXT, qwenBudgetContext } from "./qwen-models.js";
/**
 * The models the private engine serves (scripts/engine-models.ini, one alias per GGUF): the router picks one per request.
 * `id` is the alias sent to the gateway (llama.cpp `model`); `label` is what the picker shows.
 */
export const QWEN_PRIVATE_MODELS = [
  { id: PILOT_DEFAULT_MODEL, label: "Qwen4 35B A3B" },
  { id: "deepseek-9b", label: "DeepSeek V4.1 Flash 9B" },
  { id: "kimi-k3-9b", label: "Kimi K3 9B" },
  { id: "venus", label: "Agent Venus 35B A3B" },
] as const;
const QWEN_MODEL_IDS: readonly string[] = QWEN_PRIVATE_MODELS.map((m) => m.id);
/** The default alias (the measured 35B); it stays the bot default and the ref `qwenprive:qwen4-35b-a3b`. */
export const QWEN_PRIVATE_MODEL: string = PILOT_DEFAULT_MODEL;
export const QWEN_PRIVATE_REF = `${QWEN_PRIVATE_ID}:${QWEN_PRIVATE_MODEL}`;
/** The alias to ask for: a known one, else the default (an old or foreign model id never reaches the engine). */
export function qwenModelId(value: string | null | undefined): string {
  return value && QWEN_MODEL_IDS.includes(value) ? value : QWEN_PRIVATE_MODEL;
}
export const QWEN_PRIVATE_LABEL = "Qwen (private server)";
const DEFAULT_HOST = "qwen-gateway";
const DEFAULT_PORT = 8000;

type Env = Record<string, string | undefined>;
let env: () => Env = () => process.env;
/** Tests: another environment (null puts process.env back). */
export const _setQwenEnv = (fn: (() => Env) | null) => { env = fn ?? (() => process.env); resetQwenStatus(); };

const intIn = (v: string | undefined, dflt: number, min: number, max: number) => {
  if (v === undefined || v.trim() === "") return dflt;
  const n = Number(v);
  return /^[0-9]+$/.test(v.trim()) && Number.isSafeInteger(n) && n >= min && n <= max ? n : null;
};

export interface QwenSettings { off: boolean; host: string; port: number | null; token: string | null; maxTokens: number | null; contextTokens: number | null; timeoutMs: number | null; forCustomers: boolean }
export function qwenSettings(e: Env = env()): QwenSettings {
  const rawHost = (e.QWEN_GATEWAY_HOST ?? "").trim();
  const token = (e.QWEN_GATEWAY_TOKEN ?? "").trim();
  return {
    off: rawHost.toLowerCase() === "off",
    host: rawHost || DEFAULT_HOST,
    port: intIn(e.QWEN_GATEWAY_PORT, DEFAULT_PORT, 1, 65535),
    token: token || null,
    maxTokens: intIn(e.QWEN_GATEWAY_MAX_TOKENS, 32768, 64, 32768),
    contextTokens: intIn(e.QWEN_GATEWAY_CONTEXT, 1_048_576, 1024, 1_048_576),
    timeoutMs: intIn(e.QWEN_GATEWAY_TIMEOUT_MS, 21_600_000, 1000, 21_600_000),
    forCustomers: e.QWEN_PRIVATE_FOR_CUSTOMERS === "1",
  };
}

/** The gateway connection, or why there is none. The host is a name or 127.0.0.1, never a URL (contabo-pilot.ts). */
export function qwenConfig(s: QwenSettings = qwenSettings()): { config: PilotConfig } | { problem: "off" | "no_token" | "invalid" } {
  if (s.off) return { problem: "off" };
  if (s.port === null || s.maxTokens === null || s.contextTokens === null || s.timeoutMs === null) return { problem: "invalid" };
  if (!s.token) return { problem: "no_token" };
  try { return { config: validateConfig({ host: s.host, port: s.port, token: s.token, timeoutMs: s.timeoutMs! }) }; } catch { return { problem: "invalid" }; }
}

/** The owner and his operators always; the other accounts only when the owner shares it (QWEN_PRIVATE_FOR_CUSTOMERS=1). */
export function qwenAllowedFor(userId: string): boolean {
  if (!userId) return false;
  return qwenSettings().forCustomers || isOperator(userId);
}

/** The central orchestrator, when this server goes through it: its connection, "invalid" settings, or null (direct gateway). */
export function qwenOrchestrator(e: Env = env()): OrchestratorConfig | "invalid" | null {
  try { return readOrchestratorConfig(e); } catch { return "invalid"; }
}

// ── Is it there? ──────────────────────────────────────────────────────────────────────────────────────────────────────
export type QwenState = "ready" | "busy" | "unreachable" | "no_token" | "unauthorized" | "invalid" | "off";
export interface QwenStatus { state: QwenState; model: string | null; models: string[]; checkedAt: number }
let last: QwenStatus | null = null;
let checking: Promise<QwenStatus> | null = null;
export const resetQwenStatus = () => { last = null; checking = null; };
/** Inference success/busy proves reachability, not the current model inventory. Never refresh the
 * inventory's TTL on inference; if no successful inventory exists, the next picker must query it. */
const note = (state: QwenState) => {
  if (state === "ready" || state === "busy") {
    if (!last || !last.models.length || (last.state !== "ready" && last.state !== "busy")) { last = null; return; }
    last = { ...last, state };
    return;
  }
  last = { state, model: last?.model ?? null, models: last?.models ?? [], checkedAt: Date.now() };
};

/** GET /healthz, the only route the gateway serves without its token ("gateway alive"): to detect it before the token is set. */
function healthz(host: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const end = (ok: boolean) => { if (!done) { done = true; resolve(ok); } };
    try {
      const req = request({ hostname: host, port, path: "/healthz", method: "GET", agent: false, timeout: timeoutMs, maxHeaderSize: 16384 }, (res) => {
        res.resume();
        end(res.statusCode === 200);
      });
      req.on("timeout", () => { req.destroy(); end(false); });
      req.on("error", () => end(false));
      req.end();
    } catch { end(false); }
  });
}

/** The gateway's state, checked at most every 20 s (one check at a time), with a short deadline (4 s). */
export async function qwenStatus(force = false): Promise<QwenStatus> {
  if (!force && last && Date.now() - last.checkedAt < 20_000) return last;
  checking ??= (async () => {
    const s = qwenSettings();
    const c = qwenConfig(s);
    const via = qwenOrchestrator();
    let state: QwenState;
    let model: string | null = null;
    let models: string[] = [];
    if (s.off) state = "off";
    else if (via === "invalid") state = "invalid";
    else if (via) {
      // Through the orchestrator: ready when it reaches the engine and lets this application use a conversation mode.
      try {
        const caps = await orchestratorCapabilities(via, 4000);
        model = caps.model;
        models = caps.models.length ? caps.models : caps.model ? [caps.model] : [];
        state = caps.model && caps.modes.includes("fast") ? "ready" : "unreachable";
      } catch (err) {
        state = err instanceof OrchestratorError && err.code === "orchestrator_unauthorized" ? "unauthorized" : "unreachable";
      }
    } else if ("problem" in c) {
      state = c.problem === "no_token" ? ((await healthz(s.host, s.port ?? DEFAULT_PORT, 4000)) ? "no_token" : "unreachable") : c.problem;
    } else {
      try { models = await pilotModels(c.config, 4000); model = models.length ? chooseModel(models, QWEN_PRIVATE_MODEL) : null; state = model ? "ready" : "unreachable"; } catch (err) {
        const code = err instanceof ContaboPilotError ? err.code : "gateway_unavailable";
        state = code === "gateway_unauthorized" ? "unauthorized" : code === "gateway_busy" ? "busy" : "unreachable";
      }
    }
    last = { state, model, models, checkedAt: Date.now() };
    return last;
  })().finally(() => { checking = null; });
  return checking;
}
export const qwenUsable = (s: QwenStatus) => s.state === "ready" || s.state === "busy";

const FR: Record<string, string> = {
  "Qwen (private server)": "Qwen (serveur privé)",
  "Private server": "Serveur privé",
  "Busy with another answer: your message will wait its turn.": "Occupé par une autre réponse : ton message attendra son tour.",
  "Unavailable for now: your bots use their backup model meanwhile.": "Indisponible pour le moment : tes bots utilisent leur modèle de secours en attendant.",
  "Not connected yet: its key is missing (QWEN_GATEWAY_TOKEN, a setting on the server).": "Pas encore relié : sa clé manque (QWEN_GATEWAY_TOKEN, un réglage du serveur).",
  "Not connected: its key was refused (QWEN_GATEWAY_TOKEN, a setting on the server).": "Pas relié : sa clé est refusée (QWEN_GATEWAY_TOKEN, un réglage du serveur).",
  "Unavailable: the Qwen settings of this server are not valid (QWEN_GATEWAY_*).": "Indisponible : les réglages Qwen de ce serveur ne sont pas valides (QWEN_GATEWAY_*).",
  "Switched off on this server (QWEN_GATEWAY_HOST=off).": "Désactivé sur ce serveur (QWEN_GATEWAY_HOST=off).",
  "The private Qwen server does not answer right now.": "Le serveur Qwen privé ne répond pas pour le moment.",
  "The private Qwen server is busy with another answer.": "Le serveur Qwen privé est occupé par une autre réponse.",
  "The private Qwen server refused Ollobu's key (QWEN_GATEWAY_TOKEN).": "Le serveur Qwen privé a refusé la clé de Ollobu (QWEN_GATEWAY_TOKEN).",
  "The private Qwen server sent an answer Ollobu could not read.": "Le serveur Qwen privé a envoyé une réponse illisible pour Ollobu.",
};
const NOTE: Record<QwenState, string> = {
  ready: "Private server",
  busy: "Busy with another answer: your message will wait its turn.",
  unreachable: "Unavailable for now: your bots use their backup model meanwhile.",
  no_token: "Not connected yet: its key is missing (QWEN_GATEWAY_TOKEN, a setting on the server).",
  unauthorized: "Not connected: its key was refused (QWEN_GATEWAY_TOKEN, a setting on the server).",
  invalid: "Unavailable: the Qwen settings of this server are not valid (QWEN_GATEWAY_*).",
  off: "Switched off on this server (QWEN_GATEWAY_HOST=off).",
};
export const qwenNote = (state: QwenState, locale: string) => localize(locale, NOTE[state], FR);

/**
 * The picker's entries for this account (routes.ts GET /models): one per model the engine serves (all three in router
 * mode, the single one on a single-model deployment), shown to the accounts that may use it, selectable only while the
 * gateway answers; otherwise greyed out with the reason. Never shown to an account it is not shared with, nor on a
 * server where it is neither set up (QWEN_GATEWAY_TOKEN) nor found on the network.
 */
export async function qwenModelChoices(userId: string, locale: string) {
  if (!qwenAllowedFor(userId) || qwenSettings().off) return [];
  const status = await qwenStatus();
  // Neither set up (no key) nor found on the network: this server has no Qwen, nothing to show.
  if (status.state === "unreachable" && !qwenSettings().token && qwenOrchestrator() === null) return [];
  // Only what the engine says it serves (a single-model deployment keeps the catalog to its one alias).
  const served = status.models.length ? QWEN_PRIVATE_MODELS.filter((m) => status.models.includes(m.id)) : QWEN_PRIVATE_MODELS;
  return served.map((m) => ({
    ref: `${QWEN_PRIVATE_ID}:${m.id}`, provider: localize(locale, QWEN_PRIVATE_LABEL, FR), model: m.label, kind: "api" as const,
    free: false, costPerMessage: 0, privateServer: true as const,
    // Ready: no note, the entry reads like the others (model, then "Qwen (serveur privé)"); otherwise the reason.
    ...(status.state === "ready" ? {} : { note: qwenNote(status.state, locale) }),
    ...(qwenUsable(status) && status.models.includes(m.id) ? {} : { unavailable: true as const }),
  }));
}

// ── The provider ─────────────────────────────────────────────────────────────────────────────────────────────────────
type Wire = { role: "system" | "user" | "assistant"; content: string };
const CLIP_MARK = "\n[…]";
const clipText = (s: string, max: number) => {
  const size = Math.max(0, Math.floor(max));
  return s.length <= size ? s : size <= CLIP_MARK.length ? s.slice(0, size) : s.slice(0, size - CLIP_MARK.length) + CLIP_MARK;
};
const clipNewest = (s: string, size: number) => {
  if (s.length <= size) return s;
  if (size <= CLIP_MARK.length + 2) return s.slice(0, size);
  const marker = CLIP_MARK + "\n";
  const head = Math.ceil((size - marker.length) / 2);
  return s.slice(0, head) + marker + s.slice(-(size - marker.length - head));
};

/**
 * A conversation turned into what the gateway accepts: text only, alternating, starting and ending with the user.
 * Tool calls and results keep the text protocol the model was taught (qwen-tools.ts): an assistant `<tool_call>`
 * block, then a user `<tool_response>` naming the tool. `tools` is the declaration block for this call; when the
 * turn has tools but no declaration fits the budget, the model is told it has none rather than offered broken ones.
 */
export function toGatewayMessages(system: string, messages: ChatMessage[], hasTools: boolean, budgetChars: number, methodBrief = "", tools = ""): Wire[] {
  const names = new Map<string, string>();
  for (const m of messages) for (const b of m.content) if (b.type === "tool_use") names.set(b.id, b.name);
  const flat = messages.map((m) => ({
    role: m.role,
    content: m.content.map((b) => {
      if (b.type === "text") return b.text;
      if (b.type === "image") return "[image not sent: this model does not read images]";
      if (b.type === "tool_use") return `${TOOL_OPEN}\n${JSON.stringify({ name: b.name, arguments: b.input })}\n${TOOL_CLOSE}`;
      if (b.type === "tool_result") {
        const body = clipText(b.content.map((c) => (c.type === "text" ? c.text : "[image]")).join("\n"), 8000);
        return `<tool_response>\n${names.get(b.toolUseId) ?? "tool"}${b.isError ? " (error)" : ""}: ${body}\n</tool_response>`;
      }
      return "";
    }).filter(Boolean).join("\n\n").trim(),
  })).filter((m) => m.content);
  const merged: Wire[] = [];
  for (const m of flat) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) prev.content += `\n\n${m.content}`;
    else merged.push({ ...m });
  }
  while (merged.length && merged[0].role !== "user") merged.shift();
  if (!merged.length || merged[merged.length - 1].role !== "user") merged.push({ role: "user", content: "Continue." });
  // Every character counts, including omission markers and protocol instructions.
  // Reserve at least a third for the newest message; large catalogs can be
  // omitted, but never silently overrun a small serving context.
  const budget = Number.isFinite(budgetChars) ? Math.max(1, Math.floor(budgetChars)) : 1;
  const last = merged[merged.length - 1]!;
  const userReserve = Math.min(last.content.length, Math.max(1, Math.floor(budget / 3)));
  const maxSystem = Math.max(0, budget - userReserve);
  const declared = hasTools && tools && tools.length <= Math.min(budget * 0.7, Math.max(0, maxSystem - 500)) ? tools : "";
  const note = hasTools && !declared ? "\n\nIn this conversation you have no tools: answer directly in text." : "";
  const limit = Math.min(maxSystem, Math.max(Math.floor(budget / 3), declared.length + Math.min(2000, Math.floor(budget / 3)), note.length));
  // Work methods normally live at the end of the prompt. Reserve their
  // complete text only when it fits without sacrificing the current request.
  const text = textMethodBrief(methodBrief);
  const brief = text && text.length + 2 <= Math.max(0, (limit - declared.length - note.length) / 2) ? "\n\n" + text : "";
  const prefix = brief ? system.replace(methodBrief, "") : system;
  const sys = clipText(prefix, Math.max(0, limit - brief.length - declared.length - note.length)) + brief + declared + clipText(note, limit);
  let room = budget - sys.length;
  const kept: Wire[] = [];
  for (let i = merged.length - 1; i >= 0; i--) {
    const m = merged[i];
    if (m.content.length > room) { if (!kept.length) kept.unshift({ role: m.role, content: clipNewest(m.content, room) }); break; }
    kept.unshift(m);
    room -= m.content.length;
  }
  while (kept.length && kept[0].role !== "user") kept.shift();
  return [{ role: "system", content: sys }, ...kept];
}

function providerError(err: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return signal.reason ?? err;
  if (!(err instanceof ContaboPilotError)) return err;
  // ProviderError texts are in English, like the other providers'.
  switch (err.code) {
    case "gateway_busy": note("busy"); return new ProviderError("The private Qwen server is busy with another answer.", { status: 429, transient: true, retryAfterMs: 5000 });
    case "gateway_unauthorized": note("unauthorized"); return new ProviderError("The private Qwen server refused Ollobu's key (QWEN_GATEWAY_TOKEN).", { status: 401, transient: false });
    case "gateway_timeout": return new ProviderError("The private Qwen server does not answer right now.", { status: 504, transient: true, code: "timeout" });
    case "gateway_response_invalid": return new ProviderError("The private Qwen server sent an answer Ollobu could not read.", { status: 502, transient: false });
    // Not running, not reachable or still loading: straight to the backup model, no new tries on the same one.
    default: note("unreachable"); return new ProviderError("The private Qwen server does not answer right now.", { status: 503, transient: false });
  }
}

/**
 * One answer's text path, shared by the direct gateway and the orchestrator: with tools on offer the stream is
 * filtered so `<tool_call>` blocks never reach the chat row, and the finished answer is split into text +
 * ToolUseBlocks for the agent loop (qwen-tools.ts). Without tools the text streams and returns exactly as before.
 */
function answerStream(req: TurnRequest) {
  const filter = req.tools.length ? new ToolCallStreamFilter() : null;
  return {
    push(delta: string) {
      const safe = filter ? filter.push(delta) : delta;
      if (safe) req.onText?.(safe);
    },
    finish(answer: string, truncated: boolean): { content: Block[]; stopReason: TurnResult["stopReason"] } {
      if (!filter) return { content: answer ? [{ type: "text", text: answer }] : [], stopReason: truncated ? "max_tokens" : "end" };
      const { text, calls, sawBlock } = parseToolCalls(answer);
      for (const c of calls) { req.onToolStart?.(c.id, c.name); req.onToolInput?.(JSON.stringify(c.input).length); }
      // Withheld text that turned out not to be a call is shown after all; a cut-off block never is.
      if (!calls.length && !truncated && filter.held) req.onText?.(filter.held);
      const shown = !calls.length && truncated && sawBlock ? answer.slice(0, answer.indexOf(TOOL_OPEN)).trimEnd() : text;
      const content: Block[] = [...(shown ? [{ type: "text", text: shown } as Block] : []), ...calls];
      return { content, stopReason: truncated ? "max_tokens" : calls.length ? "tool_use" : "end" };
    },
  };
}

export class QwenPrivateProvider implements LlmProvider {
  readonly id = QWEN_PRIVATE_ID;
  readonly models = [...QWEN_MODEL_IDS];
  get label() { return QWEN_PRIVATE_LABEL; }
  available(): boolean {
    const via = qwenOrchestrator();
    return via === null ? "config" in qwenConfig() : via !== "invalid" && !qwenSettings().off;
  }
  allowedFor(userId: string): boolean { return qwenAllowedFor(userId); }
  readsImages(): boolean { return false; }

  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const s = qwenSettings();
    const via = qwenOrchestrator();
    if (via && via !== "invalid" && !s.off) return runThroughOrchestrator(via, s, req);
    const c = qwenConfig(s);
    if (via === "invalid" || !("config" in c)) throw new ProviderError("The private Qwen server does not answer right now.", { status: 503, transient: false });
    // The chosen model (picker entry `qwenprive:<alias>`); the router loads it on demand. Unknown ids keep the default.
    const model = qwenModelId(req.model);
    const maxTokens = qwenReplyBudget(model, s.contextTokens!, s.maxTokens!, req.maxTokens ?? s.maxTokens!);
    // About 3 characters per token for the prompt (French and code), leaving the answer's budget and a margin.
    // The window is the chosen model's own trained maximum, never another model's.
    const budgetChars = Math.max(1, (qwenBudgetContext(model, s.contextTokens!) - maxTokens - 256) * 3);
    const messages = toGatewayMessages(req.system, req.messages, req.tools.length > 0, budgetChars, req.methodBrief, toolBrief(req.tools, req.messages));
    // A probe (modelhealth.ts) costs one real answer on this CPU: the cheap authenticated model list answers it instead.
    if (req.probe) {
      try { await pilotModel(c.config, 8000); } catch (err) { throw providerError(err, new AbortController().signal); }
      return { content: [], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 }, model };
    }
    const thinking = req.effort === "high" || req.effort === "xhigh" || req.effort === "max";
    const own = new AbortController();
    const signal = req.signal ? AbortSignal.any([req.signal, own.signal]) : own.signal;
    const started = performance.now();
    const stream = answerStream(req);
    try {
      const sum = await streamCompletion(c.config, messages, { thinking, maxTokens, model }, (e) => {
        if (e.type === "answer") stream.push(e.text);
        else if (e.type === "thinking") req.onReasoning?.(e.text);
      }, signal, () => req.onActivity?.());
      note("ready");
      const sentChars = messages.reduce((n, m) => n + m.content.length, 0);
      const cached = sum.cachedTokens ?? 0;
      // llama.cpp reports the prompt tokens it processed (prompt_n) and those it reused from its cache (cache_n);
      // without them, about 4 characters per token, as the app estimates elsewhere (agent/context.ts estimateTokens).
      const inputTokens = sum.promptTokens !== null ? sum.promptTokens + cached : Math.ceil(sentChars / 4);
      const outputTokens = sum.completionTokens ?? Math.ceil((sum.answer.length + sum.reasoningChars) / 4);
      // The engine counts reasoning and answer together: the reasoning's share, estimated from the characters of each.
      const total = sum.answer.length + sum.reasoningChars;
      const reasoningTokens = total ? Math.round(outputTokens * (sum.reasoningChars / total)) : 0;
      return {
        ...stream.finish(sum.answer, sum.truncated),
        model,
        usage: { inputTokens, outputTokens, cachedTokens: cached, reasoningTokens, costUsd: 0, durationMs: Math.round(performance.now() - started) },
      };
    } catch (err) { throw providerError(err, signal); }
  }
}

/** Orchestrator errors as provider errors: the same retry / backup-model behaviour as the direct gateway. */
function orchestratorProviderError(err: unknown, signal: AbortSignal): unknown {
  if (signal.aborted) return signal.reason ?? err;
  if (!(err instanceof OrchestratorError)) return err;
  switch (err.code) {
    case "orchestrator_queue_full":
      if (err.detail === "daily_budget_exhausted") return new ProviderError("The private Qwen server's daily budget for Ollobu is used up.", { status: 429, transient: false });
      note("busy");
      return new ProviderError("The private Qwen server is busy with another answer.", { status: 429, transient: true, retryAfterMs: 5000 });
    case "orchestrator_unauthorized":
      if (err.detail === "unauthorized") note("unauthorized");
      return new ProviderError("The central intelligence refused Ollobu's request (CONTABO_ORCHESTRATOR_TOKEN or this application's permissions).", { status: 401, transient: false });
    case "orchestrator_timeout": return new ProviderError("The private Qwen server does not answer right now.", { status: 504, transient: true, code: "timeout" });
    case "orchestrator_refused": return new ProviderError(`The central intelligence refused this turn (${err.detail ?? "invalid"}).`, { status: 400, transient: false });
    case "job_failed": return new ProviderError(`The central intelligence could not finish this answer (${err.detail ?? "failed"}).`, { status: 502, transient: false });
    default: note("unreachable"); return new ProviderError("The private Qwen server does not answer right now.", { status: 503, transient: false });
  }
}

/** One bot turn as a job of the central orchestrator: same messages as for the gateway, the system prompt as instructions. */
async function runThroughOrchestrator(config: OrchestratorConfig, s: QwenSettings, req: TurnRequest): Promise<TurnResult> {
  const own = new AbortController();
  const signal = req.signal ? AbortSignal.any([req.signal, own.signal]) : own.signal;
  const model = qwenModelId(req.model);
  if (req.probe) {
    try { await orchestratorCapabilities(config, 8000); } catch (err) { throw orchestratorProviderError(err, signal); }
    return { content: [], stopReason: "end", usage: { inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 }, model };
  }
  const maxTokens = qwenReplyBudget(model, s.contextTokens!, s.maxTokens!, req.maxTokens ?? s.maxTokens!);
  const budgetChars = Math.max(1, (qwenBudgetContext(model, s.contextTokens!) - maxTokens - 256) * 3);
  const [system, ...turns] = toGatewayMessages(req.system, req.messages, req.tools.length > 0, budgetChars, req.methodBrief, toolBrief(req.tools, req.messages));
  // The orchestrator keeps at most HISTORY_TURNS previous turns: the oldest pairs go first (still starting with the user).
  while (turns.length > HISTORY_TURNS + 1) turns.splice(0, 2);
  const thinking = req.effort === "high" || req.effort === "xhigh" || req.effort === "max";
  const started = performance.now();
  let reasoningChars = 0;
  const stream = answerStream(req);
  try {
    const sum = await orchestratorTurn(config, turns as { role: "user" | "assistant"; content: string }[], thinking ? "think" : "fast", (e) => {
      if (e.type === "answer") stream.push(e.text);
      else if (e.type === "thinking") { reasoningChars += e.text.length; req.onReasoning?.(e.text); }
    }, signal, { instructions: system.content, maxTokens, workspace: PRIVATE_COMPANION_WORKSPACE, model, priority: req.executionPriority, onActivity: () => req.onActivity?.(),
      // Only the instance owner's own turns may run on the owner's GPU (the orchestrator still keeps SKLUBS/MEKOpack data,
      // the other modes and any unavailable GPU on Contabo); operators and customers stay on the server.
      ...(req.userId && req.userId === ownerAccountId() ? { subject: "owner" as const } : {}) });
    note("ready");
    const sentChars = system.content.length + turns.reduce((n, m) => n + m.content.length, 0);
    const outputTokens = sum.completionTokens ?? Math.ceil((sum.answer.length + reasoningChars) / 4);
    const total = sum.answer.length + reasoningChars;
    return {
      ...stream.finish(sum.answer, sum.truncated),
      model,
      usage: { inputTokens: Math.ceil(sentChars / 4), outputTokens, cachedTokens: 0, reasoningTokens: total ? Math.round(outputTokens * (reasoningChars / total)) : 0,
        costUsd: 0, durationMs: Math.round(performance.now() - started) },
    };
  } catch (err) { throw orchestratorProviderError(err, signal); }
}

export const qwenProvider = new QwenPrivateProvider();
appendProvider(qwenProvider);
