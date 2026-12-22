// Changes ordinary archives and documents at random (always the same way: the seed is the number of the case) and gives them
// to what reads them in Sklubot: extraction in the bot's files, restoration of a backup, Office preview. Prints the case it
// starts, then its findings as one JSON line. Run apart from the test (archive-mutations.test.ts), which stops it at a time
// limit: a reading that would never end is then a failed test that names its case, not a suite that stands still.
//   node --import tsx test/fixtures/mutate-archives-child.ts <folder> <cases> [first case]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGunzip, gzipSync, inflateRawSync } from "node:zlib";
import { extractArchive, LIMITS } from "../../src/botfileops.js";
import { config } from "../../src/config.js";
import { OFFICE_LIMITS, OfficeError, officePreview } from "../../src/officepreview.js";
import { extractTo, TarError, tarReader, tarStream } from "../../src/tarstream.js";
import { writeZip } from "../../src/zipwrite.js";

const [dir, cases, from] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4] ?? 0)];
Object.assign(LIMITS, { maxBytes: 4_000_000, maxEntries: 200 });
Object.assign(OFFICE_LIMITS, { partBytes: 4_000_000, totalBytes: 12_000_000 });

let state = 1;
const R = (n: number) => { state = (state * 48271) % 2147483647; return state % n; };
const pick = <T,>(a: readonly T[]): T => a[R(a.length)];

const files = [
  { name: "notes/lisez-moi.md", data: Buffer.from("# Notes\n".repeat(90)) }, { name: "été/photo.jpg", data: Buffer.from(Array.from({ length: 3000 }, (_, i) => (i * i) % 251)) },
  { name: `long/${"nom-".repeat(40)}.txt`, data: Buffer.from("x") }, { name: "vide.txt", data: Buffer.alloc(0) },
];
async function tar(link = R(8) === 0): Promise<Buffer> {
  const parts: Buffer[] = [];
  const entries = [{ name: "notes", type: "dir" as const, mode: 0o755, mtime: 1 }, ...files.map((f) => ({ ...f, type: "file" as const, mode: 0o644, mtime: 1 })), { name: "lien", type: "symlink" as const, mode: 0o777, mtime: 1, linkname: "notes" }];
  for await (const b of tarStream(link ? entries : entries.slice(0, -1), { files: 0, bytes: 0, changed: [] })) parts.push(b);
  return Buffer.concat(parts);
}
const zip = () => writeZip(files);
const office = path.join(path.dirname(fileURLToPath(import.meta.url)), "office");
const documents = ["ventes.xlsx", "lettre.docx", "reunion.pptx"].map((name) => ({ ext: name.split(".")[1], buf: readFileSync(path.join(office, name)) }));

