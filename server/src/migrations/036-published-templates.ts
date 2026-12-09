import type { DatabaseSync } from "node:sqlite";

/**
 * Spec 09, V1-073 (templatepublish.ts): team files an account publishes with a link. `id` is the link's unguessable
 * token ("pub-…"); `scope` is "team" (the members of `workspace_id` only) or "public" (any signed-in account of this
 * server that has the link; never listed). `text` is the team file, secrets already masked. Only a new table: nothing
 * existing is read or changed. Removing the account or the workspace removes its publications (bots made stay).
 */
export function publishedTemplates(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS published_templates (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL CHECK (scope IN ('team', 'public')),
    workspace_id TEXT REFERENCES workspaces(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    text TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS published_templates_user ON published_templates(user_id);
  CREATE INDEX IF NOT EXISTS published_templates_ws ON published_templates(workspace_id);`);
}
