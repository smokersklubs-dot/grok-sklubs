/**
 * The archive of the in-app backup (autobackup.ts), and the tools that read it back (backupcheck.ts). No database
 * import here: the restore tool runs on a server whose data folder is empty or not mounted yet.
 *
 * An object in the bucket is named `<prefix>sklubot-auto-AAAAMMJJ-HHMMSS.tar.gz.age` (UTC) and is:
 *
 *   age v1 (X25519, the owner's public key; agecrypt.ts)
 *     └─ gzip (RFC 1952)
 *          └─ tar (ustar + pax; tarstream.ts), entries in this order:
 *               manifest.json   {"format":3,"kind":"sklubot-app-backup","stamp","at","source":"app","dbPath",
 *                                "db":{"integrity","userVersion","counts":{users,bots,rows…}},"homes":0,
 *                                "secrets":"included","excluded":[…]}
 *               secrets.env     the app container's environment (SESSION_SECRET, DATA_KEYS, API keys…) — only ever inside the
 *                               encrypted archive
 *               db.sqlite       a consistent copy of the database (VACUUM INTO)
 *               data/…          the data folder (bot libraries, team folders, browser profiles without caches…)
 *               SHA256SUMS      the SHA-256 of every file above, in `sha256sum -c` format (last, as it is computed
 *                               while the archive streams out)
 *
 * The manifest's "dbPath" and "db.counts" use the same names as deploy/backup.sh's archives (format 2), so
 * deploy/restore-drill.sh compares counts the same way for both.
 */
