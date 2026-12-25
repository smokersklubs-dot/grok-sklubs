import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createGunzip, createGzip } from "node:zlib";

// The tar reader (tarstream.ts) on archives that are not well made: a refusal, always, in a bounded time and memory, and no
// file left open. The same reader restores the backups: a healthy one, however big, must always come back.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-arch-data-"));
after(() => rmSync(process.env.DATA_DIR!, { recursive: true, force: true }));
const { entryHeader, extractTo, sumLine, tarReader, tarStream } = await import("../src/tarstream.js");
const { ARCHIVE_FORMAT, readArchive } = await import("../src/backuparchive.js");
const { encryptStream, generateIdentity } = await import("../src/agecrypt.js");

const work = mkdtempSync(path.join(tmpdir(), "sklubot-tar-"));
after(() => rmSync(work, { recursive: true, force: true }));
const server = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

type Entry = Parameters<typeof entryHeader>[0];
async function tar(entries: Entry[]): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const b of tarStream(entries, { files: 0, bytes: 0, changed: [] })) parts.push(b);
  return Buffer.concat(parts);
}
const file = (name: string, text: string | Buffer): Entry => ({ name, type: "file", mode: 0o644, mtime: 1_700_000_000, data: Buffer.from(text) });

/** A header with fields written as they are given, and a right checksum. */
function header(o: { type?: string; size?: string | Buffer; name?: string }): Buffer {
  const b = entryHeader({ name: o.name ?? "a.txt", type: "file", mode: 0o644, mtime: 0, data: Buffer.alloc(0) });
  if (o.type) b.write(o.type, 156, 1, "ascii");
  if (o.size !== undefined) { b.fill(0, 124, 136); Buffer.from(o.size).copy(b, 124, 0, 12); }
  b.fill(0x20, 148, 156);
  let sum = 0;
  for (const x of b) sum += x;
  b.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return b;
}
const octal = (n: number) => `${n.toString(8).padStart(11, "0")}\0`;
const block = (text: string) => { const b = Buffer.from(text); return Buffer.concat([b, Buffer.alloc((512 - (b.length % 512)) % 512)]); };
const END = Buffer.alloc(1024);
/** An extended header with this body, then an ordinary file. */
const extended = (body: string, type = "x") => Buffer.concat([header({ type, size: octal(Buffer.byteLength(body)) }), block(body), header({ size: octal(3) }), block("abc"), END]);

interface Read { names: string[]; bytes: number; error: string; peakMb: number; timedOut: boolean }
/** Reads an archive in a process of its own, stopped after `ms`. `input` may be a stream (an archive too big to hold). */
function read(input: Buffer | Readable, kind: "tar" | "gz" = "tar", ms = 20_000): Promise<Read> {
  return new Promise((resolve, reject) => {
    const p = spawn(process.execPath, ["--import", "tsx", "test/fixtures/read-tar-child.ts", kind], { cwd: server, stdio: ["pipe", "pipe", "inherit"], timeout: ms, killSignal: "SIGKILL" });
    let out = "";
    p.stdout.setEncoding("utf8").on("data", (s) => { out += s; });
    p.stdin.on("error", () => {}); // the child may refuse before the end
    p.on("error", reject);
    p.on("close", (_code, signal) => resolve(signal ? { names: [], bytes: 0, error: "", peakMb: 0, timedOut: true } : { ...JSON.parse(out), timedOut: false }));
    if (input instanceof Readable) input.on("error", () => {}).pipe(p.stdin); else p.stdin.end(input);
  });
}

