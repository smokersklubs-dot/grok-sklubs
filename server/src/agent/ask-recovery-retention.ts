import type { DatabaseSync } from "node:sqlite";

// Recovery copies are short-lived. The original conversation and receipt metadata keep their own policies.
export const ASK_RECOVERY_TTL_MS = 24 * 60 * 60_000;
export const ASK_RECOVERY_SWEEP_LIMIT = 500;
export const askRecoveryEligible = `EXISTS (SELECT 1 FROM bots a JOIN bots b ON b.id = agent_ask_receipts.responder_id
  WHERE a.id = agent_ask_receipts.asker_id AND a.user_id = agent_ask_receipts.user_id AND b.user_id = a.user_id
    AND a.generation = agent_ask_receipts.asker_generation AND b.generation = agent_ask_receipts.responder_generation
    AND a.kind = 'agent' AND b.kind = 'agent' AND a.hidden = 0 AND b.hidden = 0
    AND NOT EXISTS (SELECT 1 FROM private_bots p WHERE p.bot_id IN (a.id,b.id))
    AND NOT EXISTS (SELECT 1 FROM bot_shares s WHERE s.bot_id IN (a.id,b.id)))`;

export const askRecoveryFresh = "created_at > ? AND created_at <= ?";
export const askRecoveryWindow = (now: number) => [now - ASK_RECOVERY_TTL_MS, now] as const;

/** Clear only redundant temporary payloads. Keep receipt identity and ACK state for deduplication.
 * No model, network, queue or notice side effects. One bounded SQL statement per native scheduler tick.
 */
export function purgeAskRecoveryText(db: DatabaseSync, now = Date.now()): number {
  if (!Number.isSafeInteger(now) || now < 0) throw new Error("Invalid recovery clock");
  const result = db.prepare(`UPDATE agent_ask_receipts SET recovery_text = NULL
    WHERE (user_id, ask_id) IN (SELECT user_id, ask_id FROM agent_ask_receipts
      WHERE recovery_text IS NOT NULL AND (NOT (${askRecoveryFresh}) OR NOT (${askRecoveryEligible}))
      ORDER BY created_at, user_id, ask_id LIMIT ?)`)
    .run(...askRecoveryWindow(now), ASK_RECOVERY_SWEEP_LIMIT);
  return Number(result.changes);
}
