import { request, type ClientRequest, type IncomingMessage } from "node:http";
import { performance } from "node:perf_hooks";
import { isRecord } from "./contabo-pilot.js";
import type { ChatTurn } from "./contabo-chat.js";

/**
 * SKLUBOT as a client of the central intelligence (SKLUBOT AI OS, repository `contabo`): every turn goes through the
 * orchestrator's universal API — one priority queue, one Qwen engine, memory, tools and supervision live there, not in
 * this application. The orchestrator is reached on the private Docker network by its name, with this application's
 * own client key (CONTABO_ORCHESTRATOR_TOKEN); it decides what this client may do.
 *
 * Modes: fast / think / deep (conversation, streamed live) and work / code (a WORK mission on the last message;
 * `code` adds the isolated Python tool, so the delivered code has really been executed against tests).
 * Closing the stream cancels the job on the orchestrator (cancel_on_disconnect=1).
 */
export type OrchestratorConfig = { host: string; port: number; token: string; timeoutMs: number };
export type OrchestratorMode = "fast" | "think" | "deep" | "work" | "code";
export const ORCHESTRATOR_MODES: Record<OrchestratorMode, { mode: string; tools: string[]; conversation: boolean }> = {
  fast: { mode: "FAST", tools: [], conversation: true },
  think: { mode: "THINK", tools: [], conversation: true },
  deep: { mode: "DEEP_THINK", tools: [], conversation: true },
  work: { mode: "WORK", tools: [], conversation: false },
  code: { mode: "WORK", tools: ["code.python"], conversation: false },
};
export const isOrchestratorMode = (v: unknown): v is OrchestratorMode => typeof v === "string" && Object.hasOwn(ORCHESTRATOR_MODES, v);
/** Orchestrator 0.9.11 limits (server env defaults, owner decision 2026-12-15): the last message (1M characters
 * for a WORK mission, 4M in a conversation), the application's instructions (a bot's persona, conversation modes
 * only) and the conversation history — raised to the models' full trained windows; the engine's own context and the
 * request body cap (16 MB) stay the real bounds. */
const OBJECTIVE_CHARS = { conversation: 4_000_000, work: 1_000_000 };
export const INSTRUCTIONS_CHARS = 1_000_000;
export const HISTORY_TURNS = 10_000;
export const HISTORY_CHARS = 8_000_000;
/** Options of one turn: the application's instructions, a token cap, the workspace the job is filed under. */
// This workspace token is an exclusion recognized by both memory.excluded gates in the native orchestrator.
// Classification travels with the job, including follow-ups without a company name. It is not a customer identifier.
export const PRIVATE_COMPANION_WORKSPACE = "sklubs-private";
export type TurnOptions = { instructions?: string; maxTokens?: number; workspace?: string; model?: string; onActivity?: () => void; priority?: "interactive" | "background";
  /** Who is speaking, as the orchestrator's Model Router reads it: "owner" opens the owner's own GPU (GPU_CLIENTS sklubot:owner). */
  subject?: "owner" };

const ERROR_STATUS = {
  orchestrator_configuration_invalid: 503,
  orchestrator_unauthorized: 502,
  orchestrator_unavailable: 503,
  orchestrator_response_invalid: 502,
  orchestrator_timeout: 504,
  orchestrator_queue_full: 429,
  orchestrator_refused: 400,
  job_failed: 502,
  probe_cancelled: 499,
} as const;
type ErrorCode = keyof typeof ERROR_STATUS;