const unreadable: [string, Buffer][] = [
  ["a size that is not a number", Buffer.concat([header({ size: "zzzzzzzzzzz" }), END])],
  ["a size with letters after its digits", Buffer.concat([header({ size: "00000000012z" }), END])],
  ["a negative size", Buffer.concat([header({ size: "-0000000001" }), END])],
  ["a negative size in the binary form", Buffer.concat([header({ size: Buffer.alloc(12, 0xff) }), END])],
  ["a size past what can be counted", Buffer.concat([header({ size: Buffer.concat([Buffer.from([0x80]), Buffer.alloc(11, 0xfe)]) }), END])],
  ["an extended header whose own size is unreadable", Buffer.concat([header({ type: "x", size: "zzzzzzzzzzz" }), END])],
  ["a global header whose size is unreadable", Buffer.concat([header({ type: "g", size: "zzzzzzzzzzz" }), END])],
  ["a long name whose size is unreadable", Buffer.concat([header({ type: "L", size: "-0000000001" }), END])],
  ["an extended size that is a word", extended("12 size=abc\n")],
  ["an extended size that is negative", extended("11 size=-5\n")],
  ["an extended size that is not whole", extended("12 size=1.5\n")],
  ["an extended size past what can be counted", extended(`${11 + 30} size=${"9".repeat(30)}\n`)],
  ["a record that goes back", extended("-5 path=b.txt\n")],
  ["a record that goes back to the one before it", extended("6 a=b\n-6 path=b.txt\n")],
  ["a record of no length", extended("0 path=b.txt\n")],
  ["a record shorter than its own length field", extended("3 path=b.txt\n")],
  ["a record that goes past its block", extended("9999 path=b.txt\n")],
  ["a record without a length", extended("path=b.txt\n")],
];
test("an archive with an unreadable size or length is refused, never read forever", { timeout: 600_000 }, async () => {
  const wrong: string[] = [];
  for (const [what, buf] of unreadable) {
    const r = await read(buf);
    if (r.timedOut) wrong.push(`${what}: still reading after the time limit`);
    else if (!/damaged/.test(r.error)) wrong.push(`${what}: ${r.error || "accepted"}`);
  }
  assert.deepEqual(wrong, []);
});

test("a name or an extended header has a size limit, and refuses the archive as soon as it is announced", async () => {
  for (const type of ["L", "x"]) {
    const long = Readable.from((function* () { yield header({ type, size: octal(600 * 1024 * 1024) }); const c = Buffer.alloc(1024 * 1024, "a"); for (let i = 0; i < 600; i++) yield c; yield END; })());
    const r = await read(long, "tar", 60_000);
    assert.match(r.error, /damaged/, `type ${type}: ${JSON.stringify(r)}`);
    assert.ok(r.peakMb < 400, `type ${type}: ${r.peakMb} MB of memory used`);
  }
});

test("many small extended headers one after the other are read in one pass", { timeout: 60_000 }, async () => {
  const one = (i: number) => { const body = `x${i}=1\n`; let n = body.length + 2; while (String(n).length + 1 + body.length !== n) n = String(n).length + 1 + body.length; const rec = `${n} ${body}`; return Buffer.concat([header({ type: "x", size: octal(rec.length) }), block(rec)]); };
  const r = await read(Readable.from((function* () { for (let i = 0; i < 60_000; i++) yield one(i); yield header({ size: octal(3) }); yield block("abc"); yield END; })()), "tar", 30_000);
  assert.deepEqual({ names: r.names, bytes: r.bytes, error: r.error, timedOut: r.timedOut }, { names: ["a.txt"], bytes: 3, error: "", timedOut: false });
});

test("a long name is read in one pass, whatever it is made of", { timeout: 60_000 }, async () => {
  const named = (type: string, body: string, entry: string) => Buffer.concat([header({ type, size: octal(body.length) }), block(body), header({ type: entry }), END]);
  for (const [type, body, entry] of [["L", `${"\0".repeat(900_000)}a`, "0"], ["L", `${"/".repeat(900_000)}a`, "5"], ["L", `dossier${"/".repeat(900_000)}`, "5"]] as const) {
    const r = await read(named(type, body, entry), "tar", 10_000);
    assert.equal(r.timedOut, false);
    assert.deepEqual([r.error, r.names.length, r.names[0].length], ["", 1, body.startsWith("dossier") ? 7 : body.length]);
  }
});

test("the reader stops at the limit it is given, counted on every byte it receives", async () => {
  const buf = Buffer.concat([await tar([file("a.txt", "abc")]), Buffer.alloc(5_000_000)]);
  const run = (maxBytes?: number) => pipeline(Readable.from((function* () { for (let i = 0; i < buf.length; i += 65_536) yield buf.subarray(i, i + 65_536); })()), tarReader({ entry() {} }, { maxBytes }));
  await run();
  await run(buf.length);
  await assert.rejects(run(1_000_000), /too big/);
});

