import { config } from "../config.js";
import { CHARS_PER_TOKEN, requestTokens } from "./estimate.js";
import { ProviderError, type LlmProvider, type TurnRequest, type TurnResult, type TurnUsage } from "./types.js";

/**
 * Time limits on every model call made through an API provider, kept on our side (an AbortController and timers: no
 * provider parameter is involved). A provider that accepts the connection and then says nothing used to hold the turn
 * open for ever, and with it the bot's queue (audits Hermes § 3.7, OpenClaw flux 3).
 *
 * - Connection ceiling (MODEL_CONNECT_TIMEOUT_SEC): the first sign of life of the answer must come within this time.
 * - Idle timeout (MODEL_IDLE_TIMEOUT_SEC): once the answer has started, no silence longer than this.
 * - Total ceiling (MODEL_CALL_TIMEOUT_MIN): one call never lasts longer than this, however lively.
 *
 * "Sign of life": anything the provider reports through `onActivity` (headers, any byte or event of the stream), and the
 * words, thinking and tool calls it hands over. A call cut here fails with a ProviderError that is `transient` (code
 * "timeout"): the turn's own path does the rest — new tries with backoff, then the backup model, then the failure card
 * (agent/reliability.ts isTransient, agent/loop.ts modelLoop, agent/failures.ts class "timeout"). The caller's own stop
 * (the user's "Stop", "Switch AI") passes through untouched.
 */
export type ModelTimeoutKind = "connect" | "idle" | "total";
export interface ModelTimeouts { connectMs: number; idleMs: number; totalMs: number }
const fromConfig = (): ModelTimeouts => ({ connectMs: config.modelConnectTimeoutMs, idleMs: config.modelIdleTimeoutMs, totalMs: config.modelCallTimeoutMs });
/**
 * Providers that keep their own, longer time limit and must not be cut here: the private Qwen models run on the
 * server's processor and can take tens of minutes before their first word on a full context (qwen-private.ts, gateway
 * limit QWEN_GATEWAY_TIMEOUT_MS, 6 h). Its id is llm/index.ts QWEN_PRIVATE_ID (not imported: index.ts imports this file;
 * test/model-timeouts.test.ts checks they match). Every other API provider keeps the limits above (180 s / 180 s / 30 min
 * by default), so a provider that goes silent hands over to the backup model (audit 16/12: a bot silent for good).
 */
export const OWN_TIMEOUT_PROVIDERS: ReadonlySet<string> = new Set(["qwenprive"]);
const NO_LIMITS: ModelTimeouts = { connectMs: 0, idleMs: 0, totalMs: 0 };

/** Why a call was cut (the reason of its abort signal). */
export class ModelTimeout extends Error {
  constructor(readonly kind: ModelTimeoutKind, readonly ms: number) { super(`model call ${kind} timeout after ${ms} ms`); this.name = "ModelTimeout"; }
}

const seconds = (ms: number) => (ms >= 1000 ? Math.round(ms / 1000) : Math.round(ms / 100) / 10);
function timeoutError(label: string, t: ModelTimeout): ProviderError {
  const text = t.kind === "connect" ? `${label} did not start answering within ${seconds(t.ms)} s (timeout).`
    : t.kind === "idle" ? `${label} sent nothing for ${seconds(t.ms)} s in the middle of its answer (timeout).`
    : `${label}'s answer took longer than ${Math.round(t.ms / 60_000) || 1} min (timeout).`;
  return new ProviderError(text, { transient: true, code: "timeout" });
}

/**
 * Hooks for the chat (nod item 3, L60): `slow` fires once a turn's call (one that streams words: `onText` set) has said
 * nothing for `slowMs` (MODEL_WAIT_NOTICE_SEC, 60 s by default) and returns what to do when it speaks again; `failed`
 * hears every failed call (agent/modelhealth.ts: a refused key means "à reconnecter"). Set once by agent/modelhealth.ts.
 */
export const callHooks: {
  slowMs: number;
  slow?: (p: { providerId: string; label: string; model: string }) => (() => void) | void;
  failed?: (p: { providerId: string; model: string }, err: unknown) => void;
} = { slowMs: Math.max(0, Number(process.env.MODEL_WAIT_NOTICE_SEC ?? 60)) * 1000 };

/** One guarded call. The limits are read from the configuration (none for OWN_TIMEOUT_PROVIDERS) unless given (tests). */
export async function runTurnGuarded(provider: LlmProvider, req: TurnRequest, given?: ModelTimeouts): Promise<TurnResult> {
  const limits = given ?? (OWN_TIMEOUT_PROVIDERS.has(provider.id) ? NO_LIMITS : fromConfig());
  // "En attente du modèle": a timer restarted on every sign of life; what it showed is taken back when the model speaks.
  let slowTimer: NodeJS.Timeout | null = null;
  let undoSlow: (() => void) | void;
  const watchSlow = req.onText && callHooks.slow && callHooks.slowMs > 0;
  const armSlow = () => {
    if (!watchSlow) return;
    if (undoSlow) { const u = undoSlow; undoSlow = undefined; u(); }
    if (slowTimer) clearTimeout(slowTimer);
    slowTimer = setTimeout(() => { undoSlow = callHooks.slow?.({ providerId: provider.id, label: provider.label, model: req.model }); }, callHooks.slowMs);
  };
  const endSlow = () => { if (slowTimer) clearTimeout(slowTimer); if (undoSlow) { const u = undoSlow; undoSlow = undefined; u(); } };
  armSlow();
  const received = watchReceived(provider.id, req);
  const lively: TurnRequest = !watchSlow ? received.req : {
    ...received.req,
    onActivity: () => { armSlow(); req.onActivity?.(); },
    onText: (d) => { armSlow(); received.req.onText?.(d); },
    onReasoning: (d) => { armSlow(); received.req.onReasoning?.(d); },
    onToolStart: (id, name) => { armSlow(); received.req.onToolStart?.(id, name); },
  };
  const started = Date.now();
  try {
    const res = await guarded(provider, lively, limits);
    // The time the call took, for the usage lines (usage.ts duration_ms): kept when the provider measured it itself.
    return res?.usage && res.usage.durationMs === undefined ? { ...res, usage: { ...res.usage, durationMs: Date.now() - started } } : res;
  } catch (err) {
    received.cut(Date.now() - started);
    try { callHooks.failed?.({ providerId: provider.id, model: req.model }, err); } catch { /* a hook never breaks the call's own error */ }
    throw err;
  } finally { endSlow(); }
}

