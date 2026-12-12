import type {DatabaseSync} from "node:sqlite";
/** Receipt proves the tool loaded a batch, not that a model or the owner saw its answer. */
export function missionReportReceipts(db:DatabaseSync){
 db.exec("CREATE TABLE IF NOT EXISTS ma03_report_receipts (batch TEXT PRIMARY KEY REFERENCES ma03_report_batches(id) ON DELETE CASCADE, loaded_at INTEGER NOT NULL)");
}
