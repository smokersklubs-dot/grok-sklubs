/**
 * Source pills under an answer (sweep reports: « une pastille par source, nom du site + icône »): every web address the
 * answer relies on — the sources its search tools returned (`sources`) AND every link written in its text — one pill per
 * address, named after the site (« lemonde.fr »), in the order they appear, at most MAX_PILLS (then « +N »). The icon
 * comes from the server (GET /api/favicon?host=…, server favicon.ts), never from the site itself; without one, a neutral
 * globe. Our own code.
 */
export const MAX_PILLS = 8;
export interface Pill { url: string; site: string; title?: string }

/** The site's name for a pill: its host without « www. », or null for anything that is not an http(s) address. */
export function siteOf(url: string): string | null {
  try { const u = new URL(url); return /^https?:$/.test(u.protocol) && u.hostname && !u.username ? u.hostname.toLowerCase().replace(/^www\./, "") : null; } catch { return null; }
}

/** The http(s) addresses written in a Markdown text: [words](address), <address> and bare ones; code is skipped. */
export function linksIn(text: string): string[] {
  const plain = text.replace(/```[\s\S]*?```/g, " ").replace(/`[^`\n]*`/g, " ");
  const out: string[] = [];
  for (const m of plain.matchAll(/\]\((https?:\/\/[^\s)]+)\)|<(https?:\/\/[^\s>]+)>|(https?:\/\/[^\s<>()\[\]"'`]+)/gi)) {
    const raw = (m[1] ?? m[2] ?? m[3]).replace(/[.,;:!?»”’]+$/u, "");
    out.push(raw);
  }
  return out;
}

/** Pills for an answer: its sources first, then its links; one per address (the same page twice is one pill). */
export function answerPills(sources: { url: string; title?: string }[] | undefined, text: string): { pills: Pill[]; more: number } {
  const seen = new Set<string>();
  const all: Pill[] = [];
  const add = (url: string, title?: string) => {
    const site = siteOf(url);
    if (!site) return;
    const key = url.replace(/#.*$/, "").replace(/\/$/, "");
    if (seen.has(key)) return;
    seen.add(key);
    all.push({ url, site, title });
  };
  for (const s of sources ?? []) add(s.url, s.title);
  for (const l of linksIn(text)) add(l);
  return { pills: all.slice(0, MAX_PILLS), more: Math.max(0, all.length - MAX_PILLS) };
}

/** The server's address for a site's icon (never the site's own). */
export const faviconUrl = (site: string) => `/api/favicon?host=${encodeURIComponent(site)}`;
