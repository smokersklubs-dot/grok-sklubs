import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, afterEach, beforeEach, test } from "node:test";
import { gzipSync } from "node:zlib";

// A folder shared with a bot's computer can change between the moment the server checks a path and the moment it uses
// it. Each test makes that change at one chosen moment (no loop, no chance): just before the operation itself, a folder
// is moved aside and a link takes its place. Nothing may be written, read or removed where the link leads. Everything is
// in a temporary folder of the test, "outside" included.
const ROOT = realpathSync(mkdtempSync(path.join(tmpdir(), "sklubot-swap-")));
process.env.DATA_DIR = path.join(ROOT, "data");
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "demo:demo";

const { workspaceOf, teamDirOf, setLibraryWriteGuard, saveFile, storeBytes } = await import("../src/computer.js");
const { bots, users } = await import("../src/store.js");
const { writeZip } = await import("../src/zipwrite.js");
const { tarStream } = await import("../src/tarstream.js");
const ops = await import("../src/botfileops.js");
const lock = await import("../src/teamlock.js");
const { recordRender, creations } = await import("../src/agent/creations.js");
await import("../src/agent/tools.js"); // the tools load in this order
const { mediaResult } = await import("../src/agent/mycomputer.js");

// The change is only certain to be harmless where a folder can be held open (Linux, the server's container).
const LINUX = process.platform === "linux" ? {} : { skip: "Linux only: a folder is held open through /proc" };
const user = users.create("echange@example.com", "Léa", "x", "en");
const bot = bots.create(user.id, { name: "Echange", autonomy: "balanced" });
const lea = { id: bot.id, userId: user.id, name: "Léa" };
const lib = (rel: string) => path.join(workspaceOf(bot.id), rel);
const team = (rel: string) => path.join(teamDirOf(user.id), rel);
const outside = path.join(ROOT, "outside");
const SECRET = "KEEP-ME-OUTSIDE";
/** The files outside, as they were put there: the only thing that matters in the end. */
const untouched = (why = "") => {
  assert.deepEqual(readdirSync(outside).sort(), ["a.md", "sub"], why);
  assert.equal(readFileSync(path.join(outside, "a.md"), "utf8"), SECRET, why);
  assert.deepEqual(readdirSync(path.join(outside, "sub")), [], why);
};
/** `dir` is moved aside and a link to the outside folder takes its place. */
const swap = (dir: string) => { real.renameSync(dir, `${dir}-aside`); symlinkSync(outside, dir); };

const real = { ...fs };
const HOOKED = ["renameSync", "mkdirSync", "unlinkSync", "rmdirSync", "openSync", "copyFileSync", "readFileSync"] as const;
/** Runs `then` once, just before the first call of a function of node:fs that names `word`. */
function before(fn: (typeof HOOKED)[number], word: string, then: () => void) {
  let done = false;
  (fs as any)[fn] = (...args: unknown[]) => {
    if (!done && args.some((a) => typeof a === "string" && a.includes(word))) { done = true; then(); }
    return (real as any)[fn](...args);
  };
  syncBuiltinESMExports();
  return () => done;
}
const noHook = () => { for (const fn of HOOKED) (fs as any)[fn] = real[fn]; syncBuiltinESMExports(); setLibraryWriteGuard(() => {}); };
after(() => { noHook(); rmSync(ROOT, { recursive: true, force: true }); });
afterEach(noHook);
beforeEach(() => {
  for (const dir of [workspaceOf(bot.id), teamDirOf(user.id), outside]) rmSync(dir, { recursive: true, force: true });
  mkdirSync(path.join(outside, "sub"), { recursive: true });
  writeFileSync(path.join(outside, "a.md"), SECRET);
  mkdirSync(lib("docs"), { recursive: true });
  writeFileSync(lib("docs/a.md"), "un");
  mkdirSync(team("docs"), { recursive: true });
  writeFileSync(team("docs/a.md"), "un");
});
/** The operation may succeed (in the folder moved aside) or be refused: what it said. */
const said = async (run: () => unknown): Promise<string> => { try { return JSON.stringify(await run()) ?? "done"; } catch (err) { return `error: ${(err as Error).message}`; } };

