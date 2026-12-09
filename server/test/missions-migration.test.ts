import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { MIGRATIONS, migrate } from "../src/migrations/index.js";
import { missionsCreations } from "../src/migrations/038-missions-creations.js";

// Migration 038 (docs/experience/MISSIONS-CREATIONS.md §8) on a database that already holds board tasks, créations and
// their renders, as the previous version made them (tables created at load by workboard.ts and agent/creations.ts):
// nothing is lost, board tasks become missions, renders become versions, and running the step again changes nothing.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-mig38-"));
const n = (db: DatabaseSync, sql: string, ...p: string[]) => (db.prepare(sql).get(...p) as { n: number }).n;

function v37WithData(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  db.exec("PRAGMA foreign_keys = ON;");
  migrate(db, file, MIGRATIONS.filter((m) => m.version <= 37));
  const t = 1_765_000_000_000;
  db.prepare("INSERT INTO users (id, email, name, pass_hash, created_at) VALUES ('u1', 'a@example.com', 'A', 'x', ?)").run(t);
  db.prepare("INSERT INTO bots (id, user_id, name, shape, color, created_at, updated_at) VALUES ('b1', 'u1', 'Bot', 'pebble', 'indigo', ?, ?)").run(t, t);
  // The previous code's tables, exactly as they were created at load.
  db.exec(`CREATE TABLE board_tasks (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    bot_id TEXT, priority INTEGER NOT NULL DEFAULT 3, start_at INTEGER, state TEXT NOT NULL DEFAULT 'waiting', acceptance TEXT NOT NULL DEFAULT 'auto',
    armed INTEGER NOT NULL DEFAULT 0, goal_id TEXT, chantier_id TEXT, idea_id TEXT, thread INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '',
    summary TEXT NOT NULL DEFAULT '', batch TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
    started_at INTEGER, ended_at INTEGER);
  CREATE TABLE creations (
    id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, slug TEXT NOT NULL, title TEXT NOT NULL,
    stage TEXT NOT NULL, generation INTEGER, seq INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, UNIQUE (bot_id, slug));
  CREATE TABLE creation_renders (
    id INTEGER PRIMARY KEY AUTOINCREMENT, creation_id TEXT NOT NULL REFERENCES creations(id) ON DELETE CASCADE, n INTEGER NOT NULL,
    stage TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, path TEXT NOT NULL, page_token TEXT, page_version INTEGER,
    copy TEXT, digest TEXT NOT NULL, bytes INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', unchanged INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL);`);
  const task = db.prepare("INSERT INTO board_tasks (id, user_id, title, description, bot_id, state, created_at, updated_at, ended_at) VALUES (?, 'u1', ?, 'desc', 'b1', ?, ?, ?, ?)");
  task.run("t_wait", "Waiting card", "waiting", t, t, null);
  task.run("t_review", "Review card", "review", t, t, null);
  task.run("t_done", "Done card", "done", t, t + 5, t + 5);
  task.run("t_odd", "Unknown state card", "from-a-newer-version", t, t, null);
  db.prepare("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at) VALUES ('cre_poster', 'b1', 'poster', 'Poster', 'ready', ?, ?)").run(t, t);
  db.prepare("INSERT INTO creations (id, bot_id, slug, title, stage, created_at, updated_at) VALUES ('cre_empty', 'b1', 'empty', 'Empty', 'study', ?, ?)").run(t, t);
  const render = db.prepare("INSERT INTO creation_renders (creation_id, n, stage, kind, name, path, copy, digest, bytes, note, created_at) VALUES ('cre_poster', ?, ?, 'image', 'poster.png', 'renders/poster.png', ?, ?, ?, ?, ?)");
  render.run(1, "study", "cre_poster-1.png", "d1", 10, "sketch", t);
  render.run(2, "build", "cre_poster-2.png", "d2", 20, "colours", t + 1);
  render.run(3, "ready", "cre_poster-3.png", "d3", 30, "final", t + 2);
  return db;
}

