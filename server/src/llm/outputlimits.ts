import type { Effort } from "./types.js";

/**
 * How long one model answer may be (the output limit sent with every main-turn call), chosen the way the big
 * assistants do it: the person picks how hard the bot thinks (« Niveau de réflexion », Léger → Maximum) and the
 * length follows — nobody is asked for a token count.
 *
 * Before this module the limit depended on the provider by accident: Anthropic calls defaulted to 64 000 tokens,
 * OpenAI-compatible calls sent no limit at all (each provider's own default, sometimes far smaller, sometimes the
 * model's whole maximum), and only the free relay capped itself at 8 192. The same bot could therefore write a
 * very long, slow, expensive answer on one model and be cut short on another.
 *
 * The table below is one answer (one step of a turn, reasoning included — Anthropic and OpenAI both count the
 * thinking inside this limit), not a whole task: a turn has up to MAX_STEPS steps and a cut-off reply is continued
 * automatically (agent/loop.ts, ReliabilitySettings.maxContinuations), so a medium answer of 16 384 tokens
 * (~12 000 words, or one large file written in a single tool call) is already generous for everyday work, while
 * « Léger » stays fast and cheap and « Maximum » keeps the old 64 000 ceiling for the hardest missions.
 *
 * An operator can lower every value at once with MODEL_MAX_REPLY_TOKENS (a ceiling, never a raise): a hosted
 * service that wants shorter, cheaper answers sets e.g. 8192 and no bot, whatever its thinking level, exceeds it.
 * Side calls (memory, routing, health checks…) keep their own small explicit limits and are not affected.
 */
export const REPLY_TOKENS_BY_EFFORT: Record<Effort, number> = {
  low: 8192,
  medium: 16384,
  high: 32768,
  xhigh: 49152,
  max: 64000,
};

/** The operator's ceiling (MODEL_MAX_REPLY_TOKENS), or null when unset or unreadable. Read each time, like COMPACT_CAP_TOKENS. */
export function replyTokensCeiling(env: NodeJS.ProcessEnv = process.env): number | null {
  const n = Number(env.MODEL_MAX_REPLY_TOKENS);
  return Number.isSafeInteger(n) && n >= 256 ? n : null;
}

/** The output limit for one main-turn answer at this thinking level, under the operator's ceiling when set. */
export function replyTokensFor(effort: Effort, env: NodeJS.ProcessEnv = process.env): number {
  const base = REPLY_TOKENS_BY_EFFORT[effort] ?? REPLY_TOKENS_BY_EFFORT.medium;
  const ceiling = replyTokensCeiling(env);
  return ceiling === null ? base : Math.min(base, ceiling);
}

/** Reserve room for the estimated prompt and protocol overhead. Provider-specific output caps still apply. */
export function replyTokensForContext(effort: Effort, window: number, inputTokens: number, env: NodeJS.ProcessEnv = process.env): number {
  const wanted = replyTokensFor(effort, env);
  if (!Number.isFinite(window) || window <= 0 || !Number.isFinite(inputTokens)) return wanted;
  const room = Math.max(1, Math.floor(window - Math.max(0, inputTokens) - 256));
  return Math.min(wanted, room);
}

/**
 * A requested limit held to what a provider can actually serve (`cap`: e.g. the free relay's 8 192). An absent
 * request takes the thinking level's value first, so every provider sends the same limit for the same bot.
 */
export function outputTokensFor(req: { effort: Effort; maxTokens?: number }, cap?: number, env: NodeJS.ProcessEnv = process.env): number {
  const wanted = req.maxTokens ?? replyTokensFor(req.effort, env);
  return cap !== undefined && cap > 0 ? Math.min(wanted, cap) : wanted;
}

/**
 * Whether a provider refused a call because the output limit itself was too large for that model (a small or
 * local model whose maximum is below what we asked). The caller then tries again with half the limit instead of
 * failing the turn or moving to a backup model for a purely mechanical reason.
 */
export const OUTPUT_LIMIT_TOO_LARGE = /max_(?:completion_)?tokens[^.]{0,120}(?:too (?:large|big|high)|exceed|greater than|at most|maximum|must be (?:less|<=)|<=)|(?:too (?:large|big|high)|exceed)[^.]{0,120}max_(?:completion_)?tokens/i;
export const isOutputLimitTooLarge = (status: number | undefined, text: string) =>
  status === 400 && OUTPUT_LIMIT_TOO_LARGE.test(text);
