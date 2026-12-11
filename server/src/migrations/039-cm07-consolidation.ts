import type { DatabaseSync } from "node:sqlite";
import { gameAssetBytes } from "./037-game-asset-bytes.js";
import { computeDeliveries } from "./039-compute-deliveries.js";

/** Read-only lineage check: numeric versions from other branches are not interchangeable. */
export function assertCm07MigrationLineage(db: DatabaseSync, version: number) {
  const exists = (name: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
  const missing: string[] = [];
  const require = (name: string) => { if (!exists(name)) missing.push(name); };
  if (version >= 33) require("creative_director_projects");
  if (version >= 34) require("creative_jobs");
  if (version >= 35) require("creative_deliveries");
  if (version >= 36) require("creative_game_projects");
  // The unpublished CM07 draft used version 37 for its delivery table.
  const draft = (version === 37 || version === 38) && exists("cm07_deliveries");
  if (version >= 37 && !draft) require("creative_game_asset_bytes");
  if (version >= 38) require("creative_game_checkpoints");
  if (version >= 39 || draft) {
    require("cm07_deliveries");
    const columns = new Set(db.prepare("PRAGMA table_info(cm07_deliveries)").all().map(row => row.name));
    for (const name of ["job_id", "user_id", "bot_id", "generation", "thread", "manifest_digest", "row_seq", "created_at"])
      if (!columns.has(name)) missing.push("cm07_deliveries." + name);
  }
  if (missing.length) throw Error(`CM07 migration lineage mismatch at version ${version}: missing ${missing.join(", ")}; use a reviewed consolidation on a backup.`);
}

/** Preserve published creative steps 37/38; repair a known draft-37 gap and retain existing delivery rows. */
export function consolidateCm07Deliveries(db: DatabaseSync) {
  gameAssetBytes(db);
  computeDeliveries(db);
  assertCm07MigrationLineage(db, 39);
}
