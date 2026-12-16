import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";
import { db, q } from "./db.js";
import { setupPageHistory, pageVersionPinned, prunePageHistory } from "./pagehistory.js";
import { accessOf, hostedMode } from "./hosted.js";
import { pageFrameAncestors } from "./pagesorigin.js";
import { now } from "./store.js";

/**
 * Pages published by bots (page_publish / page_edit in agent/pagetools.ts, served by pageroutes.ts): their files next
 * to the HTML, their history, and the exact policy they run under.
 *
 * ISOLATION. A page is bot-written HTML and JavaScript: it must never run as this site. Every page response (its HTML,
 * its files, a version the owner previews) carries the CSP below, whose `sandbox` directive (without allow-same-origin)
 * gives the document an opaque origin: no cookie, no localStorage, no access to the app's pages or /api with the
 * visitor's session, no forms, no modal dialogs. On top of that:
 *  - scripts and styles: the page itself (inline), its own files and Sklubot's own libraries ('self', /runtime/…,
 *    runtimelibs.ts), and cdnjs only (STRICT_CDNS: a fixed catalogue of published libraries, no arbitrary path);
 *  - fonts: its files, data:, cdnjs, Google Fonts; pictures: its files, data:, blob:, Wikimedia Commons (PAGE_IMAGES,
 *    commonsphotos.ts); media: its files, data:, blob:. No `https:` wildcard: a script could otherwise send what the
 *    visitor typed to any server inside a picture's address (MDN, img-src:
 *    https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/img-src);
 *  - LEGACY pages (pagelegacy.ts: pages that already used jsDelivr, unpkg or outside pictures before this rule) keep the
 *    former policy (the three CDNs of PAGE_CDNS, any https picture) until their owner applies the strict one;
 *  - network calls (fetch, XHR, WebSocket, EventSource): 'self' only, i.e. this server — and since the document's origin
 *    is opaque, such a call carries no cookie; only the page's own files answer it (with CORS *);
 *  - no frames of other sites, no <base>, no form posts; it may be framed by this app only (the chat's preview, itself an
 *    <iframe sandbox="allow-scripts">).
 *
 * FILES. Text files only (FILE_EXT), by a relative name (`css/site.css`); no "..", no absolute path, no hidden name.
 * Stored in the database (page_files), never on the server's disk as code, never run by the server.
 *
 * PRIVATE PAGES with files: the files cannot be authorised by the session cookie (the sandboxed page sends none), so the
 * owner, once recognised by the cookie on /p/<token>, is sent to /p/<token>/s/<expiry>.<signature>/ — a signed address
 * valid 2 hours (SIGNED_MS, at most 15 minutes more: the expiry is rounded up to a quarter hour) under which the HTML and
 * its files are served without a cookie. Each signed address (private page or version preview) is written down
 * (page_links) and can be revoked on its own; the owner opens /p/<token> again to get a fresh one.
 *
 * VERSIONS. Every publish, edit and restore keeps the page as it was then (HTML + files); the oldest are dropped past the
 * plan's limit (PageLimits.versions). Pinned creation renders remain readable within their separate retention cap.
 */

/** The CDNs pages used to be allowed (cdnintegrity.ts still checks their fingerprints; legacy pages keep them). */
export const PAGE_CDNS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net", "https://unpkg.com"] as const;
/** The only CDN of the strict policy: cdnjs serves a fixed catalogue of libraries (https://cdnjs.com/about). */
export const STRICT_CDNS = ["https://cdnjs.cloudflare.com"] as const;
export const PAGE_FONTS = ["https://fonts.googleapis.com", "https://fonts.gstatic.com"] as const;
/** Pictures from outside: Wikimedia Commons files only (commonsphotos.ts puts them in pages, with their credit). */
export const PAGE_IMAGES = ["https://upload.wikimedia.org", "https://thumb.wikimedia.org"] as const;

export function pageCsp(o: { legacy?: boolean } = {}): string {
  const cdn = (o.legacy ? PAGE_CDNS : STRICT_CDNS).join(" ");
  return [
    "sandbox allow-scripts allow-popups",
    "default-src 'none'",
    `script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: ${cdn}`,
    `style-src 'self' 'unsafe-inline' ${cdn} ${PAGE_FONTS[0]}`,
    `font-src 'self' data: ${cdn} ${PAGE_FONTS[1]}`,
    o.legacy ? "img-src 'self' data: blob: https:" : `img-src 'self' data: blob: ${PAGE_IMAGES.join(" ")}`,
    o.legacy ? "media-src 'self' data: blob: https:" : "media-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src blob:",
    "manifest-src 'none'",
    "frame-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    `frame-ancestors ${pageFrameAncestors()}`,
  ].join("; ");
}
/** Headers of every page response. */
export const pageHeaders = (extra: Record<string, string> = {}, o: { legacy?: boolean } = {}): Record<string, string> => ({
  "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex", "content-security-policy": pageCsp(o), ...extra,
});

