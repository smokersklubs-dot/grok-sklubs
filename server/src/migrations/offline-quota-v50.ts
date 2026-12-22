import { constants, chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { assertDetachedQuotaV50, assertNativeMigrationLineage } from "./lineage-guard.js";
import { assertCompleteCurrentCreativeSchema } from "./043-unified-creative-schema.js";
import { paddleSubscriptions } from "./050-paddle-subscriptions.js";
import { rollback } from "../sqltx.js";

function detachedState(file: string) {
  if (["-wal", "-shm", "-journal"].some(s => existsSync(file + s))) throw new Error("Detached offline backup required; SQLite sidecar present");
  const st = lstatSync(file);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error("Detached regular backup file required");
  return [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join(":");
}
function verifyIntegrity(db: DatabaseSync) {
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Offline database integrity check failed");
}
function counts(db: DatabaseSync, names?: string[]) {
  const tables = names ?? db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map(row => String(row.name));
  return tables.map(name => [name, String(db.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get()?.n)] as const);
}

/** Operator-only conversion of the exact quota-V50 branch to canonical V51. Source stays
 * byte-for-byte unchanged; no implicit adoption by server startup, no overwrite or live DB path.
 * Existing runtime-extension tables are preserved. Only the canonical additive Paddle step is applied. */
export function convertDetachedQuotaV50(source: string, destination: string) {
  source = path.resolve(source); destination = path.resolve(destination);
  if (!source.endsWith(".quota-v50-copy.sqlite") || !destination.endsWith(".native-v51-copy.sqlite") || existsSync(destination)) throw new Error("Explicit detached quota V50 and new native V51 copy paths required");
  const state = detachedState(source);
  const directory = mkdtempSync(path.join(path.dirname(destination), ".quota-convert-"));
  const file = path.join(directory, "candidate.sqlite");
  try {
    copyFileSync(source, file, constants.COPYFILE_EXCL); chmodSync(file, 0o600);
    if (detachedState(source) !== state) throw new Error("Source changed during copy");
    const db = new DatabaseSync(file);
    try {
      db.exec("PRAGMA foreign_keys=ON");
      assertDetachedQuotaV50(db); assertCompleteCurrentCreativeSchema(db); verifyIntegrity(db);
      const before = counts(db);
      db.exec("BEGIN IMMEDIATE");
      try {
        paddleSubscriptions(db);
        assertNativeMigrationLineage(db, 51); assertCompleteCurrentCreativeSchema(db); verifyIntegrity(db);
        if (JSON.stringify(counts(db, before.map(([name]) => name))) !== JSON.stringify(before)) throw new Error("Existing row counts changed during conversion");
        db.exec("PRAGMA user_version=51; COMMIT");
      } catch (e) { rollback(db); throw e; }
    } finally { db.close(); }
    if (detachedState(source) !== state) throw new Error("Source changed during conversion");
    if (["-wal", "-shm", "-journal"].some(s => existsSync(file + s))) throw new Error("Candidate still has SQLite sidecars");
    linkSync(file, destination); // atomic no-replace publication; the operator reviews the copy before installation
    return { sourceVersion: 50, targetVersion: 51, destination };
  } finally { rmSync(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 4) throw new Error("Usage: offline-quota-v50 <detached.quota-v50-copy.sqlite> <new.native-v51-copy.sqlite>");
    console.log(JSON.stringify(convertDetachedQuotaV50(process.argv[2], process.argv[3])));
  } catch (e) { console.error((e as Error).message); process.exitCode = 1; }
}
