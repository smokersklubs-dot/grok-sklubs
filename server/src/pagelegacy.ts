import { q } from "./db.js";
import { tags } from "./htmlscan.js";
import { PAGE_FONTS, PAGE_IMAGES, pageFiles, STRICT_CDNS } from "./pagefiles.js";
import { currentHtml } from "./pagestore.js";
import { now } from "./store.js";

/**
 * S3 — the stricter page policy (pagefiles.ts pageCsp) without breaking a page silently.
 *
 * New rule: scripts and styles only inline, from the page's own files, from Sklubot's libraries (/runtime/…) or from
 * cdnjs; pictures only from its files, data:, blob: or Wikimedia Commons. So a page's script can no longer send what a
 * visitor typed to another server inside the address of a picture or a script.
 *
 * A page published before this rule that loads something the rule now refuses (jsDelivr, unpkg, a picture from another
 * site) is LEGACY: it is written down once (the first start with this code, `page_legacy_scan`) and keeps the former
 * policy, so it still works; its entry in Settings → Pages says so, and the owner applies the strict policy when the page
 * has been redone (POST /api/pages/:token/strict). Artifacts were already strict: never legacy. New pages never are.
 * When a bot publishes or edits a strict page with outside sources, its tool result says what will be blocked.
 */
q.run(`CREATE TABLE IF NOT EXISTS page_legacy_csp (
  bot_id TEXT NOT NULL REFERENCES bots(id) ON DELETE CASCADE, path TEXT NOT NULL, hosts TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY (bot_id, path)
)`);
q.run("CREATE TABLE IF NOT EXISTS page_legacy_scan (id INTEGER PRIMARY KEY CHECK (id = 1), done_at INTEGER NOT NULL)");

const ALLOWED = new Set<string>([...STRICT_CDNS, ...PAGE_FONTS, ...PAGE_IMAGES].map((u) => new URL(u).host));
// Addresses a browser loads by itself: src/poster/srcset/data of media and scripts, <link href> (style sheets, icons,
// preloads), CSS url() and @import, and ES module imports. Plain links (<a href>) are navigation, not loads.
const LOADS = /<(?:script|img|source|video|audio|track|iframe|embed|object|input|image|use)\b/;
const PATTERNS: [RegExp | null, RegExp][] = [ // [the beginning of the tag it is read in, the address]
  [LOADS, /<(?:script|img|source|video|audio|track|iframe|embed|object|input|image|use)\b[^>]*?\s(?:src|poster|data|href|xlink:href)\s*=\s*(?:["']\s*)?(https?:)?\/\/([^/"'\s>?#]+)/gi],
  [null, /\ssrcset\s*=\s*["'][^"']*?(https?:)?\/\/([^/"'\s,?#]+)/gi],
  [/<link\b/, /<link\b[^>]*?\shref\s*=\s*(?:["']\s*)?(https?:)?\/\/([^/"'\s>?#]+)/gi],
  [null, /url\(\s*(?:["']\s*)?(https?:)?\/\/([^/"'\s)?#]+)/gi],
  [null, /@import\s+["'](https?:)?\/\/([^/"'\s?#]+)/gi],
  [null, /\b(?:from|import)\s*(?:\(\s*)?["'](https?:)?\/\/([^/"'\s?#]+)/gi],
];
/** The outside hosts a page (HTML and its text files) loads that the strict policy refuses, sorted, without duplicates. */
export function blockedHosts(texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const [open, re] of PATTERNS) for (const m of open ? tags(t, open, re) : t.matchAll(re)) { const h = m[2].toLowerCase(); if (!ALLOWED.has(h)) out.add(h); }
  return [...out].sort();
}

export const legacyPages = {
  get: (botId: string, path: string): string[] | null => { const r = q.get<{ hosts: string }>("SELECT hosts FROM page_legacy_csp WHERE bot_id = ? AND path = ?", botId, path); try { return r ? (JSON.parse(r.hosts) as string[]) : null; } catch { return []; } },
  mark: (botId: string, path: string, hosts: string[]) => q.run("INSERT OR IGNORE INTO page_legacy_csp (bot_id, path, hosts, created_at) VALUES (?, ?, ?, ?)", botId, path, JSON.stringify(hosts.slice(0, 20)), now()),
  /** The owner applies the strict policy: true when the page was legacy. */
  clear: (botId: string, path: string) => Number(q.run("DELETE FROM page_legacy_csp WHERE bot_id = ? AND path = ?", botId, path).changes) > 0,
};

/** One look at every page as it is now; `force` for tests (it normally runs once, ever). The number marked legacy. */
export function scanLegacyPages(force = false): number {
  if (!force && q.get("SELECT 1 FROM page_legacy_scan WHERE id = 1")) return 0;
  let n = 0;
  for (const p of q.all<{ bot_id: string; path: string; user_id: string }>("SELECT bot_id, path, user_id FROM pages WHERE path NOT LIKE 'artifacts/%'")) {
    const html = currentHtml({ botId: p.bot_id, path: p.path, userId: p.user_id }) ?? "";
    const hosts = blockedHosts([html, ...pageFiles.list(p.bot_id, p.path).map((f) => f.content)]);
    if (hosts.length) { legacyPages.mark(p.bot_id, p.path, hosts); n++; }
  }
  q.run("INSERT OR REPLACE INTO page_legacy_scan (id, done_at) VALUES (1, ?)", now());
  return n;
}
try { scanLegacyPages(); } catch (err) { console.error("[pages] legacy scan:", (err as Error).message); }

/** For a bot's tool result: what the strict policy will block in the page it just saved (empty for a legacy page). */
export function blockedSourcesNote(botId: string, path: string, html: string, files: { content: string }[]): string {
  if (path.startsWith("pages/") && legacyPages.get(botId, path)) return "";
  const hosts = blockedHosts([html, ...files.map((f) => f.content)]);
  if (!hosts.length) return "";
  return `\n\nBlocked by the page rules, so these will not load: ${hosts.slice(0, 8).join(", ")}. Scripts and styles may come only from the page itself, its own files, Sklubot's libraries (for example /runtime/mermaid@12.3.0/mermaid.min.js) or https://cdnjs.cloudflare.com; pictures only from its own files, data: URLs or Wikimedia Commons (photo_search). Replace them with page_edit.`;
}
