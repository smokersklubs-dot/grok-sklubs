import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { missionsCreations } from "../src/migrations/048-missions-creations.js";

// Migration 048 (missions-creations): tables + triggers on a database that already holds the
// trajectory tables in their original shape; a fresh database gets the full creations shape;
// running it twice changes nothing.
test("migration 048: creates the work tables, extends creations, is idempotent and immutable", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE users (id TEXT PRIMARY KEY)");
    db.exec("CREATE TABLE bots (id TEXT PRIMARY KEY, user_id TEXT)");
    db.exec(`CREATE TABLE creations (
      id TEXT PRIMARY KEY, bot_id TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL,
      stage TEXT NOT NULL, generation INTEGER, seq INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      UNIQUE (bot_id, slug))`);
    db.exec("INSERT INTO users VALUES ('u1')");
    db.exec("INSERT INTO bots VALUES ('bot1', 'u1')");
    db.exec("INSERT INTO creations VALUES ('cre1', 'bot1', 'one', 'One', 'study', 1, 1, 100, 100)");

    missionsCreations(db);
    missionsCreations(db);

    const tables = new Set((db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name));
    for (const t of ["missions", "work_links", "work_events", "creation_versions"]) assert.ok(tables.has(t), t);
    const cols = new Set((db.prepare("PRAGMA table_info(creations)").all() as { name: string }[]).map((c) => c.name));
    for (const c of ["kind", "status", "mission_id", "current_version_id", "rev", "created_by"]) assert.ok(cols.has(c), c);
    // The pre-existing trajectory row survived untouched apart from the new defaults.
    const row = db.prepare("SELECT slug, rev, kind FROM creations WHERE id = 'cre1'").get() as { slug: string; rev: number; kind: string | null };
    assert.equal(row.slug, "one");
    assert.equal(row.rev, 1);
    assert.equal(row.kind, null);

    db.exec(`INSERT INTO creation_versions (id, creation_id, n, author_kind, author_id, created_at)
             VALUES ('crv_1', 'cre1', 1, 'user', 'u1', 100)`);
    assert.throws(() => db.exec("UPDATE creation_versions SET summary = 'x' WHERE id = 'crv_1'"), /immutable/);
    assert.throws(() => db.exec("DELETE FROM creation_versions WHERE id = 'crv_1'"), /immutable/);
    db.exec(`INSERT INTO work_events (object_kind, object_id, rev, actor_kind, actor_id, kind, at)
             VALUES ('mission', 'mis_1', 1, 'user', 'u1', 'created', 100)`);
    assert.throws(() => db.exec("UPDATE work_events SET text = 'x'"), /immutable/);
  } finally {
    db.close();
  }
});

test("migration 048: a fresh database gains the full creations shape directly", () => {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE users (id TEXT PRIMARY KEY)");
    db.exec("CREATE TABLE bots (id TEXT PRIMARY KEY, user_id TEXT)");
    missionsCreations(db);
    const cols = new Set((db.prepare("PRAGMA table_info(creations)").all() as { name: string }[]).map((c) => c.name));
    for (const c of ["id", "bot_id", "slug", "title", "stage", "kind", "status", "mission_id", "current_version_id", "rev", "created_by"]) {
      assert.ok(cols.has(c), c);
    }
  } finally {
    db.close();
  }
});
