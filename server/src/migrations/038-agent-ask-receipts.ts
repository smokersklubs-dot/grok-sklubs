import type { DatabaseSync } from "node:sqlite";

/** Metadata only: no message text, prompts, credentials or collective-memory data. */
export function agentAskReceipts(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS agent_ask_receipts (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    ask_id TEXT NOT NULL,
    asker_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    responder_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    asker_generation INTEGER NOT NULL,
    responder_generation INTEGER NOT NULL,
    disposition TEXT NOT NULL CHECK(disposition IN ('live_offered','queued','no_reply','blocked')),
    queue_id INTEGER,
    created_at INTEGER NOT NULL,
    PRIMARY KEY(user_id, ask_id),
    CHECK((disposition = 'queued' AND queue_id IS NOT NULL) OR (disposition != 'queued' AND queue_id IS NULL))
  )`);
}
