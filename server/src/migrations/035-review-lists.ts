import type { DatabaseSync } from "node:sqlite";

/**
 * Spec 09, V1-065 (reviewlists.ts): the account's « autoriser / bloquer » lists that guide the automatic action reviewer
 * (agent/authorize.ts). One row per account; `allow_list` and `block_list` are JSON arrays of short lines in the user's
 * own words. Only a new table: nothing existing is read or changed.
 */
export function reviewLists(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS review_lists (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    allow_list TEXT NOT NULL DEFAULT '[]', block_list TEXT NOT NULL DEFAULT '[]', updated_at INTEGER NOT NULL
  );`);
}
