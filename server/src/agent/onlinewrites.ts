import { config } from "../config.js";
import { tr } from "../i18n.js";
import { pageFiles } from "../pagefiles.js";
import { currentHtml } from "../pagestore.js";
import { bots, clip, pages, users } from "../store.js";
import { cleanHost } from "../netjournal.js";
import { hostBeforeClick } from "./clickhosts.js";
import type { BuiltinTool } from "./tools.js";

/**
 * Changing what others already see, in a turn that read outside content: what was read may be steering the change, and
 * a visitor sees it at once. Publishing a page already asks then (taintguard.ts CARRIES_FURTHER); so does changing a page
 * anyone with the link can open — before it is saved, with the text before and after on the card. A private page is
 * changed freely. « Toujours » covers that page only.
 */
export interface PageChange { file: string; before: string; after: string }

/** The gate of a tool that changes a saved page (tools.ts `gate`). `path`: where the page is; `changes`: what the call does to it. */
export function pageChangeGate(path: (botId: string, args: Record<string, any>) => string, changes: (args: Record<string, any>, current: (file: string) => string | null) => PageChange[]): NonNullable<BuiltinTool["gate"]> {
  return (args, ctx) => {
    if (!ctx.tainted) return null;
    const rel = path(ctx.botId, args);
    const page = pages.forPath(ctx.botId, rel, config.publicUrl);
    if (!page || page.visibility === "private") return null;
    const loc = users.localeOf(page.userId);
    const list = changes(args, (file) => (file ? pageFiles.get(ctx.botId, rel, file) : currentHtml(page)));
    // Only what differs is shown, each part within its share of the card.
    const room = Math.max(200, Math.floor(7000 / (2 * Math.max(1, list.length))));
    const shown = list.map((c) => { const d = differing(c.before, c.after); return [c.file, tr(loc, "Before: {text}", { text: clip(d.before, room) || "—" }), tr(loc, "After: {text}", { text: clip(d.after, room) || "—" })].filter(Boolean).join("\n"); });
    return {
      key: `page_edit: ${rel.replace(/^.*\//, "").replace(/\.html$/, "")}`, source: "Outside content",
      title: "{bot} has read outside content. Allow it to change “{page}”, a page others can open?", reason: "change “{page}”, a page others can open",
      vars: { page: clip(page.title, 80), changes: clip(shown.join("\n\n"), 8000) }, note: "{changes}",
    };
  };
}

/** The two texts without the lines they share, nor the long beginning and end they have in common. */
function differing(before: string, after: string): { before: string; after: string } {
  const a = before.split("\n"), b = after.split("\n");
  const inA = new Set(a), inB = new Set(b);
  const only = (list: string[], other: Set<string>) => list.filter((l) => !other.has(l)).join("\n").trim();
  let x = only(a, inB), y = only(b, inA);
  if (!x && !y) { x = before.trim(); y = after.trim(); } // the same lines in another order
  let head = 0, tail = 0;
  while (head < Math.min(x.length, y.length) && x[head] === y[head]) head++;
  while (tail < Math.min(x.length, y.length) - head && x[x.length - 1 - tail] === y[y.length - 1 - tail]) tail++;
  const from = head > 80 ? head - 40 : 0, to = tail > 80 ? tail - 40 : 0;
  const cut = (s: string) => `${from ? "… " : ""}${s.slice(from, s.length - to)}${to ? " …" : ""}`;
  return x && y ? { before: cut(x), after: cut(y) } : { before: x, after: y };
}

/** page_edit: one exact piece of text for another. */
export const editChanges = (args: Record<string, any>): PageChange[] =>
  (Array.isArray(args.edits) ? args.edits : []).slice(0, 20).map((e: any) => ({ file: String(args.file ?? ""), before: String(e?.find ?? ""), after: String(e?.replace ?? "") }));

/**
 * site_note_save after outside content: a note about the site being read is part of the work; one about a site this turn
 * neither opened nor was told about would come back to every bot on its next visit there, so it asks.
 */
export function siteNoteElsewhere(turn: { bot: { id: string }; hosts: Set<string> }, site: unknown): string | null {
  const host = cleanHost(/^[a-z][a-z\d+.-]*:\/\//i.test(String(site ?? "")) ? site : `https://${String(site ?? "").trim()}`);
  if (!host) return null; // not a site: the tool says so itself
  const open = hostBeforeClick(turn.bot.id);
  return [...turn.hosts, open].some((h) => h && (h === host || h.endsWith(`.${host}`) || host.endsWith(`.${h}`))) ? null : host;
}
