/**
 * Wire types of the named model groups (modelgroups.ts), the quota gauge per key (keyquota.ts) and the « Clé utilisée »
 * column of the usage page (usagekeys.ts). Kept out of shared.ts (size ratchet); web/src/types.ts re-exports them.
 */

/** How a group picks the member that answers: in order, taking turns, free models first, cheapest first. */
export type ModelGroupRule = "order" | "rotate" | "free_first" | "cheapest";
export const MODEL_GROUP_RULES: readonly ModelGroupRule[] = ["order", "rotate", "free_first", "cheapest"];

/**
 * A named group of models the operator set up once (Settings → Models). Chosen like a model ("group:<name>"); every
 * account using it follows its changes. `free`: only free models (the only groups a free-plan account may use);
 * `freeDefault`: the free plan's default model.
 */
export interface ModelGroupView {
  name: string; rule: ModelGroupRule; members: string[]; free: boolean; freeDefault: boolean; updatedAt: number;
}
/** GET /model-groups: `editable` for the operator (every group); others see the groups they may choose. */
export interface ModelGroupsList { editable: boolean; groups: ModelGroupView[] }

/** One gauge: `left` of `total` (either may be unknown, null). Unknown is never shown as 0 %. */
export interface QuotaGauge { kind: "credit_usd" | "free_requests" | "free_share"; left: number | null; total: number | null }
/** A key of the account (or the server's free share it uses) and what is known of its quota right now. */
export interface KeyQuotaView {
  providerId: string; providerName: string; keyId: string; keyName: string;
  /** "ok": read just now; "unknown": the service does not publish it, or could not be read; "refused": the key was refused. */
  status: "ok" | "unknown" | "refused";
  gauges: QuotaGauge[]; checkedAt: number;
}

/** The usage page: this month's calls by model and by the key that paid (« Clé utilisée »). */
export interface UsageByKeyRow { model: string; key: string; turns: number; inputTokens: number; outputTokens: number; costUsd: number }
/** « Réponse de X (Y avait atteint sa limite) »: one switch to another model. */
export type ModelSwitchReason = "limit" | "down" | "gone";
export interface ModelSwitchView { at: number; botId: string; botName: string; from: string; to: string; reason: ModelSwitchReason; group: string }
export interface UsageKeysView { rows: UsageByKeyRow[]; switches: ModelSwitchView[] }
