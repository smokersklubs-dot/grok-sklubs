import { closeSync, lstatSync, readdirSync, readFile } from "node:fs";
import path from "node:path";
import { setImmediate as breathe } from "node:timers/promises";
import { promisify } from "node:util";
import type { Context, Hono } from "hono";
import { computerKind, openLibraryFile, resolveInWorkspace } from "./computer.js";
import { config } from "./config.js";
import { contentDisposition, libraryFileName } from "./filenames.js";
import { tr } from "./i18n.js";
import { publicJobs } from "./jobs.js";
import { nativeTerminalOff } from "./native-terminal.js";
import { listSshTargets, sshAvailable } from "./sshcomputers.js";
import { audit, bots, type BotRecord, type UserRecord } from "./store.js";
import { independentWorkspaceOffered } from "./workboardpr.js";
import { worktreesOffered } from "./worktree.js";
import { pagesOrigin } from "./pagesorigin.js";
import { registerDeveloperStaticPreviewApi } from "./developer-static-preview.js";
import { developerPreviewAvailability, type DeveloperPreviewAvailability } from "./clientshared/developerpreview.js";
import { writeZipAsync, type ZipFile } from "./zipwrite.js";

/**
 * Developer Studio (docs/cleanroom/16-bolt-developer-studio.md, DV08 and DV10). The studio itself is a set of
 * existing engines — the bot's library and text editor (botfileops.ts), the Atelier of a création (preview, code,
 * versions, publication), worktrees (worktree.ts), SSH computers (sshcomputers.ts), background jobs (jobs.ts), the
 * opt-in terminal (native-terminal.ts) and the action journal (journal.ts). This module adds only two owner routes:
 *
 *  - GET /bots/:id/developer: what this server offers this bot, with the reason of anything that is off, so the studio
 *    never shows a bare « Indisponible » (DV10). Codes only; the browser words them. No secret, no host, no path.
 *  - GET /bots/:id/developer/export?path=<folder>: one folder of the bot's library (all of it when empty) as a ZIP
 *    (DV08). Plain files and folders only: a link, a device or anything outside the library is never followed; `.git`,
 *    `node_modules` and hidden files (secrets such as `.env`) stay out, except a few harmless project files. Bounded
 *    (EXPORT_LIMITS) and refused whole past a bound — never a silently partial archive. Read and packed file by file
 *    without holding up the rest of the server, one export at a time per account. Audited.
 *
 * The live preview of a server running on the bot's computer behind a private temporary address (DV02) is not
 * offered: it needs a separate origin so that the previewed program can never read this app's session; until the owner
 * configures a distinct pages host and a separately qualified runtime gateway. A configured static pages host alone
 * is not a running-server preview, so `livePreview` remains off with the precise unmet condition.
 */
export const EXPORT_LIMITS = { maxFiles: 2000, maxBytes: 50 * 1024 * 1024, maxDepth: 24 };
const SKIPPED_DIRS = new Set([".git", "node_modules"]);
const KEPT_HIDDEN = new Set([".gitignore", ".gitattributes", ".editorconfig", ".nvmrc", ".prettierrc"]);
const skipExportDirectory = (name: string) => name.startsWith(".") || SKIPPED_DIRS.has(name.toLowerCase());

export class ExportError extends Error { constructor(readonly status: 400 | 404 | 413 | 429, readonly code: string, message: string) { super(message); } }

export interface DeveloperStatus {
  computer: string;
  shell: boolean;
  terminal: { on: boolean; off: string | null };
  livePreview: DeveloperPreviewAvailability;
  staticPreview: {on:boolean;mode:"static-snapshot"};
  runningJobs: number;
  sshComputers: number;
  /** Whether this server can really open an SSH connection, or make a worktree the bot can use. */
  ssh: boolean;
  worktrees: boolean;
  independentWorkspace: boolean;
  export: typeof EXPORT_LIMITS;
}

export function developerStatus(bot: BotRecord): DeveloperStatus {
  const off = nativeTerminalOff(bot);
  return {
    computer: computerKind(),
    shell: !!config.shellEnabled,
    terminal: { on: off === null, off },
    livePreview: developerPreviewAvailability(!!pagesOrigin()),
    staticPreview: {on:!!pagesOrigin(),mode:"static-snapshot"},
    runningJobs: publicJobs(bot.id).filter((j) => j.status === "running").length,
    sshComputers: listSshTargets(bot).length,
    ssh: sshAvailable(),
    worktrees: worktreesOffered(),
    independentWorkspace: independentWorkspaceOffered(),
    export: EXPORT_LIMITS,
  };
}

const readOpened = promisify<number, Buffer>(readFile);

