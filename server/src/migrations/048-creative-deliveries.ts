import type {DatabaseSync} from "node:sqlite";
export function creativeDeliveries(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS creative_deliveries (
 job_id TEXT PRIMARY KEY REFERENCES creative_jobs(id) ON DELETE CASCADE,
 output_digest TEXT NOT NULL, row_seq INTEGER NOT NULL CHECK(row_seq>0),
 image_path TEXT NOT NULL, report_path TEXT NOT NULL, created_at INTEGER NOT NULL
 );`);
}
