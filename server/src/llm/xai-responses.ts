import { createHash } from "node:crypto";
import { cacheLayout } from "./cachelayout.js";
import { OpenAiCompatProvider, type OpenAiCompatOptions } from "./openai-compat.js";
import { toolsForCall } from "./toolsearch.js";
import { isContextTooLong, isTransientStatus, ProviderError, retryAfterOf, type Block, type ChatMessage, type Effort, type StopReason, type TurnRequest, type TurnResult } from "./types.js";

type ObjectValue = Record<string, unknown>;
const object = (v: unknown): ObjectValue | null => v !== null && typeof v === "object" && !Array.isArray(v) ? v as ObjectValue : null;
const array = (v: unknown): unknown[] => Array.isArray(v) ? v : [];
const string = (v: unknown): string => typeof v === "string" ? v : "";
const amount = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+(?:\.\d+)?$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
const NO_IMAGE = "[An image was here; this model does not read images.]";
const WIRE = "xai.responses.v1";
// These are completed server-side items, never requests for our tool executor to run again.
const SERVER_ITEMS = new Set(["reasoning", "web_search_call", "x_search_call", "code_execution_call", "code_interpreter_call"]);

/** Only documented public endpoints are auto-upgraded; an arbitrary OpenAI-compatible proxy keeps its own wire. */
export function isXaiResponsesEndpoint(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return u.protocol === "https:" && !u.username && !u.password && !u.search && !u.hash
      && ["api.x.ai", "us.api.x.ai"].includes(u.hostname) && u.port === "" && u.pathname.replace(/\/+$/, "") === "/v1";
  } catch { return false; }
}

/** Explicit rollback for older gateways: no automatic retry on a different endpoint (which could bill twice). */
export function createXaiProvider(options: OpenAiCompatOptions, mode = process.env.XAI_API_MODE ?? "responses"): OpenAiCompatProvider {
  if (mode === "chat-completions") return new OpenAiCompatProvider(options);
  if (mode !== "responses") throw new Error("XAI_API_MODE must be responses or chat-completions");
  return new XaiResponsesProvider(options);
}

/** App's 'max' means the highest documented effort, not an undocumented API value. */
function reasoningEffort(model: string, effort: Effort): string {
  const value = effort === "max" ? "xhigh" : effort;
  if (/^grok-4\.3(?:-|$)/.test(model) && (value === "high" || value === "xhigh")) return "medium";
  if (/^grok-4\.5(?:-|$)/.test(model) && value === "xhigh") return "high";
  return value;
}

function inputFor(messages: ChatMessage[], providerId: string, endpoint: string, images: boolean): ObjectValue[] {
  const out: ObjectValue[] = [];
  for (const message of messages) {
    let parts: ObjectValue[] = [];
    const flush = () => {
      if (!parts.length) return;
      // Assistant text uses the API's easy-message form. Images belong to user/tool input messages.
      out.push({ role: message.role, content: message.role === "assistant" ? parts.map((p) => string(p.text)).join("") : parts });
      parts = [];
    };
    for (const block of message.content) {
      if (block.type === "text") parts.push({ type: "input_text", text: block.text });
      else if (block.type === "image") parts.push(images && message.role === "user"
        ? { type: "input_image", image_url: `data:${block.mediaType};base64,${block.data}` }
        : { type: "input_text", text: NO_IMAGE });
      else if (block.type === "tool_use" && message.role === "assistant") {
        flush();
        out.push({ type: "function_call", call_id: block.id, name: block.name, arguments: JSON.stringify(block.input) });
      } else if (block.type === "tool_result" && message.role === "user") {
        flush();
        const text = block.content.filter((b) => b.type === "text").map((b) => b.text).join("\n");
        out.push({ type: "function_call_output", call_id: block.toolUseId, output: (block.isError ? "ERROR: " : "") + (text || "(no text output)") });
        const pictures = block.content.filter((b) => b.type === "image");
        if (pictures.length) out.push({ role: "user", content: [
          { type: "input_text", text: `Image output of tool call ${block.toolUseId}:` },
          ...pictures.map((b) => images ? { type: "input_image", image_url: `data:${b.mediaType};base64,${b.data}` } : { type: "input_text", text: NO_IMAGE }),
        ] });
      } else if (block.type === "opaque" && message.role === "assistant" && block.provider === providerId) {
        const saved = object(block.raw), item = object(saved?.item);
        // Do not send another provider's/endpoint's ciphertext, legacy reasoning_content, or arbitrary input items.
        if (saved?.wire === WIRE && saved.endpoint === endpoint && item && SERVER_ITEMS.has(string(item.type))) {
          flush();
          out.push(item);
        }
      }
    }
    flush();
  }
  return out;
}

