import type {DatabaseSync} from "node:sqlite";
export function gameCheckpoints(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS creative_game_checkpoints (
 project_id TEXT PRIMARY KEY REFERENCES creative_game_projects(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL, project_digest TEXT NOT NULL, snapshot_enc TEXT NOT NULL, updated_at INTEGER NOT NULL
 );`);
}