test("an archive made by the system's tar reads the same: long names, accents, folders, padding", { skip: spawnSync("tar", ["--version"]).status !== 0 ? "no tar here" : false }, async () => {
  const src = path.join(work, "src"), long = `${"sous-dossier-assez-long/".repeat(8)}${"nom".repeat(40)}.txt`;
  mkdirSync(path.dirname(path.join(src, long)), { recursive: true });
  writeFileSync(path.join(src, long), "loin");
  writeFileSync(path.join(src, "été.bin"), randomBytes(70_000));
  writeFileSync(path.join(src, "vide"), "");
  for (const format of ["gnu", "pax", "ustar"]) {
    const args = ["--format", format, "-czf", "-", "-C", src, ...(format === "ustar" ? ["été.bin", "vide"] : ["."])];
    const made = spawnSync("tar", args, { maxBuffer: 1 << 26 });
    assert.equal(made.status, 0, String(made.stderr));
    const out = path.join(work, `out-${format}`);
    await pipeline(Readable.from([made.stdout]), createGunzip(), tarReader(extractTo(out, format === "ustar" ? "" : "./")));
    for (const name of ["été.bin", "vide", ...(format === "ustar" ? [] : [long])]) assert.ok(readFileSync(path.join(out, name)).equals(readFileSync(path.join(src, name))), `${format}: ${name}`);
  }
});