function apiError(label: string, value: unknown, status?: number, retryAfterMs?: number | null): ProviderError {
  const error = object(value);
  const code = string(error?.code) || string(error?.type);
  const detail = (string(error?.message) || string(value) || code || "The provider returned an error.").slice(0, 400);
  if (isContextTooLong(status, `${code} ${detail}`)) return new ProviderError(`${label}: request exceeds the model context (${detail})`, { status, transient: false, code: "context_length" });
  return new ProviderError(`${label}${status ? ` API error ${status}` : " stream error"}: ${detail}`, {
    status, retryAfterMs, transient: isTransientStatus(status) || /^(rate_limit_exceeded|rate_limit_error|server_error|overloaded_error|temporarily_unavailable)$/.test(code),
  });
}

/**
 * xAI's documented Responses wire (checked 2026-11-29):
 * https://docs.x.ai/developers/model-capabilities/text/streaming
 * https://docs.x.ai/developers/model-capabilities/text/reasoning
 * https://docs.x.ai/developers/tools/function-calling
 * https://docs.x.ai/developers/cost-tracking
 *
 * Stateless, store:false: application history owns persistence. Ciphertext is echoed unchanged only to this
 * provider and endpoint. postOwn/baseUrl/readsImages are inherited so native search and user-key guards still work.
 */
export class XaiResponsesProvider extends OpenAiCompatProvider {
  constructor(private readonly responseOptions: OpenAiCompatOptions) { super(responseOptions); }

  override async runTurn(req: TurnRequest): Promise<TurnResult> {
    req.signal?.throwIfAborted();
    if (!this.available()) throw new ProviderError(`${this.label}: no API key configured`, { status: 401, transient: false });
    const laid = cacheLayout(req.system, req.messages);
    const tools = toolsForCall(req.tools, req.messages);
    const endpoint = this.baseUrl.replace(/\/+$/, "");
    const body: ObjectValue = {
      model: req.model, stream: true, store: false,
      input: [{ role: "system", content: laid.system }, ...inputFor(laid.messages, this.id, endpoint, this.readsImages(req.model))],
      reasoning: { effort: reasoningEffort(req.model, req.effort) },
      include: ["reasoning.encrypted_content"],
      // A routing hint, never a memory identifier or authorization boundary. No plaintext user data in the key.
      prompt_cache_key: `sklubot-${createHash("sha256").update(this.id).update(endpoint).update(laid.system).update(JSON.stringify(laid.messages[0] ?? {})).digest("hex").slice(0, 40)}`,
    };
    const wireTools: ObjectValue[] = tools.map((t) => ({ type: "function", name: t.name, description: t.description, parameters: t.inputSchema }));
    if (req.webSearch) wireTools.push({ type: "web_search" });
    if (wireTools.length) body.tools = wireTools;
    if (req.maxTokens !== undefined) {
      if (!Number.isSafeInteger(req.maxTokens) || req.maxTokens <= 0) throw new ProviderError(`${this.label}: maxTokens must be a positive integer`, { transient: false });
      body.max_output_tokens = req.maxTokens;
    }

    let response: Response;
    try { response = await this.postOwn("responses", body, req.signal); }
    catch (err) {
      req.signal?.throwIfAborted();
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(`${this.label} could not be reached: ${(err as Error)?.message ?? "network error"}`, { transient: true });
    }
    req.onActivity?.();
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      req.signal?.throwIfAborted();
      const custom = this.responseOptions.httpError?.(response.status, detail.slice(0, 400), retryAfterOf(response.headers));
      if (custom) throw custom;
      let error: unknown = detail;
      try { const parsed = object(JSON.parse(detail)); error = parsed?.error ?? parsed ?? detail; } catch { /* plain HTTP error */ }
      throw apiError(this.label, error, response.status, retryAfterOf(response.headers));
    }
    if (!response.body) throw new ProviderError(`${this.label}: empty response stream`, { transient: true });

