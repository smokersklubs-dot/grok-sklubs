// Operator-only, with a reviewed detached backup. Never imported by SKLUBOT startup.
// The two V50 branches introduced different features. A number alone proves nothing.
// Do not pass a mounted volume or an application database to this command.
import { createHash } from "node:crypto";
import { chmodSync, constants, copyFileSync, existsSync, linkSync, lstatSync, mkdtempSync,
  openSync, closeSync, readSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { MIGRATIONS, migrate } from "../../server/src/migrations/index.ts";
import { assertNativeMigrationLineage } from "../../server/src/migrations/lineage-guard.ts";

const suffix = ".preprod-v50-copy.sqlite";
const ensure = (condition, message) => { if (!condition) throw Error(message); };
const schema = db => JSON.stringify(db.prepare(
  "SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT GLOB 'sqlite_*' ORDER BY type,name").all());
function expected(steps) {
  const db = new DatabaseSync(":memory:");
  try { for (const step of steps) step.up(db); return schema(db); }
  finally { db.close(); }
}
function verify(db, expectedSchema) {
  ensure(schema(db) === expectedSchema, "Unknown schema, offline review required");
  ensure(db.prepare("PRAGMA integrity_check").get()?.integrity_check === "ok" &&
    !db.prepare("PRAGMA foreign_key_check").get(), "Integrity check failed");
}
function standalone(file) {
  for (const extra of ["-wal", "-shm", "-journal"]) ensure(!existsSync(file + extra), "SQLite sidecar present");
}
function checkedFile(file, digest) {
  standalone(file);
  const stat = lstatSync(file);
  ensure(stat.isFile() && stat.nlink === 1, "Detached regular file required");
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const hash = createHash("sha256"), buffer = Buffer.alloc(128 * 1024);
    for (let n; (n = readSync(fd, buffer, 0, buffer.length, null)) > 0;) hash.update(buffer.subarray(0, n));
    ensure(hash.digest("hex") === digest, "Backup SHA-256 mismatch");
  } finally { closeSync(fd); }
  return [stat.dev, stat.ino, stat.size, stat.ctimeMs, stat.mtimeMs].join(":");
}

export function recoverPreprod(source, sha256) {
  ensure(path.isAbsolute(source) && source.endsWith(suffix) && /^[a-f0-9]{64}$/.test(sha256), "Explicit preprod V50 backup and SHA-256 required");
  const destination = source.slice(0, -suffix.length) + ".preprod-v51-candidate.sqlite";
  ensure(!existsSync(destination), "Destination exists");
  standalone(destination);
  const before = checkedFile(source, sha256);
  const native = MIGRATIONS.filter(m => m.version <= 51);
  const [paddle, usage] = native.slice(-2);
  ensure(paddle?.version === 50 && paddle.name === "paddle-subscriptions" &&
    usage?.version === 51 && usage.name === "subscription-account-usage", "Native migrations unavailable");
  const alternate = expected([...native.slice(0, -2), usage]);
  const target = expected(native);
  const work = mkdtempSync(path.join(path.dirname(destination), ".preprod-review-"));
  const candidate = path.join(work, "candidate.sqlite");
  try {
    copyFileSync(source, candidate, constants.COPYFILE_EXCL);
    chmodSync(candidate, 0o600);
    checkedFile(candidate, sha256);
    const db = new DatabaseSync(candidate);
    try {
      db.exec("PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON");
      ensure(db.prepare("PRAGMA user_version").get().user_version === 50, "Expected V50 backup");
      verify(db, alternate);
      const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT GLOB 'sqlite_*' ORDER BY name").all();
      const counts = () => JSON.stringify(tables.map(({name}) => db.prepare('SELECT COUNT(*) n FROM "' + name.replaceAll('"', '""') + '"').get().n));
      const prior = counts();
      // Apply only the missing native DDL in the standard migrator's backup + transaction.
      // The existing usage tables must match exactly before and after. No row is reassigned.
      migrate(db, candidate, [{ version: 51, name: "preprod-copy-v50", up(d) {
        paddle.up(d);
        verify(d, target);
        ensure(counts() === prior, "Row counts changed");
        ensure(!d.prepare("SELECT 1 FROM subscriptions WHERE operator_hold <> (status='suspended')").get(), "Operator hold mismatch");
        assertNativeMigrationLineage(d, 51);
      }}]);
      ensure(db.prepare("PRAGMA user_version").get().user_version === 51, "Candidate version mismatch");
      verify(db, target);
    } finally { db.close(); }
    ensure(checkedFile(source, sha256) === before, "Detached backup changed");
    standalone(candidate);
    standalone(destination);
    linkSync(candidate, destination); // atomic no-replace publication within the same directory tree
    return { sourceVersion: 50, targetVersion: 51, destination };
  } finally { rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    ensure(process.argv.length === 5 && process.argv[2] === "--offline-copy", "Offline operation only");
    recoverPreprod(process.argv[3], process.argv[4]);
    console.log("V51 candidate created. Review offline before any use. No installation performed.");
  } catch {
    console.error("Preprod conversion refused. Verify the detached V50 copy, its schema, hash and destination.");
    process.exitCode = 1;
  }
}
