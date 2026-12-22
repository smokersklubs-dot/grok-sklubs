import { constants, chmodSync, copyFileSync, existsSync, linkSync, lstatSync, mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { rollback } from "../sqltx.js";

type Step = (db: DatabaseSync) => void;
const version = (db: DatabaseSync) => Number(db.prepare("PRAGMA user_version").get()?.user_version);
const objects = (db: DatabaseSync) => db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all();
function expected(steps: readonly Step[]) {
  const db = new DatabaseSync(":memory:");
  try { for (const step of steps) step(db); return JSON.stringify(objects(db)); }
  finally { db.close(); }
}
function verify(db: DatabaseSync, schema: string) {
  if (JSON.stringify(objects(db)) !== schema) throw new Error("Unrecognized offline database schema; refusing conversion");
  if (db.prepare("PRAGMA integrity_check").get()?.integrity_check !== "ok" || db.prepare("PRAGMA foreign_key_check").all().length) throw new Error("Offline database integrity check failed");
}
function counts(db: DatabaseSync) {
  return JSON.stringify(objects(db).filter(row => row.type === "table").map(row => [row.name, String(db.prepare(`SELECT COUNT(*) AS n FROM "${String(row.name).replaceAll('"', '""')}"`).get()?.n)]));
}
function sourceState(file: string) {
  if (["-wal", "-shm", "-journal"].some(s => existsSync(file + s))) throw new Error("Detached offline backup required; SQLite sidecar present");
  const st = lstatSync(file);
  if (!st.isFile() || st.isSymbolicLink()) throw new Error("Detached regular backup file required");
  return [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join(":");
}

/** Operator-only conversion of an exact known V52 backup into a NEW native V45 candidate.
 * Never called by normal startup. The source file is never opened by SQLite or changed.
 * Reject unknown schemas, live sidecars and destination collisions; never overwrite a database.
 */
export function convertDetachedV52(source: string, destination: string, sourceSteps: readonly Step[], nativeSteps: readonly Step[], bind: Step) {
  source = path.resolve(source); destination = path.resolve(destination);
  if (!source.endsWith(".fin03-v52-copy.sqlite") || !destination.endsWith(".fin03-v45-copy.sqlite") || existsSync(destination)) throw new Error("Explicit detached V52 and new V45 copy paths required");
  const before = sourceState(source);
  const sourceSchema = expected(sourceSteps), nativeSchema = expected(nativeSteps);
  const dir = mkdtempSync(path.join(path.dirname(destination), ".fin03-convert-"));
  const candidate = path.join(dir, "candidate.sqlite");
  try {
    copyFileSync(source, candidate, constants.COPYFILE_EXCL);
    chmodSync(candidate, 0o600);
    if (sourceState(source) !== before) throw new Error("Source changed during copy");
    const db = new DatabaseSync(candidate);
    try {
      if (version(db) !== 52) throw new Error("Expected V52 backup");
      verify(db, sourceSchema);
      const priorCounts = counts(db);
      db.exec("BEGIN IMMEDIATE");
      try {
        bind(db);
        verify(db, nativeSchema);
        if (counts(db) !== priorCounts) throw new Error("Row counts changed during conversion");
        db.exec("PRAGMA user_version = 45; COMMIT");
      } catch (e) { rollback(db); throw e; }
      if (version(db) !== 45) throw new Error("Native candidate stamp mismatch");
    } finally { db.close(); }
    if (sourceState(source) !== before) throw new Error("Source changed during conversion");
    if (["-wal", "-shm", "-journal"].some(s => existsSync(candidate + s))) throw new Error("Candidate still has SQLite sidecars");
    linkSync(candidate, destination); // atomic no-replace publication on the same filesystem
    return { sourceVersion: 52, targetVersion: 45, destination };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
