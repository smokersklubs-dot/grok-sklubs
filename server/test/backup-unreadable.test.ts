import assert from "node:assert/strict";
import { chmodSync, chownSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { PassThrough, Readable } from "node:stream";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";

// What a bot made unreadable for the server (chmod 000, a database's folder of another user) is left out of the backup and
// told: the others' files are saved all the same. The server in its container has no right to pass over permissions.
const root = mkdtempSync(path.join(tmpdir(), "sklubot-unreadable-"));
process.env.DATA_DIR = path.join(root, "own");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
const { writeAppArchive, missedText, readArchive } = await import("../src/backuparchive.js");
const { generateIdentity } = await import("../src/agecrypt.js");
const { tarStream } = await import("../src/tarstream.js");
const NOBODY = 65534, asRoot = process.getuid?.() === 0;
/** The test took away rights from some files: they are given back before everything is deleted (a user who is not root cannot delete otherwise). */
function giveBack(p: string): void {
  try { chmodSync(p, 0o700); if (lstatSync(p).isDirectory()) for (const name of readdirSync(p)) giveBack(path.join(p, name)); } catch { /* gone, or not ours */ }
}
after(() => { if (asRoot) process.seteuid!(0); giveBack(root); rmSync(root, { recursive: true, force: true }); });
/** Without root's right to read everything, as in the server's container. */
async function asServer<T>(work: () => Promise<T>): Promise<T> {
  if (!asRoot) return work();
  process.seteuid!(NOBODY);
  try { return await work(); } finally { process.seteuid!(0); }
}
const mine = (p: string) => { if (asRoot) chownSync(p, NOBODY, NOBODY); return p; };

const skip = process.platform === "win32" ? "permissions of a POSIX disk" : false;
test("a file and folders the server cannot read are left out and named; everything else is in the backup", { skip }, async () => {
  chmodSync(root, 0o755);
  const data = mine((mkdirSync(path.join(root, "data")), path.join(root, "data")));
  const db = new DatabaseSync(path.join(data, "sklubot.db")); db.exec("CREATE TABLE users (id TEXT)"); db.close(); mine(path.join(data, "sklubot.db"));
  for (const d of ["workspaces", "workspaces/bot-a", "workspaces/bot-a/pgdata", "workspaces/bot-a/ferme", "workspaces/bot-b"]) mine((mkdirSync(path.join(data, d)), path.join(data, d)));
  const put = (rel: string, text: string) => mine((writeFileSync(path.join(data, rel), text), path.join(data, rel)));
  put("workspaces/bot-a/avant.txt", "avant"); put("workspaces/bot-a/verrou.txt", "secret".repeat(200)); put("workspaces/bot-a/zebre.txt", "après");
  put("workspaces/bot-a/pgdata/base", "x"); put("workspaces/bot-a/ferme/note.txt", "x"); put("workspaces/bot-b/facture.txt", "facture");
  chmodSync(path.join(data, "workspaces/bot-a/verrou.txt"), 0o000);
  chmodSync(path.join(data, "workspaces/bot-a/pgdata"), 0o000);
  chmodSync(path.join(data, "workspaces/bot-a/ferme"), 0o444); // its names can be listed, not what they are
  const key = generateIdentity(), out = new PassThrough(), chunks: Buffer[] = [];
  out.on("data", (c) => chunks.push(c));
  const { stats } = await asServer(() => writeAppArchive({ dataDir: data, dbPath: path.join(data, "sklubot.db"), tmpDir: path.join(data, ".tmp"), env: {} }, { at: new Date(), recipient: key.recipient, output: () => out }));
  assert.deepEqual([...stats.missed!].sort(), ["data/workspaces/bot-a/ferme/note.txt", "data/workspaces/bot-a/pgdata", "data/workspaces/bot-a/verrou.txt"]);
  assert.match(missedText(stats), /^3 file\(s\) or folder\(s\) NOT saved.*no right to read/);
  const back = path.join(root, "back"); mkdirSync(back);
  const read = await readArchive(Readable.from([Buffer.concat(chunks)]), key.file, { dest: back });
  assert.equal(read.ok, true, read.problems.join("; "));
  for (const [file, text] of [["bot-a/avant.txt", "avant"], ["bot-a/zebre.txt", "après"], ["bot-b/facture.txt", "facture"]]) assert.equal(readFileSync(path.join(back, "workspaces", file), "utf8"), text);
  assert.ok(!existsSync(path.join(back, "workspaces/bot-a/verrou.txt")), "left out, not put back empty");
});

test("a file of the backup itself that cannot be read stops it, and the error names the file, not where it was opened", { skip }, async () => {
  const file = path.join(root, "copie.sqlite");
  writeFileSync(file, "x".repeat(2000)); mine(file); chmodSync(file, 0o000);
  const all = async () => { for await (const _ of tarStream([{ name: "db.sqlite", type: "file", mode: 0o600, mtime: 0, size: 2000, source: file }], { files: 0, bytes: 0, changed: [] })) { /* read */ } };
  await assert.rejects(asServer(all), (e: Error) => /EACCES/.test(e.message) && /db\.sqlite/.test(e.message) && !e.message.includes(root));
});
