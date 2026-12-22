import { createHash, randomBytes, randomUUID } from "node:crypto";
import { closeSync, createReadStream, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync, type Stats } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { setImmediate as breathe } from "node:timers/promises";
import { promisify } from "node:util";
import { createGunzip, inflateRaw, type InputType, type ZlibOptions } from "node:zlib";
import type { Context, Hono } from "hono";
import { CloneDeliveryQueue } from "./competitor/delivery-isolation.js";
import { KEPT_COPY_MAX_BYTES } from "./clientshared/keptfiles.js";
import { attachmentAt, checkLibraryUpload, openLibraryFile, openLibraryFolder, resolveInWorkspace, setReplacedKeeper } from "./computer.js";
import { config } from "./config.js";
import { zipEntryName } from "./filenames.js";
import type { HeldFolder } from "./heldfolder.js";
import { tr } from "./i18n.js";
import { copyKept } from "./keptcopies.js";
import { TarError, tarReader } from "./tarstream.js";
import { audit, bots, type UserRecord } from "./store.js";

/**
 * Platform item 7 — the bot's files (its library, the folder its computer sees) handled from the app:
 *  - a text editor: GET /bots/:id/files/text, PUT …/files/text { path, text, base } — `base` is the version the editor
 *    opened (SHA-256 of the content); a file changed since then is not overwritten (409). The previous content is kept.
 *  - versions: every save (the bot's file_save too), restore and delete keeps the content it replaces, outside the library (DATA_DIR/file-versions,
 *    the bot cannot touch it), the last 10 per file, files up to 20 MB: GET …/files/versions, POST …/files/versions/restore.
 *    Hosted mode: within the plan's storage too (keptcopies.ts); what is written in the library follows it like any upload.
 *  - POST …/files/move { from, to } (rename or move), POST …/files/folder { path }, POST …/files/delete { path, confirm }
 *    (asks: confirm must be true; a file is kept as a version first, whose id is answered as `kept` so that the app can
 *    undo — null for a folder and above versionBytes; a folder only when it is empty).
 *  - POST …/files/extract { path, confirm }: a .zip, .tar, .tar.gz or .tgz into a NEW folder next to it ("name",
 *    "name (2)"…). Guards, all checked before anything lands: names relative and inside the folder (no "/", no "..",
 *    no "\" tricks, no NUL), files and folders only (a link, a device or a hard link refuses the archive), at most 2000
 *    entries, five folders per entry (those a file's name asks for count too), LIMITS.maxDepth folders one inside the
 *    other, at most LIMITS.maxBytes in all (each zip entry is inflated with its declared size as the ceiling, so a
 *    lying header cannot expand further; for a .tar.gz, everything that comes out of the decompression counts, used or
 *    not). The archive is unpacked into a folder of the server's own (DATA_DIR/incoming-archives, as uploads are: the
 *    bot's computer does not see it) and moved into place only when complete; any refusal removes it — nothing
 *    half-written is left, no file stays open. One extraction at a time per account; it stops when the person who asked
 *    for it leaves.
 * Every path goes through resolveInWorkspace (inside the bot's folder, never through a link), then the folder it is in is
 * held open while the operation is done (heldfolder.ts). Owner only (404 otherwise).
 */
export const LIMITS = { textBytes: 1024 * 1024, versionBytes: KEPT_COPY_MAX_BYTES, keepVersions: 10, maxEntries: 2000, maxDepth: 100, maxBytes: 200 * 1024 * 1024 };

class OpError extends Error { constructor(public status: 400 | 404 | 409 | 413 | 415, message: string, public vars: Record<string, number> = {}) { super(message); } }
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");

function inLib(botId: string, rel: unknown): { rel: string; full: string } {
  if (typeof rel !== "string" || !rel.trim() || rel.length > 1000) throw new OpError(400, "Give the file's path in the bot's files.");
  const clean = rel.replace(/\\/g, "/").replace(/^\/+/, "").replace(/(?<!\/)\/+$/, "");
  if (!clean || clean.split("/").some((s) => s === ".." || s === "." || s === "")) throw new OpError(400, "That path is not allowed.");
  try { return { rel: clean, full: resolveInWorkspace(botId, clean) }; } catch (err) { throw new OpError(400, (err as Error).message); }
}