import { createHash } from "node:crypto";
import { mkdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { lstat, opendir, readlink } from "node:fs/promises";
import path from "node:path";
import { PassThrough, Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Worker } from "node:worker_threads";
import { createGunzip, createGzip } from "node:zlib";
import { decryptStream, encryptStream } from "./agecrypt.js";
import { COUNTED_TABLES } from "./backupcheck.js";
import { LOCK_FILE } from "./datalock.js";
import { HeldFolder } from "./heldfolder.js";
import { extractTo, fileSink, makeFoldersTo, parseSumLine, sumLine, tarReader, tarStream, type TarEntry, type TarReadEntry, type TarSink, type TarStats } from "./tarstream.js";

export const ARCHIVE_FORMAT = 3;
export const NAME_RE = /^sklubot-auto-(\d{8})-(\d{6})\.tar\.gz\.age$/;
export const objectName = (d: Date) => `sklubot-auto-${d.toISOString().replace(/[-:]/g, "").replace("T", "-").replace(/\..*$/, "")}.tar.gz.age`;
/** The date in a backup's name (UTC), or null for a name that is not one of ours. */
export function nameDate(name: string): Date | null {
  const m = NAME_RE.exec(name);
  if (!m) return null;
  const d = new Date(`${m[1].slice(0, 4)}-${m[1].slice(4, 6)}-${m[1].slice(6, 8)}T${m[2].slice(0, 2)}:${m[2].slice(2, 4)}:${m[2].slice(4, 6)}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
/** ISO 8601 week of a date (UTC): "2026-W46". */
export function isoWeek(d: Date): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  const w = Math.ceil(((t.getTime() - y0.getTime()) / 86_400_000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(w).padStart(2, "0")}`;
}
/**
 * Which backups to keep: the `keepDaily` newest, plus the newest of each of the `keepWeekly` previous weeks that have
 * one (same rule as deploy/backup.sh). Names that are not ours are never in either list (never deleted).
 */
export function retentionPlan(names: string[], keepDaily: number, keepWeekly: number): { keep: string[]; remove: string[] } {
  const ours = names.filter((n) => nameDate(n)).sort().reverse();
  const keep: string[] = [], remove: string[] = [];
  const weeks = new Set<string>();
  ours.forEach((n, i) => {
    if (i < Math.max(1, keepDaily)) { keep.push(n); return; }
    const w = isoWeek(nameDate(n)!);
    if (!weeks.has(w) && weeks.size < keepWeekly) { weeks.add(w); keep.push(n); return; }
    remove.push(n);
  });
  return { keep, remove };
}

export interface ArchiveReport {
  ok: boolean;
  manifest: Record<string, any> | null;
  files: number;
  bytes: number;
  checked: number;
  problems: string[];
  hasSecrets: boolean;
  sessionSecret: boolean;
  /** secrets.env holds a dedicated data key (DATA_KEYS / DATA_KEY, datakey.ts): needed with it to open the sealed values. */
  dataKeys: boolean;
}

/**
 * Reads an archive (the encrypted stream) end to end: decrypts it with the private key, checks every file against
 * SHA256SUMS, and, when `dest` is given, writes the data folder there (data/… into dest, db.sqlite at dest/<dbPath>).
 * `metaDir` receives manifest.json and secrets.env (mode 600) — never inside the data folder.
 */
export async function readArchive(input: Readable, identityText: string, opts: { dest?: string; metaDir?: string; keepOwner?: boolean } = {}): Promise<ArchiveReport> {
  const hashes = new Map<string, string>();
  const sizes = new Map<string, number>();
  let sums = "";
  let manifestText = "";
  let secretsText = "";
  let dbRel = "sklubot.db";
  let sumsMax = 4 << 20; // SHA256SUMS holds one line per file (its hash, its name written out): room for every file seen so far
  const extract = opts.dest ? extractTo(opts.dest, "data/", { keepOwner: opts.keepOwner }) : null;
  const dbTmp = opts.dest ? path.join(opts.dest, ".restore-db.sqlite.part") : null;
  if (opts.metaDir) mkdirSync(opts.metaDir, { recursive: true, mode: 0o700 });
  const handler = {
    async entry(e: TarReadEntry) {
      if (e.type !== "file") return extract && e.name.startsWith("data/") ? extract.entry(e) : undefined;
      const h = createHash("sha256");
      let size = 0;
      const text: Buffer[] = [];
      const small = e.name === "manifest.json" || e.name === "secrets.env" || e.name === "SHA256SUMS";
      let inner: TarSink | void;
      if (extract && e.name.startsWith("data/")) { if (!isLock(e.name.slice(5))) inner = await extract.entry(e); }
      else if (dbTmp && e.name === "db.sqlite") { rmSync(dbTmp, { force: true }); inner = fileSink(dbTmp, 0o644); }
      return {
        async write(c: Buffer) { h.update(c); size += c.length; if (small && size <= (e.name === "SHA256SUMS" ? sumsMax : 4 << 20)) text.push(Buffer.from(c)); if (inner) await inner.write(c); },
        async end() {
          if (inner) await inner.end();
          if (e.name === "SHA256SUMS") { sums = Buffer.concat(text).toString("utf8"); return; }
          hashes.set(e.name, h.digest("hex")); sizes.set(e.name, size); sumsMax += 80 + 2 * Buffer.byteLength(e.name);
          if (e.name === "manifest.json") { manifestText = Buffer.concat(text).toString("utf8"); try { const m = JSON.parse(manifestText); if (typeof m.dbPath === "string") dbRel = m.dbPath; } catch { /* reported below */ } }
          if (e.name === "secrets.env") secretsText = Buffer.concat(text).toString("utf8");
        },
        abort() { return inner?.abort?.(); },
      };
    },
  };
  await pipeline(input, decryptStream(identityText), createGunzip(), tarReader(handler));

  const problems: string[] = [];
  let manifest: Record<string, any> | null = null;
  try { manifest = JSON.parse(manifestText); } catch { problems.push("manifest.json is missing or unreadable"); }
  if (manifest && manifest.format !== ARCHIVE_FORMAT) problems.push(`unknown archive format ${manifest.format}`);
  if (!sums) problems.push("SHA256SUMS is missing");
  let checked = 0;
  const listed = new Set<string>();
  for (const line of sums.split("\n")) {
    if (!line) continue;
    const p = parseSumLine(line);
    if (!p) { problems.push("SHA256SUMS has a malformed line"); continue; }
    const name = p.name.replace(/^\.\//, "");
    listed.add(name);
    const got = hashes.get(name);
    if (got === undefined) problems.push(`missing from the archive: ${name}`);
    else if (got !== p.hash) problems.push(`checksum mismatch: ${name}`);
    else checked++;
  }
  for (const name of hashes.keys()) if (!listed.has(name)) problems.push(`not in SHA256SUMS: ${name}`);
  if (!hashes.has("db.sqlite")) problems.push("db.sqlite is missing");

  if (opts.dest && dbTmp && hashes.has("db.sqlite")) {
    const target = path.resolve(opts.dest, dbRel);
    if (!target.startsWith(path.resolve(opts.dest) + path.sep) || !makeFoldersTo(realpathSync(opts.dest), target)) problems.push("the manifest's dbPath points outside the data folder");
    else { for (const s of ["", "-wal", "-shm", "-journal"]) rmSync(target + s, { force: true }); renameSync(dbTmp, target); }
  }
  if (opts.metaDir) {
    if (manifestText) writeFileSync(path.join(opts.metaDir, "manifest.json"), manifestText, { mode: 0o600 });
    if (secretsText) writeFileSync(path.join(opts.metaDir, "secrets.env"), secretsText, { mode: 0o600 });
  }
  let files = 0, bytes = 0;
  for (const [n, s] of sizes) if (n.startsWith("data/")) { files++; bytes += s; }
  return { ok: problems.length === 0, manifest, files, bytes, checked, problems, hasSecrets: !!secretsText, sessionSecret: /^(SKLUBOT_)?SESSION_SECRET=./m.test(secretsText), dataKeys: /^(SKLUBOT_)?DATA_KEYS?=./m.test(secretsText) };
}

/** Decrypts an archive to a plain .tar.gz stream (for `tar xzf`), without checking it. */
export async function decryptTo(input: Readable, identityText: string, output: Writable | PassThrough): Promise<void> {
  await pipeline(input, decryptStream(identityText), output);
}

// ── Writing an archive (the in-app backup, autobackup.ts, and the manual one, `backupcheck.js backup`) ───────────
/** The temporary folder of a backup run, inside the data folder (/tmp is a small tmpfs in the production container). */
export const TMP_DIR_NAME = ".backup-app-tmp";
/** monitor.ts BACKUP_STATUS_FILE (not imported: monitor.ts opens the database). */
const STATUS_FILE = "backup-status.json";
/** What `backupcheck.js backup` leaves in the data folder once its archive is written out, for /api/health (monitor.ts): a
 *  file of its own, so it never replaces the record of the scheduled backups. */
export const MANUAL_STATUS_FILE = "manual-backup-status.json";
/** Chromium cache folders inside browser profiles (rebuilt by the browser; often the largest part of a profile). */
const PROFILE_CACHES = new Set(["Cache", "Code Cache", "GPUCache", "ShaderCache", "GrShaderCache", "DawnCache", "DawnGraphiteCache", "DawnWebGPUCache", "CacheStorage", "ScriptCache", "Crashpad", "component_crx_cache", "optimization_guide_model_store"]);
/** Top-level entries of the data folder left out (see autobackup.ts). */
const TOP_EXCLUDED = new Set([TMP_DIR_NAME, ".backup-tmp", "db-snapshots", "botlink", "desk-test", "git-delivery", "incoming-archives", STATUS_FILE, MANUAL_STATUS_FILE, "restore-drill-status.json"]);
/** The running server's « one server per folder » lock (datalock.ts: server.lock, and its .tmp / .stale-… while it is
 *  rewritten). It tells who is running, now, here: neither saved nor, from an archive that has it, restored. */
const isLock = (rel: string) => rel === LOCK_FILE || rel.startsWith(`${LOCK_FILE}.`);
export const EXCLUDED_DESCRIPTION = ["live database files (replaced by db.sqlite)", "pre-migration database copies", "db-snapshots/", "botlink/ (sockets)", "desk-test/", "git-delivery/", "incoming-archives/", "browser caches in profiles/", `${TMP_DIR_NAME}/`, "backup-status.json", MANUAL_STATUS_FILE, "server.lock", "the bots' computers (Docker volumes sklubot-home-*)"];

function excluded(rel: string, abs: string, isDir: boolean, dbPath: string): boolean {
  const parts = rel.split("/");
  // Manual runs (`backupcheck.js backup`) each have their own folder, .backup-app-tmp-manual-<pid>: never in an archive.
  if (parts.length === 1 && (TOP_EXCLUDED.has(parts[0]) || parts[0].startsWith(`${TMP_DIR_NAME}-manual`) || isLock(rel))) return true;
  const db = path.resolve(dbPath);
  if (!isDir && (abs === db || abs === `${db}-wal` || abs === `${db}-shm` || abs === `${db}-journal`)) return true;
  if (!isDir && path.dirname(abs) === path.dirname(db) && parts[parts.length - 1].startsWith(`${path.basename(db)}.pre-v`) && abs.endsWith(".bak")) return true;
  if (isDir && parts[0] === "profiles" && PROFILE_CACHES.has(parts[parts.length - 1])) return true;
  return false;
}

/** The longest path the system takes, in bytes: what is deeper could not be restored either. */
const PATH_MAX = 4095;
/**
 * The data folder, depth first, sorted (files with the size they have now; sockets and devices skipped). The bots'
 * computers write to some of its folders meanwhile: each one stays open while its files are read (heldfolder.ts), so that
 * only what is in it is saved. What a bot made unreadable for this server is left out and told (missedText), never a reason
 * to save nothing. Closes `folder`.
 */
async function* walkData(folder: HeldFolder, root: string, dbPath: string, stats: TarStats, rel = ""): AsyncGenerator<TarEntry> {
  // Removed or replaced meanwhile: nothing to save. No right to open it: told. A disk that fails stops the backup.
  const leftOut = (err: unknown, what: string) => {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "EACCES" || code === "EPERM") (stats.missed ??= []).push(`data/${what}`);
    else if (code && !["ENOENT", "ENOTDIR", "ELOOP"].includes(code)) throw Object.assign(new Error(`${code}: data/${what}`, { cause: err }), { code });
  };
  try {
    const names: string[] = [];
    let dir;
    try { dir = await opendir(folder.here); } catch (err) { leftOut(err, rel); return; }
    // Removed meanwhile: nothing to save. A disk that fails to say what is in it stops the backup: it would not be whole.
    try { for await (const d of dir) names.push(d.name); } catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err; return; }
    names.sort();
    for (const name of names) {
      const r = rel ? `${rel}/${name}` : name;
      const a = path.join(root, r);
      let st;
      if (Buffer.byteLength(a) > PATH_MAX) { (stats.missed ??= []).push(`data/${r}`); continue; }
      try { st = await lstat(folder.at(name)); } catch (err) { if (name.includes("\ufffd")) (stats.missed ??= []).push(`data/${r}`); else leftOut(err, r); continue; } // removed meanwhile, or a name that is not valid text
      if (excluded(r, a, st.isDirectory(), dbPath)) continue;
      const common = { name: `data/${r}`, mode: st.mode & 0o7777, mtime: Math.floor(st.mtimeMs / 1000), uid: st.uid, gid: st.gid };
      if (st.isDirectory()) {
        yield { ...common, type: "dir" };
        let inner: HeldFolder;
        try { inner = folder.enter(name); } catch (err) { leftOut(err, r); continue; }
        yield* walkData(inner, root, dbPath, stats, r);
      } else if (st.isFile()) yield { ...common, type: "file", size: st.size, source: folder.at(name), mayMiss: true };
      else if (st.isSymbolicLink()) { try { yield { ...common, type: "symlink", linkname: await readlink(folder.at(name)) }; } catch { /* gone */ } }
    }
  } finally { folder.close(); }
}

/** What a backup could not save, for its log: "" when it took everything. */
export const missedText = (stats: TarStats): string => (stats.missed?.length
  ? `${stats.missed.length} file(s) or folder(s) NOT saved (this server has no right to read them, their name is not valid text or their path is too long): ${stats.missed.slice(0, 5).map((n) => JSON.stringify(n.slice(-200))).join(", ")}${stats.missed.length > 5 ? "…" : ""}` : "");

/** The container's environment, for restoring SESSION_SECRET, DATA_KEYS (datakey.ts) and the API keys (only ever inside the encrypted archive). */
function secretsFile(stamp: string, env: NodeJS.ProcessEnv): string {
  const noise = /^(PATH|HOME|HOSTNAME|NODE_VERSION|YARN_VERSION|NODE_ENV|PWD|OLDPWD|SHLVL|TERM|_|npm_.*|INIT_CWD|COLOR|EDITOR)$/;
  const lines = [`# Secrets de Sklubot au ${stamp} (environnement du conteneur Sklubot). SESSION_SECRET (ou DATA_KEYS s'il est réglé) déchiffre le coffre et les connexions.`];
  for (const [k, v] of Object.entries(env).sort(([a], [b]) => a.localeCompare(b))) {
    if (v === undefined || noise.test(k) || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) continue;
    lines.push(/[\n\r]/.test(v) ? `${k}=${JSON.stringify(v)}` : `${k}=${v}`);
  }
  return `${lines.join("\n")}\n`;
}

/** VACUUM INTO in a worker thread (node:sqlite is synchronous: the app keeps answering meanwhile). */
function snapshotDb(src: string, out: string, timeoutMs: number): Promise<{ integrity: string; userVersion: number; counts: Record<string, number | null> }> {
  const code = `
const { parentPort, workerData } = require("node:worker_threads");
const { DatabaseSync } = require("node:sqlite");
try {
  const db = new DatabaseSync(workerData.src);
  db.exec("PRAGMA busy_timeout = 15000");
  db.exec("VACUUM INTO '" + workerData.out.replace(/'/g, "''") + "'");
  db.close();
  const snap = new DatabaseSync(workerData.out, { readOnly: true });
  const counts = {};
  for (const t of workerData.tables) { try { counts[t] = Number(snap.prepare('SELECT COUNT(*) AS n FROM "' + t + '"').get().n); } catch { counts[t] = null; } }
  const integrity = String(snap.prepare("PRAGMA integrity_check").get().integrity_check);
  const userVersion = Number(snap.prepare("PRAGMA user_version").get().user_version);
  snap.close();
  parentPort.postMessage({ ok: true, integrity, userVersion, counts });
} catch (e) { parentPort.postMessage({ ok: false, error: String((e && e.message) || e) }); }`;
  return new Promise((resolve, reject) => {
    const w = new Worker(code, { eval: true, workerData: { src, out, tables: [...COUNTED_TABLES] } });
    const timer = setTimeout(() => { void w.terminate(); reject(new Error("The database copy took too long.")); }, timeoutMs);
    w.once("message", (m: any) => { clearTimeout(timer); void w.terminate(); if (m.ok) resolve(m); else reject(new Error(`The database copy failed: ${m.error}`)); });
    w.once("error", (e) => { clearTimeout(timer); reject(e); });
  });
}

export const stampOf = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace("T", "-").replace(/\..*$/, "");

/**
 * Writes one archive (format above) for the age public key `recipient`: a consistent database copy (VACUUM INTO, in
 * `tmpDir`, removed afterwards), the secrets from `env`, the data folder, SHA256SUMS. `output` is called once the
 * database copy is made, and receives the encrypted stream. Reads only: the database and the data folder are unchanged.
 */
export async function writeAppArchive(
  src: { dataDir: string; dbPath: string; publicUrl?: string; tmpDir: string; env?: NodeJS.ProcessEnv },
  o: { at: Date; recipient: string; output: () => Writable; stats?: TarStats; signal?: AbortSignal; onStage?: (stage: string) => void },
): Promise<{ manifest: Record<string, any>; stats: TarStats }> {
  const stats: TarStats = o.stats ?? { files: 0, bytes: 0, changed: [] };
  rmSync(src.tmpDir, { recursive: true, force: true });
  mkdirSync(src.tmpDir, { recursive: true, mode: 0o700 });
  try {
    o.onStage?.("database");
    const dbCopy = path.join(src.tmpDir, "db.sqlite");
    const db = await snapshotDb(src.dbPath, dbCopy, 30 * 60_000);
    if (db.integrity !== "ok") throw new Error(`The database copy is not intact (${db.integrity.slice(0, 100)}).`);
    const dbRel = path.relative(src.dataDir, path.resolve(src.dbPath));
    const manifest = {
      format: ARCHIVE_FORMAT, kind: "sklubot-app-backup", stamp: stampOf(o.at), at: o.at.getTime(), source: "app", publicUrl: src.publicUrl,
      dbPath: dbRel && !dbRel.startsWith("..") && !path.isAbsolute(dbRel) ? dbRel.split(path.sep).join("/") : "sklubot.db",
      db, homes: 0, secrets: "included", excluded: EXCLUDED_DESCRIPTION,
    };
    const sums: string[] = [];
    const dbSize = statSync(dbCopy).size;
    async function* entries(): AsyncGenerator<TarEntry> {
      const t = Math.floor(o.at.getTime() / 1000);
      yield { name: "manifest.json", type: "file", mode: 0o600, mtime: t, data: Buffer.from(`${JSON.stringify(manifest)}\n`) };
      yield { name: "secrets.env", type: "file", mode: 0o600, mtime: t, data: Buffer.from(secretsFile(manifest.stamp, src.env ?? process.env)) };
      yield { name: "db.sqlite", type: "file", mode: 0o644, mtime: t, size: dbSize, source: dbCopy };
      o.onStage?.("files");
      const st = statSync(src.dataDir);
      yield { name: "data", type: "dir", mode: st.mode & 0o7777, mtime: Math.floor(st.mtimeMs / 1000), uid: st.uid, gid: st.gid };
      yield* walkData(HeldFolder.open(realpathSync(src.dataDir), ""), src.dataDir, src.dbPath, stats);
      yield { name: "SHA256SUMS", type: "file", mode: 0o600, mtime: t, data: Buffer.from(sums.join("")) };
    }
    const output = o.output();
    await pipeline(
      Readable.from(tarStream(entries(), stats, (name, hash) => { if (name !== "SHA256SUMS") sums.push(sumLine(hash, `./${name}`)); }, o.signal)),
      createGzip({ level: 6 }),
      encryptStream(o.recipient),
      output,
      ...(o.signal ? [{ signal: o.signal }] : []),
    );
    return { manifest, stats };
  } finally {
    rmSync(src.tmpDir, { recursive: true, force: true });
  }
}
