import { performance } from "node:perf_hooks";
import {
  ContaboPilotError, chooseModel, invalidResponse, isRecord, modelIds, PILOT_DEFAULT_MODEL, requestJson, validateConfig, type PilotConfig,
} from "./contabo-pilot.js";

/**
 * Private test conversation with the Qwen pilot on the owner's Contabo server (docs/intelligence/CONTABO-PRIVATE-CHAT.md).
 *
 * The browser keeps the exchange (nothing is stored on this server): every call sends the whole short conversation,
 * which is checked here, prefixed with a fixed system message and sent to the private gateway, non-streamed and
 * without tools (the gateway accepts neither). No bot, memory, file, connector, history or business data is involved.
 */
export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ChatReply = {
  answer: string;
  truncated: boolean;
  model: string;
  elapsedMs: number;
  promptTokens: number | null;
  completionTokens: number | null;
  tokensPerSecond: number | null;
  evidenceKind: "live_private_gateway_chat";
};

export const CHAT_LIMITS = { turns: 40, turnChars: 8000, totalChars: 40000 } as const;
export const SYSTEM_PROMPT =
  "Tu es Qwen, l'assistant de test privé de SKLUBOT, exécuté sur le serveur de son propriétaire. " +
  "Réponds dans la langue de la question (français par défaut), clairement et sans détour. " +
  "Tu n'as ni outils, ni accès à Internet, ni fichiers, ni mémoire en dehors de cette conversation : dis-le si on te le demande.";

export class ChatInputError extends Error {
  constructor(readonly code: "invalid_conversation" | "conversation_too_long") { super(code); }
}

// Control characters other than tab, line feed and carriage return.
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** The conversation as the browser sent it: alternating turns, starting and ending with the user, bounded. */
export function checkConversation(value: unknown): ChatTurn[] {
  if (!isRecord(value) || Object.keys(value).join() !== "messages" || !Array.isArray(value.messages)) {
    throw new ChatInputError("invalid_conversation");
  }
  const list = value.messages;
  if (list.length < 1 || list.length % 2 !== 1) throw new ChatInputError("invalid_conversation");
  if (list.length > CHAT_LIMITS.turns - 1) throw new ChatInputError("conversation_too_long");
  let total = 0;
  const turns = list.map((item: unknown, i: number): ChatTurn => {
    const role = i % 2 === 0 ? "user" : "assistant";
    if (!isRecord(item) || Object.keys(item).sort().join() !== "content,role" || item.role !== role ||
        typeof item.content !== "string") throw new ChatInputError("invalid_conversation");
    const content = item.content.trim();
    if (!content || CONTROL.test(content)) throw new ChatInputError("invalid_conversation");
    if (content.length > CHAT_LIMITS.turnChars) throw new ChatInputError("conversation_too_long");
    total += content.length;
    return { role, content };
  });
  if (total > CHAT_LIMITS.totalChars) throw new ChatInputError("conversation_too_long");
  return turns;
}

const countOrNull = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && v >= 0 ? v : null);

/** The final answer only: a reasoning block that slipped into the text is removed, never shown. */
export function finalAnswer(content: string): string {
  return content.replace(/^\s*<think>[\s\S]*?<\/think>/i, "").replace(/^\s*<think>[\s\S]*$/i, "").trim();
}

export function readReply(value: unknown, model: string, elapsedMs: number): ChatReply {
  if (!isRecord(value) || !Array.isArray(value.choices) || value.choices.length !== 1) throw invalidResponse();
  if (typeof value.model === "string" && value.model !== model) throw invalidResponse();
  const choice: unknown = value.choices[0];
  if (!isRecord(choice) || !isRecord(choice.message)) throw invalidResponse();
  const message = choice.message;
  if (message.role !== "assistant" || typeof message.content !== "string" ||
      [value, choice, message].some((item) =>
        ["tool_calls", "tool_call", "function_call"].some((key) => item[key] !== undefined && item[key] !== null &&
          !(Array.isArray(item[key]) && (item[key] as unknown[]).length === 0)))) throw invalidResponse();
  if (choice.finish_reason !== "stop" && choice.finish_reason !== "length") throw invalidResponse();
  const usage = isRecord(value.usage) ? value.usage : {};
  const timings = isRecord(value.timings) ? value.timings : {};
  const speed = typeof timings.predicted_per_second === "number" && Number.isFinite(timings.predicted_per_second)
    ? Math.round(timings.predicted_per_second * 100) / 100 : null;
  return {
    answer: finalAnswer(message.content),
    truncated: choice.finish_reason === "length",
    model,
    elapsedMs,
    promptTokens: countOrNull(usage.prompt_tokens),
    completionTokens: countOrNull(usage.completion_tokens),
    tokensPerSecond: speed,
    evidenceKind: "live_private_gateway_chat",
  };
}

/** The model ids the gateway lists now (short deadline): one on a single-model engine, several in router mode. */
export async function pilotModels(config: PilotConfig, timeoutMs = 8000): Promise<string[]> {
  const safe = validateConfig(config);
  const controller = new AbortController();
  let code: "gateway_timeout" | "probe_cancelled" = "probe_cancelled";
  const timer = setTimeout(() => { code = "gateway_timeout"; controller.abort(); }, timeoutMs);
  try {
    return modelIds(await requestJson(safe, "/v1/models", controller.signal, () => new ContaboPilotError(code)));
  } finally { clearTimeout(timer); }
}

/**
 * Which model the gateway answers with now: for the page's "ready" state. A single-model engine returns its model; a
 * router serving several returns `preferred` when it lists it, else its first model.
 */
export async function pilotModel(config: PilotConfig, timeoutMs = 8000, preferred = PILOT_DEFAULT_MODEL): Promise<string> {
  return chooseModel(await pilotModels(config, timeoutMs), preferred);
}

/** One answer from Qwen for this conversation. `maxTokens` includes the model's reasoning. */
export async function chatContaboPilot(config: PilotConfig, turns: ChatTurn[], maxTokens: number, signal?: AbortSignal, method = ""): Promise<ChatReply> {
  const safe = validateConfig(config);
  const started = performance.now();
  const controller = new AbortController();
  let abortCode: "probe_cancelled" | "gateway_timeout" = "probe_cancelled";
  const stop = (code: typeof abortCode) => { if (!controller.signal.aborted) { abortCode = code; controller.abort(); } };
  const cancel = () => stop("probe_cancelled");
  const abortError = () => new ContaboPilotError(abortCode);
  const timer = setTimeout(() => stop("gateway_timeout"), safe.timeoutMs);
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) cancel();
  try {
    const model = chooseModel(modelIds(await requestJson(safe, "/v1/models", controller.signal, abortError)));
    const response = await requestJson(safe, "/v1/chat/completions", controller.signal, abortError, JSON.stringify({
      model,
      messages: [{ role: "system", content: [SYSTEM_PROMPT, method].filter(Boolean).join("\n\n") }, ...turns],
      max_tokens: maxTokens,
      stream: false,
    }));
    return readReply(response, model, Math.max(0, Math.round(performance.now() - started)));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
}
