import type { DatabaseSync } from "node:sqlite";

/**
 * Missions and Créations (docs/experience/MISSIONS-CREATIONS.md §8).
 *
 * New tables: `missions` (the work: responsible bot, helpers, constraints, origin, revision), `work_links` (typed links of
 * a mission or a création to existing objects: a conversation, an exact message, an approval, a board task, a goal, a
 * page, a library file, a source), `work_events` (the activity, one line per change with the object's revision; never
 * edited) and `creation_versions` (immutable versions of a création; files are references, never copies).
 *
 * `creations` (made at load by agent/creations.ts until now) becomes the Créations catalogue: on a new database it is
 * created here with every column; on an existing one the new columns are added.
 *
 * Backfill, additive and safe to run again (deterministic ids, INSERT OR IGNORE; nothing is deleted or rewritten):
 *  - each board task becomes a mission `mis_bt_<task>` that follows the task's state (status_source 'board') and links
 *    the task as its execution;
 *  - each création gets a kind (from its last render) and a status (stage 'ready' → review, else draft), each render a
 *    version `crv_r<render>` that references it, the last one being the current version.
 * The previous code reads the database as before (it ignores the new tables and columns).
 */
const has = (db: DatabaseSync, table: string) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
const columns = (db: DatabaseSync, table: string) => (db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).map((c) => c.name);

/** The columns added to `creations`, written the same way in CREATE TABLE and ALTER TABLE (same schema both ways). */
const CREATION_COLUMNS: [string, string][] = [
  ["kind", "TEXT NOT NULL DEFAULT 'other'"],
  ["status", "TEXT NOT NULL DEFAULT 'draft'"],
  ["mission_id", "TEXT"],
  ["current_version_id", "TEXT"],
  ["rev", "INTEGER NOT NULL DEFAULT 1"],
  ["created_by", "TEXT NOT NULL DEFAULT ''"],
];

