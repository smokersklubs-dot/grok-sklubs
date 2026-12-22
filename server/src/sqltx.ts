/**
 * Undoes the transaction that just failed, and never hides why it failed. On a full disk (also: no memory, a read or write
 * error) SQLite may already have undone it by itself: ROLLBACK then answers « no transaction is active », which used to
 * replace the real error (sqlite.org/lang_transaction.html, « Response To Errors Within A Transaction »: run ROLLBACK
 * anyway and ignore that answer). Call it in the catch, then throw the first error again.
 */
export function rollback(db: { exec(sql: string): void }, sql = "ROLLBACK"): void {
  try { db.exec(sql); } catch (err) {
    const m = String((err as Error)?.message ?? err);
    if (!/no transaction is active|no such savepoint/.test(m)) console.error(`[db] ${sql} failed:`, m);
  }
}

/**
 * The SQLite name of an error this server cannot fix by itself (no room, no memory, a disk error), or null. node:sqlite
 * gives every error the same `code` (ERR_SQLITE_ERROR) and the SQLite result in `errcode` (nodejs.org/api/sqlite.html;
 * its low byte is the primary code: sqlite.org/rescode.html).
 */
export function sqliteFault(err: unknown): "SQLITE_FULL" | "SQLITE_NOMEM" | "SQLITE_IOERR" | null {
  const code = (err as { errcode?: unknown } | null | undefined)?.errcode;
  if (typeof code !== "number") return null;
  return ({ 13: "SQLITE_FULL", 7: "SQLITE_NOMEM", 10: "SQLITE_IOERR" } as const)[code & 0xff as 13] ?? null;
}

/** Whether a write failed because the server's disk (or its quota) is full: the database's own error, or a file's. */
export function isDiskFull(err: unknown): boolean {
  for (let x = err as { code?: unknown; cause?: unknown } | null | undefined, n = 0; x && n < 5; x = x.cause as typeof x, n++) {
    if (x.code === "ENOSPC" || x.code === "EDQUOT" || sqliteFault(x) === "SQLITE_FULL") return true;
  }
  return false;
}