    const reader = response.body.getReader();
    const abort = () => { void reader.cancel().catch(() => {}); };
    req.signal?.addEventListener("abort", abort, { once: true });
    const output = new Map<number, ObjectValue>();
    const texts = new Map<string, string>();
    const started = new Set<string>();
    const sources = new Map<string, { url: string; title?: string }>();
    let emitted = "", terminal: ObjectValue | null = null, terminalType = "";
    const addSource = (raw: unknown) => {
      const source = object(raw);
      try {
        const url = new URL(string(source?.url));
        if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
        const old = sources.get(url.href), title = string(source?.title);
        if (!old || (!old.title && title)) sources.set(url.href, { url: url.href, ...(title ? { title } : {}) });
      } catch { /* invalid/untrusted citation URL */ }
    };
    const annotation = (value: unknown) => {
      const a = object(value);
      if (a?.type === "url_citation") addSource(a.url ? a : a.url_citation);
    };
    const startCall = (item: ObjectValue) => {
      const id = string(item.call_id), name = string(item.name);
      if (item.type === "function_call" && id && name && !started.has(id)) { started.add(id); req.onToolStart?.(id, name); }
    };
    const frame = (raw: string, eventName: string) => {
      if (!raw || raw === "[DONE]") return; // [DONE] alone does NOT establish a successful Responses completion.
      let event: ObjectValue | null;
      try { event = object(JSON.parse(raw)); } catch { throw new ProviderError(`${this.label}: malformed event stream`, { transient: true }); }
      if (!event) throw new ProviderError(`${this.label}: malformed event stream`, { transient: true });
      const type = string(event.type) || eventName;
      const index = typeof event.output_index === "number" ? event.output_index : 0;
      if (type === "error" || type === "response.failed") throw apiError(this.label, event.error ?? object(event.response)?.error ?? event);
      if (["response.completed", "response.incomplete", "response.cancelled"].includes(type)) {
        terminal = object(event.response);
        if (!terminal) throw new ProviderError(`${this.label}: missing final response`, { transient: true });
        terminalType = type;
      } else if (type === "response.output_item.added" || type === "response.output_item.done") {
        const item = object(event.item);
        if (item) { output.set(index, item); startCall(item); }
      } else if (type === "response.output_text.delta" || type === "response.refusal.delta") {
        const delta = string(event.delta);
        const key = `${index}:${event.content_index ?? 0}`;
        texts.set(key, (texts.get(key) ?? "") + delta);
        emitted += delta;
        if (delta) req.onText?.(delta);
      } else if (type === "response.output_text.done" || type === "response.refusal.done") {
        texts.set(`${index}:${event.content_index ?? 0}`, string(event.text ?? event.refusal));
      } else if (type === "response.reasoning_summary_text.delta") {
        // Only the provider's public summary; never reasoning_content, encrypted_content, or raw reasoning events.
        const delta = string(event.delta);
        if (delta) req.onReasoning?.(delta);
      } else if (type === "response.function_call_arguments.delta" || type === "response.function_call_arguments.done") {
        const item = output.get(index);
        if (item?.type === "function_call") output.set(index, { ...item, arguments: type.endsWith(".delta") ? string(item.arguments) + string(event.delta) : string(event.arguments) });
      } else if (type === "response.output_text.annotation.added") annotation(event.annotation);
    };