/** Constant public reasons only; `detail` is the orchestrator's own short error code (never a body or a cause). */
export class OrchestratorError extends Error {
  readonly code: ErrorCode;
  readonly status: number;
  constructor(code: ErrorCode, readonly detail: string | null = null) {
    super(code);
    this.name = "OrchestratorError";
    this.code = code;
    this.status = ERROR_STATUS[code];
  }
}
const shortCode = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,48}$/.test(v) ? v : null);
const HOST_RE = /^(127\.0\.0\.1|[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)$/;

/** From the environment: null when CONTABO_ORCHESTRATOR_HOST is not set (the page then talks to the gateway directly). */
export function readOrchestratorConfig(env: Record<string, string | undefined>): OrchestratorConfig | null {
  const host = env.CONTABO_ORCHESTRATOR_HOST;
  if (host === undefined || host === "") return null;
  const port = Number(env.CONTABO_ORCHESTRATOR_PORT ?? "8000");
  const timeoutMs = Number(env.CONTABO_ORCHESTRATOR_TIMEOUT_MS ?? "21600000");
  const token = env.CONTABO_ORCHESTRATOR_TOKEN ?? "";
  if (!HOST_RE.test(host) || !Number.isSafeInteger(port) || port < 1 || port > 65535 || !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 10_000 || timeoutMs > 21_600_000 || token.length < 32 || token.length > 512 || /[^!-~]/.test(token)) {
    throw new OrchestratorError("orchestrator_configuration_invalid");
  }
  return { host, port, token, timeoutMs };
}

type Reply = { status: number; body: unknown };
function call(config: OrchestratorConfig, method: "GET" | "POST", path: string, signal: AbortSignal, body?: unknown): Promise<Reply> {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (e: OrchestratorError) => { if (!settled) { settled = true; reject(e); } };
    if (signal.aborted) { fail(new OrchestratorError("probe_cancelled")); return; }
    const req = request({
      hostname: config.host, port: config.port, path, method, agent: false, signal, maxHeaderSize: 16384,
      headers: { Accept: "application/json", Authorization: `Bearer ${config.token}`,
        ...(payload === undefined ? {} : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) }) },
    }, (res) => {
      const chunks: Buffer[] = [];
      let bytes = 0;
      res.on("data", (c: Buffer) => { bytes += c.length; if (bytes > 4 * 1024 * 1024) { req.destroy(); fail(new OrchestratorError("orchestrator_response_invalid")); } else chunks.push(c); });
      res.on("end", () => {
        if (settled) return;
        let parsed: unknown;
        try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { fail(new OrchestratorError("orchestrator_response_invalid")); return; }
        settled = true;
        resolve({ status: res.statusCode ?? 0, body: parsed });
      });
      res.on("error", () => fail(new OrchestratorError(signal.aborted ? "probe_cancelled" : "orchestrator_response_invalid")));
    });
    req.on("error", () => fail(new OrchestratorError(signal.aborted ? "probe_cancelled" : "orchestrator_unavailable")));
    req.end(payload);
  });
}
function httpError(reply: Reply): OrchestratorError {
  const detail = isRecord(reply.body) ? shortCode(reply.body.error) : null;
  if (reply.status === 401 || reply.status === 403) return new OrchestratorError("orchestrator_unauthorized", detail);
  if (reply.status === 429) return new OrchestratorError("orchestrator_queue_full", detail);
  if (reply.status === 400) return new OrchestratorError("orchestrator_refused", detail);
  return new OrchestratorError(reply.status >= 500 ? "orchestrator_unavailable" : "orchestrator_response_invalid", detail);
}

export type Capabilities = {
  version: string; model: string | null; models: string[]; modes: OrchestratorMode[]; queued: number; active: number;
  /** Tokens this client used over 24 h and its daily cap (null: no cap); whether its memory (L1, L2) is enabled. Orchestrator 0.9+. */
  tokens24h?: number | null; dailyTokens?: number | null; memory?: boolean;
};
/** What the central intelligence offers to THIS client right now (short deadline). */
export async function orchestratorCapabilities(config: OrchestratorConfig, timeoutMs = 8000): Promise<Capabilities> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const reply = await call(config, "GET", "/v1/capabilities", controller.signal);
    if (reply.status !== 200 || !isRecord(reply.body)) throw httpError(reply);
    const b = reply.body;
    const modes = Array.isArray(b.modes) ? b.modes : [];
    const tools = Array.isArray(b.tools) ? b.tools : [];
    const offered = (Object.keys(ORCHESTRATOR_MODES) as OrchestratorMode[]).filter((m) => {
      const spec = ORCHESTRATOR_MODES[m];
      return modes.includes(spec.mode) && spec.tools.every((t) => tools.includes(t));
    });
    const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null);
    const models = Array.isArray(b.models) ? b.models.filter((m): m is string => typeof m === "string" && !!m.trim() && m.length <= 512 && !/[\u0000-\u001f\u007f]/.test(m)) : [];
    return { version: String(b.version ?? ""), model: typeof b.model === "string" ? b.model : null, models, modes: offered,
      queued: Number(b.queued) || 0, active: Number(b.active) || 0,
      tokens24h: isRecord(b.usage) ? num(b.usage.tokens_24h) : null, dailyTokens: isRecord(b.policy) ? num(b.policy.daily_tokens) : null,
      memory: b.memory === true };
  } catch (e) {
    throw e instanceof OrchestratorError ? (controller.signal.aborted ? new OrchestratorError("orchestrator_timeout") : e) : new OrchestratorError("orchestrator_unavailable");
  } finally { clearTimeout(timer); }
}

