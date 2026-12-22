import { randomBytes } from "node:crypto";
import { closeSync, constants as FS, fstatSync, ftruncateSync, linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, readSync, realpathSync, renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync, type Stats } from "node:fs";
import { copyFile, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * The files of a folder that bots' computers also write to: a bot's library (/root/files) and the team folder
 * (/root/team). What is in it can change at any moment, between two calls of this server included, so a path that was
 * checked may lead elsewhere when it is used. Here a folder is opened once, from the root down, each step refusing a
 * link, and stays open: everything done through it lands in that very folder and applies to the entry itself, never to
 * what a link names. computer.ts gives it for a bot (inLibrary) and for an account's team folder (inTeamFolder).
 *
 * On Linux (the server's container) an open folder is reached by its descriptor, /proc/self/fd/N. Elsewhere (a
 * developer's Windows or Mac) there is no such address: the path is checked again before each use.
 */
const LINUX = process.platform === "linux";
const NOFOLLOW = FS.O_NOFOLLOW ?? 0;
// Opening a pipe would otherwise wait for a writer forever and freeze the server.
const NONBLOCK = FS.O_NONBLOCK ?? 0;
const isInside = (root: string, p: string) => p === root || p.startsWith(root + path.sep);
const throughLink = () => new Error("that path goes through a link, which is not allowed in the library");
const codeOf = (err: unknown) => (err as NodeJS.ErrnoException)?.code;
export const lstatOrNull = (p: string | Buffer): Stats | null => { try { return lstatSync(p); } catch { return null; } };

/** Where a relative path is under `root`, by its words only. */
function placeUnder(root: string, rel: string): string {
  if (/[\0-\x1f]/.test(rel)) throw new Error("invalid path");
  const full = path.resolve(root, rel.replace(/^[/\\]+/, ""));
  if (!isInside(root, full)) throw new Error("that path is outside this bot's folder");
  return full;
}

/** Resolves a relative path inside `root`, refusing anything that escapes it or goes through a link. */
export function resolveUnder(root: string, rel: string): string {
  const full = placeUnder(root, rel);
  let cur = root;
  for (const seg of path.relative(root, full).split(path.sep).filter(Boolean)) {
    cur = path.join(cur, seg);
    const st = lstatOrNull(cur);
    if (!st) break; // the rest does not exist yet
    if (st.isSymbolicLink()) throw throughLink();
  }
  return full;
}

/** After opening: a plain file, really inside `root` (catches a link swapped in after the path was checked). */
export function verifyOpenedUnder(root: string, fd: number, full: string): Stats {
  const st = fstatSync(fd);
  if (!st.isFile()) throw new Error("that is not a regular file");
  let actual: string;
  try { actual = readlinkSync(`/proc/self/fd/${fd}`); } catch { actual = realpathSync(full); }
  if (!isInside(root, actual)) throw new Error("that path is outside this bot's folder");
  return st;
}

/** Opens a folder, never through a link. */
function openDir(at: string | Buffer): number {
  try { return openSync(at, FS.O_RDONLY | FS.O_DIRECTORY | NOFOLLOW); } catch (err) {
    if (codeOf(err) === "ELOOP" || (codeOf(err) === "ENOTDIR" && lstatOrNull(at)?.isSymbolicLink())) throw throughLink();
    throw err;
  }
}

/**
 * Removes an entry of an open folder (its descriptor), with everything in it; of a link, the link itself. By the bytes of
 * each name: a computer also writes names that are not valid text (an old zip), which a string cannot give back.
 */
function removeIn(fd: number, name: Buffer): void {
  const at = Buffer.concat([Buffer.from(`/proc/self/fd/${fd}/`), name]);
  try {
    if (!lstatSync(at).isDirectory()) return unlinkSync(at);
    const inner = openDir(at);
    try { for (const n of readdirSync(`/proc/self/fd/${inner}`, { encoding: "buffer" })) removeIn(inner, n); } finally { closeSync(inner); }
    rmdirSync(at);
  } catch (err) { if (codeOf(err) !== "ENOENT") throw err; } // gone meanwhile
}

export class HeldFolder {
  private constructor(private readonly root: string, private readonly dir: string, private readonly fd: number | null) {}

  /** Opens the folder `rel` of `root` (a real path). `create`: makes the ones that are missing. The caller closes it. */
  static open(root: string, rel: string, create = false): HeldFolder {
    const dir = resolveUnder(root, rel);
    if (!LINUX) {
      if (create) { mkdirSync(dir, { recursive: true }); resolveUnder(root, rel); }
      readdirSync(dir); // fails when it is missing or not a folder, as opening it does
      return new HeldFolder(root, dir, null);
    }
    let held = new HeldFolder(root, root, openDir(root));
    for (const name of path.relative(root, dir).split(path.sep).filter(Boolean)) {
      const parent = held;
      try { held = parent.enter(name, create); } finally { parent.close(); }
    }
    return held;
  }

  /** Where this folder is, for one operation (good until it is closed). */
  get here(): string { return this.fd === null ? resolveUnder(this.root, path.relative(this.root, this.dir)) : `/proc/self/fd/${this.fd}`; }
  /** Where an entry of this folder is, for one operation on the entry itself: one that does not follow a link. */
  at(name: string): string {
    if (!name || name === "." || name === ".." || /[/\0]/.test(name)) throw new Error("invalid path");
    return path.join(this.here, name);
  }
  close(): void { if (this.fd !== null) closeSync(this.fd); }

  /** A folder of this folder. `create`: makes it when it is missing. The caller closes it. */
  enter(name: string, create = false): HeldFolder {
    const at = this.at(name), dir = path.join(this.dir, name);
    if (create) { try { mkdirSync(at); } catch (err) { if (codeOf(err) !== "EEXIST") throw err; } }
    if (this.fd !== null) return new HeldFolder(this.root, dir, openDir(at));
    readdirSync(resolveUnder(this.root, path.relative(this.root, dir)));
    return new HeldFolder(this.root, dir, null);
  }

  /** The entry itself (a link is said to be one), or null when there is none. */
  stat(name: string): Stats | null {
    try { return lstatOrNull(this.at(name)); } catch { return null; }
  }

  /** The names in this folder. */
  names(): string[] { return readdirSync(this.here); }
  /** The same as their bytes, for removeTree: none is missed, valid text or not. */
  rawNames(): Buffer[] { return readdirSync(this.here, { encoding: "buffer" }); }

  private openFile(name: string, flags: number): number {
    const at = this.fd === null ? resolveUnder(this.root, path.relative(this.root, path.join(this.dir, name))) : this.at(name);
    let fd: number;
    try { fd = openSync(at, flags | NOFOLLOW | NONBLOCK, 0o644); } catch (err) { throw codeOf(err) === "ELOOP" ? throughLink() : err; }
    try {
      if (this.fd === null) verifyOpenedUnder(this.root, fd, at);
      else if (!fstatSync(fd).isFile()) throw new Error("that is not a regular file");
      return fd;
    } catch (err) { closeSync(fd); throw err; }
  }

  /** The content of a plain file. */
  read(name: string): Buffer {
    const fd = this.openFile(name, FS.O_RDONLY);
    try { return readFileSync(fd); } finally { closeSync(fd); }
  }

  /**
   * Gives `dest`, a new path of this server's own, a plain file of this folder: the same file, or a copy where the disk
   * refuses that (another disk, another owner, too many links). `copies.left`: the bytes that may still be copied. It
   * counts what the file says it holds: one can announce a terabyte and take no room at all.
   */
  lend(name: string, dest: string, copies: { left: number }): void {
    if (this.fd !== null) try {
      linkSync(this.at(name), dest); // of a link, the link itself: refused below
      if (lstatSync(dest).isFile()) return;
      unlinkSync(dest);
      throw throughLink();
    } catch (err) { if (!["EXDEV", "EPERM", "EMLINK"].includes(codeOf(err) ?? "")) throw err; }
    const fd = this.openFile(name, FS.O_RDONLY);
    try {
      const { size } = fstatSync(fd);
      if ((copies.left -= size) < 0) throw Object.assign(new Error("too much to copy"), { code: "EFBIG" });
      const out = openSync(dest, FS.O_WRONLY | FS.O_CREAT | FS.O_EXCL, 0o600), part = Buffer.allocUnsafe(Math.min(size, 1024 * 1024));
      try { for (let at = 0, n = 0; at < size; at += n) if (!(n = readSync(fd, part, 0, Math.min(part.length, size - at), at))) break; else writeFileSync(out, part.subarray(0, n)); }
      finally { closeSync(out); }
    } finally { closeSync(fd); }
  }

  /** Writes a plain file in its place, checked before it is emptied. `exclusive`: fails (EEXIST) if anything has that name. */
  write(name: string, data: string | Buffer, exclusive = false): void {
    const fd = this.openFile(name, FS.O_WRONLY | FS.O_CREAT | (exclusive ? FS.O_EXCL : 0));
    try { ftruncateSync(fd, 0); writeFileSync(fd, data); } finally { closeSync(fd); }
  }

  /** Writes beside, then takes the name: a reader never sees half a file, and a link that had this name is replaced. */
  replace(name: string, data: string | Buffer): void {
    const tmp = `.sklubot-save-${randomBytes(6).toString("hex")}`;
    try { this.write(tmp, data, true); renameSync(this.at(tmp), this.at(name)); } catch (err) { try { this.remove(tmp); } catch { /* the first error is the one to say */ } throw err; }
  }

  /** Removes a file (or a link, not what it names). Nothing to do when there is none. */
  remove(name: string): void {
    try { unlinkSync(this.at(name)); } catch (err) { if (codeOf(err) !== "ENOENT") throw err; }
  }

  /** A new folder: fails (EEXIST) if anything has that name. */
  makeDir(name: string): void { mkdirSync(this.at(name)); }
  /** Removes an empty folder. */
  removeDir(name: string): void { rmdirSync(this.at(name)); }
  /** Moves an entry into another open folder. */
  move(name: string, into: HeldFolder, as: string): void { renameSync(this.at(name), into.at(as)); }

  /**
   * Puts here, under a free name, a folder this server prepared elsewhere on its disk (`source`): in one move, so it is
   * there whole or not at all. When the two are not on the same disk, it is copied beside first, under a hidden name.
   */
  async take(source: string, name: string): Promise<void> {
    try { renameSync(source, this.at(name)); return; } catch (err) { if (codeOf(err) !== "EXDEV") throw err; }
    const tmp = `.sklubot-extract-${randomBytes(6).toString("hex")}`;
    try { await this.copyTree(source, tmp); this.move(tmp, this, name); } catch (err) { try { this.removeTree(tmp); } catch { /* the first error is the one to say */ } throw err; }
  }
  /** Copies a folder of this server's own (files and folders only) here. */
  private async copyTree(source: string, name: string): Promise<void> {
    this.makeDir(name);
    const copy = this.enter(name);
    try {
      for (const e of await readdir(source, { withFileTypes: true })) {
        if (e.isDirectory()) await copy.copyTree(path.join(source, e.name), e.name);
        else await copyFile(path.join(source, e.name), copy.at(e.name), FS.COPYFILE_EXCL);
      }
    } finally { copy.close(); }
  }
  /** Removes an entry with everything in it; of a link, the link itself, never what it names. Nothing to do when there is none. */
  removeTree(name: string | Buffer): void {
    const at = this.at(name.toString());
    if (this.fd === null) rmSync(at, { recursive: true, force: true });
    else removeIn(this.fd, Buffer.from(name));
  }
}

/** Runs `fn` with the folder of `rel` held open, and the name `rel` has in it. `create`: makes the missing folders. */
export function inFolderOf<T>(root: string, rel: string, fn: (folder: HeldFolder, name: string) => T, create = false): T {
  const full = placeUnder(root, rel);
  if (full === root) throw new Error("invalid path");
  const folder = HeldFolder.open(root, path.relative(root, path.dirname(full)), create);
  try { return fn(folder, path.basename(full)); } finally { folder.close(); }
}
