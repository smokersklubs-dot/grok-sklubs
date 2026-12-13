import type {DatabaseSync} from "node:sqlite";
export function gameAssetBytes(db:DatabaseSync){
 db.exec(`CREATE TABLE IF NOT EXISTS creative_game_asset_bytes (
 project_id TEXT NOT NULL REFERENCES creative_game_projects(id) ON DELETE CASCADE,
 asset_id TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL CHECK(size>=28 AND size<=2000000),
 bytes_enc TEXT NOT NULL, PRIMARY KEY(project_id,asset_id)
 );`);
}