/** One library folder as a ZIP, its files named relative to that folder. Throws ExportError past a bound: nothing partial leaves. */
export async function exportFolder(botId: string, rawFolder: unknown): Promise<{ name: string; files: number; zip: Buffer }> {
  const folder = typeof rawFolder === "string" ? rawFolder.trim().replace(/^[/\\]+|[/\\]+$/g, "") : "";
  let root: string;
  try { root = resolveInWorkspace(botId, folder); } catch { throw new ExportError(400, "path", "That path is not allowed."); }
  // The explicitly selected folder must obey the same policy as every descendant.
  const relative = path.relative(resolveInWorkspace(botId, ""), root);
  if (relative.split(path.sep).some((name) => skipExportDirectory(name) || name.includes("\\")))
    throw new ExportError(400, "path", "That path is not allowed.");
  let st;
  try { st = lstatSync(root); } catch { throw new ExportError(404, "missing", "That folder does not exist."); }
  if (!st.isDirectory()) throw new ExportError(404, "missing", "That folder does not exist.");
  let files = 0, bytes = 0, since = Date.now();
  const weigh = (n: number) => { bytes += n; if (bytes > EXPORT_LIMITS.maxBytes) throw new ExportError(413, "too_big", "Request too large."); };
  async function* walk(rel: string, depth: number): AsyncGenerator<ZipFile> {
    if (depth > EXPORT_LIMITS.maxDepth) throw new ExportError(413, "too_deep", "Request too large.");
    const dir = path.join(root, rel);
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (Date.now() - since > 10) { await breathe(); since = Date.now(); }
      if (e.name.startsWith(".") && !KEPT_HIDDEN.has(e.name)) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      const st2 = lstatSync(path.join(dir, e.name));
      if (st2.isDirectory() && skipExportDirectory(e.name)) continue;
      // ZIP normalizes backslashes to slashes. A literal backslash in a Unix filename could otherwise create traversal entries.
      if ((st2.isDirectory() || st2.isFile()) && e.name.includes("\\")) throw new ExportError(400, "path", "That path is not allowed.");
      if (st2.isDirectory()) { yield* walk(childRel, depth + 1); continue; }
      if (!st2.isFile()) continue; // links, sockets, devices: never followed, never packed
      if (++files > EXPORT_LIMITS.maxFiles) throw new ExportError(413, "too_many", "Request too large.");
      weigh(st2.size);
      // Opened again through the library's own guard (no link anywhere on the path, really inside, a plain file).
      const opened = openLibraryFile(botId, folder ? `${folder}/${childRel}` : childRel);
      let data: Buffer;
      try { data = await readOpened(opened.fd); } finally { closeSync(opened.fd); }
      weigh(Math.max(0, data.length - st2.size)); // it may have grown since
      yield { name: childRel, data, mtime: st2.mtime };
    }
  }
  // The bot may remove or move a file while the export goes on: made again from the start then, so that it is never a partial one.
  let zip: Buffer | undefined;
  for (let tries = 1; !zip; tries++) {
    files = bytes = 0;
    try { zip = await writeZipAsync(walk("", 0)); } catch (err) { if ((err as NodeJS.ErrnoException).code !== "ENOENT" || tries === 3) throw err; }
  }
  const base = (folder ? path.posix.basename(folder.replace(/\\/g, "/")) : "") || "bibliotheque";
  return { name: libraryFileName(base) || "projet", files, zip };
}
/** The accounts with an export being made: one at a time each. */
const exporting = new Set<string>();

export function registerDeveloperStudioRoutes(api: Hono<any>) {
  const ownBot = (c: Context): { bot: BotRecord; user: UserRecord } | null => {
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id") ?? "");
    return bot && bot.userId === user.id && bot.kind === "agent" ? { bot, user } : null;
  };
  const missing = (c: Context) => c.json({ error: tr((c.get("user") as UserRecord).locale, "That bot does not exist.") }, 404);

  registerDeveloperStaticPreviewApi(api, ownBot);
  api.get("/bots/:id/developer", (c) => {
    const own = ownBot(c);
    if (!own) return missing(c);
    c.header("Cache-Control", "no-store");
    return c.json(developerStatus(own.bot));
  });

  api.get("/bots/:id/developer/export", async (c) => {
    const own = ownBot(c);
    if (!own) return missing(c);
    let out: Awaited<ReturnType<typeof exportFolder>>;
    try {
      if (exporting.has(own.user.id)) throw new ExportError(429, "busy", "An export is already being prepared for your account. Try again when it is done.");
      exporting.add(own.user.id);
      try { out = await exportFolder(own.bot.id, c.req.query("path")); } finally { exporting.delete(own.user.id); }
    } catch (err) {
      if (err instanceof ExportError) return c.json({ error: tr(own.user.locale, err.message), code: err.code, limits: EXPORT_LIMITS }, err.status);
      throw err;
    }
    audit(own.user.id, "computer", `Developer Studio: folder exported as ZIP — ${out.name} (${out.files} files)`, own.bot.id);
    return new Response(new Uint8Array(out.zip), {
      headers: {
        "content-type": "application/zip", "content-disposition": contentDisposition(`${out.name}.zip`),
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'",
      },
    });
  });
}
