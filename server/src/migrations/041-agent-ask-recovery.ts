import type { DatabaseSync } from "node:sqlite";

/** Temporary, scrubbed same-account reply staging, not collective memory. */
export function addAskRecovery(db: DatabaseSync) {
  const columns = db.prepare("PRAGMA table_info(agent_ask_receipts)").all();
  // The reconciled v40 candidate predates the durable history acknowledgement column.
  if (!columns.some(c => c.name === "history_stored_at")) db.exec("ALTER TABLE agent_ask_receipts ADD COLUMN history_stored_at INTEGER");
  if (!columns.some(c => c.name === "recovery_text")) db.exec("ALTER TABLE agent_ask_receipts ADD COLUMN recovery_text TEXT");
  if (!columns.some(c => c.name === "recovery_checked_at")) db.exec("ALTER TABLE agent_ask_receipts ADD COLUMN recovery_checked_at INTEGER");
  if (!columns.some(c => c.name === "recovery_status")) db.exec("ALTER TABLE agent_ask_receipts ADD COLUMN recovery_status TEXT CHECK(recovery_status IN ('notice','unavailable'))");
  db.exec("CREATE INDEX IF NOT EXISTS agent_ask_recovery_pending ON agent_ask_receipts(created_at) WHERE disposition='live_offered' AND history_stored_at IS NULL AND recovery_checked_at IS NULL");
}