export const FILE_EXT: Record<string, string> = {
  css: "text/css; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", json: "application/json; charset=utf-8",
  csv: "text/csv; charset=utf-8", svg: "image/svg+xml; charset=utf-8", txt: "text/plain; charset=utf-8", md: "text/markdown; charset=utf-8",
};

export interface PageLimits { files: number; fileBytes: number; totalBytes: number; htmlBytes: number; versions: number }
/** A free hosted plan gets small quotas; everyone else the full ones. */
export function pageLimits(userId: string): PageLimits {
  const full: PageLimits = { files: 20, fileBytes: 1_000_000, totalBytes: 5_000_000, htmlBytes: 2_000_000, versions: 20 };
  if (!hostedMode()) return full;
  const a = accessOf(userId);
  if (a.operator || (a.plan && a.plan.kind !== "free")) return full;
  return { files: 5, fileBytes: 200_000, totalBytes: 1_000_000, htmlBytes: 1_000_000, versions: 5 };
}

/** A page file's relative name, cleaned; null when it is not acceptable. */
export function cleanFileName(raw: unknown): string | null {
  const s = String(raw ?? "").trim().replace(/^\.\//, "");
  if (!s || s.length > 120 || s.includes("\\") || s.startsWith("/") || /[\u0000-\u001f]/.test(s)) return null;
  const parts = s.split("/");
  if (parts.length > 4 || parts.some((p) => !/^[A-Za-z0-9_][A-Za-z0-9_.-]{0,59}$/.test(p) || p.includes(".."))) return null;
  const ext = parts[parts.length - 1].split(".").pop()!.toLowerCase();
  return FILE_EXT[ext] && parts[parts.length - 1].includes(".") ? s : null;
}
export const contentTypeOf = (file: string) => FILE_EXT[file.split(".").pop()!.toLowerCase()] ?? "text/plain; charset=utf-8";

export interface PageFile { file: string; content: string }
export class PageFileError extends Error {}

/** Checks a set of files against the limits; throws a PageFileError the bot can read. */
export function checkFiles(userId: string, files: unknown, htmlLength: number): PageFile[] {
  const lim = pageLimits(userId);
  if (htmlLength > lim.htmlBytes) throw new PageFileError(`That page is too large (${Math.round(lim.htmlBytes / 1e6)} MB at most for the HTML).`);
  const list = Array.isArray(files) ? files : [];
  if (list.length > lim.files) throw new PageFileError(`Too many files: ${lim.files} at most next to the HTML.`);
  const out: PageFile[] = [];
  let total = htmlLength;
  for (const f of list) {
    const file = cleanFileName(f?.path ?? f?.file);
    if (!file) throw new PageFileError(`"${String(f?.path ?? f?.file ?? "").slice(0, 80)}" is not an accepted file name: a relative name like css/site.css, ending in ${Object.keys(FILE_EXT).map((e) => `.${e}`).join(", ")}.`);
    if (out.some((o) => o.file === file)) throw new PageFileError(`"${file}" is given twice.`);
    const content = String(f?.content ?? "");
    const bytes = Buffer.byteLength(content);
    if (bytes > lim.fileBytes) throw new PageFileError(`"${file}" is too large (${Math.round(lim.fileBytes / 1e3)} kB at most per file).`);
    total += bytes;
    if (total > lim.totalBytes) throw new PageFileError(`The page and its files are too large (${Math.round(lim.totalBytes / 1e6)} MB at most in all).`);
    out.push({ file, content });
  }
  return out;
}

export const pageFiles = {
  list: (botId: string, path: string): PageFile[] => q.all<PageFile>("SELECT file, content FROM page_files WHERE bot_id = ? AND path = ? ORDER BY file", botId, path),
  names: (botId: string, path: string): string[] => q.all<{ file: string }>("SELECT file FROM page_files WHERE bot_id = ? AND path = ? ORDER BY file", botId, path).map((r) => r.file),
  get: (botId: string, path: string, file: string): string | null => q.get<{ content: string }>("SELECT content FROM page_files WHERE bot_id = ? AND path = ? AND file = ?", botId, path, file)?.content ?? null,
  /** Replaces every file of a page. */
  replace(botId: string, path: string, files: PageFile[]) {
    q.run("DELETE FROM page_files WHERE bot_id = ? AND path = ?", botId, path);
    for (const f of files) q.run("INSERT INTO page_files (bot_id, path, file, content, updated_at) VALUES (?, ?, ?, ?, ?)", botId, path, f.file, f.content, now());
  },
  put: (botId: string, path: string, file: string, content: string) =>
    q.run("INSERT INTO page_files (bot_id, path, file, content, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(bot_id, path, file) DO UPDATE SET content = excluded.content, updated_at = excluded.updated_at", botId, path, file, content, now()),
};

/**
 * Who made a version (shown in its history): the bot through its tools, the owner (a restore, a library copy made into a
 * version), or Sklubot itself when a page from before versions was first served ("upgrade", pagestore.ts).
 */
export type VersionAuthor = "bot" | "owner" | "upgrade";
try { q.run("ALTER TABLE page_versions ADD COLUMN author TEXT NOT NULL DEFAULT ''"); } catch { /* already there */ }
setupPageHistory(db);
export interface PageVersion { id: number; n: number; note: string; createdAt: number; bytes: number; files: number; current: boolean; author: VersionAuthor | "" }
export const pageVersions = {
  /** Keeps the page as it is now (HTML given, files from page_files), then drops the oldest past the plan's limit. */
  record(userId: string, botId: string, path: string, html: string, note: string, author: VersionAuthor = "bot") {
    q.run("INSERT INTO page_versions (bot_id, path, html, files, note, created_at, author) VALUES (?, ?, ?, ?, ?, ?, ?)", botId, path, html, JSON.stringify(pageFiles.list(botId, path)), note.slice(0, 120), now(), author);
    prunePageHistory(db, botId, path, pageLimits(userId).versions);
  },
  list(botId: string, path: string): PageVersion[] {
    const rows = q.all<{ id: number; note: string; created_at: number; bytes: number; files: number; author: string }>("SELECT id, note, created_at, length(CAST(html AS BLOB)) AS bytes, CASE WHEN json_valid(files) THEN json_array_length(files) ELSE 0 END AS files, author FROM page_versions WHERE bot_id = ? AND path = ? AND id NOT IN (SELECT version_id FROM creation_page_pins) ORDER BY id ASC", botId, path);
    return rows.map((r, i) => {
      return { id: r.id, n: i + 1, note: r.note, createdAt: r.created_at, bytes: r.bytes, files: r.files, current: i === rows.length - 1, author: (["bot", "owner", "upgrade"].includes(r.author) ? r.author : "") as PageVersion["author"] };
    }).reverse();
  },
  /** Re-labels a version (its note and who made it), e.g. the video studio's autosaved draft (videostudio.ts). */
  label(botId: string, path: string, id: number, note: string, author: VersionAuthor) {
    q.run("UPDATE page_versions SET note = ?, author = ? WHERE bot_id = ? AND path = ? AND id = ?", note.slice(0, 120), author, botId, path, id);
  },
  /**
   * Removes one version, never the only one left, nor one a creation's render points to (agent/creations.ts): the video
   * studio replaces its previous autosaved draft this way, so autosaving never pushes older versions out of the history.
   */
  drop(botId: string, path: string, id: number): boolean {
    const rest = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM page_versions WHERE bot_id = ? AND path = ? AND id NOT IN (SELECT version_id FROM creation_page_pins)", botId, path)?.n ?? 0;
    if (rest < 2) return false;
    try {
      if (pageVersionPinned(db, botId, path, id)) return false;
    } catch { return false; /* no creations table: keep the version */ }
    return Number(q.run("DELETE FROM page_versions WHERE bot_id = ? AND path = ? AND id = ?", botId, path, id).changes) > 0;
  },
  /** The latest version's HTML: what is served (pagestore.ts), never the copy in the bot's library. */
  latestHtml: (botId: string, path: string): string | null => q.get<{ html: string }>("SELECT html FROM page_versions WHERE bot_id = ? AND path = ? ORDER BY id DESC LIMIT 1", botId, path)?.html ?? null,
  get(botId: string, path: string, id: number): { html: string; files: PageFile[]; note: string } | null {
    const r = q.get<{ html: string; files: string; note: string }>("SELECT html, files, note FROM page_versions WHERE bot_id = ? AND path = ? AND id = ?", botId, path, id);
    if (!r) return null;
    let files: PageFile[] = [];
    try { files = (JSON.parse(r.files) as PageFile[]).filter((f) => cleanFileName(f?.file) && typeof f.content === "string"); } catch { /* none */ }
    return { html: r.html, files, note: r.note };
  },
};

// ── Signed addresses of private pages with files, and of version previews ─────────────────────────────────────────
const signKey = () => createHash("sha256").update("page-files:" + config.sessionSecret).digest();
/** S4: 2 hours (was 12). The expiry is rounded up to the next quarter hour, so one address serves a quarter hour of visits. */
export const SIGNED_MS = 2 * 3_600_000;
const SIGNED_STEP_MS = 15 * 60_000;
/**
 * Every signed address handed out, so the owner can see and revoke each one (S4). `id` is a digest of the subject and
 * signature (the address itself is not kept); `subject` is the page's token or "version:<token>:<id>".
 */
q.run(`CREATE TABLE IF NOT EXISTS page_links (
  id TEXT PRIMARY KEY, subject TEXT NOT NULL, page_token TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL, revoked_at INTEGER
)`);
q.run("CREATE INDEX IF NOT EXISTS page_links_by_page ON page_links(page_token, expires_at)");
const mac = (subject: string, exp: number) => createHmac("sha256", signKey()).update(`${subject}.${exp}`).digest("base64url").slice(0, 32);
export const linkId = (subject: string, sig: string) => createHash("sha256").update(`${subject}\n${sig}`).digest("hex").slice(0, 32);
const pageTokenOf = (subject: string) => (subject.startsWith("version:") ? subject.split(":")[1] : subject);
/** A signed address for `subject`, written down for `userId` (the page's owner). A revoked one is never handed out again. */
export function signPage(subject: string, at = now(), userId = ""): string {
  let exp = Math.ceil((at + SIGNED_MS) / SIGNED_STEP_MS) * SIGNED_STEP_MS / 1000;
  for (let i = 0; i < 8; i++, exp += SIGNED_STEP_MS / 1000) {
    const sig = `${exp}.${mac(subject, exp)}`;
    const id = linkId(subject, sig);
    const row = q.get<{ revoked_at: number | null }>("SELECT revoked_at FROM page_links WHERE id = ?", id);
    if (row?.revoked_at) continue;
    if (!row) {
      q.run("DELETE FROM page_links WHERE expires_at < ?", at - 86_400_000);
      q.run("INSERT INTO page_links (id, subject, page_token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)", id, subject, pageTokenOf(subject), userId, at, exp * 1000);
    }
    return sig;
  }
  return `${exp}.${mac(subject, exp)}`;
}
/** A valid signature: right key, not expired, handed out by signPage and not revoked. */
export function verifySigned(subject: string, sig: string, at = now()): boolean {
  const m = /^(\d{9,11})\.([A-Za-z0-9_-]{32})$/.exec(sig);
  if (!m || Number(m[1]) * 1000 < at) return false;
  const want = Buffer.from(mac(subject, Number(m[1])));
  const got = Buffer.from(m[2]);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return false;
  const row = q.get<{ revoked_at: number | null }>("SELECT revoked_at FROM page_links WHERE id = ?", linkId(subject, sig));
  return !!row && !row.revoked_at;
}
export interface PageLink { id: string; kind: "page" | "version"; versionId: number | null; createdAt: number; expiresAt: number }
export const pageLinks = {
  /** The page's signed addresses still valid. */
  active: (pageToken: string, at = now()): PageLink[] => q.all<{ id: string; subject: string; created_at: number; expires_at: number }>("SELECT id, subject, created_at, expires_at FROM page_links WHERE page_token = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC LIMIT 200", pageToken, at)
    .map((r) => ({ id: r.id, kind: r.subject.startsWith("version:") ? "version" : "page", versionId: r.subject.startsWith("version:") ? Number(r.subject.split(":")[2]) : null, createdAt: r.created_at, expiresAt: r.expires_at })),
  /** Revokes one address (or every one of the page with id "all"); the number revoked. */
  revoke: (pageToken: string, id: string, at = now()): number => Number((id === "all"
    ? q.run("UPDATE page_links SET revoked_at = ? WHERE page_token = ? AND revoked_at IS NULL", at, pageToken)
    : q.run("UPDATE page_links SET revoked_at = ? WHERE page_token = ? AND id = ? AND revoked_at IS NULL", at, pageToken, id)).changes),
};