const NO_FILE = "That file does not exist.", NO_FOLDER = "That folder does not exist.";
/** What to answer when a file or a folder of the library cannot be opened: `missing` when it is not there. */
function notOpened(err: unknown, missing: string): unknown {
  const code = (err as NodeJS.ErrnoException).code;
  if (code === "ENOENT" || code === "ENOTDIR") return new OpError(404, missing);
  return code ? err : new OpError(400, (err as Error).message);
}
/** Runs `fn` with the folder an entry is in, held open, and the entry's name there; `missing`: what to say when that folder is not there. */
function inFolder<T>(botId: string, rel: string, missing: string, fn: (folder: HeldFolder, name: string) => T): T {
  const folder = folderAt(botId, path.posix.dirname(rel), missing);
  try { return fn(folder, path.posix.basename(rel)); } finally { folder.close(); }
}
function folderAt(botId: string, rel: string, missing: string): HeldFolder {
  try { return openLibraryFolder(botId, rel); } catch (err) { throw notOpened(err, missing); }
}
/** A plain file of the library, opened. The caller closes the descriptor. */
function openFile(botId: string, rel: string): { fd: number; size: number } {
  if (!attachmentAt(botId, rel)) throw new OpError(404, NO_FILE); // nothing there, or a folder
  try { return openLibraryFile(botId, rel); } catch (err) { throw notOpened(err, NO_FILE); }
}

// ── Versions (outside the library) ──────────────────────────────────────────────────────────────────────────────
const versionsDir = (botId: string, rel: string) => path.join(config.dataDir, "file-versions", botId.replace(/[^\w-]/g, "_"), sha(rel).slice(0, 32));
export interface FileVersion { id: string; at: number; size: number; why: "save" | "restore" | "delete" }
/** Keeps the content a file has now. Its version id, or null when it is too big to be kept. */
function keepVersion(botId: string, rel: string, folder: HeldFolder, name: string, why: FileVersion["why"]): string | null {
  const st = folder.stat(name);
  if (!st?.isFile() || st.size > LIMITS.versionBytes) return null;
  const data = folder.read(name);
  const dir = versionsDir(botId, rel);
  mkdirSync(dir, { recursive: true });
  const id = `${Date.now()}-${randomBytes(4).toString("hex")}-${why}`;
  writeFileSync(path.join(dir, id), data);
  writeFileSync(path.join(dir, "path.txt"), rel);
  const all = readdirSync(dir).filter((n) => n !== "path.txt").sort();
  for (const old of all.slice(0, Math.max(0, all.length - LIMITS.keepVersions))) rmSync(path.join(dir, old), { force: true });
  const bot = bots.byId(botId);
  if (bot) copyKept(bot, data.length);
  return id;
}
// What the bot saves over a file (file_save) keeps the file's earlier content too, unless it is the same.
setReplacedKeeper((botId, rel, folder, name, data) => {
  const st = folder.stat(name);
  if (st?.isFile() && st.size <= LIMITS.versionBytes && !folder.read(name).equals(Buffer.from(data as string))) keepVersion(botId, rel, folder, name, "save");
});
/** Hosted mode: refused when what the file grows by goes past the plan's storage. */
const checkGrowth = (botId: string, before: Stats | null, after: number) => { const more = after - (before?.size ?? 0); if (more > 0) checkLibraryUpload(botId, more); };
export function listVersions(botId: string, rel: string): FileVersion[] {
  const dir = versionsDir(botId, rel);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((n) => /^\d+-[0-9a-f]{8}-(save|restore|delete)$/.test(n)).sort().reverse()
    .map((id) => ({ id, at: Number(id.split("-")[0]), size: statSync(path.join(dir, id)).size, why: id.split("-")[2] as FileVersion["why"] }));
}

