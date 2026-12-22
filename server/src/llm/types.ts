/** Provider-neutral conversation model. Blocks follow the shape most chat APIs converge on. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface TextBlock { type: "text"; text: string }
export interface ImageBlock { type: "image"; mediaType: string; data: string }
export interface ToolUseBlock { type: "tool_use"; id: string; name: string; input: Record<string, unknown> }
export interface ToolResultBlock {
  type: "tool_result";
  toolUseId: string;
  content: Array<TextBlock | ImageBlock>;
  isError?: boolean;
}
/** Provider-private payload (e.g. reasoning blocks) that must be echoed back verbatim within a turn. */
export interface OpaqueBlock { type: "opaque"; provider: string; raw: unknown }

export type Block = TextBlock | ImageBlock | ToolUseBlock | ToolResultBlock | OpaqueBlock;

export interface ChatMessage { role: "user" | "assistant"; content: Block[] }

export interface ToolSpec {
  name: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties?: boolean };
}

/** "pause" means the provider stopped mid-turn (e.g. a long hosted search) and expects the same turn to be continued. */
/** The provider terminated a structured side reply at its output limit. Never trust partial data. */
export class ModelOutputLimit extends Error {}

export type StopReason = "end" | "tool_use" | "max_tokens" | "refusal" | "pause";

/**
 * `via`: the id of the provider that served the call. Set only in hosted mode (hosted.ts tags the providers it hands out),
 * so the usage line can say who pays: the operator's keys or the customer's own.
 */
export interface TurnUsage { inputTokens: number; outputTokens: number; cachedTokens: number; via?: string;
  /** The provider did not report complete valid token counts. Numeric fields are partial counters, never a known total. */
  unavailable?: true;
  /** The call's cost in USD as the provider itself reported it (OpenRouter `usage.cost`), used instead of our price list. */
  costUsd?: number;
  /** Tokens of the model's reasoning, included in outputTokens (reported by the provider, or estimated: qwen-private.ts). */
  reasoningTokens?: number;
  /** How long the call took, in ms (llm/timeouts.ts measures every API call). */
  durationMs?: number;
  /** Counts of a call that ended before its result: what the provider had already reported, else an estimate (llm/timeouts.ts). */
  partial?: true;
  /** This call used an endpoint whose published trial has no token charge. */
  freeTrial?: boolean;
  /** The NAME of the key that paid for the call (providerkeys.ts key ring, freemodels.ts), never its value: the usage page's « Clé utilisée ». */
  key?: string }

export interface TurnResult {
  content: Block[];
  stopReason: StopReason;
  usage: TurnUsage;
  model: string;
  /** Human-readable detail when stopReason is refusal. */
  detail?: string;
  /** Web pages the answer drew on, when the provider reports them. */
  sources?: { url: string; title?: string }[];
}

