// Loaded only for an explicitly requested live run, never by list/plan or fixture self-tests.
import "../config.js";
import { apiProviders } from "../apimodels.js";
import "../monservice.js";
import { engineBlock, suspended } from "../hosted.js";
import { modelAvailable, resolveModel } from "../llm/index.js";
import { bots, users } from "../store.js";
import { blockingCap } from "../usagecaps.js";
import { builtinPrice, costEstimate, officialEndpoint, ownerPrices, overBudget, record } from "../usage.js";
import { engineAsk, isEngineRef } from "../agent/engine.js";
import { isBusy } from "../agent/loop.js";
import { EvaluationStop, type EvaluationTransport } from "./agent.js";
import { apiTransport, exactSelection, subscriptionTransport } from "./transports.js";

/** Local administrator entry point. HTTP callers must supply the authenticated owner's id. */
export function productionTransport(options: { userId: string; botId: string; model: string; timeoutMs: number }): EvaluationTransport {
  const { userId, botId, model } = options;
  const bot = bots.owned(userId, botId);
  if (!bot || !users.byId(userId) || bot.kind !== "agent" || bot.hidden) throw new Error("Evaluation bot not found for this account.");
  if (isBusy(bot.id)) throw new Error("The evaluation bot is already working. Use an idle dedicated bot.");
  const checkAccount = () => {
    if (suspended(userId) || overBudget(userId) || blockingCap(bot, true)) throw new EvaluationStop("account_limit", "The account's budget or access limit blocks evaluation.");
  };
  checkAccount();
  let transport: EvaluationTransport;
  if (isEngineRef(model)) {
    // Never switch a real bot's subscription or resume its normal conversation for evaluation.
    if (bot.model !== model) throw new Error("Select a dedicated evaluation bot configured with this exact subscription model.");
    if (engineBlock(userId, false)) throw new Error("This account cannot use the subscription engine.");
    transport = subscriptionTransport(model, async (system, prompt, signal) => {
      if (engineBlock(userId, false)) throw new EvaluationStop("account_limit", "Subscription access is blocked.");
      return engineAsk(bot, system, prompt, true, { signal, timeoutMs: options.timeoutMs });
    });
  } else {
    if (!modelAvailable(model, userId)) throw new Error("The requested model is not configured for this account.");
    const resolved = exactSelection(model, resolveModel(model, userId));
    transport = apiTransport(model, resolved, (result) => {
      // Same usage ledger as ordinary SKLUBOT calls: hosted limits continue to see these calls.
      // Qualify custom providers so an unrelated built-in model name cannot pick its tariff.
      const standard = builtinPrice(result.model);
      const official = standard?.provider === resolved.provider.id && officialEndpoint(standard.provider);
      const qualified = `${resolved.provider.id}:${result.model}`;
      record(userId, botId, official ? result.model : qualified, result.usage);
      const reported = result.usage.costUsd;
      if (typeof reported === "number" && Number.isFinite(reported) && reported >= 0) return { usd: reported, source: "reported" };
      if (result.usage.unavailable) return null;
      const custom = apiProviders.get(userId, resolved.provider.id)?.models.find(m => m.id === result.model);
      // Prefer explicit provider-qualified operator prices, then this exact saved provider's prices.
      const prices = ownerPrices.get(qualified) ?? (custom?.input != null && custom.output != null
        ? [custom.input, custom.output, custom.cached ?? custom.input] : null);
      if (prices) {
        const u = result.usage;
        return { usd: (Math.max(0, u.inputTokens - u.cachedTokens) * prices[0] + u.outputTokens * prices[1] + u.cachedTokens * prices[2]) / 1_000_000, source: "calculated" };
      }
      const priced = official ? costEstimate(result.model, result.usage, userId) : null;
      return priced?.status === "priced" ? { usd: priced.cost, source: "calculated" } : null;
    });
  }
  return { ...transport,
    configuration: { effort: isEngineRef(model) ? bot.effort ?? null : "low",
      context: isEngineRef(model) ? "Stateless CLI request; existing account/home configuration may apply." : "Fixture prompt and tools only." },
    async complete(request) { request.signal.throwIfAborted(); checkAccount(); return transport.complete(request); } };
}