// ── Files left open ──
const linux = process.platform !== "linux" ? "Linux only: reads /proc" : false;
const openUnder = (dir: string) => readdirSync("/proc/self/fd").map((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`); } catch { return ""; } }).filter((p) => p.startsWith(dir));

test("a restoration that stops early closes the file it was writing", { skip: linux }, async () => {
  const dest = path.join(work, "cut");
  const whole = await tar([file("data/gros.bin", randomBytes(400_000))]);
  await assert.rejects(pipeline(Readable.from([whole.subarray(0, 200_000)]), tarReader(extractTo(dest, "data/"))), /truncated/);
  assert.deepEqual(openUnder(dest), []);
  assert.ok(existsSync(path.join(dest, "gros.bin")));
});

test("a backup cut short closes the database it was writing", { skip: linux }, async () => {
  const key = generateIdentity(), dest = path.join(work, "cut-db"), parts: Buffer[] = [];
  const whole = await tar([file("manifest.json", "{}"), file("db.sqlite", randomBytes(400_000))]);
  await pipeline(Readable.from([whole.subarray(0, 200_000)]), createGzip(), encryptStream(key.recipient), async function* (s) { for await (const c of s) parts.push(c as Buffer); });
  await assert.rejects(readArchive(Readable.from([Buffer.concat(parts)]), key.file, { dest }), /truncated/);
  assert.deepEqual(openUnder(dest), []);
});

test("a file that cannot be written fails the restoration with its reason, without stopping the process", async () => {
  const dest = path.join(work, "taken");
  mkdirSync(path.join(dest, "a"), { recursive: true });
  await assert.rejects(pipeline(Readable.from([await tar([file("data/a", randomBytes(300_000)), file("data/b", "b")])]), tarReader(extractTo(dest, "data/"))), (e: NodeJS.ErrnoException) => e.code === "EISDIR");
});

// ── Links in an archive ──
test("nothing is written, made or changed through a link the archive put there before", { skip: linux }, async () => {
  const mode = (p: string) => statSync(p).mode & 0o7777;
  const link = (name: string, linkname: string): Entry => ({ name: `data/${name}`, type: "symlink", mode: 0o777, mtime: 0, linkname });
  const dir = (name: string, rights: number): Entry => ({ name: `data/${name}`, type: "dir", mode: rights, mtime: 0 });
  const cases: [string, (outside: string) => Entry[], RegExp | null][] = [
    ["a folder with the name of the link", (o) => [link("a", o), dir("a", 0o777)], null],
    ["a file with the name of the link", (o) => [link("a", path.join(o, "voisin.txt")), file("data/a", "x")], /Refused to write/],
    ["a file in it", (o) => [link("a", o), file("data/a/x", "x")], /Refused to write/],
    ["a folder in it", (o) => [link("a", o), dir("a/x", 0o755)], /Refused to write/],
    ["a file further down", (o) => [link("a", o), file("data/a/b/c/x", "x")], /Refused to write/],
    ["a link further down", (o) => [link("a", o), link("a/b/c", "/")], /Refused to write/],
    ["a link to nothing", (o) => [link("a", path.join(o, "neuf")), dir("a", 0o755), file("data/a/x", "x")], /Refused to write/],
  ];
  for (const [name, entries, refused] of cases) {
    const root = mkdtempSync(path.join(work, "liens-")), outside = path.join(root, "dehors"), dest = path.join(root, "ici");
    mkdirSync(outside, { mode: 0o711 }); writeFileSync(path.join(outside, "voisin.txt"), "voisin", { mode: 0o600 });
    const run = pipeline(Readable.from([await tar(entries(outside))]), tarReader(extractTo(dest, "data/")));
    if (refused) await assert.rejects(run, refused, name); else await run;
    assert.deepEqual(readdirSync(outside), ["voisin.txt"], name);
    assert.equal(readFileSync(path.join(outside, "voisin.txt"), "utf8"), "voisin", name);
    assert.deepEqual([mode(outside), mode(path.join(outside, "voisin.txt"))], [0o711, 0o600], `${name}: the rights outside are not changed`);
  }
});

test("a backup's database goes in the folder it is restored to, never through a link", { skip: linux }, async () => {
  const key = generateIdentity(), outside = path.join(work, "dehors-base");
  mkdirSync(outside);
  const link = (name: string, linkname: string): Entry => ({ name, type: "symlink", mode: 0o777, mtime: 0, linkname });
  for (const [i, entries] of [
    [file("manifest.json", JSON.stringify({ format: ARCHIVE_FORMAT, dbPath: "a/b/sklubot.db" })), link("data/a", outside), file("db.sqlite", "base")],
    [file("manifest.json", JSON.stringify({ format: ARCHIVE_FORMAT, dbPath: "sklubot.db" })), link("data/.restore-db.sqlite.part", path.join(outside, "neuf")), file("db.sqlite", "base")],
  ].entries()) {
    const parts: Buffer[] = [], dest = path.join(work, `base-${i}`);
    await pipeline(Readable.from([await tar(entries)]), createGzip(), encryptStream(key.recipient), async function* (s) { for await (const c of s) parts.push(c as Buffer); });
    const r = await readArchive(Readable.from([Buffer.concat(parts)]), key.file, { dest }).catch((err: Error) => ({ ok: false, problems: [err.message] }));
    assert.equal(r.ok, false);
    assert.deepEqual(readdirSync(outside), []);
    if (i === 0) assert.ok(r.problems.some((p) => /dbPath points outside/.test(p)), r.problems.join()); else assert.equal(readFileSync(path.join(dest, "sklubot.db"), "utf8"), "base");
  }
});

test("restored over a folder that is there: its own links are kept, and followed when they stay in it", { skip: linux }, async () => {
  const dest = path.join(work, "deja");
  mkdirSync(path.join(dest, "disque/workspaces"), { recursive: true });
  symlinkSync("disque/workspaces", path.join(dest, "workspaces"));
  const entries: Entry[] = [{ name: "data/workspaces", type: "dir", mode: 0o755, mtime: 0 }, { name: "data/workspaces/b1", type: "dir", mode: 0o750, mtime: 0 }, file("data/workspaces/b1/note\nà la ligne.txt", "x"), file("data/neuf/sans/dossier.txt", "y")];
  await pipeline(Readable.from([await tar(entries)]), tarReader(extractTo(dest, "data/")));
  assert.equal(readlinkSync(path.join(dest, "workspaces")), "disque/workspaces");
  assert.equal(readFileSync(path.join(dest, "disque/workspaces/b1/note\nà la ligne.txt"), "utf8"), "x");
  assert.equal(statSync(path.join(dest, "disque/workspaces/b1")).mode & 0o777, 0o750);
  assert.equal(readFileSync(path.join(dest, "neuf/sans/dossier.txt"), "utf8"), "y");
});

// ── A healthy backup always comes back ──
/** A backup as writeAppArchive makes it, from entries made here (no database: the point is the archive). */
async function backup(entries: Iterable<Entry>, recipient: string): Promise<Buffer> {
  const sums: string[] = [];
  function* all(): Generator<Entry> {
    yield file("manifest.json", JSON.stringify({ format: ARCHIVE_FORMAT, dbPath: "sklubot.db" }));
    yield file("secrets.env", "SESSION_SECRET=x\n");
    yield file("db.sqlite", "base");
    yield { name: "data", type: "dir", mode: 0o755, mtime: 0 };
    yield* entries;
    yield file("SHA256SUMS", sums.join(""));
  }
  const out: Buffer[] = [];
  await pipeline(Readable.from(tarStream(all(), { files: 0, bytes: 0, changed: [] }, (name, hash) => { if (name !== "SHA256SUMS") sums.push(sumLine(hash, `./${name}`)); })), createGzip({ level: 1 }), encryptStream(recipient), async function* (s) { for await (const c of s) out.push(c as Buffer); });
  return Buffer.concat(out);
}

test("a big healthy backup restores: a large file, long names, and tens of thousands of files", { timeout: 120_000 }, async () => {
  const key = generateIdentity();
  const zeros = path.join(work, "zeros.bin");
  spawnSync("truncate", ["-s", "300M", zeros]);
  if (!existsSync(zeros)) writeFileSync(zeros, Buffer.alloc(300 * 1024 * 1024));
  const big = statSync(zeros).size, count = 45_000, long = `data/${"très-long-dossier/".repeat(20)}note.md`;
  const made = await backup((function* (): Generator<Entry> {
    yield { name: "data/gros.bin", type: "file", mode: 0o644, mtime: 0, size: big, source: zeros };
    yield file(long, "loin");
    for (let i = 0; i < count; i++) yield file(`data/workspaces/bot-0123456789abcdef/dossier/fichier-numero-${i}.txt`, String(i));
  })(), key.recipient);
  const r = await readArchive(Readable.from([made]), key.file);
  assert.deepEqual(r.problems.slice(0, 5), []);
  assert.equal(r.ok, true);
  assert.equal(r.files, count + 2);
  assert.equal(r.checked, count + 5); // and the manifest, the secrets and the database
  assert.ok(r.bytes > big);
});

test("a file past the size an old tar header can hold keeps its exact size", async () => {
  const size = 9 * 1024 ** 3 + 7;
  let seen = 0;
  await assert.rejects(pipeline(Readable.from([entryHeader({ name: "data/enorme.bin", type: "file", mode: 0o644, mtime: 0, size })]), tarReader({ entry(e) { seen = e.size; } })), /truncated/);
  assert.equal(seen, size);
});

test("a file opened for an archive is closed when the reading stops at its header, in its bytes, or on an error", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-tar-open-")), file = path.join(dir, "gros.bin");
  writeFileSync(file, Buffer.alloc(2_000_000, 1));
  const open = () => readdirSync("/proc/self/fd").filter((fd) => { try { return readlinkSync(`/proc/self/fd/${fd}`) === file; } catch { return false; } }).length;
  const entry = () => [{ name: "gros.bin", type: "file" as const, mode: 0o600, mtime: 0, size: 2_000_000, source: file }];
  for (const blocks of [1, 2, 3]) for (let i = 0; i < 5; i++) {
    let seen = 0;
    for await (const _ of tarStream(entry(), { files: 0, bytes: 0, changed: [] })) if (++seen === blocks) break;
  }
  const stop = new AbortController();
  await assert.rejects(async () => { for await (const _ of tarStream(entry(), { files: 0, bytes: 0, changed: [] }, undefined, stop.signal)) stop.abort(); });
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(open(), 0);
});
