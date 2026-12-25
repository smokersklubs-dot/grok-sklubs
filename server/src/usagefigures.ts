/**
 * The figures of the usage page, per account and per bot (usage.ts summary). costUsd: known costs only; unknownTokens and
 * estimatedUsd: calls to a model without a price and their conservative estimate (counted by budgets). equivalentUsd:
 * « coût équivalent », the same work at the public API price of each model (equivcost.ts; the real cost where there is
 * one); savedUsd: what the free, private and subscription models saved against it; noEquivalentTokens: tokens of free
 * calls whose model has no public price known. reasoningTokens (included in outputTokens) and durationMs: measures.
 */
export interface UsageFigures {
  inputTokens: number; outputTokens: number; turns: number; costUsd: number; unknownTokens: number; estimatedUsd: number;
  equivalentUsd: number; savedUsd: number; reasoningTokens: number; durationMs: number; noEquivalentTokens: number;
  /** Tokens of free calls priced at a comparable model's public price (equivcost.ts pricedRate): an estimate. */
  approxEquivalentTokens?: number;
}
