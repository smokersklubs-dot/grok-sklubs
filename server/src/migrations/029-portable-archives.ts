import type { DatabaseSync } from "node:sqlite";

/** Additive archive storage; both content columns participate in the existing data-key rotation. */
export function portableArchives(db: DatabaseSync) {
  db.exec(`CREATE TABLE portable_archives (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    content_digest TEXT NOT NULL,
    summary_enc TEXT NOT NULL,
    payload_enc TEXT NOT NULL,
    byte_size INTEGER NOT NULL CHECK (byte_size >= 0),
    created_at INTEGER NOT NULL,
    UNIQUE(user_id, bot_id, content_digest)
  );
  CREATE INDEX portable_archives_owner_bot ON portable_archives(user_id, bot_id, created_at DESC);`);
}
