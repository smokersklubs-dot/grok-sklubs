import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { assertNativeMigrationLineage } from "../src/migrations/lineage-guard.js";

function fixture(fn: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(":memory:");
  try { fn(db); } finally { db.close(); }
}
const common = (db: DatabaseSync) => db.exec(`CREATE TABLE validated_facts(id TEXT); CREATE TABLE fact_settings(id TEXT);
 CREATE TABLE plans(shared_agents INTEGER,meetings INTEGER); CREATE TABLE review_lists(id TEXT); CREATE TABLE published_templates(id TEXT);`);
const terminal = (db: DatabaseSync) => db.exec("CREATE TABLE native_terminal_operations(id TEXT); CREATE TABLE native_terminal_sessions(id TEXT);");
const receipts = (db: DatabaseSync) => db.exec("CREATE TABLE agent_ask_receipts(id TEXT,history_stored_at INTEGER,recovery_text TEXT,recovery_checked_at INTEGER,recovery_status TEXT);");
test("creative v37 cannot masquerade as main v37 and preflight is read-only", () => fixture(db => {
  db.exec("CREATE TABLE creative_director_projects(id TEXT); CREATE TABLE creative_jobs(id TEXT); PRAGMA user_version=37;");
  const before = db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
  assert.throws(() => assertNativeMigrationLineage(db,37), /lineage mismatch.*validated_facts/);
  assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(),before);
  assert.equal(db.prepare("PRAGMA user_version").get()?.user_version,37);
}));
test("known main and unpublished draft v37/v38 lineages remain admissible", () => fixture(db => {
  common(db); db.exec("CREATE TABLE member_prefs(id TEXT); CREATE TABLE audience_holds(id TEXT)");
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,38));
  db.exec("DROP TABLE member_prefs; DROP TABLE audience_holds"); terminal(db);
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,37));
  assert.throws(() => assertNativeMigrationLineage(db,38),/audience_holds/);
  receipts(db); assert.doesNotThrow(() => assertNativeMigrationLineage(db,38));
}));
test("v39 permits deferred audience repair, but v40 requires it and a history ACK", () => fixture(db => {
  common(db); terminal(db); db.exec("CREATE TABLE member_prefs(id TEXT)");
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,39));
  assert.throws(() => assertNativeMigrationLineage(db,40), /audience_holds/);
  db.exec("CREATE TABLE audience_holds(id TEXT); CREATE TABLE agent_ask_receipts(id TEXT)");
  assert.throws(() => assertNativeMigrationLineage(db,40),/history_stored_at/);
}));
test("even an up-to-date version must contain the recovery columns", () => fixture(db => {
  common(db); terminal(db); receipts(db); db.exec("CREATE TABLE member_prefs(id TEXT); CREATE TABLE audience_holds(id TEXT)");
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,41));
  db.exec("ALTER TABLE agent_ask_receipts DROP COLUMN recovery_status");
  assert.throws(() => assertNativeMigrationLineage(db,41),/recovery_status/);
}));
test("pre-divergence versions remain under existing migration rules", () => fixture(db => {
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,32));
  assert.doesNotThrow(() => assertNativeMigrationLineage(db,0));
}));
