import assert from "node:assert/strict";
import { crc32 } from "node:zlib";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-archivelist-"));

// Platform item 6: RAR and 7z attachments are listed safely (headers only, nothing unpacked) or refused clearly.
const { listArchive, archiveNote } = await import("../src/archivelist.js");

const vint = (n: number) => { const out: number[] = []; do { let b = n & 0x7f; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return out; };
function block(type: number, flags: number, body: number[], data: number[] = []) {
  const inner = [...vint(type), ...vint(flags | (data.length ? 2 : 0)), ...(data.length ? vint(data.length) : []), ...body];
  const head = [...vint(inner.length), ...inner];
  const c = Buffer.alloc(4); c.writeUInt32LE(crc32(Buffer.from(head)) >>> 0);
  return [...c, ...head, ...data];
}
function fileBlock(name: string, size: number, dir = false) {
  const n = [...Buffer.from(name, "utf8")];
  return block(2, 0, [...vint(dir ? 1 : 0), ...vint(size), ...vint(0x20), ...vint(0), ...vint(0), ...vint(n.length), ...n], dir ? [] : [1, 2, 3]);
}
const SIG = [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00];
const rar = (...blocks: number[][]) => Buffer.from([...SIG, ...block(1, 0, [0]), ...blocks.flat(), ...block(5, 0, [0])]);

test("a RAR 5 archive: names and sizes from its headers, folders marked, nothing unpacked", () => {
  const r = listArchive(rar(fileBlock("docs/", 0, true), fileBlock("docs/facture.pdf", 120_000), fileBlock("photo.jpg", 2_000_000)));
  assert.equal(r.kind, "rar");
  assert.deepEqual(r.entries, [{ name: "docs/", size: 0, dir: true }, { name: "docs/facture.pdf", size: 120_000, dir: false }, { name: "photo.jpg", size: 2_000_000, dir: false }]);
});

test("a broken header (CRC) stops the list; encrypted headers and old RAR are said, not guessed; 7z is refused clearly", () => {
  const bad = rar(fileBlock("a.txt", 5)); bad[8 + 7 + 2] ^= 0xff;
  assert.equal(listArchive(bad).problem, "damaged");
  assert.equal(listArchive(Buffer.from([...SIG, ...block(1, 0, [0]), ...block(4, 0, [0, 0, 0])])).problem, "encrypted");
  assert.equal(listArchive(Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00, 0, 0])).problem, "old_rar");
  const z = listArchive(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4, 0, 0]));
  assert.deepEqual([z.kind, z.problem], ["7z", "not_opened"]);
  assert.equal(listArchive(Buffer.from("hello")).kind, null);
});

test("names are cleaned (no control characters, at most 300 entries) and the note for the bot says nothing was unpacked", () => {
  const many = rar(...Array.from({ length: 320 }, (_, i) => fileBlock(`f${i}\u0007.txt`, i)));
  const r = listArchive(many);
  assert.equal(r.entries!.length, 300);
  assert.equal(r.more, true);
  assert.ok(!r.entries!.some((e) => /[\u0000-\u001f]/.test(e.name)));
  assert.match(archiveNote(listArchive(rar(fileBlock("a.txt", 5)))), /RAR archive, not unpacked: 1 entry: a\.txt \(5 bytes\)/);
  assert.match(archiveNote(listArchive(Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c, 0, 4]))), /7z archive: Sklubot does not open/);
});
