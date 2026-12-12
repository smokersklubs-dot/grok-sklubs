import type { DatabaseSync } from "node:sqlite";

/**
 * Missions et Créations (docs/experience/MISSIONS-CREATIONS.md §2/§8): the durable tables behind
 * server/src/missionroutes.ts — missions (companion to board tasks, which convert lazily at read
 * time in missionroutes.ts), typed links to existing objects, the immutable activity trail and
 * immutable creation versions. The creations trajectory table gains its catalogue columns here;
 * renders become versions lazily (crv_r<render>) in missionroutes.ts, INSERT OR IGNORE throughout.
 */
export function missionsCreations(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS missions (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_by TEXT NOT NULL, title TEXT NOT NULL, goal TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft', status_source TEXT NOT NULL DEFAULT 'own',
    progress INTEGER, progress_note TEXT NOT NULL DEFAULT '', bot_id TEXT,
    helpers TEXT NOT NULL DEFAULT '[]', budget_usd REAL, deadline INTEGER,
    approvals TEXT NOT NULL DEFAULT 'default',
    origin_kind TEXT NOT NULL DEFAULT 'manual', origin_bot_id TEXT, origin_generation INTEGER,
    origin_thread INTEGER, origin_seq INTEGER, origin_ref TEXT NOT NULL DEFAULT '',
    rev INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ended_at INTEGER)`);
  db.exec("CREATE INDEX IF NOT EXISTS missions_user_updated ON missions(user_id, updated_at DESC)");
  db.exec("CREATE INDEX IF NOT EXISTS missions_bot ON missions(bot_id)");
  db.exec(`CREATE TABLE IF NOT EXISTS work_links (
    id INTEGER PRIMARY KEY AUTOINCREMENT, object_kind TEXT NOT NULL, object_id TEXT NOT NULL,
    kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
    target_bot_id TEXT, target_generation INTEGER, target_thread INTEGER, target_seq INTEGER,
    created_at INTEGER NOT NULL, UNIQUE (object_kind, object_id, kind, ref))`);
  db.exec("CREATE INDEX IF NOT EXISTS work_links_object ON work_links(object_kind, object_id)");
  db.exec(`CREATE TABLE IF NOT EXISTS work_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT, object_kind TEXT NOT NULL, object_id TEXT NOT NULL,
    rev INTEGER NOT NULL, actor_kind TEXT NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL, text TEXT NOT NULL DEFAULT '', data TEXT NOT NULL DEFAULT '{}', at INTEGER NOT NULL)`);
  db.exec("CREATE INDEX IF NOT EXISTS work_events_object ON work_events(object_kind, object_id, id DESC)");
  db.exec(`CREATE TABLE IF NOT EXISTS creation_versions (
    id TEXT PRIMARY KEY, creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE,
    n INTEGER NOT NULL, base_version_id TEXT, author_kind TEXT NOT NULL, author_id TEXT NOT NULL,
    author_name TEXT NOT NULL DEFAULT '', summary TEXT NOT NULL DEFAULT '',
    files TEXT NOT NULL DEFAULT '[]', sources TEXT NOT NULL DEFAULT '[]', mission_id TEXT,
    origin_bot_id TEXT, origin_generation INTEGER, origin_thread INTEGER, origin_seq INTEGER,
    render_id INTEGER, created_at INTEGER NOT NULL, UNIQUE (creation_id, n))`);
  db.exec("CREATE INDEX IF NOT EXISTS creation_versions_creation ON creation_versions(creation_id, n)");
  // Immutable trails: a version or an activity line, once written, never changes or disappears.
  db.exec(`CREATE TRIGGER IF NOT EXISTS creation_versions_no_update BEFORE UPDATE ON creation_versions
    BEGIN SELECT RAISE(ABORT, 'creation_versions are immutable'); END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS creation_versions_no_delete BEFORE DELETE ON creation_versions
    BEGIN SELECT RAISE(ABORT, 'creation_versions are immutable'); END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS work_events_no_update BEFORE UPDATE ON work_events
    BEGIN SELECT RAISE(ABORT, 'work_events are immutable'); END`);
  db.exec(`CREATE TRIGGER IF NOT EXISTS work_events_no_delete BEFORE DELETE ON work_events
    BEGIN SELECT RAISE(ABORT, 'work_events are immutable'); END`);
  // The creations catalogue columns. On a fresh database the trajectory table does not exist yet
  // (agent/creations.ts creates it at module load), so create it here in its full shape first;
  // on an existing one, add whatever is missing (additive only).
  db.exec(`CREATE TABLE IF NOT EXISTS creations (
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, slug TEXT NOT NULL, title TEXT NOT NULL,
    stage TEXT NOT NULL, generation INTEGER, seq INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    kind TEXT, status TEXT, mission_id TEXT, current_version_id TEXT, rev INTEGER NOT NULL DEFAULT 1, created_by TEXT,
    UNIQUE (bot_id, slug))`);
  const cols = new Set((db.prepare("PRAGMA table_info(creations)").all() as { name: string }[]).map((c) => c.name));
  const add: [string, string][] = [
    ["kind", "TEXT"], ["status", "TEXT"], ["mission_id", "TEXT"], ["current_version_id", "TEXT"],
    ["rev", "INTEGER NOT NULL DEFAULT 1"], ["created_by", "TEXT"],
  ];
  for (const [name, type] of add) {
    if (!cols.has(name)) db.exec(`ALTER TABLE creations ADD COLUMN ${name} ${type}`);
  }
}
