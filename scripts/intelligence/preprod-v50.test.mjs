// Only detached, synthetic SQLite files. Never read the application's database or environment.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { MIGRATIONS, migrate } from "../../server/src/migrations/index.ts";
import { recoverPreprod } from "./preprod-v50.mjs";

const sha = file => createHash("sha256").update(readFileSync(file)).digest("hex");
function open(file, fn) {
  const db = new DatabaseSync(file);
  try {
    db.exec("PRAGMA foreign_keys=ON");
    return fn(db);
  } finally { db.close(); }
}

function fixture(t, { native = false, name = "sample.preprod-v50-copy.sqlite", extra = "" } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-v50-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, name), destination = join(dir, "sample.preprod-v51-candidate.sqlite");
  const step = MIGRATIONS.find(m => m.version === (native ? 50 : 51));
  assert.equal(step?.name, native ? "paddle-subscriptions" : "subscription-account-usage");
  open(source, db => {
    const steps = [...MIGRATIONS.filter(m => m.version < 50), { ...step, version: 50 }];
    assert.equal(migrate(db, source, steps).to, 50);
    db.exec(`
      INSERT INTO users(id,email,name,pass_hash,created_at) VALUES
        ('alice','alice@example.invalid','Alice','fake',1), ('bob','bob@example.invalid','Bob','fake',2);
      INSERT INTO bots(id,user_id,name,shape,color,created_at,updated_at) VALUES
        ('b1','alice','Alpha','heart','mint',3,4), ('b2','bob','Beta','heart','mint',5,6);
      INSERT INTO subscriptions(user_id,plan_id,status,status_changed_at,created_at,updated_at) VALUES
        ('alice','plan1','suspended',10,7,10), ('bob','plan2','active',11,8,11);
    `);
    if (!native) db.exec(`
      INSERT INTO subscription_account_usage(user_id,engine,account_id,source,plan,five_hour,seven_day,resets_at,at) VALUES
        ('alice','codex','same-id','codex-personal','personal',70.5,81,100,20),
        ('bob','codex','same-id','codex-personal','basic',12,15,NULL,22);
      INSERT INTO subscription_bot_usage(user_id,bot_id,engine,account_id,at) VALUES
        ('alice','b1','codex','same-id',21), ('bob','b2','codex','same-id',23);
    `);
    if (extra) db.exec(extra);
  });
  return { source, destination, dir };
}

const snapshot = dir => readdirSync(dir).sort().map(name => [name, sha(join(dir, name))]);
const usage = db => ["subscription_account_usage", "subscription_bot_usage"].map(table =>
  db.prepare("SELECT * FROM " + table + " ORDER BY user_id").all());
const owners = db => ["users", "bots"].map(table => db.prepare("SELECT * FROM " + table + " ORDER BY id").all());
const holds = db => db.prepare("SELECT user_id,plan_id,status,operator_hold FROM subscriptions ORDER BY user_id").all().map(row => Object.values(row));
const newTables = ["phone_rules", "phone_dnc", "phone_optouts", "phone_log", "approval_calls", "whatsapp_cloud_windows", "design_private_systems", "composio_auth_attempts"];


