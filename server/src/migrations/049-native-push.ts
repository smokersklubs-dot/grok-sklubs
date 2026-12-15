import type { DatabaseSync } from "node:sqlite";

/** Additive. The native alert tokens have a separate lifecycle from Web Push and Live Activity tokens.
 * Deleting/revoking a session or account removes its devices automatically. The opaque session hash is never returned.
 */
export function nativePushSchema(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS native_push_devices (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT NOT NULL REFERENCES sessions(token_hash) ON DELETE CASCADE,
    platform TEXT NOT NULL CHECK(platform IN ('ios','android')),
    app_id TEXT NOT NULL,
    environment TEXT NOT NULL CHECK(environment IN ('production','sandbox')),
    token_hash TEXT NOT NULL,
    token_enc TEXT NOT NULL,
    label TEXT NOT NULL,
    enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
    created_at INTEGER NOT NULL,
    refreshed_at INTEGER NOT NULL,
    last_ok_at INTEGER,
    failures INTEGER NOT NULL DEFAULT 0,
    UNIQUE(session_hash,platform,app_id),
    UNIQUE(platform,app_id,environment,token_hash)
  );
  CREATE INDEX IF NOT EXISTS native_push_devices_user ON native_push_devices(user_id,enabled);`);
}
