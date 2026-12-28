import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MIGRATIONS, migrate } from "../src/migrations/index.js";
import { subscriptionAccountUsage } from "../src/migrations/051-subscription-account-usage.js";
import { convertDetachedQuotaV50 } from "../src/migrations/offline-quota-v50.js";

function fixture(fn: (source: string, output: string) => void, invalid = false) {
  const dir = mkdtempSync(path.join(tmpdir(), "quota-v50-"));
  const source = path.join(dir, "database.quota-v50-copy.sqlite"), output = path.join(dir, "database.native-v51-copy.sqlite");
  try {
    const db = new DatabaseSync(source);
    try {
      migrate(db, source, MIGRATIONS.filter(m => m.version <= 49));
      subscriptionAccountUsage(db);
      db.exec("CREATE TABLE fixture_runtime(id TEXT PRIMARY KEY, payload TEXT); INSERT INTO fixture_runtime VALUES('preserve','value'); PRAGMA user_version=50");
      if (invalid) db.exec("CREATE INDEX foreign_index ON subscription_account_usage(at)");
    } finally { db.close(); }
    fn(source, output);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("detached quota V50 copy upgrades to canonical V51; original stays unchanged and startup remains strict", () => fixture((source, output) => {
  const before = readFileSync(source);
  const old = new DatabaseSync(source, { readOnly: true });
  try { assert.throws(() => migrate(old, source), /lineage mismatch at version 50/); } finally { old.close(); }
  assert.equal(convertDetachedQuotaV50(source, output).targetVersion, 51);
  assert.deepEqual(readFileSync(source), before);
  const db = new DatabaseSync(output);
  try {
    assert.equal(db.prepare("SELECT payload FROM fixture_runtime").get()?.payload, "value");
    assert.equal(db.prepare("PRAGMA user_version").get()?.user_version, 51);
    // Normal startup then adds the native steps after V51 (52: telephony), and nothing more.
    assert.deepEqual(migrate(db, output).applied, ["52-telephony","53-private-design-systems","54-composio-auth"]);
    assert.equal(migrate(db, output).applied.length, 0);
    assert.equal(db.prepare("PRAGMA integrity_check").get()?.integrity_check, "ok");
  } finally { db.close(); }
  assert.throws(() => convertDetachedQuotaV50(source, output), /new native V51/);
}));

test("foreign quota DDL is refused; source and destination are not changed", () => fixture((source, output) => {
  const before = readFileSync(source);
  assert.throws(() => convertDetachedQuotaV50(source, output), /divergent subscription/);
  assert.deepEqual(readFileSync(source), before);
  assert.equal(existsSync(output), false);
}, true));

test("copy with SQLite sidecar is refused", () => fixture((source, output) => {
  writeFileSync(source + "-wal", "not detached");
  assert.throws(() => convertDetachedQuotaV50(source, output), /sidecar/);
  assert.equal(existsSync(output), false);
}));