// ── Text ─────────────────────────────────────────────────────────────────────────────────────────────────────────
export function readText(botId: string, relIn: unknown): { path: string; text: string; version: string; size: number } {
  const { rel } = inLib(botId, relIn);
  const { fd, size } = openFile(botId, rel);
  let buf: Buffer;
  try {
    if (size > LIMITS.textBytes) throw new OpError(413, "This file is too big to edit here (more than 1 MB). Download it instead.");
    buf = readFileSync(fd);
  } finally { closeSync(fd); }
  let text: string;
  try { text = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { throw new OpError(415, "This is not a text file: it can only be downloaded."); }
  if (text.includes("\u0000")) throw new OpError(415, "This is not a text file: it can only be downloaded.");
  return { path: rel, text, version: sha(buf), size };
}
/**
 * A text file of the library as a creation's version recorded it (`digest`: the file's SHA-256 then). The current file
 * when it still has that digest (or the version recorded none), else the kept copy with that digest (file-versions),
 * else the current text marked not exact. `text` is null when the file is gone or is not text.
 */
export function textAtDigest(botId: string, relIn: unknown, digest: string | null): { path: string; text: string | null; exact: boolean; libraryVersion: string | null } {
  const { rel } = inLib(botId, relIn);
  const decode = (buf: Buffer): string | null => {
    try { const t = new TextDecoder("utf-8", { fatal: true }).decode(buf); return t.includes("\u0000") ? null : t; } catch { return null; }
  };
  let cur: Buffer | null = null;
  try { const { fd, size } = openFile(botId, rel); try { if (size <= LIMITS.textBytes) cur = readFileSync(fd); } finally { closeSync(fd); } } catch { /* not there, or not a file */ }
  const libraryVersion = cur ? sha(cur) : null;
  if (cur && (!digest || libraryVersion === digest)) return { path: rel, text: decode(cur), exact: true, libraryVersion };
  if (digest) {
    const dir = versionsDir(botId, rel);
    for (const v of listVersions(botId, rel)) {
      if (v.size > LIMITS.textBytes) continue;
      const buf = readFileSync(path.join(dir, v.id));
      if (sha(buf) === digest) return { path: rel, text: decode(buf), exact: true, libraryVersion };
    }
  }
  return { path: rel, text: cur ? decode(cur) : null, exact: false, libraryVersion };
}
export function saveText(botId: string, relIn: unknown, text: unknown, base: unknown) {
  if (typeof text !== "string") throw new OpError(400, "text must be a string.");
  if (Buffer.byteLength(text) > LIMITS.textBytes) throw new OpError(413, "This text is too long to save here (more than 1 MB).");
  const { rel } = inLib(botId, relIn);
  return inFolder(botId, rel, NO_FOLDER, (folder, name) => {
    const st = folder.stat(name);
    if (st && !st.isFile()) throw new OpError(409, "That name is a folder.");
    if (st && sha(folder.read(name)) !== base) throw new OpError(409, "This file changed since you opened it (the bot may have written to it). Reopen it to see the new version.");
    checkGrowth(botId, st, Buffer.byteLength(text));
    if (st) keepVersion(botId, rel, folder, name, "save");
    folder.replace(name, text);
    return { path: rel, version: sha(text), size: Buffer.byteLength(text) };
  });
}
export function restoreVersion(botId: string, relIn: unknown, id: unknown) {
  const { rel } = inLib(botId, relIn);
  const version = listVersions(botId, rel).find((v) => v.id === id);
  if (!version) throw new OpError(404, "That version does not exist.");
  inFolder(botId, rel, NO_FOLDER, (folder, name) => {
    const st = folder.stat(name);
    if (st && !st.isFile()) throw new OpError(409, "That name is a folder.");
    checkGrowth(botId, st, version.size);
    const data = readFileSync(path.join(versionsDir(botId, rel), version.id)); // read first: keeping the current one may let an old one go
    keepVersion(botId, rel, folder, name, "restore");
    folder.replace(name, data);
  });
}

// ── Move, new folder, delete ─────────────────────────────────────────────────────────────────────────────────────
export function moveEntry(botId: string, fromIn: unknown, toIn: unknown) {
  const from = inLib(botId, fromIn), to = inLib(botId, toIn);
  inFolder(botId, from.rel, NO_FILE, (source, name) => {
    const st = source.stat(name);
    if (!st || !(st.isFile() || st.isDirectory())) throw new OpError(404, NO_FILE);
    if (st.isDirectory() && (to.full === from.full || to.full.startsWith(from.full + path.sep))) throw new OpError(400, "A folder cannot go inside itself.");
    inFolder(botId, to.rel, NO_FOLDER, (target, as) => {
      if (target.stat(as)) throw new OpError(409, "Something already has that name there.");
      source.move(name, target, as);
    });
  });
}
export function makeFolder(botId: string, relIn: unknown) {
  inFolder(botId, inLib(botId, relIn).rel, NO_FOLDER, (folder, name) => {
    if (folder.stat(name)) throw new OpError(409, "Something already has that name there.");
    folder.makeDir(name);
  });
}
export function deleteEntry(botId: string, relIn: unknown): { kept: string | null } {
  const { rel } = inLib(botId, relIn);
  return inFolder(botId, rel, NO_FILE, (folder, name) => {
    const st = folder.stat(name);
    if (!st || !(st.isFile() || st.isDirectory())) throw new OpError(404, NO_FILE);
    if (st.isDirectory()) {
      const inside = folder.enter(name);
      try { if (inside.names().length) throw new OpError(409, "This folder is not empty: delete or move what is inside first."); } finally { inside.close(); }
      folder.removeDir(name); return { kept: null };
    }
    const kept = keepVersion(botId, rel, folder, name, "delete");
    folder.remove(name);
    checkLibraryUpload(botId, -st.size); // its room is free at once: « Annuler » finds it again
    return { kept };
  });
}

// ── Extract ──────────────────────────────────────────────────────────────────────────────────────────────────────
/** An archive entry's name, checked: relative, inside, no tricks. Null for the archive's own "./". */
export function safeEntryName(name: string): string | null {
  if (/[\u0000-\u001f]/.test(name)) throw new OpError(400, "This archive has a file name with control characters: refused.");
  const n = name.replace(/\\/g, "/");
  if (n.startsWith("/") || /^[A-Za-z]:/.test(n)) throw new OpError(400, "This archive puts files outside its folder (an absolute path): refused, nothing was extracted.");
  const parts = n.split("/").filter((p) => p && p !== ".");
  if (parts.some((p) => p === "..")) throw new OpError(400, "This archive puts files outside its folder (« .. »): refused, nothing was extracted.");
  return parts.length ? parts.join("/") : null;
}
const inflateOff = promisify<InputType, ZlibOptions, Buffer>(inflateRaw);
const damaged = () => new OpError(400, "This archive is damaged or incomplete: nothing was extracted.");
const tooBig = () => new OpError(413, "Once extracted this archive would take more than {mb} MB: refused.", { mb: Math.round(LIMITS.maxBytes / 1024 / 1024) });
const tooMany = () => new OpError(413, "This archive has more than {n} files.", { n: LIMITS.maxEntries });
const tooManyFolders = () => new OpError(413, "This archive has too many folders, or folders nested too deep: refused, nothing was extracted.");
/** What a .tar may hold in all: the files, and room for the headers, the long names and the padding around them. */
const tarBytes = () => LIMITS.maxBytes + LIMITS.maxEntries * 16 * 1024;
const nameTrouble = () => new OpError(400, "Two items of this archive have the same name, or a name is too long: refused, nothing was extracted.");
/** The longest path a disk takes, in bytes. */
const PATH_BYTES = 4096;
/** The names of the archive cannot all exist here: twice the same one, a file where a folder is needed, a name too long. */
const NAME_ERRORS = new Set(["EEXIST", "ENOTDIR", "EISDIR", "ENAMETOOLONG", "EINVAL", "EILSEQ"]);
/** What to answer when an extraction fails: never a path of this server. A failure of the server's own disk stays a server error. */
function refusal(err: unknown, signal?: AbortSignal): unknown {
  if (err instanceof OpError) return err;
  if (signal?.aborted) return new OpError(400, "Stopped."); // the person left: nobody reads this
  if (err instanceof TarError) return err.reason === "too_big" ? tooBig() : damaged();
  const code = String((err as NodeJS.ErrnoException)?.code ?? "");
  if (code.startsWith("Z_")) return damaged();
  if (NAME_ERRORS.has(code)) return nameTrouble();
  return err;
}
interface ZipEntry { name: string; method: number; packed: number; size: number; offset: number; dir: boolean; link: boolean; flags: number }
function zipEntries(buf: Buffer): ZipEntry[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw damaged();
  const count = buf.readUInt16LE(eocd + 10);
  if (count === 0xffff || buf.readUInt32LE(eocd + 16) === 0xffffffff) throw new OpError(400, "This zip uses the 64-bit format, which is not handled here.");
  if (count > LIMITS.maxEntries) throw tooMany();
  let p = buf.readUInt32LE(eocd + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw damaged();
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), packed = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28), xl = buf.readUInt16LE(p + 30), cl = buf.readUInt16LE(p + 32), mode = buf.readUInt32LE(p + 38) >>> 16, offset = buf.readUInt32LE(p + 42);
    if (nl > PATH_BYTES) throw nameTrouble();
    const name = zipEntryName(buf.subarray(p + 46, p + 46 + nl), !!(flags & 0x0800));
    const fmt = mode & 0o170000;
    out.push({ name, method, packed, size, offset, flags, dir: name.endsWith("/") || fmt === 0o040000, link: fmt === 0o120000 || (fmt !== 0 && fmt !== 0o100000 && fmt !== 0o040000) });
    p += 46 + nl + xl + cl;
  }
  return out;
}
function freeName(folder: HeldFolder, base: string): string {
  let name = base, n = 2;
  while (folder.stat(name)) name = `${base} (${n++})`;
  return name;
}
/** Where archives are unpacked before their folder goes in the library: on the same disk, but out of the bots' reach. */
const staging = path.join(config.dataDir, "incoming-archives");
/** At start-up: nothing is being unpacked yet, what is there was left by a server that stopped in the middle. */
export function sweepExtractions(): void {
  let names: string[] = [];
  try { names = readdirSync(staging); } catch { /* none yet */ }
  for (const name of names) void rm(path.join(staging, name), { recursive: true, force: true }).catch((err) => console.error("[archive cleanup]", err));
}
export async function extractArchive(botId: string, relIn: unknown, signal?: AbortSignal): Promise<{ folder: string; files: number; bytes: number }> {
  const { rel } = inLib(botId, relIn);
  if (!attachmentAt(botId, rel)) throw new OpError(404, NO_FILE);
  const kind = /\.zip$/i.test(rel) ? "zip" : /\.(tar\.gz|tgz)$/i.test(rel) ? "tgz" : /\.tar$/i.test(rel) ? "tar" : null;
  if (!kind) throw new OpError(415, "Only .zip, .tar, .tar.gz and .tgz archives can be extracted here.");
  const base = path.basename(rel).replace(/\.(zip|tar\.gz|tgz|tar)$/i, "") || "archive";
  const tmp = path.join(staging, randomUUID());
  mkdirSync(staging, { recursive: true, mode: 0o700 });
  mkdirSync(tmp);
  let files = 0, bytes = 0;
  const target = (name: string) => { const p = path.join(tmp, name); if (!p.startsWith(tmp + path.sep)) throw new OpError(400, "This archive puts files outside its folder: refused, nothing was extracted."); return p; };
  const made = new Set<string>();
  /** Makes a folder of the archive and the ones above it. All count: a single name can ask for a thousand of them. */
  const folder = (name: string) => {
    const parts = name.split("/");
    if (parts.length > LIMITS.maxDepth) throw tooManyFolders();
    for (let n = parts.length, dir = name; n > 0 && !made.has(dir); dir = parts.slice(0, --n).join("/")) made.add(dir);
    if (made.size > LIMITS.maxEntries * 5) throw tooManyFolders();
    mkdirSync(target(name), { recursive: true });
  };
  const folderOf = (name: string) => { if (name.includes("/")) folder(path.posix.dirname(name)); };
  try {
    if (kind === "zip") {
      const { fd, size } = openFile(botId, rel);
      let buf: Buffer;
      try { if (size > LIMITS.maxBytes) throw new OpError(413, "This archive is too big to extract here."); buf = readFileSync(fd); } finally { closeSync(fd); }
      const list = zipEntries(buf);
      // Everything is checked before the first byte is written.
      let declared = 0;
      for (const e of list) {
        safeEntryName(e.name);
        if (e.link) throw new OpError(400, "This archive holds a link or a special file: refused, nothing was extracted.");
        if (e.flags & 0x1) throw new OpError(400, "This archive is protected by a password: it cannot be extracted here.");
        if (!e.dir && e.method !== 0 && e.method !== 8) throw new OpError(415, "This zip uses a compression method that is not handled here.");
        declared += e.size;
      }
      if (declared > LIMITS.maxBytes) throw tooBig();
      checkLibraryUpload(botId, declared, true);
      for (const e of list) {
        await breathe(undefined, { signal }); // the server answers the others between two files
        const name = safeEntryName(e.name);
        if (!name) continue;
        if (e.dir) { folder(name); continue; }
        const lh = e.offset;
        if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) throw damaged();
        const start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
        const raw = buf.subarray(start, start + e.packed);
        let data: Buffer;
        try { data = e.method === 0 ? raw : await inflateOff(raw, { maxOutputLength: Math.max(1, e.size) }); } catch { throw new OpError(400, "This zip file is damaged, or an entry is bigger than it says."); }
        if (data.length !== e.size) throw new OpError(400, "This zip file is damaged, or an entry is bigger than it says.");
        folderOf(name);
        writeFileSync(target(name), data, { flag: "wx" });
        files++; bytes += data.length;
      }
    } else {
      let entries = 0;
      const reader = tarReader({
        entry(e) {
          if (++entries > LIMITS.maxEntries) throw tooMany();
          const name = safeEntryName(e.name);
          if (e.type !== "file" && e.type !== "dir") throw new OpError(400, "This archive holds a link or a special file: refused, nothing was extracted.");
          if (!name) return;
          if (e.type === "dir") { folder(name); return; }
          if (bytes + e.size > LIMITS.maxBytes) throw tooBig();
          checkLibraryUpload(botId, bytes + e.size, true);
          folderOf(name);
          const fd = openSync(target(name), "wx");
          let open = true;
          const close = () => { if (open) { open = false; closeSync(fd); } };
          files++;
          return { write(chunk: Buffer) { bytes += chunk.length; if (bytes > LIMITS.maxBytes) throw tooBig(); writeSync(fd, chunk); }, end: close, abort: close };
        },
      }, { maxBytes: tarBytes() });
      const source = createReadStream("", { fd: openFile(botId, rel).fd }); // closes it at the end, whatever the end is
      await (kind === "tgz" ? pipeline(source, createGunzip(), reader, { signal }) : pipeline(source, reader, { signal }));
    }
    checkLibraryUpload(botId, bytes);
    const parent = folderAt(botId, path.posix.dirname(rel), NO_FOLDER);
    let into: string;
    try { into = freeName(parent, base); await parent.take(tmp, into); } finally { parent.close(); }
    const relDir = path.posix.join(path.posix.dirname(rel), into).replace(/^\.\//, "");
    return { folder: relDir, files, bytes };
  } catch (err) { throw refusal(err, signal); } finally {
    await rm(tmp, { recursive: true, force: true }); // not in one go: thousands of files and folders may be there
  }
}

