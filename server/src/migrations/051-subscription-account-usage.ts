import type { DatabaseSync } from "node:sqlite";

/** Additive: old per-engine observations are not attributed retroactively. */
export function subscriptionAccountUsage(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS subscription_account_usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      engine TEXT NOT NULL CHECK(engine IN ('claude-code','codex')),
      account_id TEXT NOT NULL,
      source TEXT NOT NULL CHECK(source IN ('claude-cli','codex-personal')),
      plan TEXT, five_hour REAL, seven_day REAL, resets_at INTEGER,
      at INTEGER NOT NULL,
      PRIMARY KEY(user_id, engine, account_id)
    );
    CREATE TABLE IF NOT EXISTS subscription_bot_usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
      engine TEXT NOT NULL CHECK(engine IN ('claude-code','codex')),
      account_id TEXT, at INTEGER NOT NULL,
      PRIMARY KEY(user_id, bot_id, engine)
    );
  `);
}
