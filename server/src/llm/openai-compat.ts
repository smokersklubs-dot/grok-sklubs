import { cacheLayout } from "./cachelayout.js";
import { isXaiBaseUrl, xaiConvId, xaiEffort } from "./xai.js";
import { toolsForCall } from "./toolsearch.js";
import { ThinkSplitter } from "./thinktags.js";
import { isOutputLimitTooLarge, outputTokensFor } from "./outputlimits.js";
import { repairJson } from "./jsonrepair.js"; import { ANSWER_BYTES, firstJson, firstText, PAGE_BYTES } from "../textdecode.js";
import { isContentFiltered, isContextTooLong, isTransientStatus, ProviderError, requestIdOf, retryAfterOf, withRequestId, type Block, type ChatMessage, type LlmProvider, type StopReason, type TurnRequest, type TurnResult } from "./types.js";

interface WireMessage {
  role: "system" | "user" | "assistant" | "tool";
  content?: unknown;
  tool_calls?: Array<{ id: string; type: "function"; function: { name: string; arguments: string } }>;
  tool_call_id?: string;
  reasoning_content?: string;
}

/** How a provider's own reasoning travels in its history (see OpenAiCompatOptions.echoReasoning). */
interface WireOpts { providerId: string; echoReasoning: boolean; images: boolean }

const NO_IMAGE = "[An image was here; this model does not read images.]";
const validTokens = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

function toWire(system: string, messages: ChatMessage[], o: WireOpts = { providerId: "", echoReasoning: false, images: true }): WireMessage[] {
  const out: WireMessage[] = [{ role: "system", content: system }];
  for (const m of messages) {
    if (m.role === "assistant") {
      const text = m.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("");
      const calls = m.content.filter((b) => b.type === "tool_use") as Extract<Block, { type: "tool_use" }>[];
      const msg: WireMessage = { role: "assistant", content: text || null };
      if (o.echoReasoning) {
        // This provider's own reasoning goes back as it came; a reply written by another model gets an empty one.
        const mine = m.content.find((b) => b.type === "opaque" && b.provider === o.providerId) as Extract<Block, { type: "opaque" }> | undefined;
        const raw = mine?.raw as { reasoning_content?: unknown } | undefined;
        msg.reasoning_content = typeof raw?.reasoning_content === "string" ? raw.reasoning_content : "";
      }
      if (calls.length)
        msg.tool_calls = calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.input) } }));
      out.push(msg);
      continue;
    }
    const parts: unknown[] = [];
    const followUpImages: unknown[] = [];
    for (const b of m.content) {
      if (b.type === "tool_result") {
        const text = b.content.filter((c) => c.type === "text").map((c) => (c as { text: string }).text).join("\n");
        out.push({ role: "tool", tool_call_id: b.toolUseId, content: (b.isError ? "ERROR: " : "") + (text || "(no text output)") });
        // Tool messages are text-only on this wire format; images follow as a user message.
        for (const c of b.content)
          if (c.type === "image" && !o.images) out.push({ role: "user", content: NO_IMAGE });
          else if (c.type === "image") followUpImages.push({ type: "image_url", image_url: { url: `data:${c.mediaType};base64,${c.data}` } });
      } else if (b.type === "text") parts.push({ type: "text", text: b.text });
      else if (b.type === "image" && !o.images) parts.push({ type: "text", text: NO_IMAGE });
      else if (b.type === "image") parts.push({ type: "image_url", image_url: { url: `data:${b.mediaType};base64,${b.data}` } });
    }
    if (followUpImages.length) out.push({ role: "user", content: [{ type: "text", text: "Image output of the previous tool call:" }, ...followUpImages] });
    if (parts.length) out.push({ role: "user", content: parts });
  }
  return out;
}

