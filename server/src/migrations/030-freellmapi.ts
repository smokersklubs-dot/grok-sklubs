import type { DatabaseSync } from "node:sqlite";

export function freeLlmApi(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE freellmapi_keys (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      key_enc TEXT NOT NULL,
      PRIMARY KEY (user_id, provider)
    );
    CREATE TABLE freellmapi_usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      requests INTEGER NOT NULL,
      PRIMARY KEY (user_id, day)
    );
  `);
}
