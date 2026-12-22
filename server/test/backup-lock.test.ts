import assert from "node:assert/strict";
import { createWriteStream, createReadStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { DatabaseSync } from "node:sqlite";
import { createGzip } from "node:zlib";
import { after, test } from "node:test";

// The « one server per data folder » lock (datalock.ts) belongs to the running server, not to its data: a backup does not
// carry it, and restoring an archive that has one (made before) does not bring it back — the server would refuse to start
// for a minute, believing the backed-up one still runs. The scripts: backup-encrypted.test.ts and backup-drill.test.ts.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-backup-lock-"));
process.env.DATA_DIR = path.join(root, "runner"); // this file opens no database of its own
after(() => rmSync(root, { recursive: true, force: true }));
const { writeAppArchive, readArchive } = await import("../src/backuparchive.js");
const { encryptStream, generateIdentity } = await import("../src/agecrypt.js");
const { tarStream } = await import("../src/tarstream.js");
const { acquireDataLock, LOCK_FILE } = await import("../src/datalock.js");
const key = generateIdentity();
const read = (file: string, dest: string) => readArchive(createReadStream(file), key.identity, { dest });
/** The lock of a server on another machine (a container's own name), alive a second ago. */
const liveLock = () => JSON.stringify({ pid: 1, host: "0a1b2c3d4e5f", startedAt: Date.now() - 60_000, heartbeatAt: Date.now() - 1000, token: "abc", procStart: null });

test("the in-app and manual archives leave the server's lock out", async () => {
  const data = path.join(root, "data"), file = path.join(root, "a.tar.gz.age"), dest = path.join(root, "restored");
  mkdirSync(path.join(data, "workspaces", "b1"), { recursive: true });
  const db = new DatabaseSync(path.join(data, "sklubot.db"));
  db.exec("CREATE TABLE users (id TEXT)"); db.close();
  for (const f of [LOCK_FILE, `${LOCK_FILE}.abc.tmp`, `${LOCK_FILE}.stale-0011`]) writeFileSync(path.join(data, f), liveLock());
  writeFileSync(path.join(data, "workspaces", "b1", LOCK_FILE), "a bot's own file");
  await writeAppArchive({ dataDir: data, dbPath: path.join(data, "sklubot.db"), tmpDir: path.join(root, "tmp"), env: {} }, { at: new Date(), recipient: key.recipient, output: () => createWriteStream(file) });
  const r = await read(file, dest);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(readdirSync(dest).sort(), ["sklubot.db", "workspaces"]);
  assert.equal(readFileSync(path.join(dest, "workspaces", "b1", LOCK_FILE), "utf8"), "a bot's own file", "only the one at the top is ours");
  acquireDataLock(dest).release();
});

test("an older archive that holds the lock still verifies, and restores without it", async () => {
  const file = path.join(root, "old.tar.gz.age"), dest = path.join(root, "restored-old");
  const files: Record<string, string> = { "manifest.json": JSON.stringify({ format: 3, dbPath: "sklubot.db" }), "db.sqlite": "db", [`data/${LOCK_FILE}`]: liveLock(), "data/note.txt": "x" };
  const entries = Object.entries(files).map(([name, text]) => ({ name, type: "file" as const, mode: 0o600, mtime: 1, data: Buffer.from(text) }));
  const sums = Object.entries(files).map(([name, text]) => `${createHash("sha256").update(text).digest("hex")}  ./${name}\n`).join("");
  await pipeline(Readable.from(tarStream([...entries, { name: "SHA256SUMS", type: "file", mode: 0o600, mtime: 1, data: Buffer.from(sums) }], { files: 0, bytes: 0, changed: [] })), createGzip(), encryptStream(key.recipient), createWriteStream(file));
  const r = await read(file, dest);
  assert.deepEqual([r.ok, r.problems, r.checked], [true, [], 4], "its hash is still checked");
  assert.equal(existsSync(path.join(dest, LOCK_FILE)), false);
  assert.equal(readFileSync(path.join(dest, "note.txt"), "utf8"), "x");
  acquireDataLock(dest).release();
});
