/**
 * Prod audit P7: the model pickers showed « Claude (subscription) », « ChatGPT (subscription) » and « Demo (no model) »
 * in English, and offered the subscriptions as if they were connected. Here the provider names are put in the reader's
 * language, and a subscription nobody signed in to is marked « not connected » (it can still be picked: connecting it is
 * one step, Settings → My AI accounts).
 *
 * "Signed in" is known from the last status check of the subscription (agent/engine.ts engineStatus), else from a bot of
 * the account that already thinks with it, else from the shared ChatGPT authorization (personalplan.ts).
 */
import { trPlain } from "./i18n.js";
import { personalActive } from "./personalplan.js";
import { bots } from "./store.js";
import { freeServiceNote } from "./freeservice.js";
import { awaitsAgreement, defaultModelRef, resolveModel } from "./llm/index.js";
import type { Engine } from "./shared.js";
import { isEngineRef } from "./agent/engine.js";

const seen = new Map<string, boolean>();
/** The result of a status check of a subscription for this account (engine.ts). */
export const noteEngineSignIn = (userId: string, engine: Engine, signedIn: boolean) => { seen.set(`${userId}:${engine}`, signedIn); };

export function engineConnected(userId: string, engine: Engine): boolean {
  const known = seen.get(`${userId}:${engine}`);
  if (known !== undefined) return known;
  if (engine === "codex" && personalActive(userId)) return true;
  const prefix = engine === "codex" ? "codex:" : engine === "acp" ? "acp:" : "claude-code:";
  return bots.list(userId, true).some((b) => b.kind === "agent" && (b.model.startsWith(prefix) || (b.fallbackModels ?? []).some((m) => m.startsWith(prefix))));
}

type Choice = { ref: string; provider: string; kind: string; engine?: Engine };
/** The model choices with their provider in the reader's language, and « not connected » on a subscription not signed in. */
export function labelModels<T extends Choice>(models: T[], userId: string, locale: string): Array<T & { connected?: false }> {
  const cache = new Map<Engine, boolean>();
  return models.map((m) => {
    const provider = trPlain(locale, m.provider);
    if (m.kind !== "subscription" || !m.engine) return { ...m, provider };
    if (!cache.has(m.engine)) cache.set(m.engine, engineConnected(userId, m.engine));
    return cache.get(m.engine) ? { ...m, provider } : { ...m, provider: trPlain(locale, "{provider} — not connected").replace("{provider}", provider), connected: false as const };
  });
}

/** P8: what the server default really is for this account (« OpenRouter (gratuit) · openrouter/free »), never "demo:demo". */
export function effectiveDefaultLabel(userId: string, locale: string): string | null {
  try { const { provider, model } = resolveModel(defaultModelRef(), userId); const note = awaitsAgreement(`${provider.id}:${model}`, userId) ? ` — ${freeServiceNote(locale)}` : ""; return `${trPlain(locale, provider.label)} · ${model}${note}`; } catch { return null; }
}

/**
 * Audit 7: a voice call needs a model that answers. True when the bot thinks with no real model (the demo stand-in, or
 * none that resolves): the app then says so at once instead of « Connexion… » until the call gives up. A subscription
 * (Claude Code, Codex) counts as a model: its own sign-in is checked when it runs.
 */
export function noAnsweringModel(bot: { userId: string; model?: string | null }): boolean {
  const ref = bot.model || defaultModelRef();
  if (isEngineRef(ref)) return false;
  try { return resolveModel(ref, bot.userId).provider.id === "demo"; } catch { return true; }
}