test("a text saved from the app", LINUX, async () => {
  const { version } = ops.readText(bot.id, "docs/a.md");
  setLibraryWriteGuard(() => { setLibraryWriteGuard(() => {}); swap(lib("docs")); });
  await said(() => ops.saveText(bot.id, "docs/a.md", "un texte plus long", version));
  untouched();
  assert.equal(readFileSync(lib("docs-aside/a.md"), "utf8"), "un texte plus long");
  const kept = ops.listVersions(bot.id, "docs/a.md");
  assert.equal(kept.length, 1);
  assert.equal(ops.textAtDigest(bot.id, "docs/a.md".replace("docs", "docs-aside"), null).text, "un texte plus long");
  assert.equal(kept[0].size, 2, "the version kept is the one of the library");
});

test("a version put back", LINUX, async () => {
  ops.saveText(bot.id, "docs/a.md", "deux", ops.readText(bot.id, "docs/a.md").version);
  ops.saveText(bot.id, "docs/a.md", "3", ops.readText(bot.id, "docs/a.md").version);
  const four = ops.listVersions(bot.id, "docs/a.md").find((v) => v.size === 4)!;
  setLibraryWriteGuard(() => { setLibraryWriteGuard(() => {}); swap(lib("docs")); });
  await said(() => ops.restoreVersion(bot.id, "docs/a.md", four.id));
  untouched();
  assert.equal(readFileSync(lib("docs-aside/a.md"), "utf8"), "deux");
});

test("a move, a new folder, a removal", LINUX, async () => {
  writeFileSync(lib("b.md"), "b");
  let hit = before("renameSync", "b.md", () => swap(lib("docs")));
  await said(() => ops.moveEntry(bot.id, "b.md", "docs/b.md"));
  assert.ok(hit()); untouched("move into"); noHook();

  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  hit = before("renameSync", "a.md", () => swap(lib("docs")));
  await said(() => ops.moveEntry(bot.id, "docs/a.md", "pris.md"));
  assert.ok(hit()); untouched("move out"); noHook();
  assert.ok(!existsSync(lib("pris.md")) || readFileSync(lib("pris.md"), "utf8") === "un", "never the file outside");

  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  hit = before("mkdirSync", "neuf", () => swap(lib("docs")));
  await said(() => ops.makeFolder(bot.id, "docs/neuf"));
  assert.ok(hit()); untouched("new folder"); noHook();

  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  writeFileSync(lib("docs/a.md"), "un");
  hit = before("unlinkSync", "a.md", () => swap(lib("docs")));
  await said(() => ops.deleteEntry(bot.id, "docs/a.md"));
  assert.ok(hit()); untouched("delete a file"); noHook();

  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  mkdirSync(lib("docs/sub"));
  hit = before("rmdirSync", "sub", () => swap(lib("docs")));
  await said(() => ops.deleteEntry(bot.id, "docs/sub"));
  assert.ok(hit()); untouched("delete a folder");
});