export function missionsCreations(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS missions (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, created_by TEXT NOT NULL,
    title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft', status_source TEXT NOT NULL DEFAULT 'own',
    progress INTEGER, progress_note TEXT NOT NULL DEFAULT '', bot_id TEXT, helpers TEXT NOT NULL DEFAULT '[]',
    budget_usd REAL, deadline INTEGER, approvals TEXT NOT NULL DEFAULT 'default',
    origin_kind TEXT NOT NULL DEFAULT 'manual', origin_bot_id TEXT, origin_generation INTEGER, origin_thread INTEGER, origin_seq INTEGER,
    origin_ref TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS missions_user ON missions(user_id, updated_at);
  CREATE INDEX IF NOT EXISTS missions_bot ON missions(bot_id, status);
  CREATE TABLE IF NOT EXISTS work_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    object_kind TEXT NOT NULL, object_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
    bot_id TEXT, generation INTEGER, thread INTEGER, seq INTEGER, created_at INTEGER NOT NULL,
    UNIQUE (object_kind, object_id, kind, ref)
  );
  CREATE INDEX IF NOT EXISTS work_links_ref ON work_links(kind, ref);
  CREATE INDEX IF NOT EXISTS work_links_place ON work_links(bot_id, generation, thread);
  CREATE TABLE IF NOT EXISTS work_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    object_kind TEXT NOT NULL, object_id TEXT NOT NULL, rev INTEGER NOT NULL, at INTEGER NOT NULL,
    actor_kind TEXT NOT NULL, actor_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}'
  );
  CREATE INDEX IF NOT EXISTS work_events_object ON work_events(object_kind, object_id, id);
  CREATE TRIGGER IF NOT EXISTS work_events_no_update BEFORE UPDATE ON work_events BEGIN SELECT RAISE(ABORT, 'the activity log cannot be edited'); END;`);

  if (!has(db, "creations")) {
    db.exec(`CREATE TABLE creations (
      id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, slug TEXT NOT NULL, title TEXT NOT NULL,
      stage TEXT NOT NULL, generation INTEGER, seq INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      ${CREATION_COLUMNS.map(([n, d]) => `${n} ${d}`).join(", ")}, UNIQUE (bot_id, slug))`);
  } else {
    const have = columns(db, "creations");
    for (const [n, d] of CREATION_COLUMNS) if (!have.includes(n)) db.exec(`ALTER TABLE creations ADD COLUMN ${n} ${d}`);
  }
  if (!has(db, "creation_renders")) {
    db.exec(`CREATE TABLE creation_renders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE, n INTEGER NOT NULL,
      stage TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, page_token TEXT, page_version INTEGER,
      copy TEXT, digest TEXT NOT NULL, bytes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', unchanged INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS creation_renders_by_creation ON creation_renders (creation_id, n);`);
  }
  db.exec(`CREATE TABLE IF NOT EXISTS creation_versions (
    id TEXT PRIMARY KEY, creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE, n INTEGER NOT NULL, base_version_id TEXT,
    author_kind TEXT NOT NULL, author_id TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', files TEXT NOT NULL DEFAULT '[]', sources TEXT NOT NULL DEFAULT '[]',
    mission_id TEXT, bot_id TEXT, generation INTEGER, thread INTEGER, seq INTEGER, render_id INTEGER, created_at INTEGER NOT NULL,
    UNIQUE (creation_id, n)
  );
  CREATE INDEX IF NOT EXISTS creation_versions_mission ON creation_versions(mission_id);
  CREATE TRIGGER IF NOT EXISTS creation_versions_immutable BEFORE UPDATE ON creation_versions BEGIN SELECT RAISE(ABORT, 'a version cannot be changed: save a new one'); END;
  CREATE INDEX IF NOT EXISTS creations_mission ON creations(mission_id);`);

  // ── Backfill: board tasks → missions ────────────────────────────────────────────────────────────────────────────
  if (has(db, "board_tasks")) {
    db.exec(`INSERT OR IGNORE INTO missions (id, user_id, created_by, title, goal, status, status_source, progress, bot_id, origin_kind, origin_ref, rev, created_at, updated_at, ended_at)
      SELECT 'mis_bt_' || t.id, t.user_id, t.user_id, t.title, t.description,
        CASE t.state WHEN 'waiting' THEN 'waiting' WHEN 'running' THEN 'running' WHEN 'review' THEN 'decision' WHEN 'delivering' THEN 'running'
          WHEN 'blocked' THEN 'blocked' WHEN 'done' THEN 'done' ELSE 'uncertain' END,
        'board', CASE t.state WHEN 'done' THEN 100 ELSE NULL END, t.bot_id, 'board', t.id, 1, t.created_at, t.updated_at, t.ended_at
      FROM board_tasks t JOIN users u ON u.id = t.user_id;
    INSERT OR IGNORE INTO work_links (user_id, object_kind, object_id, kind, ref, label, created_at)
      SELECT t.user_id, 'mission', 'mis_bt_' || t.id, 'execution', 'board:' || t.id, t.title, t.created_at
      FROM board_tasks t JOIN missions m ON m.id = 'mis_bt_' || t.id;`);
  }

  // ── Backfill: creations and their renders → kinds, statuses, versions ───────────────────────────────────────────
  db.exec(`UPDATE creations SET
      kind = CASE (SELECT r.kind FROM creation_renders r WHERE r.creation_id = creations.id ORDER BY r.n DESC LIMIT 1)
        WHEN 'page' THEN 'page' WHEN 'image' THEN 'image' WHEN 'video' THEN 'video' WHEN 'file' THEN 'files' ELSE 'other' END,
      status = CASE stage WHEN 'ready' THEN 'review' ELSE 'draft' END
    WHERE current_version_id IS NULL;
  INSERT OR IGNORE INTO creation_versions (id, creation_id, n, base_version_id, author_kind, author_id, summary, files, sources, bot_id, render_id, created_at)
    SELECT 'crv_r' || r.id, r.creation_id, r.n,
      (SELECT 'crv_r' || p.id FROM creation_renders p WHERE p.creation_id = r.creation_id AND p.n < r.n ORDER BY p.n DESC LIMIT 1),
      'bot', c.bot_id, r.note,
      json_array(json_object('kind', 'render', 'path', r.path, 'name', r.name, 'bytes', r.bytes, 'digest', r.digest, 'renderId', r.id, 'pageToken', r.page_token, 'pageVersion', r.page_version)),
      '[]', c.bot_id, r.id, r.created_at
    FROM creation_renders r JOIN creations c ON c.id = r.creation_id;
  UPDATE creations SET current_version_id = (SELECT 'crv_r' || r.id FROM creation_renders r WHERE r.creation_id = creations.id ORDER BY r.n DESC LIMIT 1)
    WHERE current_version_id IS NULL;`);
}
