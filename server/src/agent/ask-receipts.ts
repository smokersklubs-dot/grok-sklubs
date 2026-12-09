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
  const result = db.prepare(`UPDATE agent_ask_receipts SET history_stored_at = ?, recovery_text = NULL
    WHERE user_id = ? AND ask_id = ? AND asker_id = ? AND responder_id = ?
      AND asker_generation = ? AND responder_generation = ? AND disposition = 'live_offered'
      AND history_stored_at IS NULL
      AND EXISTS (SELECT 1 FROM bots b WHERE b.id = asker_id AND b.user_id = agent_ask_receipts.user_id
        AND b.generation = asker_generation AND b.kind = 'agent')`)
    .run(Date.now(),scope.userId,scope.askId,scope.askerId,scope.responderId,scope.askerGeneration,scope.responderGeneration);
  return Number(result.changes) === 1;
}

const scopeWhere = "user_id = ? AND ask_id = ? AND asker_id = ? AND responder_id = ? AND asker_generation = ? AND responder_generation = ?";
const scopeValues = (s: AskReceiptScope) => [s.userId,s.askId,s.askerId,s.responderId,s.askerGeneration,s.responderGeneration] as const;
const pendingWhere = "disposition = 'live_offered' AND history_stored_at IS NULL AND recovery_checked_at IS NULL";
// Re-evaluate account, generation, and private/share boundaries inside the write transaction.
const eligible = `EXISTS (SELECT 1 FROM bots a JOIN bots b ON b.id = agent_ask_receipts.responder_id
  WHERE a.id = agent_ask_receipts.asker_id AND a.user_id = agent_ask_receipts.user_id AND b.user_id = a.user_id
    AND a.generation = agent_ask_receipts.asker_generation AND b.generation = agent_ask_receipts.responder_generation
    AND a.kind = 'agent' AND b.kind = 'agent' AND a.hidden = 0 AND b.hidden = 0
    AND NOT EXISTS (SELECT 1 FROM private_bots p WHERE p.bot_id IN (a.id,b.id))
    AND NOT EXISTS (SELECT 1 FROM bot_shares s WHERE s.bot_id IN (a.id,b.id)))`;

/** Caller must scrub secrets before staging. Bound the temporary result, never retain it for shared/private bots. */
export function stageAskRecovery(db: DatabaseSync, scope: AskReceiptScope, scrubbed: string): boolean {
  const bounded = scrubbed.length > 12000 ? scrubbed.slice(0,11980) + "\n[truncated]" : scrubbed;
  if (!bounded.trim()) return false;
  const r = db.prepare(`UPDATE agent_ask_receipts SET recovery_text = ? WHERE ${scopeWhere}
    AND ${pendingWhere} AND recovery_text IS NULL AND ${eligible}`).run(bounded,...scopeValues(scope));
  return Number(r.changes) === 1;
}

export type PendingAskRecovery = AskReceiptScope & { recoveryText: string | null; createdAt: number };
type RecoveryCursor = Pick<PendingAskRecovery, "createdAt" | "userId" | "askId">;
const recoveryPageSize = (limit: number) => Number.isFinite(limit) ? Math.min(1000,Math.max(1,Math.floor(limit))) : 1000;
/** Internal cold-start scan only, never expose temporary payloads through an API. */
export function pendingAskRecoveries(db: DatabaseSync, limit = 1000, after?: RecoveryCursor): PendingAskRecovery[] {
  const cursor = after ? " AND (created_at, user_id, ask_id) > (?, ?, ?)" : "";
  const args = after ? [after.createdAt,after.userId,after.askId,recoveryPageSize(limit)] : [recoveryPageSize(limit)];
  return db.prepare(`SELECT user_id AS userId, ask_id AS askId, asker_id AS askerId, responder_id AS responderId,
    asker_generation AS askerGeneration, responder_generation AS responderGeneration, recovery_text AS recoveryText,
    created_at AS createdAt
    FROM agent_ask_receipts WHERE ${pendingWhere}${cursor} ORDER BY created_at, user_id, ask_id LIMIT ?`)
    .all(...args) as PendingAskRecovery[];
}

/** Keyset traversal: deferred paused batches cannot hide later receipts, even with tied timestamps.
 * Cold start under the existing single-server data lock only; no action is replayed.
 */
export function* iteratePendingAskRecoveries(db: DatabaseSync, limit = 1000): Generator<PendingAskRecovery> {
  const size = recoveryPageSize(limit);
  let after: RecoveryCursor | undefined;
  for (;;) {
    const page = pendingAskRecoveries(db,size,after);
    for (const receipt of page) yield receipt;
    if (page.length < size) return;
    after = page[page.length-1];
  }
}

/** Mark within the same transaction as the native notice or owner audit. Clears staged text in either case. */
export function finishAskRecovery(db: DatabaseSync, scope: AskReceiptScope, status: "notice" | "unavailable"): boolean {
  const gate = status === "notice" ? ` AND recovery_text IS NOT NULL AND ${eligible}` : "";
  const result = db.prepare(`UPDATE agent_ask_receipts SET recovery_checked_at = ?, recovery_status = ?, recovery_text = NULL
    WHERE ${scopeWhere} AND ${pendingWhere}${gate}`).run(Date.now(),status,...scopeValues(scope));
  return Number(result.changes) === 1;
}
