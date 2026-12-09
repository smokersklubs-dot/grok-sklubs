import type { DatabaseSync } from "node:sqlite";
import { missionSavepoint } from "./mission-queue-link.js";

/** A known interrupted queue row is never converted into a generic mission retry.
 * Retain evidence and receipts; quarantine only the exact persisted task/report.
 * A terminal record still owns its queue identity, so it also prohibits replay.
 */
export function quarantineLinkedMission(db: DatabaseSync, botId: string, queueId: number): boolean {
 if (!botId || !Number.isSafeInteger(queueId) || queueId < 1) return false;
 return missionSavepoint(db, () => {
  const task = db.prepare("SELECT 1 FROM ma03_tasks WHERE bot=? AND queue_id=?").get(botId, queueId);
  const report = db.prepare("SELECT 1 FROM ma03_report_batches WHERE lead=? AND queue_id=?").get(botId, queueId);
  if (!task && !report) return false;
  db.prepare("UPDATE ma03_tasks SET state='uncertain' WHERE bot=? AND queue_id=? AND state IN ('dispatching','queued')").run(botId, queueId);
  db.prepare("UPDATE ma03_report_batches SET state='uncertain' WHERE lead=? AND queue_id=? AND state IN ('claimed','queued')").run(botId, queueId);
  return true;
 });
}
