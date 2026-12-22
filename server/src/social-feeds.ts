/**
 * Social Studio — SO15 (docs/cleanroom/13-postiz-social-studio.md): reusable signatures and RSS / Atom feeds that turn a
 * new article into a DRAFT. A feed never asks for approval and never publishes: the owner reviews each draft as usual.
 *
 * Clean-room: written from the RSS 2.0 (https://www.rssboard.org/rss-specification) and Atom (RFC 4287) public
 * specifications only. No code, text or naming from any other social tool.
 *
 * Bounds: 20 signatures and 20 feeds per owner; a feed is read at most every 30 minutes by the timer (or on « Vérifier
 * maintenant », at most once a minute); 1 MB per read; at most 5 drafts per read. When a feed is added, the articles
 * already in it are only remembered, not drafted: only what appears afterwards becomes a draft.
 */
import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { SocialError } from "./social-store.js";
import { blocks, replaceTo, upToLast } from "./htmlscan.js";

type Db = DatabaseSync;
export interface Signature { id: string; name: string; text: string; isDefault: boolean; updatedAt: number }
export interface Feed {
  id: string; name: string; url: string; accounts: string[]; template: string; signatureId: string | null; enabled: boolean;
  lastCheckedAt: number | null; lastError: string | null; drafts: number; createdAt: number;
}
export interface FeedItem { key: string; title: string; link: string; summary: string; published: number | null }
export type FeedFetch = (url: string) => Promise<{ status: number; text: string }>;
export type DraftMaker = (ownerId: string, input: { title: string; text: string; link?: string; accounts?: string[] }) => { id: string };

export const MAX_SIGNATURES = 20, MAX_FEEDS = 20, MAX_DRAFTS_PER_READ = 5, FEED_EVERY_MS = 30 * 60_000, MANUAL_GAP_MS = 60_000;
export const DEFAULT_TEMPLATE = "{title}\n\n{summary}\n\n{link}";
const MAX_BYTES = 1_000_000, MAX_SEEN = 500;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

const text = (v: unknown, max: number, what: string, required = false): string => {
  if (v === undefined || v === null) { if (required) throw new SocialError(400, `${what} is required.`); return ""; }
  if (typeof v !== "string") throw new SocialError(400, `${what} must be text.`);
  const s = v.trim();
  if (required && !s) throw new SocialError(400, `${what} is required.`);
  if (s.length > max) throw new SocialError(413, `${what} is too long (${max} characters at most).`);
  return s;
};
const j = <T>(s: string | null | undefined, d: T): T => { try { return s ? (JSON.parse(s) as T) : d; } catch { return d; } };

