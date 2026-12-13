import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { creativeDirector } from "../src/migrations/033-creative-director.js";
import { creativeJobs } from "../src/migrations/034-creative-jobs.js";
import { creativeDeliveries } from "../src/migrations/035-creative-deliveries.js";
import { gameProjects } from "../src/migrations/036-game-projects.js";
import { gameAssetBytes } from "../src/migrations/037-game-asset-bytes.js";
import { gameCheckpoints } from "../src/migrations/038-game-checkpoints.js";
import { computeDeliveries } from "../src/migrations/039-compute-deliveries.js";
import { assertCm07MigrationLineage, consolidateCm07Deliveries } from "../src/migrations/039-cm07-consolidation.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u'); INSERT INTO bots VALUES('b');");
  creativeDirector(db); creativeJobs(db); creativeDeliveries(db); gameProjects(db);
  return db;
}
test("creative v38 remains intact when adding CM07 delivery metadata", () => {
  const db = fixture();
  try {
    gameAssetBytes(db); gameCheckpoints(db);
    assertCm07MigrationLineage(db, 38);
    consolidateCm07Deliveries(db); consolidateCm07Deliveries(db);
    assertCm07MigrationLineage(db, 39);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
test("draft v37 keeps delivery receipts while restoring the missing creative asset table", () => {
  const db = fixture();
  try {
    computeDeliveries(db);
    db.prepare("INSERT INTO cm07_deliveries VALUES(?,?,?,?,?,?,?,?)").run("j", "u", "b", 1, 0, "digest", 1, 42);
    assertCm07MigrationLineage(db, 37);
    gameCheckpoints(db);
    assertCm07MigrationLineage(db, 38);
    consolidateCm07Deliveries(db);
    assertCm07MigrationLineage(db, 39);
    assert.equal(db.prepare("SELECT manifest_digest FROM cm07_deliveries WHERE job_id='j'").get()?.manifest_digest, "digest");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
  } finally { db.close(); }
});
test("incompatible lineage and incomplete current schema are refused without writing", () => {
  const db = fixture();
  try {
    assert.throws(() => assertCm07MigrationLineage(db, 37), /creative_game_asset_bytes/);
    gameAssetBytes(db); gameCheckpoints(db);
    db.exec("CREATE TABLE cm07_deliveries(job_id TEXT PRIMARY KEY)");
    assert.throws(() => assertCm07MigrationLineage(db, 37), /cm07_deliveries.user_id/);
    const before = db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
    assert.throws(() => assertCm07MigrationLineage(db, 39), /cm07_deliveries.user_id/);
    assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(), before);
    db.exec("DROP TABLE creative_director_projects");
    assert.throws(() => assertCm07MigrationLineage(db, 38), /creative_director_projects/);
  } finally { db.close(); }
});
