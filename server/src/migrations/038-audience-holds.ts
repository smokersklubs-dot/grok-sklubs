import type { DatabaseSync } from "node:sqlite";

/**
 * Spec 09, V1-062 (audiencecheck.ts): a reply held back before it was posted in a group chat, because it may show
 * private information (a secret, a line of the bot's private memory, a person's private preference, words from a private
 * conversation, contact details…). It waits for the owner's choice: the safe version, the original, an edited text, or
 * nothing. `original` and `safe` are the two texts the owner chooses between; `findings` is the JSON list of what was
 * found (sharechecktypes.ts). `notice_gen` / `notice_seq`: the notice in the owner's chat that carries the buttons.
 * Only a new table: nothing existing is read or changed, and it does not depend on any other step after 037. Removing
 * the bot removes its held replies.
 */
export function audienceHolds(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS audience_holds (
    id TEXT PRIMARY KEY,
    bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    group_id TEXT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('reply', 'routine')),
    original TEXT NOT NULL,
    safe TEXT NOT NULL,
    findings TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'safe', 'original', 'edited', 'dropped')),
    notice_gen INTEGER,
    notice_seq INTEGER,
    created_at INTEGER NOT NULL,
    decided_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS audience_holds_bot ON audience_holds(bot_id, status);`);
}
