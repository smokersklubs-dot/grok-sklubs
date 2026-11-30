import { crc32 } from "node:zlib";

/**
 * Platform item 6 — RAR and 7z attachments, without any unpacker (none is installed or run: the RAR and 7z decoders are
 * large native code with a long history of memory-safety bugs, and unpacking an outsider's archive on the server is what
 * the clean-room and computer rules avoid). Instead:
 *  - RAR 5: the file NAMES and SIZES are read from the block headers only, as the format's technical note describes
 *    (https://www.rarlab.com/technote.htm: signature 52 61 72 21 1A 07 01 00, vint numbers, CRC32 per header, header
 *    type 2 = file, file flags 0x0001 directory / 0x0002 mtime / 0x0004 CRC32 / 0x0008 size unknown). Every header's CRC
 *    is checked; a bad one stops the list ("damaged"). Encrypted headers (type 4) cannot be read without the password:
 *    said so. Older RAR (1.5–4.x, signature … 1A 07 00) is not listed.
 *  - 7z: refused clearly — its list of files is itself compressed in nearly every archive, so it cannot be read without
 *    unpacking. The owner is asked for a .zip (which Sklubot can list and, in the bot's files, extract with guards).
 * At most 300 entries and 4 MB of headers are read; names are cleaned of control characters.
 */
export interface ArchiveEntry { name: string; size: number; dir: boolean }
export interface ArchiveListing { kind: "rar" | "7z" | null; entries?: ArchiveEntry[]; more?: boolean; problem?: "damaged" | "encrypted" | "old_rar" | "not_opened" }

const RAR5 = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x01, 0x00]);
const RAR4 = Buffer.from([0x52, 0x61, 0x72, 0x21, 0x1a, 0x07, 0x00]);
const SEVEN = Buffer.from([0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c]);
export const MAX_ENTRIES = 300;
const MAX_BYTES = 4 * 1024 * 1024;

const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]+/g, "").slice(0, 300);

export function listArchive(buf: Buffer): ArchiveListing {
  if (buf.subarray(0, 6).equals(SEVEN)) return { kind: "7z", problem: "not_opened" };
  if (buf.subarray(0, 8).equals(RAR5)) return listRar5(buf.subarray(0, MAX_BYTES));
  if (buf.subarray(0, 7).equals(RAR4)) return { kind: "rar", problem: "old_rar" };
  return { kind: null };
}

function listRar5(buf: Buffer): ArchiveListing {
  let p = 8;
  const vint = (): number => {
    let v = 0, mul = 1;
    for (let i = 0; i < 10; i++) {
      if (p >= buf.length) throw new Error("end");
      const b = buf[p++];
      v += (b & 0x7f) * mul; mul *= 128;
      if (!(b & 0x80)) return v;
    }
    throw new Error("vint");
  };
  const entries: ArchiveEntry[] = [];
  try {
    while (p + 4 < buf.length) {
      const crc = buf.readUInt32LE(p); p += 4;
      const start = p;
      const size = vint();
      if (size < 1 || size > 2 * 1024 * 1024) return { kind: "rar", entries, problem: "damaged" };
      const headEnd = p + size;
      if (headEnd > buf.length || (crc32(buf.subarray(start, headEnd)) >>> 0) !== crc) return { kind: "rar", entries, problem: "damaged" };
      const type = vint(), flags = vint();
      if (flags & 0x0001) vint(); // extra area size
      const dataSize = flags & 0x0002 ? vint() : 0;
      if (type === 4) return { kind: "rar", entries, problem: "encrypted" };
      if (type === 5) break;
      if (type === 2) {
        const fflags = vint(); const unpacked = vint(); vint(); // attributes
        if (fflags & 0x0002) p += 4;
        if (fflags & 0x0004) p += 4;
        vint(); vint(); // compression info, host OS
        const len = vint();
        if (len > 8192 || p + len > headEnd) return { kind: "rar", entries, problem: "damaged" };
        const name = clean(buf.subarray(p, p + len).toString("utf8"));
        if (entries.length >= MAX_ENTRIES) return { kind: "rar", entries, more: true };
        entries.push({ name, size: fflags & 0x0008 ? 0 : unpacked, dir: !!(fflags & 0x0001) });
      }
      p = headEnd + dataSize;
    }
  } catch { return { kind: "rar", entries, problem: "damaged" }; }
  return { kind: "rar", entries };
}

const bytes = (n: number) => (n < 1024 ? `${n} bytes` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
/** The line given to the bot next to the attachment (English, like the other attachment notes). */
export function archiveNote(l: ArchiveListing): string {
  if (l.kind === "7z") return "7z archive: Sklubot does not open 7z files (no safe unpacker here). Ask the user for a .zip instead; do not try to unpack it.";
  if (l.kind !== "rar") return "";
  if (l.problem === "old_rar") return "RAR archive in an old format: its list cannot be read here and it is not unpacked. Ask the user for a .zip.";
  if (l.problem === "encrypted") return "RAR archive with a password: its list cannot be read and it is not unpacked. Ask the user for a .zip.";
  const list = (l.entries ?? []).slice(0, 40).map((e) => (e.dir ? `${e.name} (folder)` : `${e.name} (${bytes(e.size)})`)).join(", ");
  const n = l.entries?.length ?? 0;
  return `RAR archive, not unpacked: ${n}${l.more ? "+" : ""} ${n === 1 ? "entry" : "entries"}: ${list}${n > 40 ? ", …" : ""}${l.problem === "damaged" ? " (the rest of the archive looks damaged)" : ""}. To use the files, ask the user for a .zip.`;
}
