import type { DatabaseSync } from "node:sqlite";

export type AskReceiptScope = { userId: string; askId: string; askerId: string; responderId: string; askerGeneration: number; responderGeneration: number };
export type AskDisposition = "live_offered" | "queued" | "no_reply" | "blocked";
export class AskReceiptConflict extends Error {
  constructor() { super("Ask receipt already recorded or identity no longer current"); }
}
/** A receipt records routing, not that a model consumed a result. */
export function hasAskReceipt(db: DatabaseSync, scope: AskReceiptScope): boolean {
  return !!db.prepare("SELECT 1 FROM agent_ask_receipts WHERE user_id = ? AND ask_id = ?").get(scope.userId, scope.askId);
}
/** For a queued result, invoke within the same transaction as the native message and queue insertion. */
export function recordAskReceipt(db: DatabaseSync, scope: AskReceiptScope, disposition: AskDisposition, queueId: number | null = null) {
  const result = db.prepare(`INSERT INTO agent_ask_receipts
    (user_id,ask_id,asker_id,responder_id,asker_generation,responder_generation,disposition,queue_id,created_at)
    SELECT a.user_id, ?, a.id, b.id, a.generation, b.generation, ?, ?, ?
    FROM bots a JOIN bots b ON b.id = ?
    WHERE a.id = ? AND a.user_id = ? AND b.user_id = a.user_id
      AND a.generation = ? AND b.generation = ? AND a.kind = 'agent' AND b.kind = 'agent'
      AND (? IS NULL OR EXISTS (SELECT 1 FROM bot_queue q WHERE q.id = ? AND q.bot_id = a.id))
    ON CONFLICT(user_id,ask_id) DO NOTHING`).run(scope.askId, disposition, queueId, Date.now(),
      scope.responderId, scope.askerId, scope.userId, scope.askerGeneration, scope.responderGeneration, queueId, queueId);
  if (Number(result.changes) !== 1) throw new AskReceiptConflict();
}

/** Mark only durable caller-history admission, not model processing or task completion.
 * Invoke in the same SQLite transaction as the caller's history write.
 */
export function markAskHistoryStored(db: DatabaseSync, scope: AskReceiptScope): boolean {
  const result = db.prepare(`UPDATE agent_ask_receipts SET history_stored_at = ?
    WHERE user_id = ? AND ask_id = ? AND asker_id = ? AND responder_id = ?
      AND asker_generation = ? AND responder_generation = ? AND disposition = 'live_offered'
      AND history_stored_at IS NULL
      AND EXISTS (SELECT 1 FROM bots b WHERE b.id = asker_id AND b.user_id = agent_ask_receipts.user_id
        AND b.generation = asker_generation AND b.kind = 'agent')`)
    .run(Date.now(),scope.userId,scope.askId,scope.askerId,scope.responderId,scope.askerGeneration,scope.responderGeneration);
  return Number(result.changes) === 1;
}