/** One short JSON request to the orchestrator (the Intelligence Center's reads and the owner's L2 decisions): the parsed
 *  body of a 200, or an OrchestratorError whose `detail` is the orchestrator's own short code (e.g. memory_not_enabled). */
export async function orchestratorRequest(config: OrchestratorConfig, method: "GET" | "POST", path: string, timeoutMs = 8000): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const reply = await call(config, method, path, controller.signal, method === "POST" ? {} : undefined);
    if (reply.status !== 200 || !isRecord(reply.body)) {
      const e = httpError(reply);
      throw reply.status === 404 ? new OrchestratorError("orchestrator_refused", e.detail ?? "not_found") : e;
    }
    return reply.body;
  } catch (e) {
    throw e instanceof OrchestratorError ? (controller.signal.aborted ? new OrchestratorError("orchestrator_timeout") : e) : new OrchestratorError("orchestrator_unavailable");
  } finally { clearTimeout(timer); }
}

/** Events relayed to the page. */
export type TurnEvent =
  | { type: "phase"; phase: string; label: string }
  | { type: "thinking"; text: string }
  | { type: "answer"; text: string }
  | { type: "reset" }
  | { type: "progress"; text: string };
export type TurnSummary = {
  answer: string; truncated: boolean; elapsedMs: number; completionTokens: number | null; tokensPerSecond: number | null;
  firstTokenMs: number | null; mode: OrchestratorMode; draftMs: null; job: string; status: string; via: "orchestrator";
  execution: { passed: boolean; runs: number } | null;
};

const STAGE_LABEL: Record<string, string> = {
  answer: "", draft: "Brouillon (réflexion)…", review: "Relecture par l'intelligence centrale…", correction: "Correction…",
  plan: "Planification…", synthesis: "Synthèse…", solution: "Écriture du code…", tests: "Écriture des tests indépendants…",
  arbiter: "Diagnostic des tests en échec…", fix: "Correction du code…", rewrite: "Réécriture du code…", spec: "Analyse de la demande…",
};
const label = (stage: string) => STAGE_LABEL[stage.replace(/(-repair|\d+)$/, "")] ?? (stage.startsWith("step") ? "Étape du plan…" : "Travail en cours…");

function progress(type: string, data: Record<string, unknown>): string | null {
  if (type === "status" && data.status === "queued") return "En file d'attente de l'intelligence centrale…";
  if (type === "plan" && Array.isArray(data.steps)) return `Plan : ${data.steps.length} étape(s).`;
  if (type === "tool") return `Code exécuté dans le bac à sable : ${Number(data.passed)}/${Number(data.total)} tests réussis.`;
  if (type === "diagnosis") return `Diagnostic : ${Number(data.code_faults)} échec(s) dû(s) au code, ${Number(data.test_faults)} test(s) faux écarté(s).`;
  if (type === "fix") return "Correction ciblée du code…";
  if (type === "step") return `Étape ${Number(data.index)} terminée.`;
  if (type === "preempted") return "En pause : une demande prioritaire passe avant ; reprise automatique.";
  if (type === "procedures" && Array.isArray(data.refs)) return `Méthodes approuvées appliquées : ${data.refs.join(", ")}.`;
  return null;
}

