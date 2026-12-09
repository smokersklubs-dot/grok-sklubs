import type { DatabaseSync } from "node:sqlite";

/**
 * Spec 09, V1-040 / V1-045 (memberprefs.ts): what a shared bot keeps about ONE person of the workspace, for its work for
 * that person only. One row per line (« réponses courtes », « tutoiement »…), secrets already masked. `source`: "member"
 * (they wrote it in « Ce que le bot sait de moi ») or "bot" (the bot saved it while working for them). `workspace_id`: the
 * workspace the bot was shared through when the line was saved (leaving or being removed from it deletes the lines).
 * Only a new table: nothing existing is read or changed. Removing the bot, the account or the workspace removes the lines.
 */
export function memberPrefs(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS member_prefs (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE,
    text TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('member', 'bot')),
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS member_prefs_bot_user ON member_prefs(bot_id, user_id);
  CREATE INDEX IF NOT EXISTS member_prefs_user ON member_prefs(user_id);`);
}