export interface OpenAiCompatOptions {
  id: string;
  label: string;
  baseUrl: string;
  apiKeyEnv: string;
  models: string[];
  /** Whether the endpoint understands a reasoning-effort hint. */
  sendsEffort?: boolean;
  /** Output limit field. Defaults to max_completion_tokens on api.openai.com, max_tokens elsewhere. */
  maxTokensField?: "max_tokens" | "max_completion_tokens";
  /**
   * The most this endpoint serves in one answer (freellmapi.ts: the free relay's 8 192). A larger request is held
   * to it here, after extraBody, so no caller can lift it by asking for more (llm/outputlimits.ts).
   */
  maxOutputTokens?: number;
  /** The key, when it does not come from an environment variable (a provider the user set up; apimodels.ts). */
  apiKey?: () => string | null;
  /** How requests go out: a user-chosen address goes through the outbound guard (net.ts guardedFetch). */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  /**
   * The endpoint streams its reasoning as `reasoning_content` and wants it back on every assistant message once tools
   * are in play: DeepSeek — "the reasoning_content must be fully passed back to the API in all subsequent requests",
   * else a 400 (https://api-docs.deepseek.com/guides/thinking_mode). Replies by another model carry an empty one (the
   * same technique as deepseek-harness packages/llm/llm-pi-ai/src/catalog.ts
   * `requiresReasoningContentOnAssistantMessages`, MIT, Copyright (c) 2026 DeepSeek).
   */
  echoReasoning?: boolean;
  /** False for a model that does not read images: pictures are replaced by a short note. */
  images?: boolean;
  /** Per model, when the provider knows which of its models read images (OpenRouter's catalog); else `images`. */
  imagesFor?: (model: string) => boolean | undefined;
  /** Extra request headers (OpenRouter's app attribution: HTTP-Referer, X-OpenRouter-Title). */
  headers?: Record<string, string>;
  /** The endpoint reports each call's cost in `usage.cost` (OpenRouter): it is recorded instead of our price list. */
  reportsCost?: boolean;
  /** Models included at no token charge on this connection. */
  freeTrialModels?: readonly string[];
  /** Extra fields of the request body (freemodels.ts: OpenRouter's `models` list of free models only, `provider` privacy). */
  extraBody?: (req: TurnRequest, hasTools: boolean) => Record<string, unknown> | undefined;
  /** A provider's own reading of a failed call (OpenRouter's 402: out of credit); null leaves the generic error. */
  httpError?: (status: number, detail: string, retryAfterMs: number | null) => ProviderError | null;
}

/** Any endpoint speaking the widely adopted chat-completions wire format (xAI, OpenAI, local servers…). */
export class OpenAiCompatProvider implements LlmProvider {
  readonly id: string;
  readonly label: string;
  readonly models: string[];
  constructor(private opts: OpenAiCompatOptions) {
    this.id = opts.id;
    this.label = opts.label;
    this.models = opts.models;
  }

  available(): boolean {
    return Boolean(this.key());
  }

  private key(): string | null {
    return this.opts.apiKey ? this.opts.apiKey() : process.env[this.opts.apiKeyEnv] ?? null;
  }

