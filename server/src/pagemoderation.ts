import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import { config } from "./config.js";
import { q } from "./db.js";
import { adminLog, hm, HostedError } from "./hosted.js";
import { audit, bots, clip, now, pages, rows, users } from "./store.js";

/**
 * Public pages in hosted mode: what the operator of the service can do about them.
 *
 *  - Taking a page down: every address under /p/<token> answers 410 (pageroutes.ts). The block is on the creation itself
 *    (its bot and its path), not on its address, so a new link or a new version does not bring it back. Nothing is
 *    deleted, its author is told, and the operator can put it back.
 *  - Reports: what visitors send with « Signaler » (pagepublic.ts), read in Administration → Pages; Surveillance and its
 *    alerts say that some wait (sentinel/detectors.ts, page_report). Kept 12 months at most, with the page's bot; 20 open
 *    ones per page.
 *
 *   GET    /admin/pages             operators only (hostedroutes.ts): the reports and the pages taken down
 *   POST   /admin/pages/reports/:id/done   { done }
 *   POST   /admin/pages/block       { page: address or token }
 *   DELETE /admin/pages/block/:id   puts the page back
 */
q.run(`CREATE TABLE IF NOT EXISTS page_blocks (id TEXT NOT NULL UNIQUE, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, path TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT '', blocked_at INTEGER NOT NULL, PRIMARY KEY (bot_id, path))`);
q.run(`CREATE TABLE IF NOT EXISTS page_reports (id TEXT PRIMARY KEY, bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, path TEXT NOT NULL, title TEXT NOT NULL,
  reason TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', contact TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'open', created_at INTEGER NOT NULL, handled_at INTEGER)`);

export const PAGE_REPORT_REASONS = ["scam", "illegal", "hurtful", "rights", "other"] as const;
export type PageReportReason = (typeof PAGE_REPORT_REASONS)[number];
const KEEP_MS = 365 * 86_400_000, MAX_OPEN_PER_PAGE = 20;

export const pageBlocked = (botId: string, path: string) => !!q.get("SELECT 1 FROM page_blocks WHERE bot_id = ? AND path = ?", botId, path);
const accountOf = (botId: string) => { const u = users.byId(bots.byId(botId)?.userId ?? ""); return u ? `${u.name || u.email} <${u.email}>` : "?"; };
const urlOf = (botId: string, path: string) => pages.forPath(botId, path, config.publicUrl)?.url ?? null;