// ── RSS 2.0 / Atom reading (no XML library: only the few elements a draft needs) ──────────────────────────────────────
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#[0-9]{1,7}|[a-z]{2,6});/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}
const cdata = (s: string) => replaceTo(s, "]]>", /<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
/** Plain text from an element's content: CDATA unwrapped, tags removed, entities decoded, spaces collapsed. */
export function plain(s: string): string {
  const once = decodeEntities(replaceTo(cdata(s), ">", /<[^>]*>/g, " "));
  // Feeds often escape their HTML (&lt;p&gt;): one more pass removes the tags that decoding revealed.
  return decodeEntities(replaceTo(once, ">", /<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
function inner(block: string, tag: string): string | null {
  return blocks(block, new RegExp(`<(${tag})(?=[\\s>])`), { tag: true }).next().value?.body ?? null;
}
function atomLink(block: string): string {
  const links = [...upToLast(block, ">").matchAll(/<link\b([^>]*?)\/?>/gi)].map((m) => m[1]);
  const attr = (a: string, n: string) => new RegExp(`\\b${n}\\s*=\\s*("([^"]*)"|'([^']*)')`, "i").exec(a)?.slice(2).find((x) => x !== undefined) ?? "";
  const alt = links.find((a) => !/\brel\s*=/.test(a) || /\brel\s*=\s*["']alternate["']/i.test(a));
  return decodeEntities(attr(alt ?? links[0] ?? "", "href"));
}
const safeLink = (s: string) => (/^https?:\/\/[^\s"<>]{1,2000}$/i.test(s) ? s : "");
const shorten = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : s);

/** The articles of an RSS 2.0 or Atom document, newest first as the feed lists them. Unknown formats give []. */
export function parseFeed(xml: string): FeedItem[] {
  const isAtom = /<feed\b[^>]*>/i.test(upToLast(xml, ">")) && !/<rss\b/i.test(xml);
  const articles = [...blocks(xml, isAtom ? /<(entry)\b/ : /<(item)\b/, { tag: true })].map((b) => b.body);
  return articles.slice(0, 100).map((b) => {
    const title = shorten(plain(inner(b, "title") ?? ""), 300);
    const link = safeLink(isAtom ? atomLink(b) : plain(inner(b, "link") ?? ""));
    const summary = shorten(plain(inner(b, isAtom ? "summary" : "description") ?? inner(b, "content") ?? ""), 600);
    const id = plain(inner(b, isAtom ? "id" : "guid") ?? "");
    const date = plain(inner(b, isAtom ? "updated" : "pubDate") ?? inner(b, "published") ?? "");
    const t = date ? Date.parse(date) : NaN;
    return { key: (id || link || title).slice(0, 500), title, link, summary, published: Number.isFinite(t) ? t : null };
  }).filter((i) => i.key && (i.title || i.link));
}

/** The draft's text: {title}, {link} and {summary} replaced, then the signature on its own paragraph. */
export function fillTemplate(template: string, item: FeedItem, signature = ""): string {
  const body = (template || DEFAULT_TEMPLATE).replace(/\{(title|link|summary)\}/g, (_m, k: "title" | "link" | "summary") => item[k]);
  const out = body.replace(/\n{3,}/g, "\n\n").trim();
  return signature ? `${out}\n\n${signature}` : out;
}

// ── Storage and the reader ────────────────────────────────────────────────────────────────────────────────────────────
export function createSocialFeeds(db: Db, deps: { fetch: FeedFetch; draft: DraftMaker; accountIds: (ownerId: string) => string[]; clock?: () => number }) {
  const clock = deps.clock ?? Date.now;
  // Own tables, created here like other module tables (workflow_runs…). Not prefixed social_: that prefix is reserved for
  // the V46 publishing schema, which the migration lineage guard compares exactly (migrations/046-unified-social-schema.ts).
  db.exec(`
    CREATE TABLE IF NOT EXISTS post_signatures (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, text TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS post_signatures_owner ON post_signatures(owner_id);
    CREATE TABLE IF NOT EXISTS rss_feeds (
      id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, name TEXT NOT NULL, url TEXT NOT NULL, accounts TEXT NOT NULL DEFAULT '[]',
      template TEXT NOT NULL, signature_id TEXT, enabled INTEGER NOT NULL DEFAULT 1, last_checked_at INTEGER, last_error TEXT,
      drafts INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(owner_id, url));
    CREATE TABLE IF NOT EXISTS rss_feed_seen (
      feed_id TEXT NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE, item_key TEXT NOT NULL, seen_at INTEGER NOT NULL,
      PRIMARY KEY(feed_id, item_key));`);
  const all = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).all(...p) as T[];
  const get = <T>(sql: string, ...p: (string | number | null)[]) => db.prepare(sql).get(...p) as T | undefined;
  const run = (sql: string, ...p: (string | number | null)[]) => db.prepare(sql).run(...p);

  type SigRow = { id: string; owner_id: string; name: string; text: string; is_default: number; updated_at: number };
  type FeedRow = { id: string; owner_id: string; name: string; url: string; accounts: string; template: string; signature_id: string | null; enabled: number; last_checked_at: number | null; last_error: string | null; drafts: number; created_at: number };
  const sig = (r: SigRow): Signature => ({ id: r.id, name: r.name, text: r.text, isDefault: !!r.is_default, updatedAt: r.updated_at });
  const feed = (r: FeedRow): Feed => ({ id: r.id, name: r.name, url: r.url, accounts: j<string[]>(r.accounts, []), template: r.template, signatureId: r.signature_id, enabled: !!r.enabled, lastCheckedAt: r.last_checked_at, lastError: r.last_error, drafts: r.drafts, createdAt: r.created_at });
  const id = (v: string) => { if (!ID.test(v)) throw new SocialError(404, "Not found."); return v; };

  const signatures = {
    list: (ownerId: string) => all<SigRow>("SELECT * FROM post_signatures WHERE owner_id = ? ORDER BY is_default DESC, name", ownerId).map(sig),
    one(ownerId: string, sid: string) { const r = get<SigRow>("SELECT * FROM post_signatures WHERE owner_id = ? AND id = ?", ownerId, id(sid)); if (!r) throw new SocialError(404, "Signature not found."); return sig(r); },
    save(ownerId: string, input: Record<string, unknown>, sid?: string) {
      if (sid) signatures.one(ownerId, sid); // someone else's id is a 404 before anything about the content
      const name = text(input.name, 80, "The name", true), body = text(input.text, 2000, "The signature", true);
      const isDefault = input.isDefault === true;
      const t = clock();
      if (sid) {
        run("UPDATE post_signatures SET name = ?, text = ?, updated_at = ? WHERE owner_id = ? AND id = ?", name, body, t, ownerId, sid);
      } else {
        if ((get<{ n: number }>("SELECT COUNT(*) AS n FROM post_signatures WHERE owner_id = ?", ownerId)?.n ?? 0) >= MAX_SIGNATURES) throw new SocialError(409, `${MAX_SIGNATURES} signatures at most.`, "limit");
        sid = "sg_" + randomUUID().replace(/-/g, "").slice(0, 20);
        run("INSERT INTO post_signatures (id, owner_id, name, text, is_default, created_at, updated_at) VALUES (?,?,?,?,0,?,?)", sid, ownerId, name, body, t, t);
      }
      if (input.isDefault !== undefined) {
        if (isDefault) run("UPDATE post_signatures SET is_default = 0 WHERE owner_id = ?", ownerId);
        run("UPDATE post_signatures SET is_default = ? WHERE owner_id = ? AND id = ?", isDefault ? 1 : 0, ownerId, sid);
      }
      return signatures.one(ownerId, sid);
    },
    remove(ownerId: string, sid: string) {
      signatures.one(ownerId, sid);
      run("UPDATE rss_feeds SET signature_id = NULL WHERE owner_id = ? AND signature_id = ?", ownerId, sid);
      run("DELETE FROM post_signatures WHERE owner_id = ? AND id = ?", ownerId, sid);
    },
  };

  const cleanAccounts = (ownerId: string, v: unknown): string[] => {
    if (v === undefined || v === null) return [];
    if (!Array.isArray(v) || v.length > 30) throw new SocialError(400, "Accounts must be a list (30 at most).");
    const mine = new Set(deps.accountIds(ownerId));
    return [...new Set(v.filter((x): x is string => typeof x === "string" && mine.has(x)))];
  };
  const cleanUrl = (v: unknown) => {
    const u = text(v, 2000, "The feed address", true);
    let url: URL;
    try { url = new URL(u); } catch { throw new SocialError(400, "The feed address is not a web address.", "bad_url"); }
    if (url.protocol !== "https:" && url.protocol !== "http:") throw new SocialError(400, "The feed address must start with https:// or http://.", "bad_url");
    if (url.username || url.password) throw new SocialError(400, "The feed address must not contain a user name or password.", "bad_url");
    return url.toString();
  };

  const feeds = {
    list: (ownerId: string) => all<FeedRow>("SELECT * FROM rss_feeds WHERE owner_id = ? ORDER BY created_at", ownerId).map(feed),
    one(ownerId: string, fid: string) { const r = get<FeedRow>("SELECT * FROM rss_feeds WHERE owner_id = ? AND id = ?", ownerId, id(fid)); if (!r) throw new SocialError(404, "Feed not found."); return feed(r); },
    /** Adds a feed after reading it once: what it already lists is remembered, so only later articles become drafts. */
    async add(ownerId: string, input: Record<string, unknown>) {
      const url = cleanUrl(input.url);
      if ((get<{ n: number }>("SELECT COUNT(*) AS n FROM rss_feeds WHERE owner_id = ?", ownerId)?.n ?? 0) >= MAX_FEEDS) throw new SocialError(409, `${MAX_FEEDS} feeds at most.`, "limit");
      if (get("SELECT 1 FROM rss_feeds WHERE owner_id = ? AND url = ?", ownerId, url)) throw new SocialError(409, "This feed is already followed.", "duplicate");
      const items = await read(url);
      const signatureId = input.signatureId ? signatures.one(ownerId, String(input.signatureId)).id : null;
      const fid = "fd_" + randomUUID().replace(/-/g, "").slice(0, 20), t = clock();
      const name = text(input.name, 80, "The name") || shortName(url);
      run("INSERT INTO rss_feeds (id, owner_id, name, url, accounts, template, signature_id, enabled, last_checked_at, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)",
        fid, ownerId, name, url, JSON.stringify(cleanAccounts(ownerId, input.accounts)), text(input.template, 2000, "The model") || DEFAULT_TEMPLATE, signatureId, t, t);
      remember(fid, items.map((i) => i.key), t);
      return { feed: feeds.one(ownerId, fid), found: items.length };
    },
    update(ownerId: string, fid: string, input: Record<string, unknown>) {
      const f = feeds.one(ownerId, fid);
      const name = input.name !== undefined ? text(input.name, 80, "The name", true) : f.name;
      const template = input.template !== undefined ? text(input.template, 2000, "The model") || DEFAULT_TEMPLATE : f.template;
      const accounts = input.accounts !== undefined ? cleanAccounts(ownerId, input.accounts) : f.accounts;
      const signatureId = input.signatureId === undefined ? f.signatureId : input.signatureId ? signatures.one(ownerId, String(input.signatureId)).id : null;
      const enabled = input.enabled === undefined ? f.enabled : input.enabled === true;
      run("UPDATE rss_feeds SET name = ?, template = ?, accounts = ?, signature_id = ?, enabled = ? WHERE owner_id = ? AND id = ?",
        name, template, JSON.stringify(accounts), signatureId, enabled ? 1 : 0, ownerId, fid);
      return feeds.one(ownerId, fid);
    },
    remove(ownerId: string, fid: string) { feeds.one(ownerId, fid); run("DELETE FROM rss_feeds WHERE owner_id = ? AND id = ?", ownerId, fid); },
    /** « Vérifier maintenant »: at most once a minute per feed. */
    async checkNow(ownerId: string, fid: string) {
      const f = feeds.one(ownerId, fid);
      if (f.lastCheckedAt && clock() - f.lastCheckedAt < MANUAL_GAP_MS) throw new SocialError(409, "This feed was read less than a minute ago.", "too_soon");
      return check(ownerId, f);
    },
  };

  function shortName(url: string) { try { return new URL(url).hostname.replace(/^www\./, "").slice(0, 80); } catch { return "Flux"; } }
  async function read(url: string): Promise<FeedItem[]> {
    let r: { status: number; text: string };
    try { r = await deps.fetch(url); } catch (e) { throw new SocialError(502, `The feed could not be read: ${e instanceof Error ? e.message : String(e)}`.slice(0, 300), "feed_unreachable"); }
    if (r.status < 200 || r.status >= 300) throw new SocialError(502, `The feed answered ${r.status}.`, "feed_unreachable");
    if (r.text.length > MAX_BYTES) throw new SocialError(413, "The feed is larger than 1 MB.", "feed_too_large");
    if (!/<(rss|feed|rdf:RDF)\b/i.test(r.text)) throw new SocialError(400, "This address is not an RSS or Atom feed.", "not_a_feed");
    return parseFeed(r.text);
  }
  function remember(fid: string, keys: string[], t: number) {
    for (const k of keys) run("INSERT OR IGNORE INTO rss_feed_seen (feed_id, item_key, seen_at) VALUES (?,?,?)", fid, k, t);
    // Keep the newest MAX_SEEN keys: an article that falls out of the feed and comes back much later is drafted again.
    run(`DELETE FROM rss_feed_seen WHERE feed_id = ? AND item_key NOT IN (SELECT item_key FROM rss_feed_seen WHERE feed_id = ? ORDER BY seen_at DESC LIMIT ${MAX_SEEN})`, fid, fid);
  }
  /** Reads one feed and drafts its new articles (oldest first, 5 at most; the rest wait for the next read). */
  async function check(ownerId: string, f: Feed): Promise<{ drafts: string[]; pending: number }> {
    const t = clock();
    let items: FeedItem[];
    try { items = await read(f.url); }
    catch (e) {
      run("UPDATE rss_feeds SET last_checked_at = ?, last_error = ? WHERE id = ?", t, e instanceof Error ? e.message.slice(0, 300) : "error", f.id);
      throw e;
    }
    const seen = new Set(all<{ item_key: string }>("SELECT item_key FROM rss_feed_seen WHERE feed_id = ?", f.id).map((r) => r.item_key));
    const fresh = items.filter((i) => !seen.has(i.key)).reverse();
    const signature = f.signatureId ? (get<{ text: string }>("SELECT text FROM post_signatures WHERE owner_id = ? AND id = ?", ownerId, f.signatureId)?.text ?? "") : "";
    const mine = new Set(deps.accountIds(ownerId));
    const drafts: string[] = [];
    for (const item of fresh.slice(0, MAX_DRAFTS_PER_READ)) {
      const post = deps.draft(ownerId, { title: item.title || shortName(f.url), text: fillTemplate(f.template, item, signature), ...(item.link ? { link: item.link } : {}), accounts: f.accounts.filter((a) => mine.has(a)) });
      remember(f.id, [item.key], clock());
      drafts.push(post.id);
    }
    run("UPDATE rss_feeds SET last_checked_at = ?, last_error = NULL, drafts = drafts + ? WHERE id = ?", t, drafts.length, f.id);
    return { drafts, pending: Math.max(0, fresh.length - drafts.length) };
  }
  /** The timer's pass: every enabled feed not read for 30 minutes, one after the other. Errors stay on the feed. */
  async function tick() {
    const due = all<FeedRow>("SELECT * FROM rss_feeds WHERE enabled = 1 AND (last_checked_at IS NULL OR last_checked_at <= ?) ORDER BY last_checked_at LIMIT 50", clock() - FEED_EVERY_MS);
    for (const r of due) { try { await check(r.owner_id, feed(r)); } catch { /* kept in last_error */ } }
  }
  return { signatures, feeds, tick, check };
}