    let buffer = "", eventName = "", data: string[] = [];
    const line = (value: string) => {
      if (!value) {
        if (data.length) frame(data.join("\n"), eventName);
        eventName = ""; data = [];
      } else if (value.startsWith("data:")) data.push(value.slice(5).replace(/^ /, ""));
      else if (value.startsWith("event:")) eventName = value.slice(6).trim();
      // SSE comments, ids and retry hints do not contain model output.
    };
    const decoder = new TextDecoder();
    try {
      req.signal?.throwIfAborted();
      while (!terminal) {
        const chunk = await reader.read();
        req.signal?.throwIfAborted();
        if (chunk.done) {
          buffer += decoder.decode();
          if (buffer) line(buffer.replace(/\r$/, ""));
          line("");
          break;
        }
        req.onActivity?.();
        buffer += decoder.decode(chunk.value, { stream: true });
        let newline: number;
        while (!terminal && (newline = buffer.indexOf("\n")) >= 0) {
          const next = buffer.slice(0, newline).replace(/\r$/, "");
          buffer = buffer.slice(newline + 1);
          line(next);
        }
      }
    } catch (err) {
      req.signal?.throwIfAborted();
      if (err instanceof ProviderError) throw err;
      throw new ProviderError(`${this.label}: response stream was interrupted`, { transient: true });
    } finally {
      req.signal?.removeEventListener("abort", abort);
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
    req.signal?.throwIfAborted();
    if (!terminal) throw new ProviderError(`${this.label}: response stream ended before completion`, { transient: true });
    // Assigned by the SSE frame callback; TypeScript cannot infer closure mutations across await reader.read().
    const final = terminal as ObjectValue;
    if (final.status === "failed" || final.error) throw apiError(this.label, final.error);
    if (terminalType === "response.cancelled" || final.status === "cancelled") throw new ProviderError(`${this.label}: response was cancelled by the provider`, { transient: true });
    let stopReason: StopReason = "end";
    if (terminalType === "response.incomplete" || final.status === "incomplete") {
      const reason = string(object(final.incomplete_details)?.reason);
      if (reason === "max_output_tokens" || reason === "max_tokens") stopReason = "max_tokens";
      else if (reason === "content_filter" || reason === "safety") stopReason = "refusal";
      else throw new ProviderError(`${this.label}: incomplete response (${reason || "unknown reason"})`, { transient: false });
    }
    const items = Array.isArray(final.output) ? final.output : [...output.entries()].sort(([a], [b]) => a - b).map(([, item]) => item);
    const content: Block[] = [];
    const calls = new Set<string>();
    for (const value of items) {
      const item = object(value);
      if (!item) continue;
      if (item.type === "message") {
        for (const rawPart of array(item.content)) {
          const part = object(rawPart);
          if (part?.type === "output_text" && typeof part.text === "string") content.push({ type: "text", text: part.text });
          else if (part?.type === "refusal") {
            stopReason = "refusal";
            if (typeof part.refusal === "string") content.push({ type: "text", text: part.refusal });
          }
          for (const a of array(part?.annotations)) annotation(a);
        }
      } else if (item.type === "function_call" && stopReason === "end") {
        const id = string(item.call_id), name = string(item.name);
        let input: ObjectValue | null = null;
        try { input = object(JSON.parse(string(item.arguments))); } catch { /* reject partial arguments */ }
        if (!id || !name || !input || calls.has(id) || (item.status && item.status !== "completed"))
          throw new ProviderError(`${this.label}: invalid or unfinished function call`, { transient: false });
        calls.add(id);
        startCall(item);
        content.push({ type: "tool_use", id, name, input });
      } else if (SERVER_ITEMS.has(string(item.type))) {
        content.push({ type: "opaque", provider: this.id, raw: { wire: WIRE, endpoint, item } });
        for (const source of array(object(item.action)?.sources)) addSource(source);
      }
    }
    // If an incomplete/refused response also contains a call, no client-side effect may run from it.
    if (stopReason === "refusal" || stopReason === "max_tokens") {
      for (let i = content.length - 1; i >= 0; i--) if (content[i].type === "tool_use") content.splice(i, 1);
    }
    let finalText = content.filter((b) => b.type === "text").map((b) => b.text).join("");
    // Some compatible deployments put complete items in .done events and omit output in the terminal event.
    if (!finalText && !Array.isArray(final.output) && texts.size) {
      finalText = [...texts.values()].join("");
      content.push({ type: "text", text: finalText });
    }
    if (!finalText.startsWith(emitted)) throw new ProviderError(`${this.label}: final text did not match the response stream`, { transient: true });
    if (finalText.length > emitted.length) req.onText?.(finalText.slice(emitted.length));
    for (const source of array(final.citations)) addSource(typeof source === "string" ? { url: source } : source);
    const u = object(final.usage);
    const usage: TurnResult["usage"] = {
      inputTokens: amount(u?.input_tokens) ?? 0,
      outputTokens: amount(u?.output_tokens) ?? 0,
      cachedTokens: amount(object(u?.input_tokens_details)?.cached_tokens) ?? 0,
    };
    const ticks = amount(u?.cost_in_usd_ticks);
    if (ticks !== undefined) usage.costUsd = ticks / 10_000_000_000;
    if (stopReason === "end" && calls.size) stopReason = "tool_use";
    return { content, stopReason, usage, model: string(final.model) || req.model, sources: [...sources.values()],
      ...(stopReason === "refusal" ? { detail: "The model declined this request." } : {}) };
  }
}