test("038 on a database with board tasks, créations and renders: missions and versions made, nothing lost", () => {
  const file = path.join(dir, "data.db");
  const db = v37WithData(file);
  const r = migrate(db, file);
  assert.deepEqual(r.applied.slice(0, 1), ["38-missions-creations"], "038 runs first (later steps may follow)");
  assert.ok(r.backup, "a copy is taken before the migration");
  // Nothing lost.
  assert.equal(n(db, "SELECT COUNT(*) AS n FROM board_tasks"), 4);
  assert.equal(n(db, "SELECT COUNT(*) AS n FROM creation_renders"), 3);
  assert.equal(n(db, "SELECT COUNT(*) AS n FROM creations"), 2);
  // Board tasks → missions following their card.
  const missions = db.prepare("SELECT id, user_id, title, goal, status, status_source, progress, bot_id, origin_kind, origin_ref, ended_at FROM missions ORDER BY id").all().map((x) => ({ ...x }));
  assert.deepEqual(missions.map((m: any) => [m.id, m.status, m.status_source, m.progress]), [
    ["mis_bt_t_done", "done", "board", 100], ["mis_bt_t_odd", "uncertain", "board", null], ["mis_bt_t_review", "decision", "board", null], ["mis_bt_t_wait", "waiting", "board", null],
  ]);
  assert.ok(missions.every((m: any) => m.user_id === "u1" && m.bot_id === "b1" && m.origin_kind === "board" && m.goal === "desc"));
  assert.equal(n(db, "SELECT COUNT(*) AS n FROM work_links WHERE kind = 'execution' AND ref LIKE 'board:%'"), 4);
  // Créations: kind, status, one version per render, the last one current; nothing copied.
  const poster = db.prepare("SELECT kind, status, current_version_id, rev, stage FROM creations WHERE id = 'cre_poster'").get() as any;
  assert.deepEqual({ ...poster }, { kind: "image", status: "review", current_version_id: `crv_r${3}`, rev: 1, stage: "ready" });
  const empty = db.prepare("SELECT kind, status, current_version_id FROM creations WHERE id = 'cre_empty'").get() as any;
  assert.deepEqual({ ...empty }, { kind: "other", status: "draft", current_version_id: null });
  const versions = db.prepare("SELECT id, n, base_version_id, author_kind, author_id, summary, files, render_id FROM creation_versions ORDER BY n").all() as any[];
  assert.deepEqual(versions.map((v) => [v.id, v.n, v.base_version_id, v.summary, v.render_id]), [["crv_r1", 1, null, "sketch", 1], ["crv_r2", 2, "crv_r1", "colours", 2], ["crv_r3", 3, "crv_r2", "final", 3]]);
  assert.ok(versions.every((v) => v.author_kind === "bot" && v.author_id === "b1"));
  assert.deepEqual(JSON.parse(versions[0].files), [{ kind: "render", path: "renders/poster.png", name: "poster.png", bytes: 10, digest: "d1", renderId: 1, pageToken: null, pageVersion: null }]);
  assert.throws(() => db.exec("UPDATE creation_versions SET summary = 'x'"), /cannot be changed/);
  assert.equal((db.prepare("PRAGMA foreign_key_check").all()).length, 0);
  assert.equal((db.prepare("PRAGMA integrity_check").get() as { integrity_check: string }).integrity_check, "ok");

  // Running the step again (a crash after it, a copy restored…) changes nothing and duplicates nothing.
  const count = () => ["missions", "work_links", "creation_versions", "work_events"].map((t) => n(db, `SELECT COUNT(*) AS n FROM ${t}`));
  const was = count();
  db.exec("BEGIN"); missionsCreations(db); db.exec("COMMIT");
  assert.deepEqual(count(), was);
  assert.equal((db.prepare("SELECT current_version_id FROM creations WHERE id = 'cre_poster'").get() as any).current_version_id, "crv_r3");
  // A second run of migrate: nothing to do.
  assert.deepEqual(migrate(db, file).applied, []);
  db.close();
});

test("038 on a new database: the créations tables are made with every column (the same schema both ways)", () => {
  const fresh = new DatabaseSync(path.join(dir, "fresh.db"));
  migrate(fresh, path.join(dir, "fresh.db"));
  const upgraded = new DatabaseSync(path.join(dir, "data.db"));
  const cols = (db: DatabaseSync, t: string) => (db.prepare(`PRAGMA table_info(${t})`).all() as any[]).map((c) => `${c.name} ${c.type} ${c.notnull} ${c.dflt_value}`).sort();
  for (const t of ["creations", "creation_renders"]) assert.deepEqual(cols(fresh, t), cols(upgraded, t), t);
  fresh.close(); upgraded.close();
});