/** A few changes anywhere: other bytes, a piece cut, said twice or moved, an end that is missing, other digits or signs. */
function change(from: Buffer, times = 1 + R(4)): Buffer {
  let b: Buffer = Buffer.from(from);
  for (let i = 0; i < times && b.length > 8; i++) {
    const at = R(b.length), len = Math.min(b.length - at, 1 + R(pick([4, 40, 600])));
    switch (R(7)) {
      case 0: b[at] ^= 1 << R(8); break;
      case 1: b.fill(pick([0, 0xff, 0x20, 0x39, 0x2d, 0x80, 0x3c]), at, at + len); break;
      case 2: b = Buffer.concat([b.subarray(0, at), b.subarray(at + len)]); break;
      case 3: b = Buffer.concat([b.subarray(0, at + len), b.subarray(at)]); break;
      case 4: b = b.subarray(0, at); break;
      case 5: b.copy(b, R(b.length), at, at + len); break;
      default: Buffer.from(pick(["-1", "999999999999", "abc", "/../", "\0", "<", ">", "/>", '"', "&#x7fffffff;", "0 ", "77777777777"])).copy(b, at);
    }
  }
  return b;
}
/** Changes in the fields of a tar's headers (size, type, name…), then the right checksum again: the reader looks at them. */
function changeHeaders(b: Buffer): Buffer {
  const heads: number[] = [];
  for (let p = 0; p + 512 <= b.length; p += 512) if (b.toString("latin1", p + 257, p + 262) === "ustar") heads.push(p);
  for (let i = 0, n = 1 + R(3); i < n && heads.length; i++) {
    const p = pick(heads);
    if (R(3) === 0) b[p + 156] = pick([0x30, 0x31, 0x32, 0x35, 0x67, 0x78, 0x4c, 0x4b, 0x53, 0]);
    else if (R(3)) { const v = pick(["00000000000", "77777777777", "-0000000001", "0000001000\0", "9".repeat(11), "\x80\0\0\0\0\0\0\0\xff\xff\xff", "\xff".repeat(12), "", "00000000001"]); b.fill(0, p + 124, p + 136); b.write(v, p + 124, 12, "latin1"); }
    else b.write(pick(["../dehors.txt", "/dehors.txt", "notes", "lien/dedans.txt", "a/../../dehors.txt", "."]) + "\0", p, 100, "latin1");
    b.fill(0x20, p + 148, p + 156);
    let sum = 0;
    for (let k = p; k < p + 512; k++) sum += b[k];
    b.write(`${sum.toString(8).padStart(6, "0")}\0 `, p + 148, 8, "latin1");
  }
  return b;
}
/** The numbers of a zip's directory: sizes, offset, method, name length. */
function changeDirectory(b: Buffer): Buffer {
  const at: number[] = [];
  for (let p = b.indexOf("PK\x01\x02", 0, "latin1"); p >= 0; p = b.indexOf("PK\x01\x02", p + 4, "latin1")) if (p + 46 <= b.length) at.push(p);
  if (!at.length) return b;
  const p = pick(at);
  if (R(4) === 0) b.writeUInt16LE(pick([0, 8, 9, 0xffff]), p + pick([10, 28, 30])); else b.writeUInt32LE(pick([0, 1, 100, 3_999_999, 0x7fffffff, 0xffffffff]), p + pick([20, 24, 42]));
  return b;
}
/** The bytes of an Office document whose parts are changed (then put back in a zip that is well made). */
function changeParts(buf: Buffer): Buffer {
  const parts: { name: string; data: Buffer }[] = [];
  for (const name of ["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/worksheets/sheet1.xml", "xl/sharedStrings.xml", "word/document.xml", "ppt/presentation.xml", "ppt/_rels/presentation.xml.rels", "ppt/slides/slide1.xml", "ppt/slides/slide4.xml"]) {
    const data = part(buf, name);
    if (data) parts.push({ name, data: R(2) ? change(data, 1 + R(12)) : data });
  }
  return writeZip(parts);
}
const cache = new Map<string, Buffer | null>();
function part(buf: Buffer, name: string): Buffer | null {
  const key = `${buf.length} ${name}`;
  if (!cache.has(key)) cache.set(key, unzip(buf, name));
  return cache.get(key)!;
}
function unzip(buf: Buffer, name: string): Buffer | null {
  for (let p = buf.indexOf("PK\x01\x02", 0, "latin1"); p >= 0; p = buf.indexOf("PK\x01\x02", p + 4, "latin1")) {
    if (buf.toString("utf8", p + 46, p + 46 + buf.readUInt16LE(p + 28)) !== name) continue;
    const h = buf.readUInt32LE(p + 42), start = h + 30 + buf.readUInt16LE(h + 26) + buf.readUInt16LE(h + 28), raw = buf.subarray(start, start + buf.readUInt32LE(p + 20));
    return buf.readUInt16LE(p + 10) === 8 ? inflateRawSync(raw) : raw;
  }
  return null;
}

