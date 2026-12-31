import { request, type ClientRequest, type IncomingMessage } from "node:http";
import { performance } from "node:perf_hooks";
import { ContaboPilotError, invalidResponse, isRecord, statusError, validateConfig, type PilotConfig } from "./contabo-pilot.js";
import { finalAnswer, pilotModel, SYSTEM_PROMPT, type ChatTurn } from "./contabo-chat.js";

/**
 * Streamed answers from the Qwen pilot (server-sent events relayed by the private gateway) and the three modes:
 *  - FAST: no model reasoning (`chat_template_kwargs.enable_thinking=false`), short budget;
 *  - THINK: the model reasons before answering (its reasoning is streamed apart, never mixed with the answer);
 *  - DEEP THINK: THINK, then a second pass in which the model checks its own draft and gives a corrected final answer.
 * The orchestration (the second pass) is done here, not by the model: it is visible as a separate phase.
 */
export type ChatMode = "fast" | "think" | "deep";
export const CHAT_MODES: Record<ChatMode, { thinking: boolean; maxTokens: number; verify: boolean }> = {
  fast: { thinking: false, maxTokens: 1024, verify: false },
  think: { thinking: true, maxTokens: 2048, verify: false },
  deep: { thinking: true, maxTokens: 2048, verify: true },
};
export const VERIFY_PROMPT =
  "Relis ta réponse précédente comme un relecteur exigeant : vérifie les faits, les calculs, la logique et le code. " +
  "Puis donne directement la version finale, corrigée si nécessaire, sans parler de cette vérification sauf si tu as corrigé une erreur.";

export type StreamEvent =
  | { type: "phase"; phase: "draft" | "verify" | "answer" }
  | { type: "thinking"; text: string }
  | { type: "answer"; text: string };
export type ExactStreamReceipt = { model: string; promptTokens: number; completionTokens: number; totalTokens: number };
export type StreamSummary = {
  /** Optional gateway-reported evidence, not a billing receipt or proof of authorization. */
  exactReceipt?: ExactStreamReceipt;
  answer: string;
  /** Characters of reasoning received (to share the generated tokens between reasoning and answer, an estimate). */
  reasoningChars: number;
  /** llama.cpp `timings`: prompt tokens processed now (`prompt_n`) and taken from its cache (`cache_n`), when reported. */
  promptTokens: number | null;
  cachedTokens: number | null;
  truncated: boolean;
  elapsedMs: number;
  completionTokens: number | null;
  tokensPerSecond: number | null;
  firstTokenMs: number | null;
};

