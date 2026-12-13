import type {DatabaseSync} from "node:sqlite";
export function missionReporting(db:DatabaseSync){
 db.exec(`
 CREATE TABLE IF NOT EXISTS ma03_reporting (
  board TEXT PRIMARY KEY REFERENCES ma03_boards(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL, cursor INTEGER NOT NULL DEFAULT 0
 );
 CREATE TABLE IF NOT EXISTS ma03_report_batches (
  id TEXT PRIMARY KEY, board TEXT NOT NULL REFERENCES ma03_boards(id) ON DELETE CASCADE,
  lead TEXT NOT NULL, generation INTEGER NOT NULL, after_seq INTEGER NOT NULL, through_seq INTEGER NOT NULL,
  created INTEGER NOT NULL, queue_id INTEGER, state TEXT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS ma03_report_batches_board ON ma03_report_batches(board,created);
 CREATE INDEX IF NOT EXISTS ma03_report_batches_lead ON ma03_report_batches(lead,created);
 `);
}