// ── Routes ───────────────────────────────────────────────────────────────────────────────────────────────────────
export function registerBotFileRoutes(api: Hono<any>) {
  const run = (fn: (c: Context, botId: string, user: UserRecord) => unknown | Promise<unknown>) => async (c: Context) => {
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id") ?? "");
    if (!bot || bot.userId !== user.id || bot.kind !== "agent") return c.json({ error: tr(user.locale, "That bot does not exist.") }, 404);
    try { return c.json((await fn(c, bot.id, user)) ?? { ok: true }); } catch (err) {
      if (err instanceof OpError) return c.json({ error: tr(user.locale, err.message, err.vars) }, err.status);
      throw err;
    }
  };
  const json = async (c: Context) => (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
  const asks = (b: Record<string, unknown>) => { if (b.confirm !== true) throw new OpError(400, "Confirm first."); };
  api.get("/bots/:id/files/text", run((c, id) => readText(id, c.req.query("path"))));
  api.put("/bots/:id/files/text", run(async (c, id, u) => { const b = await json(c); const r = saveText(id, b.path, b.text, b.base); audit(u.id, "computer", `File edited in the app: ${r.path}`, id); return r; }));
  api.get("/bots/:id/files/versions", run((c, id) => ({ versions: listVersions(id, inLib(id, c.req.query("path")).rel) })));
  api.post("/bots/:id/files/versions/restore", run(async (c, id, u) => { const b = await json(c); restoreVersion(id, b.path, b.id); audit(u.id, "computer", `File restored to an earlier version: ${String(b.path)}`, id); }));
  api.post("/bots/:id/files/move", run(async (c, id, u) => { const b = await json(c); moveEntry(id, b.from, b.to); audit(u.id, "computer", `File moved: ${String(b.from)} → ${String(b.to)}`, id); }));
  api.post("/bots/:id/files/folder", run(async (c, id) => { makeFolder(id, (await json(c)).path); }));
  api.post("/bots/:id/files/delete", run(async (c, id, u) => { const b = await json(c); asks(b); const r = deleteEntry(id, b.path); audit(u.id, "computer", `File deleted in the app${r.kept ? " (a copy is kept)" : ""}: ${String(b.path)}`, id); return r; }));
  const extractions = new CloneDeliveryQueue(); // by account: a second archive waits for the first
  api.post("/bots/:id/files/extract", run(async (c, id, u) => { const b = await json(c); asks(b); const signal = c.req.raw.signal; const r = await extractions.run(u.id, () => extractArchive(id, b.path, signal)); audit(u.id, "computer", `Archive extracted: ${String(b.path)} → ${r.folder} (${r.files} files)`, id); return r; }));
}
