import type { DatabaseSync } from "node:sqlite";

/**
 * Studio background jobs.
 * - studio_exports gains `variant` (the platform of a multi-platform export, '' for the project's own format) in its
 *   unique key, `batch` (the one click that queued it), `started` (when the desktop took it, for the progress bar) and
 *   `cover` (the cover image saved next to the MP4). SQLite cannot change a UNIQUE constraint, so the table is copied
 *   into a new one; every existing row keeps its values (variant '').
 * - studio_tasks: the other long studio jobs (voice cleaning, reading a rush with Whisper, finding cuts), queued and
 *   leased exactly like the exports (studiotasks.ts), so they survive a restart and can be cancelled.
 */
export function studioJobs(db: DatabaseSync) {
  db.exec(`CREATE TABLE studio_exports_next (
    id TEXT PRIMARY KEY, bot TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE,
    generation INTEGER NOT NULL, project TEXT NOT NULL, version INTEGER NOT NULL, thread INTEGER NOT NULL,
    narration INTEGER NOT NULL, language TEXT NOT NULL, locale TEXT NOT NULL, story TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'queued', lease TEXT, expires INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0, file TEXT, error TEXT, updated INTEGER NOT NULL,
    variant TEXT NOT NULL DEFAULT '', batch TEXT, started INTEGER NOT NULL DEFAULT 0, cover TEXT,
    UNIQUE(bot,generation,project,version,thread,narration,language,variant)
  );
  INSERT INTO studio_exports_next (id,bot,generation,project,version,thread,narration,language,locale,story,state,lease,expires,attempts,file,error,updated)
    SELECT id,bot,generation,project,version,thread,narration,language,locale,story,state,lease,expires,attempts,file,error,updated FROM studio_exports;
  DROP TABLE studio_exports;
  ALTER TABLE studio_exports_next RENAME TO studio_exports;
  CREATE INDEX studio_exports_queue ON studio_exports(state,updated);
  CREATE TABLE studio_tasks (
    id TEXT PRIMARY KEY, bot TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, generation INTEGER NOT NULL,
    user_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, input TEXT NOT NULL, locale TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'queued', stage TEXT NOT NULL DEFAULT '', lease TEXT, expires INTEGER NOT NULL DEFAULT 0,
    attempts INTEGER NOT NULL DEFAULT 0, estimate INTEGER NOT NULL DEFAULT 0, result TEXT, error TEXT, code TEXT,
    created INTEGER NOT NULL, started INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL
  );
  CREATE INDEX studio_tasks_queue ON studio_tasks(state,updated);
  CREATE INDEX studio_tasks_owner ON studio_tasks(bot,kind,key);`);
}
