/**
 * Conservative context ceilings of private engine models (GGUF `context_length` for the
 * served files): the 35B serves up to 1M tokens, the two dense 9B up to 256K. Leaf module (no
 * imports) so the agent's compaction lines can read a private model's window without importing
 * the provider. Keep the ids in sync with QWEN_PRIVATE_MODELS (qwen-private.ts) and the engine
 * preset (contabo scripts/engine-models.ini).
 */
export const QWEN_MODEL_CONTEXT: Record<string, number> = {
  "qwen4-35b-a3b": 1_048_576,
  "deepseek-9b": 262_144,
  "kimi-k3-9b": 262_144,
  // Actual serving window observed in the isolated Venus process, not its 1M trained maximum.
  "venus": 4096,
};

/** The trained maximum for a private model id; an unknown id keeps the smaller (9B) maximum. */
export function qwenModelMaxContext(modelId: string): number {
  return QWEN_MODEL_CONTEXT[modelId] ?? 262_144;
}

/** The serving budget for one model: the configured window, capped at what that model was trained for. */
export function qwenBudgetContext(modelId: string, configuredContext: number): number {
  return Math.min(configuredContext, qwenModelMaxContext(modelId));
}

/**
 * The window of a private-server model reference (`qwenprive:<id>`), bounded by the server's
 * QWEN_GATEWAY_CONTEXT when it is a valid setting, else by the model's own maximum. Null for
 * every other provider's references.
 */
export function qwenPrivateContextOf(ref: string): number | null {
  const sep = ref.indexOf(":");
  if (sep < 0 || ref.slice(0, sep) !== "qwenprive") return null;
  const max = QWEN_MODEL_CONTEXT[ref.slice(sep + 1)];
  if (!max) return null;
  const raw = (process.env.QWEN_GATEWAY_CONTEXT ?? "").trim();
  const configured = /^[0-9]+$/.test(raw) ? Number(raw) : 1_048_576;
  const bounded = Number.isSafeInteger(configured) && configured >= 1024 && configured <= 1_048_576 ? configured : 1_048_576;
  return Math.min(bounded, max);
}

/** Bound the output by gateway and effective context; retain space for prompt/history. */
export function qwenReplyBudget(model: string, context: number, ceiling: number, requested: number): number {
  const window = qwenBudgetContext(model, context);
  const reserve = Math.min(4096, Math.floor(window / 2));
  return Math.max(1, Math.min(Math.floor(requested), ceiling, window - reserve - 256));
}