test("detached usage V50 fails native preflight, converts to a restartable V51 and preserves both owners", t => {
  const { source, destination, dir } = fixture(t);
  const digest = sha(source);
  const before = open(source, db => {
    assert.throws(() => migrate(db, source), /lineage mismatch at version 50.*subscription account schema/i);
    return { usage: usage(db), owners: owners(db) };
  });
  assert.equal(sha(source), digest);
  const result = recoverPreprod(source, digest);
  assert.equal(result.destination, destination);
  assert.equal(result.sourceVersion, 50);
  assert.equal(result.targetVersion, 51);
  // VACUUM INTO creates a compact standalone copy, not byte-identical SQLite pages.
  const logical = db => {
    const schema = db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name").all();
    const tables = schema.filter(row => row.type === "table");
    return { schema, rows: tables.map(({name}) => [name, db.prepare('SELECT * FROM "' + name.replaceAll('"', '""') + '"').all().map(row => JSON.stringify(row)).sort()]) };
  };
  const candidateContents = open(destination, logical);
  const expectedHolds = [["alice","plan1","suspended",1], ["bob","plan2","active",0]];
  open(destination, db => {
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 51);
    assert.deepEqual(owners(db), before.owners);
    assert.deepEqual(usage(db), before.usage);
    assert.deepEqual(holds(db), expectedHolds);
    // The restartable V51 candidate is upgraded by the ordinary startup path through all three additive migrations.
    const upgraded = migrate(db, destination);
    assert.deepEqual({ from: upgraded.from, to: upgraded.to, applied: upgraded.applied }, { from: 51, to: 54, applied: ["52-telephony", "53-private-design-systems", "54-composio-auth"] });
    assert.match(upgraded.backup, /sample\.preprod-v51-candidate\.sqlite\.pre-v51-to-v54-\d{8}T\d{6}\.bak$/);
    open(upgraded.backup, backup => {
      assert.equal(backup.prepare("PRAGMA user_version").get().user_version, 51);
      assert.deepEqual(logical(backup), candidateContents, "backup retains the entire V51 schema and every row");
      assert.equal(backup.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
      assert.deepEqual(owners(backup), before.owners);
      assert.deepEqual(usage(backup), before.usage);
      assert.deepEqual(holds(backup), expectedHolds);
    });
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 54);
  });
  // Close the migrated file and reopen it as an actual restart; no migration is reapplied or backup recreated.
  open(destination, db => {
    assert.deepEqual(migrate(db, destination), { from: 54, to: 54, applied: [], backup: null });
    assert.equal(db.prepare("PRAGMA user_version").get().user_version, 54);
    assert.deepEqual(holds(db), expectedHolds);
    assert.deepEqual(owners(db), before.owners);
    assert.deepEqual(usage(db), before.usage);
    for (const table of newTables) assert.equal(db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, `${table} exists without fabricated records`);
    // Both new private schemas enforce the owning account at the SQLite boundary.
    assert.throws(() => db.exec(`INSERT INTO design_private_systems(id,user_id,name,design,tokens,provenance,ignored,fingerprint,created_at)
      VALUES('x','unknown','fixture','{}','{}','{}',0,'digest',1)`), /FOREIGN KEY constraint failed/);
    assert.throws(() => db.exec(`INSERT INTO composio_auth_attempts(id,user_id,toolkit,config_hash,provider_user,auth_config,status,created_at,expires_at)
      VALUES('x','unknown','fixture','hash','remote','config','pending',1,2)`), /FOREIGN KEY constraint failed/);
    assert.throws(() => db.exec(`INSERT INTO composio_auth_attempts(id,user_id,toolkit,config_hash,provider_user,auth_config,status,created_at,expires_at)
      VALUES('x','alice','fixture','hash','remote','config','fabricated',1,2)`), /CHECK constraint failed/);
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
  });
  assert.equal(sha(source), digest);
  assert.deepEqual(readdirSync(dir).filter(f => !f.endsWith(".bak")).sort(), ["sample.preprod-v50-copy.sqlite", "sample.preprod-v51-candidate.sqlite"]);
});

for (const [reason, opts] of [
  ["additional schema object", { extra: "CREATE TABLE unexpected(id INTEGER PRIMARY KEY)" }],
  ["unexpected object resembling a SQLite internal name", { extra: "CREATE TABLE sqliteXuser(id INTEGER PRIMARY KEY)" }],
  ["weaker ownership constraints", { extra: "DROP TABLE subscription_bot_usage; CREATE TABLE subscription_bot_usage(user_id TEXT, bot_id TEXT, engine TEXT, account_id TEXT, at INTEGER)" }],
  ["mismatched SHA-256", { digest: "0".repeat(64) }],
  ["canonical Paddle V50", { native: true }],
  ["WAL present", { suffix: "-wal" }],
  ["shared memory present", { suffix: "-shm" }],
  ["rollback journal present", { suffix: "-journal" }],
  ["destination already exists", { occupied: true }],
  ["ordinary application filename", { name: "sklubot.db" }],
]) {
  test("offline V50 conversion leaves all files untouched on " + reason, t => {
    const { source, destination, dir } = fixture(t, opts);
    if (opts.suffix) writeFileSync(source + opts.suffix, "synthetic sidecar");
    if (opts.occupied) writeFileSync(destination, "previous candidate");
    const before = snapshot(dir);
    assert.throws(() => recoverPreprod(source, opts.digest ?? sha(source)));
    assert.deepEqual(snapshot(dir), before);
  });
}
