import type {DatabaseSync} from "node:sqlite";
// Additive candidate migration; reconcile number with other development branches before merging.
export function computeDeliveries(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS cm07_deliveries(
 job_id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
 generation INTEGER NOT NULL, thread INTEGER NOT NULL, manifest_digest TEXT NOT NULL,
 row_seq INTEGER NOT NULL CHECK(row_seq>0), created_at INTEGER NOT NULL
 );`);
}
