import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs, { createReadStream, createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";

// The other half of shared-folder-swap.test.ts: what goes through a whole folder a bot's computer also writes to — its
// list, its removal, its backup. The change is made at one chosen moment, as there: a folder is moved aside and a link to
// a folder "outside" (of the test too) takes its place, just before it is read. Nothing outside may be told, removed or
// kept in a backup.
const ROOT = realpathSync(mkdtempSync(path.join(tmpdir(), "sklubot-walk-")));
process.env.DATA_DIR = path.join(ROOT, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "demo:demo";

// In place before anything removes a folder: Node's own recursive removal keeps the functions it finds the first time.
const real = { readdirSync: fs.readdirSync, lstatSync: fs.lstatSync, lstat: fs.promises.lstat };
let onRead: ((dir: string) => void) | null = null, onLook: ((file: string) => void) | null = null, afterLook: ((file: string) => void) | null = null;
const where = (p: unknown) => { try { return realpathSync(String(p)); } catch { return ""; } };
(fs as any).readdirSync = (p: unknown, ...rest: unknown[]) => { if (onRead) onRead(where(p)); return (real.readdirSync as any)(p, ...rest); };
(fs as any).lstatSync = (p: unknown, ...rest: unknown[]) => { if (onLook) onLook(String(p)); return (real.lstatSync as any)(p, ...rest); };
(fs.promises as any).lstat = async (p: unknown, ...rest: unknown[]) => { const st = await (real.lstat as any)(p, ...rest); if (afterLook) afterLook(String(p)); return st; };
syncBuiltinESMExports();
mkdirSync(path.join(ROOT, "x/y"), { recursive: true }); rmSync(path.join(ROOT, "x"), { recursive: true });

const { attachmentAt, listFiles, listTeamFiles, removeTeamFolder, removeWorkspace, teamDirOf, workspaceOf } = await import("../src/computer.js");
const { bots, users } = await import("../src/store.js");
const { eraseHistory } = await import("../src/convshare.js");
const { readArchive, writeAppArchive } = await import("../src/backuparchive.js");
const { generateIdentity } = await import("../src/agecrypt.js");
const { config } = await import("../src/config.js");
await import("../src/agent/tools.js"); await import("../src/chantiers.js"); // the server's tables, all of them
const { postReceipt, receiptDone } = await import("../src/agent/receipt.js");

const LINUX = process.platform === "linux" ? {} : { skip: "Linux only: a folder is held open through /proc" };
const user = users.create("parcours@example.com", "Léa", "x", "en");
const bot = bots.create(user.id, { name: "Parcours", autonomy: "balanced" });
const lib = (rel: string) => path.join(workspaceOf(bot.id), rel);
const team = (rel: string) => path.join(teamDirOf(user.id), rel);
const outside = path.join(ROOT, "outside");
const SECRET = "KEEP-ME-OUTSIDE", OWN = "un texte du bot, plus long que l'autre";
const swap = (dir: string) => { renameSync(dir, `${dir}-aside`); symlinkSync(outside, dir); };
/** `dir` is swapped once, just before it is read. */
function whenRead(dir: string) { let done = false; onRead = (d) => { if (d === dir) { onRead = null; done = true; swap(dir); } }; return () => done; }
const untouched = () => {
  assert.equal(readFileSync(path.join(outside, "a.md"), "utf8"), SECRET);
  assert.equal(readFileSync(path.join(outside, "sub/voisin.md"), "utf8"), SECRET);
};
const quiet = () => { onRead = null; onLook = null; afterLook = null; };
after(() => { quiet(); rmSync(ROOT, { recursive: true, force: true }); });
afterEach(quiet);
beforeEach(() => {
  for (const dir of [workspaceOf(bot.id), teamDirOf(user.id), outside]) rmSync(dir, { recursive: true, force: true });
  for (const at of [lib, team]) { mkdirSync(at("docs/dossier"), { recursive: true }); writeFileSync(at("docs/a.md"), OWN); writeFileSync(at("docs/dossier/b.md"), "b"); }
  mkdirSync(path.join(outside, "sub"), { recursive: true });
  writeFileSync(path.join(outside, "a.md"), SECRET); writeFileSync(path.join(outside, "sub/voisin.md"), SECRET);
});

test("the list of a folder, and what is said of a file", LINUX, () => {
  for (const [list, at] of [[() => listFiles(bot.id, "docs"), lib], [() => listTeamFiles(user.id, "docs"), team]] as const) {
    const usual = list();
    assert.deepEqual(usual.map((e) => [e.name, e.dir, e.dir ? 0 : e.size]), [["dossier", true, 0], ["a.md", false, OWN.length]]);
    const hit = whenRead(at("docs"));
    assert.deepEqual(list(), usual, "the folder that was asked for");
    assert.ok(hit());
  }
  rmSync(lib("docs")); renameSync(lib("docs-aside"), lib("docs"));
  let hit = false;
  onLook = (file) => { if (file.endsWith("/a.md")) { onLook = null; hit = true; swap(lib("docs")); } };
  assert.equal(attachmentAt(bot.id, "docs/a.md")?.size ?? OWN.length, OWN.length, "never the size of the file outside");
  assert.ok(hit);
  quiet();
  assert.deepEqual(listFiles(bot.id, "nulle-part"), []);
  assert.deepEqual(listFiles(bot.id, "docs-aside/a.md"), [], "a file has no list");
  assert.throws(() => listFiles(bot.id, "docs"), /goes through a link/);
});

test("a file the bot says is there, without a computer of its own", async () => {
  symlinkSync(outside, lib("lien"));
  const said = async (link: string) => { const turn = { bot, user, lastText: `Voici : [le fichier](${link})`, thread: 0 }; postReceipt(turn as never); return receiptDone(turn); };
  assert.match(await said("/root/docs/absent.md"), /absent\.md/, "one that is not there is said");
  assert.equal(await said("/root/docs/a.md"), "");
  for (const link of ["/root/lien/a.md", "/root/lien/absent.md", "/root/../../../outside/a.md", "/root/../../../outside/absent.md"]) assert.equal(await said(link), "", `${link}: nothing is said of what is outside its files`);
});

test("the whole history erased with the bot's files", LINUX, () => {
  writeFileSync(lib("note.md"), "x"); symlinkSync(outside, lib("lien"));
  const hit = whenRead(lib("docs"));
  eraseHistory(bots.byId(bot.id)!, true);
  assert.ok(hit()); untouched();
  assert.equal(existsSync(lib("note.md")), false);
  assert.equal(existsSync(lib("lien")), false);
  quiet();
  for (let i = 0; i < 2; i++) eraseHistory(bots.byId(bot.id)!, true); // what the first time left
  assert.deepEqual(real.readdirSync(lib("")), []);
  untouched();
});

test("a bot's files and a team folder removed for good", LINUX, () => {
  let hit = whenRead(lib("docs"));
  try { removeWorkspace(bot.id); } catch { /* said by the caller */ }
  assert.ok(hit()); untouched();
  hit = whenRead(team("docs"));
  try { removeTeamFolder(user.id); } catch { /* said by the caller */ }
  assert.ok(hit()); untouched();
  quiet();
  mkdirSync(path.join(config.profileDir, bot.id, "Default"), { recursive: true });
  removeWorkspace(bot.id); removeTeamFolder(user.id);
  for (const dir of [path.join(config.workspaceDir, bot.id), path.join(config.profileDir, bot.id), path.join(config.dataDir, "team", user.id)]) assert.equal(existsSync(dir), false);
  removeWorkspace(bot.id); removeTeamFolder(user.id); // nothing to do
  untouched();
});

test("a name that is not valid text (an old zip opened in the bot's computer) is removed like the others", LINUX, () => {
  const latin = (dir: string, name: number[]) => Buffer.concat([Buffer.from(`${dir}/`), Buffer.from(name)]);
  const caf = [0x63, 0x61, 0x66, 0xe9]; // "café", one byte for the é
  const put = (dir: string) => { mkdirSync(latin(dir, caf)); writeFileSync(Buffer.concat([latin(dir, caf), Buffer.from("/a.md")]), "x"); writeFileSync(latin(dir, [...caf, 0x2e, 0x74]), "x"); };
  for (const dir of [lib("docs/dossier"), lib("docs"), workspaceOf(bot.id), team("docs")]) put(dir);
  assert.equal(eraseHistory(bots.byId(bot.id)!, true).files, 3);
  assert.deepEqual(real.readdirSync(lib("")), [], "the whole history erased with the bot's files");
  mkdirSync(lib("docs")); put(lib("docs"));
  removeWorkspace(bot.id); removeTeamFolder(user.id);
  for (const dir of [path.join(config.workspaceDir, bot.id), path.join(config.dataDir, "team", user.id)]) assert.equal(existsSync(dir), false);
});

const key = generateIdentity();
/** A backup of the data folder, checked then restored: the folder it gives back. */
async function backedUp(name: string) {
  const file = path.join(ROOT, `${name}.age`), dest = path.join(ROOT, `${name}-restored`);
  const { stats } = await writeAppArchive({ dataDir: config.dataDir, dbPath: config.dbPath, tmpDir: path.join(ROOT, "tmp"), env: {} }, { at: new Date(), recipient: key.recipient, output: () => createWriteStream(file) });
  quiet();
  const r = await readArchive(createReadStream(file), key.identity, { dest });
  assert.deepEqual(r.problems, []);
  rmSync(file);
  return { changed: stats.changed, at: (rel: string) => path.join(dest, path.relative(config.dataDir, lib(rel))) };
}
/** Runs `then` once, just after the backup has looked at an entry of the library (and before it opens it). */
function looked(rel: string, then: () => void) {
  let done = false;
  afterLook = (file) => { if (!done && path.join(where(path.dirname(file)), path.basename(file)) === lib(rel)) { done = true; then(); } };
  return () => done;
}

test("a backup: a folder swapped while its files are read, or before it is", LINUX, async () => {
  let hit = looked("docs/a.md", () => swap(lib("docs")));
  const files = await backedUp("fichiers");
  assert.ok(hit());
  assert.equal(readFileSync(files.at("docs/a.md"), "utf8"), OWN);
  assert.equal(readFileSync(files.at("docs/dossier/b.md"), "utf8"), "b");
  rmSync(lib("docs")); renameSync(lib("docs-aside"), lib("docs"));

  hit = looked("docs", () => swap(lib("docs")));
  const folder = await backedUp("dossier");
  assert.ok(hit());
  assert.equal(existsSync(folder.at("docs/sub")), false, "nothing of the folder outside");
  assert.equal(existsSync(folder.at("docs/a.md")) && readFileSync(folder.at("docs/a.md"), "utf8") === SECRET, false);
  untouched();
});

test("a backup: a file replaced by a link, by a folder or by a pipe just before it is read", LINUX, async () => {
  const blank = "\0".repeat(OWN.length);
  const changes: [string, () => void][] = [
    ["lien", () => symlinkSync(path.join(outside, "a.md"), lib("docs/a.md"))],
    ["dossier-a-la-place", () => mkdirSync(lib("docs/a.md"))],
    ["tube", () => { assert.equal(spawnSync("mkfifo", [lib("docs/a.md")]).status, 0); }],
    ["parti", () => {}],
  ];
  for (const [name, change] of changes) {
    const hit = looked("docs/a.md", () => { rmSync(lib("docs/a.md"), { recursive: true }); change(); });
    const r = await backedUp(name);
    assert.ok(hit(), name);
    assert.equal(readFileSync(r.at("docs/a.md"), "utf8"), blank, `${name}: like a file gone meanwhile, and the rest of the backup is whole`);
    assert.equal(readFileSync(r.at("docs/dossier/b.md"), "utf8"), "b");
    assert.equal(r.changed.length, 1);
    rmSync(lib("docs/a.md"), { recursive: true, force: true }); writeFileSync(lib("docs/a.md"), OWN);
  }
  untouched();
});

test("a backup stops when the disk fails to say what a folder holds; a folder removed meanwhile is only left out", LINUX, async () => {
  const opendir = fs.promises.opendir;
  /** Listing `docs` fails with this code, once it is open. */
  const failing = (code: string) => {
    (fs.promises as any).opendir = async (p: string) => {
      const dir = await opendir(p);
      if (where(p) !== lib("docs")) return dir;
      await dir.close();
      return { async *[Symbol.asyncIterator]() { throw Object.assign(new Error(code), { code }); } };
    };
    syncBuiltinESMExports();
  };
  try {
    failing("EIO");
    await assert.rejects(backedUp("disque-malade"), /EIO/);
    failing("ENOENT");
    const r = await backedUp("retire");
    assert.deepEqual([existsSync(r.at("docs")), existsSync(r.at("docs/a.md"))], [true, false]);
  } finally { (fs.promises as any).opendir = opendir; syncBuiltinESMExports(); }
});

test("a backup of folders nobody touches: names, rights, dates and links as they are", LINUX, async () => {
  symlinkSync("a.md", lib("docs/lien")); symlinkSync("/nulle/part", lib("docs/mort"));
  fs.chmodSync(lib("docs/a.md"), 0o640); fs.chmodSync(lib("docs/dossier"), 0o700); fs.utimesSync(lib("docs/a.md"), 1_700_000_000, 1_700_000_000);
  let deep = "docs"; for (let i = 0; i < 40; i++) deep += "/un-dossier-au-nom-plutot-long";
  mkdirSync(lib(deep), { recursive: true }); writeFileSync(lib(`${deep}/fin.md`), "fin");
  const r = await backedUp("sain");
  assert.deepEqual(r.changed, []);
  assert.equal(fs.readlinkSync(r.at("docs/lien")), "a.md"); assert.equal(fs.readlinkSync(r.at("docs/mort")), "/nulle/part");
  assert.deepEqual([statSync(r.at("docs/a.md")).mode & 0o777, statSync(r.at("docs/a.md")).mtimeMs, statSync(r.at("docs/dossier")).mode & 0o777], [0o640, 1_700_000_000_000, 0o700]);
  assert.equal(readFileSync(r.at(`${deep}/fin.md`), "utf8"), "fin");
  const open = real.readdirSync("/proc/self/fd").filter((n) => { try { return fs.readlinkSync(`/proc/self/fd/${n}`).startsWith(lib("")); } catch { return false; } });
  assert.deepEqual(open, [], "no folder stays open");
});