export const pageReports = {
  /** Reports past their 12 months go, with what their senders wrote (scheduler.ts). */
  sweep: (at = now()) => Number(q.run("DELETE FROM page_reports WHERE created_at < ?", at - KEEP_MS).changes),
  file(page: { botId: string; path: string; title: string }, f: { reason: PageReportReason; note: string; contact: string }) {
    if (q.get<{ n: number }>("SELECT COUNT(*) AS n FROM page_reports WHERE bot_id = ? AND path = ? AND status = 'open'", page.botId, page.path)!.n >= MAX_OPEN_PER_PAGE) return;
    q.run("INSERT INTO page_reports (id, bot_id, path, title, reason, note, contact, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      randomUUID(), page.botId, page.path, clip(page.title, 120), f.reason, clip(f.note.trim(), 1000), clip(f.contact.trim(), 200), now());
  },
  list: () => q.all<any>("SELECT * FROM page_reports WHERE created_at >= ? ORDER BY CASE status WHEN 'open' THEN 0 ELSE 1 END, created_at DESC LIMIT 200", now() - KEEP_MS).map((r) => ({
    id: r.id as string, title: r.title as string, url: urlOf(r.bot_id, r.path), account: accountOf(r.bot_id), reason: r.reason as PageReportReason, note: r.note as string, contact: r.contact as string,
    status: r.status === "done" ? "done" as const : "open" as const, createdAt: r.created_at as number, blocked: pageBlocked(r.bot_id, r.path),
  })),
  openCount: () => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM page_reports WHERE status = 'open' AND created_at >= ?", now() - KEEP_MS)!.n,
  mark: (id: string, done: boolean) => Number(q.run("UPDATE page_reports SET status = ?, handled_at = ? WHERE id = ?", done ? "done" : "open", done ? now() : null, id).changes) === 1,
};

type Actor = { id: string; label: string };
const blockedList = () => q.all<any>("SELECT * FROM page_blocks ORDER BY blocked_at DESC LIMIT 500").map((r) => ({ id: r.id as string, title: r.title as string, url: urlOf(r.bot_id, r.path), account: accountOf(r.bot_id), blockedAt: r.blocked_at as number }));
function tellAuthor(botId: string, english: string, title: string) {
  const bot = bots.byId(botId);
  if (bot) rows.append(bot, { kind: "notice", tone: "warn", text: hm(users.localeOf(bot.userId), english, { title }) });
}
function block(actor: Actor, raw: unknown) {
  const s = String(raw ?? "").trim();
  const token = /\/p\/([A-Za-z0-9_-]{8,64})(?:[/?#]|$)/.exec(s)?.[1] ?? (/^[A-Za-z0-9_-]{8,64}$/.test(s) ? s : "");
  const page = token ? pages.byToken(token, config.publicUrl) : null;
  if (!page) throw new HostedError(404, "That page does not exist.");
  if (pageBlocked(page.botId, page.path)) return;
  q.run("INSERT INTO page_blocks (id, bot_id, path, title, blocked_at) VALUES (?, ?, ?, ?, ?)", randomUUID(), page.botId, page.path, clip(page.title, 120), now());
  adminLog(actor, page.userId, "page-block", `${clip(page.title, 120)}: /p/${page.token} (${page.path})`);
  audit(page.userId, "account", `Page ${page.title}: taken down by the operator`, page.botId);
  tellAuthor(page.botId, "The operator of this service took your page “{title}” down: its address no longer shows it. Its content is kept. If you think this is a mistake, contact the support of the service.", page.title);
}
function unblock(actor: Actor, id: string) {
  const r = q.get<{ bot_id: string; path: string; title: string }>("SELECT bot_id, path, title FROM page_blocks WHERE id = ?", id);
  if (!r) throw new HostedError(404, "That page does not exist.");
  q.run("DELETE FROM page_blocks WHERE id = ?", id);
  const owner = bots.byId(r.bot_id)?.userId ?? null;
  adminLog(actor, owner, "page-unblock", `${r.title} (${r.path})`);
  if (owner) audit(owner, "account", `Page ${r.title}: put back by the operator`, r.bot_id);
  tellAuthor(r.bot_id, "Your page “{title}” is back at its address.", r.title);
}

/** `admin`: hostedroutes.ts, operators only (404 for anyone else). */
export function registerPageModeration(api: Hono<any>, admin: (fn: (c: Context) => Promise<Response> | Response) => (c: Context) => Promise<Response>, actorOf: (c: Context) => Actor) {
  const list = (c: Context) => c.json({ blocked: blockedList(), reports: pageReports.list() }, 200, { "cache-control": "no-store" });
  api.get("/admin/pages", admin(list));
  api.post("/admin/pages/block", admin(async (c) => { block(actorOf(c), ((await c.req.json().catch(() => ({}))) as { page?: unknown })?.page); return list(c); }));
  api.post("/admin/pages/reports/:pageReportId/done", admin(async (c) => {
    if (!pageReports.mark(c.req.param("pageReportId") ?? "", ((await c.req.json().catch(() => ({}))) as { done?: unknown })?.done !== false)) throw new HostedError(404, "That page does not exist.");
    return list(c);
  }));
  api.delete("/admin/pages/block/:blockId", admin((c) => { unblock(actorOf(c), c.req.param("blockId") ?? ""); return list(c); }));
}