const bot = "essai", lib = path.join(config.workspaceDir, bot), restored = path.join(dir, "restauration");
mkdirSync(lib, { recursive: true });
mkdirSync(restored);
writeFileSync(path.join(config.workspaceDir, "dehors.txt"), "dehors");
writeFileSync(path.join(restored, "dehors.txt"), "dehors");
/** What an extraction may leave behind: in the server's own folder, where archives are unpacked, or hidden in the library. */
const unpacking = path.join(config.dataDir, "incoming-archives");
const leftovers = () => [...(existsSync(unpacking) ? readdirSync(unpacking) : []), ...readdirSync(lib).filter((n) => n.startsWith(".sklubot-"))].join();
const outside = () => JSON.stringify([config.workspaceDir, restored].map((d) => [readdirSync(d).filter((n) => n !== "ici").sort(), readFileSync(path.join(d, "dehors.txt"), "utf8")])) + leftovers();

async function extract(name: string, data: Buffer): Promise<string> {
  writeFileSync(path.join(lib, name), data);
  try { await extractArchive(bot, name); return "read"; }
  catch (err) { const e = err as { status?: number }; if (e.status && e.status >= 400 && e.status < 500) return "refused"; throw err; }
  finally { for (const n of readdirSync(lib)) if (!n.startsWith(".sklubot-")) rmSync(path.join(lib, n), { recursive: true, force: true }); }
}
/** A restoration may stop on what the disk refuses too (a file where a folder is needed, a name too long). */
const DISK = new Set(["EEXIST", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL", "ENOENT", "ELOOP", "ERR_INVALID_ARG_VALUE"]);
async function restore(data: Buffer, gz: boolean): Promise<string> {
  const dest = path.join(restored, "ici");
  try {
    const reader = tarReader(extractTo(dest, ""));
    await (gz ? pipeline(Readable.from([data]), createGunzip(), reader) : pipeline(Readable.from([data]), reader));
    return "read";
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code ?? "";
    if (err instanceof TarError || code.startsWith("Z_") || DISK.has(code) || /^Refused to write/.test((err as Error).message)) return "refused";
    throw err;
  } finally { rmSync(dest, { recursive: true, force: true }); }
}
function preview(data: Buffer, ext: string): string {
  try { JSON.stringify(officePreview(data, ext)); return "read"; } catch (err) { if (err instanceof OfficeError) return "refused"; throw err; }
}

const kinds: Record<string, () => Promise<string> | string> = {
  tar: async () => extract("a.tar", R(2) ? changeHeaders(await tar()) : change(await tar())),
  tgz: async () => extract("a.tar.gz", R(3) ? gzipSync(changeHeaders(R(3) ? await tar() : change(await tar()))) : change(gzipSync(await tar()))),
  zip: () => extract("a.zip", R(2) ? changeDirectory(zip()) : change(zip())),
  restore: async () => { const t = R(2) ? changeHeaders(await tar(true)) : change(await tar(true)); return R(3) ? restore(t, false) : restore(R(2) ? gzipSync(t) : change(gzipSync(t)), true); },
  office: () => { const d = pick(documents); return preview(R(4) ? changeParts(d.buf) : R(2) ? changeDirectory(Buffer.from(d.buf)) : change(d.buf), d.ext); },
};
const before = outside();
const count: Record<string, Record<string, number>> = {}, wrong: string[] = [];
let slowest = { ms: 0, name: "" };
for (let seed = from; seed < from + cases; seed++) {
  for (const [kind, run] of Object.entries(kinds)) {
    const name = `${kind} ${seed}`;
    process.stdout.write(`${name}\n`);
    state = (seed + 1) * 7919 + kind.length;
    const t = performance.now();
    let how: string;
    try { how = await run(); } catch (err) { how = "wrong"; wrong.push(`${name}: ${String((err as Error).stack ?? err).slice(0, 400)}`); }
    const ms = performance.now() - t;
    if (ms > slowest.ms) slowest = { ms: Math.round(ms), name };
    (count[kind] ??= {})[how] = (count[kind][how] ?? 0) + 1;
    const now = outside();
    if (now !== before) { wrong.push(`${name}: something was written outside, or left behind: ${now}`); break; }
  }
}
process.stdout.write(`${JSON.stringify({ count, wrong, slowest, peakMb: Math.round(process.resourceUsage().maxRSS / 1024) })}\n`);