const MAX_STREAM_BYTES = 8 * 1024 * 1024;
const MAX_LINE = 256 * 1024;
const count = (v: unknown): number | null => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** One streamed completion. `onEvent` receives the reasoning and answer pieces as they arrive. */
export function streamCompletion(
  config: PilotConfig, messages: { role: string; content: string }[], opts: { thinking: boolean; maxTokens: number; model?: string; requireExactReceipt?: boolean },
  onEvent: (e: StreamEvent) => void, signal: AbortSignal, onOpen?: () => void,
): Promise<StreamSummary> {
  const safe = validateConfig(config);
  const exact = opts.requireExactReceipt === true;
  const expectedModel = opts.model, exactMaxTokens = opts.maxTokens;
  if (exact && (!expectedModel || expectedModel.length > 200 || !Number.isSafeInteger(opts.maxTokens) || opts.maxTokens < 1)) return Promise.reject(invalidResponse());
  const payload = JSON.stringify({
    ...(opts.model ? { model: opts.model } : {}),
    messages, max_tokens: opts.maxTokens, stream: true,
    ...(exact ? { stream_options: { include_usage: true } } : {}),
    ...(opts.thinking ? {} : { chat_template_kwargs: { enable_thinking: false } }),
  });
  const started = performance.now();
  return new Promise((resolve, reject) => {
    let settled = false;
    let req: ClientRequest | undefined;
    let res: IncomingMessage | undefined;
    let answer = "", buffer = "", bytes = 0, firstTokenMs: number | null = null, finish: unknown = null;
    let completionTokens: number | null = null, tokensPerSecond: number | null = null;
    let exactReceipt: ExactStreamReceipt | undefined, exactDone = false;
    let promptTokens: number | null = null, cachedTokens: number | null = null, reasoningChars = 0;
    const fail = (error: ContaboPilotError) => {
      if (settled) return;
      settled = true; reject(error); res?.destroy(); req?.destroy();
    };
    const abortError = () => new ContaboPilotError(signal.reason === "timeout" ? "gateway_timeout" : "probe_cancelled");
    if (signal.aborted) { fail(abortError()); return; }
    const handle = (line: string) => {
      if (!line.startsWith("data:")) return;
      const data = line.slice(5).trim();
      if (exact && exactDone) throw invalidResponse();
      if (data === "[DONE]") {
        if (exact && (finish !== "stop" || !exactReceipt)) throw invalidResponse();
        exactDone = true; return;
      }
      let chunk: unknown;
      try { chunk = JSON.parse(data); } catch { throw invalidResponse(); }
      if (!isRecord(chunk)) throw invalidResponse();
      if (exact) {
        if (chunk.model !== expectedModel || !Array.isArray(chunk.choices) ||
            chunk.choices.length > 1 || ["tool_calls", "function_call", "error"].some(k => chunk[k] != null)) throw invalidResponse();
        if (chunk.choices.length === 0) {
          if (finish !== "stop" || exactReceipt || !isRecord(chunk.usage)) throw invalidResponse();
          const p = count(chunk.usage.prompt_tokens), c = count(chunk.usage.completion_tokens), t = count(chunk.usage.total_tokens);
          if (p === null || c === null || t === null || p + c !== t || c > exactMaxTokens) throw invalidResponse();
          exactReceipt = {model: expectedModel!, promptTokens:p, completionTokens:c, totalTokens:t};
        } else if (finish !== null || exactReceipt || chunk.usage != null) throw invalidResponse();
      }
      if (isRecord(chunk.timings)) {
        const t = chunk.timings;
        if (typeof t.predicted_per_second === "number" && Number.isFinite(t.predicted_per_second)) tokensPerSecond = Math.round(t.predicted_per_second * 100) / 100;
        if (count(t.predicted_n) !== null) completionTokens = count(t.predicted_n);
        if (count(t.prompt_n) !== null) promptTokens = count(t.prompt_n);
        if (count(t.cache_n) !== null) cachedTokens = count(t.cache_n);
      }
      // Review fix: only a whole, non-negative count is kept (an upstream value is never trusted as is).
      if (isRecord(chunk.usage) && count(chunk.usage.completion_tokens) !== null) completionTokens = count(chunk.usage.completion_tokens);
      if (!Array.isArray(chunk.choices) || !chunk.choices.length) return;
      const choice: unknown = chunk.choices[0];
      if (!isRecord(choice) || (exact && (choice.index !== 0 || !isRecord(choice.delta) || ["tool_calls","function_call"].some(k=>choice[k]!=null)))) throw invalidResponse();
      if (choice.finish_reason) finish = choice.finish_reason;
      const delta = isRecord(choice.delta) ? choice.delta : {};
      if (["tool_calls", "function_call"].some((k) => delta[k] !== undefined && delta[k] !== null)) throw invalidResponse();
      for (const [key, type] of [["reasoning_content", "thinking"], ["content", "answer"]] as const) {
        const text = delta[key];
        if (typeof text === "string" && text) {
          if (firstTokenMs === null) firstTokenMs = Math.round(performance.now() - started);
          if (type === "answer") answer += text; else reasoningChars += text.length;
          if (!exact) onEvent({ type, text });
        }
      }
    };
    try {
      req = request({
        hostname: safe.host ?? "127.0.0.1", port: safe.port, path: "/v1/chat/completions", method: "POST", agent: false, signal, maxHeaderSize: 16384,
        headers: { Accept: "text/event-stream", Authorization: `Bearer ${safe.token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) },
      }, (response) => {
        res = response;
        onOpen?.();
        if (response.statusCode !== 200) { fail(statusError(response.statusCode)); return; }
        if (response.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "text/event-stream") { fail(invalidResponse()); return; }
        response.setEncoding("utf8");
        response.on("data", (piece: string) => {
          if (settled) return;
          bytes += Buffer.byteLength(piece);
          if (bytes > MAX_STREAM_BYTES) { fail(invalidResponse()); return; }
          buffer += piece;
          let nl: number;
          try {
            while ((nl = buffer.indexOf("\n")) >= 0) { handle(buffer.slice(0, nl).replace(/\r$/, "")); buffer = buffer.slice(nl + 1); }
          } catch (error) { fail(error instanceof ContaboPilotError ? error : invalidResponse()); return; }
          if (buffer.length > MAX_LINE) fail(invalidResponse());
        });
        response.on("end", () => {
          if (settled) return;
          if (signal.aborted) { fail(abortError()); return; }
          if (finish !== "stop" && finish !== "length") { fail(invalidResponse()); return; }
          if (exact && (!exactDone || !exactReceipt || finish !== "stop" || buffer.trim() || !finalAnswer(answer).trim())) { fail(invalidResponse()); return; }
          if (exact) {
            // No partial result exposed when the exact terminal receipt is absent or contradictory.
            try { onEvent({type:"answer", text:finalAnswer(answer)}); } catch { fail(invalidResponse()); return; }
            promptTokens = exactReceipt!.promptTokens; completionTokens = exactReceipt!.completionTokens;
          }
          settled = true;
          resolve({ ...(exact ? {exactReceipt:exactReceipt!} : {}), answer: finalAnswer(answer), reasoningChars, promptTokens, cachedTokens, truncated: finish === "length", elapsedMs: Math.round(performance.now() - started), completionTokens, tokensPerSecond, firstTokenMs });
        });
        response.on("error", () => fail(signal.aborted ? abortError() : invalidResponse()));
        response.on("aborted", () => fail(signal.aborted ? abortError() : invalidResponse()));
      });
      req.on("upgrade", (_response, socket) => { socket.destroy(); fail(invalidResponse()); });
      req.on("error", () => fail(signal.aborted ? abortError() : res ? invalidResponse() : new ContaboPilotError("gateway_unavailable")));
      req.end(payload);
    } catch { fail(signal.aborted ? abortError() : new ContaboPilotError("gateway_unavailable")); }
  });
}

/** A whole turn in the chosen mode; DEEP runs the draft, then the checked final answer. Returns the final summary. */
export async function streamTurn(
  config: PilotConfig, turns: ChatTurn[], mode: ChatMode, onEvent: (e: StreamEvent) => void, signal?: AbortSignal, method = "",
): Promise<StreamSummary & { mode: ChatMode; draftMs: number | null }> {
  const safe = validateConfig(config);
  const m = CHAT_MODES[mode];
  // The router picks the model per request; a single-model engine needs none named. If the list cannot be read,
  // stream without naming one (the pre-router behaviour) instead of failing a turn the engine may still answer.
  const model = await pilotModel(safe, 8000).catch(() => undefined);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort("timeout"), safe.timeoutMs);
  const cancel = () => controller.abort("cancelled");
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  const base = [{ role: "system", content: [SYSTEM_PROMPT, method].filter(Boolean).join("\n\n") }, ...turns];
  try {
    if (!m.verify) {
      onEvent({ type: "phase", phase: "answer" });
      return { ...(await streamCompletion(safe, base, { thinking: m.thinking, maxTokens: m.maxTokens, model }, onEvent, controller.signal)), mode, draftMs: null };
    }
    onEvent({ type: "phase", phase: "draft" });
    const draft = await streamCompletion(safe, base, { thinking: m.thinking, maxTokens: m.maxTokens, model }, onEvent, controller.signal);
    onEvent({ type: "phase", phase: "verify" });
    const final = await streamCompletion(safe, [...base, { role: "assistant", content: draft.answer || "…" }, { role: "user", content: VERIFY_PROMPT }], { thinking: m.thinking, maxTokens: m.maxTokens, model }, onEvent, controller.signal);
    return { ...final, elapsedMs: draft.elapsedMs + final.elapsedMs, firstTokenMs: draft.firstTokenMs, mode, draftMs: draft.elapsedMs };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}

export const isChatMode = (v: unknown): v is ChatMode => v === "fast" || v === "think" || v === "deep";
