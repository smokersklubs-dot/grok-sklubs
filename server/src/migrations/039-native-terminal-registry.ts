import { memberPrefs } from "./037-member-prefs.js";
import { audienceHolds } from "./038-audience-holds.js";
import type { DatabaseSync } from "node:sqlite";

export function nativeTerminalRegistry(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS native_terminal_operations (
      bot_id TEXT PRIMARY KEY REFERENCES bots(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT NOT NULL,
      action TEXT NOT NULL,
      started_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS native_terminal_sessions (
      bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL,
      state TEXT NOT NULL CHECK(state IN ('live','missing','closed')),
      profile_id TEXT,
      created_at INTEGER NOT NULL,
      observed_at INTEGER NOT NULL,
      PRIMARY KEY(bot_id, session_id)
    );
    CREATE INDEX IF NOT EXISTS native_terminal_sessions_owner ON native_terminal_sessions(user_id,bot_id,state);
  `);
}

/** Main lineage plus the known terminal-only v37 branch. All three are additive and idempotent. */
export function reconcileNativeTerminal(db: DatabaseSync) {
  memberPrefs(db);
  audienceHolds(db);
  nativeTerminalRegistry(db);
}
