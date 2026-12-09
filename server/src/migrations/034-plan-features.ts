import type { DatabaseSync } from "node:sqlite";

/**
 * Spec 09, V1-002: two switches per plan (hosted.ts plans). `shared_agents`: the account may share its bots with a
 * team (workspaces.ts, on by default, as before). `meetings`: its bots may join a video meeting (meetingbot/, off by
 * default, the spec's "features.meetings" default). Only new columns with defaults: nothing else is read or changed.
 */
export function planFeatures(db: DatabaseSync) {
  const cols = (db.prepare("PRAGMA table_info(plans)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("shared_agents")) db.exec("ALTER TABLE plans ADD COLUMN shared_agents INTEGER NOT NULL DEFAULT 1");
  if (!cols.includes("meetings")) db.exec("ALTER TABLE plans ADD COLUMN meetings INTEGER NOT NULL DEFAULT 0");
}
