import type { DatabaseSync } from "node:sqlite";

/**
 * The phone app's real push notifications and the store rules for shared chats (docs/STORES.md):
 * - mobile_push_tokens: one Expo push token per installed app (mobilepush.ts). Expo's push service forwards to FCM
 *   (Android) and APNs (iOS); the token is not a secret on its own (sending also needs the Expo project), but it is still
 *   only shown to its owner. Removed when the app signs out, when Expo answers DeviceNotRegistered, or with the account.
 * - push_action_uses: each signed action of a notification (« Autoriser » / « Refuser » on an approval) is used once;
 *   a second tap answers with the first result (idempotent). Kept a day, then swept.
 * - user_blocks: « Bloquer » a person in a shared chat: their messages are hidden from the one who blocked them.
 * - message_reports.author: who wrote a reported message in a shared chat (empty for a bot's reply). The table is made by
 *   reports.ts when it loads, so on a new database it does not exist yet here and gets the column from there.
 */
export function mobilePush(db: DatabaseSync) {
  db.exec(`CREATE TABLE mobile_push_tokens (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, token TEXT NOT NULL UNIQUE,
    platform TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', app_version TEXT NOT NULL DEFAULT '', enabled INTEGER NOT NULL DEFAULT 1,
    created_at INTEGER NOT NULL, last_ok_at INTEGER, failures INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX mobile_push_tokens_user ON mobile_push_tokens(user_id);
  CREATE TABLE push_action_uses (
    jti TEXT PRIMARY KEY, user_id TEXT NOT NULL, result TEXT NOT NULL, used_at INTEGER NOT NULL
  );
  CREATE TABLE user_blocks (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, blocked_id TEXT NOT NULL, blocked_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, PRIMARY KEY (user_id, blocked_id)
  );`);
  const reports = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'message_reports'").get();
  if (reports) {
    const cols = (db.prepare("PRAGMA table_info(message_reports)").all() as Array<{ name: string }>).map((c) => c.name);
    if (!cols.includes("author")) db.exec("ALTER TABLE message_reports ADD COLUMN author TEXT NOT NULL DEFAULT ''");
  }
}