test("a text opened in the app, and the copy kept of a file", LINUX, async () => {
  // The read itself: by name before, on the file already opened and checked now.
  const hit = before("readFileSync", "a.md", () => swap(lib("docs")));
  assert.doesNotMatch(await said(() => ops.readText(bot.id, "docs/a.md")), new RegExp(SECRET));
  assert.doesNotMatch(await said(() => ops.textAtDigest(bot.id, "docs/a.md", null)), new RegExp(SECRET));
  void hit; noHook();
  if (existsSync(lib("docs-aside"))) { real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs")); }
  before("copyFileSync", "a.md", () => swap(lib("docs")));
  await said(() => ops.deleteEntry(bot.id, "docs/a.md"));
  const dir = path.join(ROOT, "data", "file-versions", bot.id);
  for (const name of readdirSync(dir, { recursive: true }) as string[]) if (statSync(path.join(dir, name)).isFile()) assert.notEqual(readFileSync(path.join(dir, name), "utf8"), SECRET);
  untouched();
});

test("the bot's own files and what is stored for it", LINUX, async () => {
  let hit = before("openSync", "note.md", () => swap(lib("docs")));
  await said(() => saveFile(bot.id, "docs/note.md", "bonjour"));
  assert.ok(hit()); untouched("saveFile"); noHook();
  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  hit = before("mkdirSync", "loin", () => swap(lib("docs")));
  await said(() => saveFile(bot.id, "docs/loin/note.md", "bonjour"));
  assert.ok(hit()); untouched("the folders of saveFile"); noHook();
  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  hit = before("openSync", "photo.png", () => swap(lib("docs")));
  await said(() => storeBytes(bot.id, "docs", "photo.png", Buffer.from("png")));
  assert.ok(hit()); untouched("storeBytes");
});

test("a file of the team folder, written and read", LINUX, async () => {
  let hit = before("renameSync", "a.md", () => swap(team("docs")));
  await said(() => lock.writeTeamText(lea, "docs/a.md", "deux"));
  assert.ok(hit()); untouched("write"); noHook();
  real.rmSync(team("docs")); real.renameSync(team("docs-aside"), team("docs"));
  hit = before("mkdirSync", "neuf", () => swap(team("docs")));
  await said(() => lock.writeTeamText(lea, "docs/neuf/b.md", "deux"));
  assert.ok(hit()); untouched("its folders"); noHook();
  real.rmSync(team("docs")); real.renameSync(team("docs-aside"), team("docs"));
  hit = before("openSync", "a.md", () => swap(team("docs")));
  assert.doesNotMatch(await said(() => lock.readTeamText(lea, "docs/a.md")), new RegExp(SECRET));
  assert.ok(hit()); untouched("read");
});

test("a PDF copied from the owner's computer", LINUX, async () => {
  const pdf = { mime: "application/pdf", data: Buffer.from("%PDF").toString("base64") };
  const copy = () => said(() => mediaResult({ bot, user } as never, "facture.pdf", pdf));
  assert.match(await copy(), /copied into your library as from-computer\/facture\.pdf/);
  assert.equal(readFileSync(lib("from-computer/facture.pdf"), "utf8"), "%PDF");
  const hit = before("mkdirSync", "from-computer", () => swap(lib("from-computer")));
  await copy();
  assert.ok(hit()); untouched();
});

test("the copy kept of a creation's render is the file that was looked at", LINUX, async () => {
  mkdirSync(lib("renders"));
  writeFileSync(lib("renders/a.md"), "rendu");
  before("copyFileSync", "a.md", () => swap(lib("renders")));
  const r = recordRender(bot, { title: "Affiche", stage: "build", path: "renders/a.md" });
  assert.ok(!("error" in r));
  const copy = creations.copyPath(bot.id, creations.renders(r.creation.id)[0]);
  assert.equal(readFileSync(copy!, "utf8"), "rendu");
});

// ── Archives ──
const tarOf = async (names: string[]) => { const parts: Buffer[] = []; for await (const b of tarStream(names.map((name) => ({ name, type: "file" as const, mode: 0o644, mtime: 0, data: Buffer.from(`contenu de ${name}`) })), { files: 0, bytes: 0, changed: [] })) parts.push(b); return Buffer.concat(parts); };
/** What the extraction prepares, wherever it is in the library: replaced by a link. */
const swapPrepared = (dir: string) => { for (const name of readdirSync(lib(dir))) if (name.startsWith(".sklubot-extract-")) swap(path.join(lib(dir), name)); };

test("an archive: its files are prepared where the bot's computer cannot reach them", LINUX, async () => {
  for (const kind of ["tar", "tgz"]) {
    const tar = await tarOf(["un.txt", "deux.txt", "dossier/trois.txt"]);
    writeFileSync(lib(`docs/pack-${kind}.${kind}`), kind === "tgz" ? gzipSync(tar) : tar);
    let calls = 0;
    setLibraryWriteGuard(() => { if (++calls === 2) swapPrepared("docs"); });
    await said(() => ops.extractArchive(bot.id, `docs/pack-${kind}.${kind}`));
    assert.ok(calls >= 2);
    untouched(kind);
    assert.equal(readFileSync(lib(`docs/pack-${kind}/dossier/trois.txt`), "utf8"), "contenu de dossier/trois.txt");
  }
});

test("an archive: its folder is swapped just before the result takes its place", LINUX, async () => {
  writeFileSync(lib("docs/pack.zip"), writeZip([{ name: "a.md", data: "x" }, { name: "sub/b.md", data: "y" }]));
  // The last check before publishing: 1 the declared size, 2 the real one.
  let calls = 0;
  setLibraryWriteGuard(() => { if (++calls === 2) swap(lib("docs")); });
  assert.match(await said(() => ops.extractArchive(bot.id, "docs/pack.zip")), /goes through a link/);
  untouched("before the folder is opened");
  setLibraryWriteGuard(() => {});
  real.rmSync(lib("docs")); real.renameSync(lib("docs-aside"), lib("docs"));
  const hit = before("renameSync", "pack", () => swap(lib("docs")));
  await said(() => ops.extractArchive(bot.id, "docs/pack.zip"));
  assert.ok(hit()); untouched("just before the move");
  assert.equal(readFileSync(lib("docs-aside/pack/sub/b.md"), "utf8"), "y");
});

test("an archive is unpacked outside the library, and nothing of it stays there", LINUX, async () => {
  const staging = path.join(ROOT, "data", "incoming-archives");
  writeFileSync(lib("docs/pack.zip"), writeZip([{ name: "a.md", data: "x" }, { name: "sub/b.md", data: "y" }]));
  mkdirSync(lib("docs/temoin")); writeFileSync(lib("docs/temoin/a.md"), "x");
  await ops.extractArchive(bot.id, "docs/pack.zip");
  assert.deepEqual(readdirSync(staging), []);
  assert.equal(statSync(staging).mode & 0o777, 0o700);
  for (const [made, usual] of [["pack", "temoin"], ["pack/sub", "temoin"], ["pack/a.md", "temoin/a.md"]] as const) {
    const [a, b] = [made, usual].map((n) => statSync(lib(`docs/${n}`)));
    assert.deepEqual([a.mode, a.uid, a.gid], [b.mode, b.uid, b.gid], `${made}: the same rights and owner as anything the server writes there`);
  }
  writeFileSync(lib("docs/abime.zip"), readFileSync(lib("docs/pack.zip")).subarray(0, 60));
  await assert.rejects(ops.extractArchive(bot.id, "docs/abime.zip"));
  assert.deepEqual(readdirSync(staging), [], "a refused one neither");
  // A server that stopped in the middle: what it left goes at the next start, and only that.
  mkdirSync(path.join(staging, "reste/dossier"), { recursive: true }); writeFileSync(path.join(staging, "reste/dossier/x"), "x");
  ops.sweepExtractions();
  for (let i = 0; i < 100 && readdirSync(staging).length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(readdirSync(staging), []);
  assert.ok(existsSync(lib("docs/pack/sub/b.md")));
});

test("an archive, when the libraries are on another disk than the server's own files", LINUX, async () => {
  const pack = { "a.md": "x", "sub/b.md": "y", "sub/deep/c.md": "z" };
  writeFileSync(lib("docs/pack.zip"), writeZip(Object.entries(pack).map(([name, data]) => ({ name, data }))));
  const otherDisk = () => {
    (fs as any).renameSync = (from: string, to: string) => { if (from.includes("incoming-archives")) throw Object.assign(new Error("EXDEV: cross-device link not permitted"), { code: "EXDEV" }); return real.renameSync(from, to); };
    syncBuiltinESMExports();
  };
  otherDisk();
  assert.deepEqual(await ops.extractArchive(bot.id, "docs/pack.zip"), { folder: "docs/pack", files: 3, bytes: 3 });
  for (const [name, data] of Object.entries(pack)) assert.equal(readFileSync(lib(`docs/pack/${name}`), "utf8"), data);
  assert.deepEqual(readdirSync(lib("docs")).sort(), ["a.md", "pack", "pack.zip"], "nothing else beside it");
  // The folder being copied is swapped between two of its files.
  const copyFile = fs.promises.copyFile;
  let copies = 0;
  fs.promises.copyFile = ((...args: Parameters<typeof copyFile>) => { if (++copies === 2) swapPrepared("docs"); return copyFile(...args); }) as typeof copyFile;
  syncBuiltinESMExports();
  try { await said(() => ops.extractArchive(bot.id, "docs/pack.zip")); } finally { fs.promises.copyFile = copyFile; }
  assert.equal(copies, 3); untouched();
  // A copy that fails half way: what was copied goes, what a link in it names stays.
  noHook(); otherDisk(); copies = 0;
  fs.promises.copyFile = (async (...args: Parameters<typeof copyFile>) => {
    if (++copies < 3) return copyFile(...args);
    for (const name of readdirSync(lib("docs"))) if (name.startsWith(".sklubot-extract-") && statSync(path.join(lib("docs"), name)).isDirectory() && !fs.lstatSync(path.join(lib("docs"), name)).isSymbolicLink()) symlinkSync(outside, path.join(lib("docs"), name, "lien"));
    throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
  }) as typeof copyFile;
  syncBuiltinESMExports();
  const left = readdirSync(lib("docs")).filter((n) => n.startsWith(".sklubot-extract-")).length;
  try { await assert.rejects(ops.extractArchive(bot.id, "docs/pack.zip"), /ENOSPC/); } finally { fs.promises.copyFile = copyFile; }
  assert.equal(readdirSync(lib("docs")).filter((n) => n.startsWith(".sklubot-extract-")).length, left, "its hidden folder is gone");
  untouched();
});