export interface TurnRequest {
  /** Shipped procedure reserved for providers that clip the normal turn context. */
  methodBrief?: string;
  model: string;
  system: string;
  messages: ChatMessage[];
  tools: ToolSpec[];
  effort: Effort;
  maxTokens?: number;
  /** One provider attempt: disable internal key/model fallbacks and request-repair retries. */
  singleAttempt?: boolean;
  /** A health check (modelhealth.ts): a provider whose calls are rationed may answer it without spending one (freemodels.ts). */
  probe?: boolean;
  /** A ready free fallback can handle a rate-limited call instead of waiting on the same upstream. */
  freeRelay?: boolean;
  /** One stable id per conversation (bot and thread), for providers that cache by conversation (xAI: llm/xai.ts). */
  conversationKey?: string;
  /** Trusted application scheduler hint, not a model/tool argument. Central inference honors it. */
  executionPriority?: "interactive" | "background";
  /** The account having the conversation, for providers that route by account (qwen-private.ts: the owner's GPU). */
  userId?: string;
  /** Let the provider search the web itself, where it can. */
  webSearch?: boolean;
  signal?: AbortSignal;
  onText?: (delta: string) => void;
  onReasoning?: (delta: string) => void;
  /** Fired as soon as the model starts emitting a tool call (before arguments are complete). */
  onToolStart?: (id: string, name: string) => void;
  /** The characters of a tool call's arguments, as they arrive: only their number matters (llm/timeouts.ts). */
  onToolInput?: (chars: number) => void;
  /** Fired for anything at all received from the provider (headers, any byte or event): the call is alive (llm/timeouts.ts). */
  onActivity?: () => void;
  /** The token counts the provider gives before the end of the call, each time it does (cumulative). */
  onUsage?: (usage: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens">) => void;
  /** Fired once when the call ends without its result although an answer had started: what it had used by then (llm/timeouts.ts). */
  onCut?: (cut: CutCall) => void;
}

/** A call that ended without its result after its answer had started. */
export interface CutCall { providerId: string; model: string; usage: TurnUsage }

export interface LlmProvider {
  readonly id: string;
  readonly label: string;
  /** Models offered in the UI for this provider. First entry is the default. */
  readonly models: string[];
  available(): boolean;
  runTurn(req: TurnRequest): Promise<TurnResult>;
  /** Only these accounts may use this provider (absent: everyone the server allows). Such a provider is never an implicit choice. */
  allowedFor?(userId: string): boolean;
  /** An external free service the account has not agreed to yet (freeservice.ts): it answers nothing with this model. */
  awaitsAgreement?(model: string): boolean;
}

/** Minimal structural check of a tool input against its declared schema. Returns an error string or null. */
export function validateToolInput(spec: ToolSpec, input: unknown): string | null {
  if (!input || typeof input !== "object" || Array.isArray(input)) return "input must be a JSON object";
  const obj = input as Record<string, unknown>;
  for (const key of spec.inputSchema.required ?? []) {
    if (obj[key] === undefined || obj[key] === null) return `missing required field "${key}"`;
  }
  for (const [key, value] of Object.entries(obj)) {
    if (spec.inputSchema.additionalProperties === false && !Object.hasOwn(spec.inputSchema.properties, key)) {
      return `unexpected field "${key}"`;
    }
    const decl = spec.inputSchema.properties[key] as { type?: string } | undefined;
    if (!decl?.type) continue;
    const actual = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
    const ok =
      decl.type === actual ||
      (decl.type === "integer" && actual === "number" && Number.isInteger(value)) ||
      (decl.type === "number" && actual === "number");
    if (!ok) return `field "${key}" should be ${decl.type}, got ${actual}`;
  }
  return null;
}

/** Merges neighbouring messages of the same role so every provider sees strictly alternating turns. */
export function alternate(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (const m of messages) {
    const last = out[out.length - 1];
    if (last && last.role === m.role) out[out.length - 1] = { role: m.role, content: [...last.content, ...m.content] };
    else if (m.content.length) out.push(m);
  }
  return out;
}

/**
 * A failed model call, with what the turn needs to decide what to do next. `transient`: worth another try of the same
 * model (rate limit 429, overload 529/503, other 5xx, a network failure). `retryAfterMs`: the provider's own Retry-After
 * header, when it sent one. Anything else (bad credentials, unknown model, a rejected request) moves on to the next model.
 */
export class ProviderError extends Error {
  /** `code` "context_length": the request is longer than the model's context window (the turn compacts and tries once more); "timeout": cut on our side after too long a silence (llm/timeouts.ts). */
  /** "content_filter": the provider's own filter refused the request (failures.ts content_filtered). `requestId`: the provider's id for this call, for its support. */
  constructor(message: string, readonly opts: { status?: number; transient: boolean; retryAfterMs?: number | null; code?: "context_length" | "out_of_credit" | "timeout" | "content_filter"; requestId?: string | null } = { transient: false }) {
    super(message);
    this.name = "ProviderError";
  }
  get status() { return this.opts.status; }
  get transient() { return this.opts.transient; }
  get retryAfterMs() { return this.opts.retryAfterMs ?? null; }
  get code() { return this.opts.code ?? null; }
  get requestId() { return this.opts.requestId ?? null; }
}

/**
 * Error text that means "the request is longer than the context window". Anthropic: HTTP 400 invalid_request_error
 * "prompt is too long: N tokens > M maximum" (as reported by its users; the official error page lists the 400 type but
 * not this text) and HTTP 413 request_too_large "Request exceeds the maximum allowed number of bytes"
 * (platform.claude.com/docs/en/api/errors). OpenAI-compatible endpoints: error code "context_length_exceeded" and
 * "This model's maximum context length is N tokens…" (OpenAI; DeepSeek answers with the same wording).
 */
export const CONTEXT_TOO_LONG = /prompt is too long|context[_ ]length[_ ]exceeded|maximum context length|exceeds? (?:the )?(?:model'?s? )?context (?:window|limit|length)|input length and [`']?max_tokens[`']? exceed|request_too_large|request exceeds the maximum allowed number of bytes|too many (?:input )?tokens/i;
/** Whether a failed request's status and text say it was too long for the model. */
export const isContextTooLong = (status: number | undefined, text: string) => (status === 400 || status === 413 || status === undefined) && CONTEXT_TOO_LONG.test(text);

/** HTTP statuses that mean "try again shortly": too many requests, overloaded, and server-side failures. */
export const isTransientStatus = (status: number | undefined) => status === 408 || status === 409 || status === 429 || (!!status && status >= 500);

/**
 * Retry-After as milliseconds (RFC 9110 §10.2.3: either a number of seconds or an HTTP date). Null when absent or
 * unreadable. Also understands the `retry-after-ms` header some providers send.
 */
/**
 * The provider's own content filter refused the request (not the key). Seen as HTTP 403 with words about the content
 * ("Content violates usage guidelines", "moderation", "safety"), and as the Azure OpenAI / OpenAI error code
 * "content_filter" (https://learn.microsoft.com/azure/ai-services/openai/concepts/content-filter: `"code": "content_filter"`)
 * or "content_policy_violation" (OpenAI image errors). A 403 that talks about the key stays a key problem.
 */
const CONTENT_FILTER = /content[_ ]?(filter|policy|management policy|moderation)|content_policy_violation|violates (our |the )?(usage|content) (guidelines|polic)|moderation|safety[_ ](check|system|filter)|flagged (as|by|for)|SAFETY_CHECK/i;
const KEY_WORDS = /api.?key|credential|unauthori[sz]ed|authenticat|token (is )?(invalid|expired)|no (such )?key/i;
export const isContentFiltered = (status: number | undefined, text: string) =>
  /"code"\s*:\s*"content_(filter|policy_violation)"/.test(text) || ((status === 403 || status === 400 || status === undefined) && CONTENT_FILTER.test(text) && !KEY_WORDS.test(text));
/**
 * The provider's id for one call, for its support: OpenAI and the OpenAI-style APIs send `x-request-id`
 * (https://platform.openai.com/docs/api-reference/debugging-requests), Anthropic `request-id`
 * (https://docs.anthropic.com/en/api/errors#request-id). Only letters, digits, "-", "_" and ".", at most 80 characters.
 */
export function requestIdOf(headers: { get(name: string): string | null } | null | undefined): string | null {
  const v = headers?.get("x-request-id") ?? headers?.get("request-id") ?? null;
  return v && /^[A-Za-z0-9_.-]{1,80}$/.test(v) ? v : null;
}
/** " [request id: …]" after the status, so a clipped detail still shows it. */
export const withRequestId = (id: string | null | undefined) => (id ? ` [request id: ${id}]` : "");

export function retryAfterOf(headers: { get(name: string): string | null } | null | undefined, now = Date.now()): number | null {
  if (!headers) return null;
  const ms = Number(headers.get("retry-after-ms"));
  if (headers.get("retry-after-ms") && Number.isFinite(ms) && ms >= 0) return ms;
  const raw = headers.get("retry-after");
  if (!raw) return null;
  const secs = Number(raw);
  if (Number.isFinite(secs) && secs >= 0) return secs * 1000;
  const at = Date.parse(raw);
  return Number.isFinite(at) ? Math.max(0, at - now) : null;
}