  /**
   * A POST with this provider's own key, to a path on its own origin only (nativesearch.ts: the provider's documented
   * search features). The key never leaves this class and never goes to another host.
   */
  async postOwn(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
    const key = this.key();
    if (!key) throw new Error(`${this.label}: no key`);
    const base = new URL(`${this.opts.baseUrl.replace(/(?<!\/)\/+$/, "")}/`);
    const url = new URL(path, path.startsWith("/") ? base.origin : base);
    if (url.origin !== base.origin) throw new Error(`${this.label}: refused, not its own address`);
    return (this.opts.fetch ?? fetch)(url.toString(), { method: "POST", headers: { ...this.opts.headers, "content-type": "application/json", authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal });
  }

  /** Whether this model reads images (imagetext.ts reads pictures for one that does not). */
  readsImages(model: string): boolean { return this.opts.imagesFor?.(model) ?? this.opts.images !== false; }

  /** The endpoint's address (L71: which embeddings model it offers is decided from its host, agent/semantic.ts). */
  get baseUrl(): string { return this.opts.baseUrl; }

  /**
   * L71 « Mémoire par le sens »: turns texts into vectors with the endpoint's embeddings API, POST {base}/embeddings with
   * { model, input: [texts] }, answer { data: [{ index, embedding }], usage: { prompt_tokens } } — OpenAI
   * (https://platform.openai.com/docs/api-reference/embeddings/create) and Mistral (https://docs.mistral.ai/api/#tag/embeddings)
   * use this same shape. Only called when the account's owner switched the option on.
   */
  async embed(model: string, input: string[], signal?: AbortSignal): Promise<{ vectors: number[][]; inputTokens: number }> {
    const key = this.key();
    if (!key) throw new Error(`${this.label}: no key`);
    const res = await (this.opts.fetch ?? fetch)(`${this.opts.baseUrl.replace(/\/$/, "")}/embeddings`, {
      method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${key}`, ...(this.opts.headers ?? {}) },
      body: JSON.stringify({ model, input }), signal: signal ?? AbortSignal.timeout(30_000),
    });
    if (!res.ok) throw new Error(`${this.label} embeddings: HTTP ${res.status}`);
    const json = (await firstJson(res, ANSWER_BYTES)) as { data?: { index?: number; embedding?: number[] }[]; usage?: { prompt_tokens?: number } };
    const data = [...(json.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (data.length !== input.length || data.some((d) => !Array.isArray(d.embedding))) throw new Error(`${this.label} embeddings: unexpected answer`);
    return { vectors: data.map((d) => d.embedding as number[]), inputTokens: json.usage?.prompt_tokens ?? 0 };
  }

  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (req.maxTokens !== undefined && (!Number.isSafeInteger(req.maxTokens) || req.maxTokens <= 0))
      throw new Error(`${this.label}: maxTokens must be a positive safe integer`);
    // Every call carries an output limit (llm/outputlimits.ts): the caller's own, else the thinking level's,
    // held to what this endpoint serves. A model whose own maximum is smaller refuses with a 400 naming the
    // limit; that is mechanical, not a failure of the model, so the same call goes again with half the limit
    // (down to 1 024) instead of failing the turn or wasting a backup model. Never once an answer has started,
    // and never on a single-attempt call (evaluation), which must see the refusal as it is.
    let cap = outputTokensFor(req, this.opts.maxOutputTokens);
    for (let halving = 0; ; halving++) {
      let started = false;
      const mark = () => { started = true; };
      try {
        return await this.runTurnOnce({
          ...req, maxTokens: cap,
          onText: (d) => { mark(); req.onText?.(d); },
          onReasoning: (d) => { mark(); req.onReasoning?.(d); },
          onToolStart: (id, name) => { mark(); req.onToolStart?.(id, name); },
        });
      } catch (err) {
        const tooLarge = err instanceof ProviderError && isOutputLimitTooLarge(err.status, err.message);
        if (!tooLarge || started || req.singleAttempt || req.signal?.aborted || cap <= 1024 || halving >= 4) throw err;
        cap = Math.max(1024, Math.floor(cap / 2));
      }
    }
  }

  private async runTurnOnce(req: TurnRequest): Promise<TurnResult> {
    // L57: fixed system prompt first, the turn's changing context with the turn's message — OpenAI caches the longest
    // unchanged prefix by itself (platform.openai.com/docs/guides/prompt-caching; no parameter is sent). Tool search:
    // the core tools plus those loaded this turn (llm/toolsearch.ts; no documented deferred loading on this API).
    const laid = cacheLayout(req.system, req.messages);
    const tools = toolsForCall(req.tools, req.messages);
    const body: Record<string, unknown> = {
      model: req.model,
      stream: true,
      stream_options: { include_usage: true },
      messages: toWire(laid.system, laid.messages, { providerId: this.id, echoReasoning: !!this.opts.echoReasoning, images: this.opts.imagesFor?.(req.model) ?? this.opts.images !== false }),
    };
    if (tools.length) {
      body.tools = tools.map((t) => ({ type: "function", function: {
        name: t.name, description: t.description, parameters: t.inputSchema,
      } }));
    }
    Object.assign(body, this.opts.extraBody?.(req, tools.length > 0) ?? {});
    if (req.maxTokens !== undefined) { // always set by runTurn above (llm/outputlimits.ts)
      // OpenAI's current Chat Completions limit includes output and reasoning tokens. Other compatible endpoints
      // commonly use max_tokens; an embedder can select the field explicitly. Apply last: extras must not lift a cap.
      // https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create
      let field = this.opts.maxTokensField ?? "max_tokens";
      if (!this.opts.maxTokensField) {
        try { if (new URL(this.opts.baseUrl).hostname === "api.openai.com") field = "max_completion_tokens"; }
        catch { /* Leave address validation to the transport, as before. */ }
      }
      delete body.max_tokens;
      delete body.max_completion_tokens;
      body[field] = req.maxTokens;
    }
    // The thinking level (« Niveau de réflexion ») must reach the model or the setting does nothing: Anthropic
    // and xAI already receive it, OpenAI's reasoning models take `reasoning_effort` (low/medium/high on Chat
    // Completions) — sent only to api.openai.com and only for those models, since a plain chat model or an
    // unknown compatible endpoint may refuse the field. xhigh/max ride at "high", OpenAI's deepest documented
    // level here. An embedder that knows its endpoint understands it sets sendsEffort instead.
    const openAiReasoning = (() => {
      try { return new URL(this.opts.baseUrl).hostname === "api.openai.com"; } catch { return false; }
    })() && /^(?:gpt-5|o[1-9])(?:[.-]|$)/.test(req.model);
    if (this.opts.sendsEffort || openAiReasoning) body.reasoning_effort = req.effort === "low" ? "low" : req.effort === "medium" ? "medium" : "high";
    // xAI (llm/xai.ts): its own effort levels per model, and one conversation id so its prompt cache hits reliably.
    const xai = isXaiBaseUrl(this.opts.baseUrl);
    const xaiLevel = xai ? xaiEffort(req.model, req.effort) : undefined;
    if (xaiLevel) body.reasoning_effort = xaiLevel;
    const convId = xai ? xaiConvId(req.conversationKey) : undefined;

    let res: Response;
    try {
      res = await (this.opts.fetch ?? fetch)(`${this.opts.baseUrl.replace(/\/$/, "")}/chat/completions`, {
        method: "POST",
        headers: { ...this.opts.headers, ...(convId ? { "x-grok-conv-id": convId } : {}), "content-type": "application/json", ...(this.key() ? { authorization: `Bearer ${this.key()}` } : {}) },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (err) {
      if (req.signal?.aborted) throw err;
      // The request never got an answer (DNS, refused, reset, timeout): worth another try.
      throw new ProviderError(`${this.label} could not be reached: ${(err as Error)?.message ?? err}`, { transient: true });
    }
    req.onActivity?.(); // the answer has started (its headers are in)
    if (!res.ok || !res.body) {
      const detail = (await firstText(res).catch(() => "")).slice(0, 400);
      const own = this.opts.httpError?.(res.status, detail, retryAfterOf(res.headers));
      if (own) throw own;
      if (isContextTooLong(res.status, detail)) throw new ProviderError(`${this.label}: the request is too long for the model (${detail})`, { status: res.status, transient: false, code: "context_length" });
      const rid = requestIdOf(res.headers);
      if (isContentFiltered(res.status, detail)) throw new ProviderError(`${this.label} API error ${res.status}${withRequestId(rid)}: ${detail}`, { status: res.status, transient: false, code: "content_filter", requestId: rid });
      throw new ProviderError(`${this.label} API error ${res.status}${withRequestId(rid)}: ${detail}`, { status: res.status, transient: isTransientStatus(res.status), retryAfterMs: retryAfterOf(res.headers), requestId: rid });
    }

    // A JSON completion or an HTML proxy page is not the SSE response we requested.
    // Cancel it before reading private response data; compatible streams may omit their content type.
    const contentType = (res.headers.get("content-type") ?? "").split(";", 1)[0].trim().toLowerCase();
    if (contentType === "application/json" || contentType.endsWith("+json") || contentType === "text/html" || contentType === "application/xhtml+xml") {
      await res.body.cancel().catch(() => {});
      throw new ProviderError(`${this.label}: expected a streaming response, but the provider returned JSON or HTML.`, { transient: false });
    }
    const answerStream = res.body;

    let reasoning = "";
    // Reasoning written inline as <think>…</think> by open models goes to the reasoning view, never to the reply (thinktags.ts).
    const split = new ThinkSplitter(req.onText, (d) => { reasoning += d; req.onReasoning?.(d); });
    let finish = "";
    const calls = new Map<number, { id: string; name: string; args: string }>();
    const usage: TurnResult["usage"] = { inputTokens: 0, outputTokens: 0, cachedTokens: 0 };
    let hasTokenUsage = false;
    let sawChoice = false;
    const decoder = new TextDecoder();
    // Whatever the address the person gave sends: one event may hold a picture, the words kept stay far below that.
    let buffer = "", kept = 0;
    for await (const chunk of answerStream as unknown as AsyncIterable<Uint8Array>) {
      req.onActivity?.();
      const more = decoder.decode(chunk, { stream: true });
      buffer += more;
      if (buffer.length > ANSWER_BYTES || kept > PAGE_BYTES) throw new ProviderError(`${this.label}: the answer is too long.`, { transient: false });
      if (!more.includes("\n")) continue;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, nl).trim();
        buffer = buffer.slice(nl + 1);
        if (!line.startsWith("data:")) continue;
        const payload = line.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        let evt: any;
        try { evt = JSON.parse(payload); } catch { continue; }
        if (!evt || typeof evt !== "object" || Array.isArray(evt)) continue;
        if (evt.usage) {
          const input = evt.usage.prompt_tokens, output = evt.usage.completion_tokens;
          // DeepSeek also reports it as prompt_cache_hit_tokens (https://api-docs.deepseek.com/api/create-chat-completion).
          const cached = evt.usage.prompt_tokens_details?.cached_tokens ?? evt.usage.prompt_cache_hit_tokens ?? 0;
          const complete = validTokens(input) && validTokens(output) && validTokens(cached) && cached <= input;
          // A cost-only event must not erase a preceding complete token report. Partial data stays explicitly unknown.
          if (complete || !hasTokenUsage) {
            usage.inputTokens = validTokens(input) ? input : 0;
            usage.outputTokens = validTokens(output) ? output : 0;
            usage.cachedTokens = validTokens(cached) && cached <= usage.inputTokens ? cached : 0;
            hasTokenUsage ||= complete;
          }
          if (complete) req.onUsage?.(usage);
          // OpenRouter: `usage.cost`, "Cost of the completion" in USD (openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion).
          if (this.opts.reportsCost && typeof evt.usage.cost === "number" && Number.isFinite(evt.usage.cost) && evt.usage.cost >= 0) usage.costUsd = evt.usage.cost;
        }
        // An error after the stream started (OpenRouter: `error` with `finish_reason: "error"`, e.g. a 429 mid-stream —
        // https://openrouter.ai/docs/api-reference/limits.md#mid-stream-rate-limits): a failed call, not an empty answer.
        if (evt.error && typeof evt.error === "object") { const st = Number(evt.error.code); throw new ProviderError(`${this.label} API error ${Number.isFinite(st) ? st : "?"}: ${String(evt.error.message ?? "").slice(0, 300)}`, { status: Number.isFinite(st) ? st : undefined, transient: Number.isFinite(st) ? isTransientStatus(st) : true }); }
        const choice = evt.choices?.[0];
        if (!choice || typeof choice !== "object" || Array.isArray(choice)) continue;
        const validDelta = choice.delta && typeof choice.delta === "object" && !Array.isArray(choice.delta);
        if (!validDelta && !(typeof choice.finish_reason === "string" && choice.finish_reason)) continue;
        sawChoice = true;
        if (choice.finish_reason) finish = choice.finish_reason;
        const delta = choice.delta ?? {};
        kept += String(delta.content ?? "").length + String(delta.reasoning_content ?? "").length;
        if (typeof delta.reasoning_content === "string" && delta.reasoning_content) { reasoning += delta.reasoning_content; req.onReasoning?.(delta.reasoning_content); }
        if (typeof delta.content === "string" && delta.content) split.push(delta.content);
        for (const tc of delta.tool_calls ?? []) {
          const idx = tc.index ?? 0;
          kept += 100 + String(tc.function?.name ?? "").length + String(tc.function?.arguments ?? "").length;
          let cur = calls.get(idx);
          if (!cur) {
            cur = { id: tc.id ?? `call_${idx}_${Date.now()}`, name: "", args: "" };
            calls.set(idx, cur);
          }
          if (tc.id) cur.id = tc.id;
          if (tc.function?.name) {
            const first = !cur.name;
            cur.name += tc.function.name;
            if (first) req.onToolStart?.(cur.id, cur.name);
          }
          if (tc.function?.arguments) { cur.args += tc.function.arguments; req.onToolInput?.(String(tc.function.arguments).length); }
        }
      }
    }

    if (!sawChoice) throw new ProviderError(`${this.label}: no valid streaming response was received.`, { transient: true });
    split.end();
    const text = split.text;
    const content: Block[] = [];
    if (this.opts.echoReasoning) content.push({ type: "opaque", provider: this.id, raw: { reasoning_content: reasoning } });
    if (text) content.push({ type: "text", text });
    for (const c of calls.values()) {
      let input: Record<string, unknown>;
      try { input = c.args ? JSON.parse(c.args) : {}; } catch { input = repairJson(c.args) ?? { INVALID_JSON: c.args }; } // L75 (jsonrepair.ts)
      content.push({ type: "tool_use", id: c.id, name: c.name, input });
    }
    // A partial tool call must never hide a provider limit or refusal, even if its JSON can be repaired.
    const stopReason: StopReason = req.singleAttempt && !["stop", "tool_calls", "function_call", "length", "content_filter"].includes(finish) ? "pause"
      : finish === "length" ? "max_tokens" : finish === "content_filter" ? "refusal" : calls.size ? "tool_use" : "end";
    if (!hasTokenUsage) usage.unavailable = true;
    if (this.opts.freeTrialModels?.includes(req.model)) usage.freeTrial = true;
    return { content, stopReason, usage, model: req.model, detail: stopReason === "refusal" ? "The model declined this request." : undefined };
  }
}