/** One turn through the orchestrator: create the job, then read its live stream until `done`. */
export async function orchestratorTurn(
  config: OrchestratorConfig, turns: ChatTurn[], mode: OrchestratorMode, onEvent: (e: TurnEvent) => void, signal?: AbortSignal,
  options: TurnOptions = {},
): Promise<TurnSummary> {
  const spec = ORCHESTRATOR_MODES[mode];
  const last = turns[turns.length - 1];
  if (!last || last.role !== "user") throw new OrchestratorError("orchestrator_refused", "invalid_conversation");
  if (last.content.length > OBJECTIVE_CHARS[spec.conversation ? "conversation" : "work"]) throw new OrchestratorError("orchestrator_refused", "objective_too_long");
  const instructions = spec.conversation && options.instructions?.trim() ? options.instructions.trim().slice(0, INSTRUCTIONS_CHARS) : undefined;
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, config.timeoutMs);
  const cancel = () => controller.abort();
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const started = performance.now();
  let jobId: string | undefined;
  let terminalReceived = false;
  try {
    const job = {
      objective: last.content, mode: spec.mode, priority: options.priority === "background" ? "background" : "interactive",
      ...(spec.tools.length ? { requested_tools: spec.tools } : {}),
      ...(spec.conversation && turns.length > 1 ? { history: turns.slice(0, -1) } : {}),
      ...(instructions ? { instructions } : {}),
      ...(options.maxTokens ? { max_tokens: Math.max(64, Math.min(32_768, Math.floor(options.maxTokens))) } : {}),
      ...(options.workspace ? { workspace_id: options.workspace } : {}),
      ...(options.subject ? { subject: options.subject } : {}),
      ...(options.model ? { model: options.model } : {}),
    };
    const created = await call(config, "POST", "/v1/jobs", controller.signal, job);
    if (created.status !== 202 || !isRecord(created.body) || typeof created.body.id !== "string" || !/^[0-9a-f]{32}$/.test(created.body.id)) throw httpError(created);
    const id = jobId = created.body.id;
    options.onActivity?.();
    const done = await readStream(config, id, controller.signal, onEvent, options.onActivity);
    const firstTokenMs = done.firstDeltaAt === null ? null : Math.round(done.firstDeltaAt - started);
    const j = done.job;
    terminalReceived = ["succeeded", "failed", "cancelled", "blocked"].includes(String(j.status));
    if (!terminalReceived) throw new OrchestratorError("orchestrator_response_invalid");
    const result = isRecord(j.result) ? j.result : {};
    const metrics = isRecord(j.metrics) ? j.metrics : {};
    const answer = typeof result.answer === "string" ? result.answer : "";
    if (j.status !== "succeeded") {
      if (j.status === "cancelled") throw new OrchestratorError("probe_cancelled");
      if (answer && !done.streamed) onEvent({ type: "answer", text: answer });
      throw new OrchestratorError("job_failed", shortCode(j.error));
    }
    if (!done.streamed && answer) onEvent({ type: "answer", text: answer });
    const tokens = typeof metrics.tokens === "number" ? metrics.tokens : null;
    const engine = typeof metrics.engine_seconds === "number" ? metrics.engine_seconds : null;
    const execution = isRecord(result.execution) ? { passed: result.execution.passed === true, runs: Array.isArray(result.execution.runs) ? result.execution.runs.length : 0 } : null;
    return {
      answer, truncated: result.truncated === true, elapsedMs: Math.round(performance.now() - started), completionTokens: tokens,
      tokensPerSecond: tokens && engine ? Math.round((tokens / engine) * 100) / 100 : null, firstTokenMs, mode, draftMs: null,
      job: id.slice(0, 8), status: String(j.status), via: "orchestrator", execution,
    };
  } catch (e) {
    // A disconnect normally cancels the job once streaming is established. A refused,
    // interrupted or malformed stream may never establish that server-side guard.
    // Cancel any accepted job without a confirmed terminal result, using a fresh bounded signal.
    if (jobId && !terminalReceived) {
      await orchestratorRequest(config, "POST", `/v1/jobs/${jobId}/cancel`, 1500).catch(() => undefined);
    }
    if (timedOut) throw new OrchestratorError("orchestrator_timeout");
    if (controller.signal.aborted) throw new OrchestratorError("probe_cancelled");
    throw e instanceof OrchestratorError ? e : new OrchestratorError("orchestrator_unavailable");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

/** `onActivity`: any byte from the orchestrator, keep-alive pings included (a job waiting its turn is still alive). */
function readStream(config: OrchestratorConfig, id: string, signal: AbortSignal, onEvent: (e: TurnEvent) => void, onActivity?: () => void):
  Promise<{ job: Record<string, unknown>; streamed: boolean; firstDeltaAt: number | null }> {
  return new Promise((resolve, reject) => {
    let settled = false, buffer = "", bytes = 0, streamed = false, firstDeltaAt: number | null = null;
    let previousEndedCR = false, firstPiece = true;
    let req: ClientRequest | undefined, res: IncomingMessage | undefined;
    const fail = (e: OrchestratorError) => { if (settled) return; settled = true; reject(e); res?.destroy(); req?.destroy(); };
    const handle = (event: string, data: string) => {
      let d: unknown;
      try { d = JSON.parse(data); } catch { throw new OrchestratorError("orchestrator_response_invalid"); }
      if (!isRecord(d)) throw new OrchestratorError("orchestrator_response_invalid");
      // A transport can coalesce a ping and several SSE events into a single chunk.
      // Report decoded progress too, independently of HTTP packet boundaries.
      onActivity?.();
      if (event === "phase" && typeof d.stage === "string") onEvent({ type: "phase", phase: d.stage, label: label(d.stage) });
      else if (event === "thinking" && typeof d.text === "string") onEvent({ type: "thinking", text: d.text });
      else if (event === "delta" && typeof d.text === "string") {
        if (firstDeltaAt === null) firstDeltaAt = performance.now();
        streamed = true;
        onEvent({ type: "answer", text: d.text });
      } else if (event === "reset") { streamed = false; onEvent({ type: "reset" }); }
      else if (event === "requeued") onEvent({ type: "progress", text: "En pause : une demande prioritaire passe avant ; reprise automatique." });
      else if (event === "event" && typeof d.type === "string" && isRecord(d.data)) {
        const text = progress(d.type, d.data);
        if (text) onEvent({ type: "progress", text });
      } else if (event === "done") { settled = true; resolve({ job: d, streamed, firstDeltaAt }); res?.destroy(); req?.destroy(); }
    };
    req = request({
      hostname: config.host, port: config.port, path: `/v1/jobs/${id}/stream?cancel_on_disconnect=1`, method: "GET", agent: false, signal,
      headers: { Accept: "text/event-stream", Authorization: `Bearer ${config.token}` },
    }, (response) => {
      res = response;
      if (response.statusCode !== 200 || !(response.headers["content-type"] ?? "").startsWith("text/event-stream")) {
        fail(new OrchestratorError("orchestrator_response_invalid")); return;
      }
      response.setEncoding("utf8");
      response.on("data", (piece: string) => {
        if (settled) return;
        try {
          onActivity?.();
          bytes += Buffer.byteLength(piece);
          if (bytes > 16 * 1024 * 1024) { fail(new OrchestratorError("orchestrator_response_invalid")); return; }
          // SSE accepts LF, CRLF and CR. A CRLF can straddle two HTTP chunks.
          let normalized = previousEndedCR && piece.startsWith("\n") ? piece.slice(1) : piece;
          previousEndedCR = piece.endsWith("\r");
          if (firstPiece && normalized.length) {
            firstPiece = false;
            if (normalized.charCodeAt(0) === 0xfeff) normalized = normalized.slice(1);
          }
          buffer += normalized.replace(/\r\n?/g, "\n");
          let k: number;
          while (!settled && (k = buffer.indexOf("\n\n")) >= 0) {
            const block = buffer.slice(0, k);
            buffer = buffer.slice(k + 2);
            let event = "message";
            const data: string[] = [];
            for (const line of block.split("\n")) {
              if (!line || line.startsWith(":")) continue;
              const colon = line.indexOf(":");
              const field = colon < 0 ? line : line.slice(0, colon);
              const rawValue = colon < 0 ? "" : line.slice(colon + 1);
              const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue;
              if (field === "event") event = value || "message";
              else if (field === "data") data.push(value);
            }
            if (data.length) handle(event, data.join("\n"));
          }
        } catch (e) { fail(e instanceof OrchestratorError ? e : new OrchestratorError("orchestrator_response_invalid")); }
      });
      response.on("end", () => fail(new OrchestratorError(signal.aborted ? "probe_cancelled" : "orchestrator_response_invalid")));
      response.on("error", () => fail(new OrchestratorError(signal.aborted ? "probe_cancelled" : "orchestrator_response_invalid")));
    });
    req.on("error", () => fail(new OrchestratorError(signal.aborted ? "probe_cancelled" : "orchestrator_unavailable")));
    req.end();
  });
}
