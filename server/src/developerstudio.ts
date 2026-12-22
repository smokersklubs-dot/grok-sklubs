import { closeSync, lstatSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Context, Hono } from "hono";
import { computerKind, openLibraryFile, resolveInWorkspace } from "./computer.js";
import { config } from "./config.js";
import { tr } from "./i18n.js";
import { publicJobs } from "./jobs.js";
import { nativeTerminalOff } from "./native-terminal.js";
import { listSshTargets, sshAvailable } from "./sshcomputers.js";
import { audit, bots, type BotRecord, type UserRecord } from "./store.js";
import { worktreesOffered } from "./worktree.js";
import { writeZip } from "./zipwrite.js";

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
 *    (EXPORT_LIMITS) and refused whole past a bound — never a silently partial archive. Audited.
 *
 * The live preview of a server running on the bot's computer behind a private temporary address (DV02) is not
 * offered: it needs a separate origin so that the previewed program can never read this app's session; until the owner
 * decides that hosting, `livePreview` is always off with the reason "origin".
 */
export const EXPORT_LIMITS = { maxFiles: 2000, maxBytes: 50 * 1024 * 1024, maxDepth: 24 };
const SKIPPED_DIRS = new Set([".git", "node_modules"]);
const KEPT_HIDDEN = new Set([".gitignore", ".gitattributes", ".editorconfig", ".nvmrc", ".prettierrc"]);

export class ExportError extends Error { constructor(readonly status: 400 | 404 | 413, readonly code: string, message: string) { super(message); } }

export interface DeveloperStatus {
  computer: string;
  shell: boolean;
  terminal: { on: boolean; off: string | null };
  livePreview: { on: false; off: "origin" };
  runningJobs: number;
  sshComputers: number;
  /** Whether this server can really open an SSH connection, or make a worktree the bot can use. */
  ssh: boolean;
  worktrees: boolean;
  export: typeof EXPORT_LIMITS;
}

export function developerStatus(bot: BotRecord): DeveloperStatus {
  const off = nativeTerminalOff(bot);
  return {
    computer: computerKind(),
    shell: !!config.shellEnabled,
    terminal: { on: off === null, off },
    livePreview: { on: false, off: "origin" },
    runningJobs: publicJobs(bot.id).filter((j) => j.status === "running").length,
    sshComputers: listSshTargets(bot).length,
    ssh: sshAvailable(),
    worktrees: worktreesOffered(),
    export: EXPORT_LIMITS,
  };
}

/** The files of one library folder for the ZIP, relative to that folder. Throws ExportError past a bound. */
export function collectExport(botId: string, rawFolder: unknown): { name: string; files: { name: string; data: Buffer; mtime: Date }[] } {
  const folder = typeof rawFolder === "string" ? rawFolder.trim().replace(/^[/\\]+|[/\\]+$/g, "") : "";
  let root: string;
  try { root = resolveInWorkspace(botId, folder); } catch { throw new ExportError(400, "path", "That path is not allowed."); }
  let st;
  try { st = lstatSync(root); } catch { throw new ExportError(404, "missing", "That folder does not exist."); }
  if (!st.isDirectory()) throw new ExportError(404, "missing", "That folder does not exist.");
  const files: { name: string; data: Buffer; mtime: Date }[] = [];
  let bytes = 0;
  const walk = (rel: string, depth: number) => {
    if (depth > EXPORT_LIMITS.maxDepth) throw new ExportError(413, "too_deep", "Request too large.");
    const dir = path.join(root, rel);
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (e.isDirectory() && SKIPPED_DIRS.has(e.name)) continue;
      if (e.name.startsWith(".") && !KEPT_HIDDEN.has(e.name)) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      const st2 = lstatSync(path.join(dir, e.name));
      if (st2.isDirectory()) { walk(childRel, depth + 1); continue; }
      if (!st2.isFile()) continue; // links, sockets, devices: never followed, never packed
      if (files.length >= EXPORT_LIMITS.maxFiles) throw new ExportError(413, "too_many", "Request too large.");
      bytes += st2.size;
      if (bytes > EXPORT_LIMITS.maxBytes) throw new ExportError(413, "too_big", "Request too large.");
      // Opened again through the library's own guard (no link anywhere on the path, really inside, a plain file).
      const opened = openLibraryFile(botId, folder ? `${folder}/${childRel}` : childRel);
      try { files.push({ name: childRel, data: readFileSync(opened.fd), mtime: st2.mtime }); } finally { closeSync(opened.fd); }
    }
  };
  walk("", 0);
  const base = (folder ? path.posix.basename(folder.replace(/\\/g, "/")) : "") || "bibliotheque";
  return { name: base.replace(/[^\w.-]/g, "_").slice(0, 80) || "projet", files };
}

export function registerDeveloperStudioRoutes(api: Hono<any>) {
  const ownBot = (c: Context): { bot: BotRecord; user: UserRecord } | null => {
    const user = c.get("user") as UserRecord;
    const bot = bots.byId(c.req.param("id") ?? "");
    return bot && bot.userId === user.id && bot.kind === "agent" ? { bot, user } : null;
  };
  const missing = (c: Context) => c.json({ error: tr((c.get("user") as UserRecord).locale, "That bot does not exist.") }, 404);

  api.get("/bots/:id/developer", (c) => {
    const own = ownBot(c);
    if (!own) return missing(c);
    c.header("Cache-Control", "no-store");
    return c.json(developerStatus(own.bot));
  });

  api.get("/bots/:id/developer/export", (c) => {
    const own = ownBot(c);
    if (!own) return missing(c);
    let out: ReturnType<typeof collectExport>;
    try { out = collectExport(own.bot.id, c.req.query("path")); } catch (err) {
      if (err instanceof ExportError) return c.json({ error: tr(own.user.locale, err.message), code: err.code, limits: EXPORT_LIMITS }, err.status);
      throw err;
    }
    audit(own.user.id, "computer", `Developer Studio: folder exported as ZIP — ${out.name} (${out.files.length} files)`, own.bot.id);
    return new Response(new Uint8Array(writeZip(out.files)), {
      headers: {
        "content-type": "application/zip", "content-disposition": `attachment; filename="${out.name}.zip"`,
        "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-security-policy": "sandbox; default-src 'none'",
      },
    });
  });
}
