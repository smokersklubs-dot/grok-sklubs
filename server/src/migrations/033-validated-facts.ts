import type { DatabaseSync } from "node:sqlite";

/**
 * « Faits validés » (facts.ts): the account's base of facts (certifications, figures, client references, awards,
 * guarantees…) that bots may state in marketing content, and the claims-check switch (on unless the owner turns it off).
 * Only new tables: nothing existing is read or changed. `status`: proposed (a bot or the owner wrote it), validated (the
 * human owner said it is true: validated_at, validated_by), retracted (no longer true). `proposed_by_bot`: the bot that
 * proposed it ('' when the owner wrote it); its name is kept so the line still reads after the bot is deleted.
 */
export function validatedFacts(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS validated_facts (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    text TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', source TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'proposed', proposed_by_bot TEXT NOT NULL DEFAULT '', proposed_by_name TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL, validated_at INTEGER, validated_by TEXT, retracted_at INTEGER, updated_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS validated_facts_user ON validated_facts(user_id, status);
  CREATE TABLE IF NOT EXISTS fact_settings (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, check_claims INTEGER NOT NULL DEFAULT 1);`);
}