/**
 * What a call receives while it runs, for a caller that wants to know what a call ended before its result had used
 * (`onCut`): the counts the provider gave, else the request's estimated size and the text, reasoning and tool calls received.
 * Nothing is reported when no answer had started.
 */
function watchReceived(providerId: string, req: TurnRequest): { req: TurnRequest; cut(durationMs: number): void } {
  const { onCut } = req;
  if (!onCut) return { req, cut: () => {} };
  let answered = false, chars = 0, reasoning = 0;
  let given: Pick<TurnUsage, "inputTokens" | "outputTokens" | "cachedTokens"> | null = null;
  return {
    req: {
      ...req,
      onCut: undefined, // reported here, once, whatever the provider calls in turn
      onText: (d) => { answered = true; chars += d.length; req.onText?.(d); },
      onReasoning: (d) => { answered = true; chars += d.length; reasoning += d.length; req.onReasoning?.(d); },
      onToolStart: (id, name) => { answered = true; chars += name.length; req.onToolStart?.(id, name); },
      onToolInput: (n) => { answered = true; chars += n; req.onToolInput?.(n); },
      onUsage: (u) => { answered = true; given = { ...u }; req.onUsage?.(u); },
    },
    cut(durationMs) {
      if (!answered) return;
      const output = Math.ceil(chars / CHARS_PER_TOKEN);
      try {
        onCut({ providerId, model: req.model, usage: {
          inputTokens: given?.inputTokens ?? requestTokens(req), cachedTokens: given?.cachedTokens ?? 0,
          outputTokens: Math.max(given?.outputTokens ?? 0, output), reasoningTokens: Math.ceil(reasoning / CHARS_PER_TOKEN), durationMs, partial: true,
        } });
      } catch (err) { console.error("[cut call]", err); } // counting never replaces the call's own error
    },
  };
}

async function guarded(provider: LlmProvider, req: TurnRequest, limits: ModelTimeouts): Promise<TurnResult> {
  if (limits.connectMs <= 0 && limits.idleMs <= 0 && limits.totalMs <= 0) return provider.runTurn(req);
  const cut = new AbortController();
  let started = false;
  let quiet: NodeJS.Timeout | null = null;
  const stop = (kind: ModelTimeoutKind, ms: number) => { if (!cut.signal.aborted) cut.abort(new ModelTimeout(kind, ms)); };
  const arm = () => {
    if (quiet) clearTimeout(quiet);
    const ms = started ? limits.idleMs : limits.connectMs;
    quiet = ms > 0 ? setTimeout(() => stop(started ? "idle" : "connect", ms), ms) : null;
  };
  const alive = () => { started = true; if (!cut.signal.aborted) arm(); };
  const total = limits.totalMs > 0 ? setTimeout(() => stop("total", limits.totalMs), limits.totalMs) : null;
  arm();
  /**
   * A provider that ignores its signal must not hold the turn either: our own cut also ends the wait itself. The caller's
   * stop is left to the provider, as before (a caller may still want a late answer: roomrouting.ts records its cost).
   */
  const cutOff = new Promise<never>((_, reject) => { cut.signal.addEventListener("abort", () => reject(cut.signal.reason), { once: true }); });
  const call = provider.runTurn({
    ...req,
    signal: req.signal ? AbortSignal.any([req.signal, cut.signal]) : cut.signal,
    onActivity: () => { alive(); req.onActivity?.(); },
    onText: (delta) => { alive(); req.onText?.(delta); },
    onReasoning: (delta) => { alive(); req.onReasoning?.(delta); },
    onToolStart: (id, name) => { alive(); req.onToolStart?.(id, name); },
  });
  call.catch(() => {}); // when the cut wins the race, the call's own late failure is not an unhandled rejection
  cutOff.catch(() => {});
  try {
    return await Promise.race([call, cutOff]);
  } catch (err) {
    const why = cut.signal.reason;
    if (why instanceof ModelTimeout && !req.signal?.aborted) throw timeoutError(provider.label, why);
    throw err;
  } finally {
    if (quiet) clearTimeout(quiet);
    if (total) clearTimeout(total);
  }
}

const GUARDED = Symbol("model call timeouts");
/**
 * The same provider — the very same object, so nothing that compares or lists providers sees a difference — with every
 * call guarded from now on. Done once per provider.
 */
export function withTimeouts<P extends LlmProvider>(p: P): P {
  const marked = p as P & { [GUARDED]?: true };
  if (marked[GUARDED]) return p;
  const raw = p.runTurn.bind(p);
  const plain: LlmProvider = { get id() { return p.id; }, get label() { return p.label; }, get models() { return p.models; }, available: () => p.available(), runTurn: raw };
  (p as LlmProvider).runTurn = (req: TurnRequest) => runTurnGuarded(plain, req);
  Object.defineProperty(p, GUARDED, { value: true, enumerable: false });
  return p;
}
