import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { creativeDirector } from "../src/migrations/033-creative-director.js";
import { creativeJobs } from "../src/migrations/034-creative-jobs.js";
import { creativeDeliveries } from "../src/migrations/035-creative-deliveries.js";
import { gameProjects } from "../src/migrations/036-game-projects.js";
import { computeDeliveries } from "../src/migrations/037-compute-deliveries.js";
import { gameAssetBytes } from "../src/migrations/037-game-asset-bytes.js";
import { gameCheckpoints } from "../src/migrations/038-game-checkpoints.js";
import { assertCompleteCurrentCreativeSchema, unifiedCurrentCreativeSchema, assertCompleteCreativeSchema, assertCreativeCopyLineage, unifiedCreativeSchema } from "../src/migrations/043-unified-creative-schema.js";
const steps = [creativeDirector,creativeJobs,creativeDeliveries,gameProjects,computeDeliveries];
function fixture(fn: (db: DatabaseSync) => void) {
  const db = new DatabaseSync(":memory:");
  try { db.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY); CREATE TABLE bots(id TEXT PRIMARY KEY); CREATE TABLE workspaces(id TEXT PRIMARY KEY); CREATE TABLE plans(id TEXT PRIMARY KEY); INSERT INTO users VALUES('u'); INSERT INTO bots VALUES('b');"); fn(db); } finally { db.close(); }
}
test("all five known creative lineages converge without replacing rows",()=>{
  for(let version=33;version<=37;version++) fixture(db=>{
    for(const step of steps.slice(0,version-32)) step(db);
    db.exec("INSERT INTO creative_director_projects VALUES('p','u','b',1,0,1,'opaque',1,1)");
    assertCreativeCopyLineage(db,version);
    db.exec("BEGIN IMMEDIATE"); unifiedCreativeSchema(db); db.exec("COMMIT");
    assertCompleteCreativeSchema(db);
    assert.equal(db.prepare("SELECT state_enc FROM creative_director_projects WHERE id='p'").get()?.state_enc,"opaque");
    assert.equal(db.prepare("PRAGMA foreign_key_check").all().length,0);
  });
});
test("native database can add all creative objects twice without changing existing state",()=>fixture(db=>{
  db.exec("CREATE TABLE validated_facts(id TEXT); INSERT INTO validated_facts VALUES('keep')");
  unifiedCreativeSchema(db); unifiedCreativeSchema(db); assertCompleteCreativeSchema(db);
  assert.equal(db.prepare("SELECT id FROM validated_facts").get()?.id,"keep");
}));
test("incompatible pre-existing table is refused before any new creative objects",()=>fixture(db=>{
  db.exec("CREATE TABLE creative_jobs(id TEXT)");
  const before=db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all();
  assert.throws(()=>unifiedCreativeSchema(db),/Creative schema mismatch: creative_jobs/);
  assert.deepEqual(db.prepare("SELECT name,sql FROM sqlite_master ORDER BY name").all(),before);
}));
test("missing expected or mixed lineages fail closed",()=>fixture(db=>{
  creativeDirector(db);
  assert.throws(()=>assertCreativeCopyLineage(db,34),/creative_jobs/);
  assert.throws(()=>assertCreativeCopyLineage(db,40),/Unsupported/);
  db.exec("CREATE TABLE validated_facts(id TEXT)");
  assert.throws(()=>assertCreativeCopyLineage(db,33),/Mixed/);
}));
test("an incomplete higher-version claim and mismatched indexes are refused",()=>fixture(db=>{
  creativeDirector(db); creativeJobs(db);
  assert.throws(()=>assertCreativeCopyLineage(db,33),/version\/schema mismatch/);
  db.exec("DROP INDEX creative_jobs_scope; CREATE INDEX creative_jobs_scope ON creative_jobs(id)");
  assert.throws(()=>assertCreativeCopyLineage(db,34),/creative_jobs_scope/);
}));
test("schema creation rolls back under the native transaction boundary",()=>fixture(db=>{
  db.exec("BEGIN IMMEDIATE"); unifiedCreativeSchema(db); db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='cm07_deliveries'").get()?.n,0);
}));

test("current creative 37–39 and legacy 37 converge, preserving encrypted asset bytes",()=>{
  const current=[...steps.slice(0,4),gameAssetBytes,gameCheckpoints,computeDeliveries];
  for(let v=37;v<=39;v++) fixture(db=>{
    for(const step of current.slice(0,v-32)) step(db);
    db.exec("INSERT INTO creative_game_projects VALUES('g','u','b',1,0,1,'opaque',1,1)");
    db.exec("INSERT INTO creative_game_asset_bytes VALUES('g','asset','digest',28,'opaque-bytes')");
    assertCreativeCopyLineage(db,v);
    unifiedCurrentCreativeSchema(db); assertCompleteCurrentCreativeSchema(db);
    assert.equal(db.prepare("SELECT bytes_enc FROM creative_game_asset_bytes").get()?.bytes_enc,"opaque-bytes");
  });
  fixture(db=>{for(const step of steps)step(db);assertCreativeCopyLineage(db,37);unifiedCurrentCreativeSchema(db);assertCompleteCurrentCreativeSchema(db);});
});
test("reject mixed or wrongly stamped current creative schema; v43 DDL remains unchanged",()=>fixture(db=>{
  unifiedCreativeSchema(db);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='creative_game_asset_bytes'").get()?.n,0);
  gameAssetBytes(db);
  assert.throws(()=>assertCreativeCopyLineage(db,37),/version\/schema mismatch/);
  assert.throws(()=>assertCreativeCopyLineage(db,39),/creative_game_checkpoints/);
  db.exec("BEGIN IMMEDIATE"); unifiedCurrentCreativeSchema(db); db.exec("ROLLBACK");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='creative_game_checkpoints'").get()?.n,0);
}));
