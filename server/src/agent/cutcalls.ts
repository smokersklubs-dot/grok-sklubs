import { freeModelFamily } from "../free-model-relay.js";
import { FREE_ID } from "../freemodels.js";
import { QWEN_PRIVATE_ID } from "../llm/index.js";
import type { CutCall } from "../llm/types.js";
import { NATIVE_FREE_LLM_ID } from "../llm/freellmapi-models.js";
import { record } from "../usage.js";

/** A provider whose every model answers for free, or a free model of another one. */
const free = (userId: string, c: CutCall) => [FREE_ID, NATIVE_FREE_LLM_ID, QWEN_PRIVATE_ID].includes(c.providerId) || freeModelFamily(`${c.providerId}:${c.model}`, userId) !== null;

/**
 * A model call that ended before its result — stopped by the person, moved to another model, cut midway — is on the
 * usage page like any other: one line with the tokens sent and received until then (llm/timeouts.ts), at the model's
 * price, for the account or the service that pays this provider. A free model stays at 0.
 */
export function recordCut(userId: string, botId: string, c: CutCall) {
  record(userId, botId, c.model, { ...c.usage, via: c.providerId, ...(free(userId, c) ? { costUsd: 0 } : {}) });
}
