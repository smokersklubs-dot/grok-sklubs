import { closeSync, readSync } from "node:fs";
import type { Context, Hono } from "hono";
import { listFiles, openLibraryFile, saveFile } from "./computer.js";
import { config } from "./config.js";
import { checkFiles, FILE_EXT, pageFiles, PageFileError } from "./pagefiles.js";
import { body } from "./routeinput.js";
import { audit, bots, pages, type BotRecord, type PageRecord, type UserRecord } from "./store.js";
import { refusalText, refusalVars } from "./apierrors.js";

/**
 * Bot sites (v1): a bot publishes a folder of its library — `sites/<slug>/index.html` plus its text
 * sibling files — as a hosted page through the existing pages system (same serving, versions and
 * visibility rules as page_publish), with publish/unpublish controls. The sloping boundary is
 * honest: v1 serves the published bundle (front + files); a dynamic backend with its own database
 * runs on the bot's computer and reaches it through the bot's own tools, not through this server —
 * exposing it publicly needs the separate inbound-proxy design (v2), not a quick proxy hack here.
 *   GET    /bots/:id/sites                        the bot's published sites
 *   POST   /bots/:id/sites { slug, title?, visibility? }   publish sites/<slug>/index.html (+ siblings)
 *   POST   /bots/:id/sites/:token/visibility { visibility: "link"|"private" }
 *   DELETE /bots/:id/sites/:token                 unpublish (the library files stay)
 */
const SLUG = /^[a-z0-9][a-z0-9-]{0,59}$/;
const MAX_HTML = 2_000_000;

function readLibraryText(botId: string, rel: string): string | null {
  try {
    const { fd, size } = openLibraryFile(botId, rel);
    try {
      if (!size || size > MAX_HTML) return null;
      const buf = Buffer.alloc(size);
      let off = 0;
      while (off < size) { const n = readSync(fd, buf, off, size - off, off); if (!n) break; off += n; }
      return buf.subarray(0, off).toString("utf8");
    } finally { closeSync(fd); }
  } catch { return null; }
}

export function registerSiteRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  const ownAgent = (c: Context): BotRecord | null => {
    const b = bots.owned(user(c).id, c.req.param("id") ?? "");
    return b && b.kind === "agent" ? b : null;
  };
  const missing = (c: Context) => c.json({ error: refusalText(c, "That bot does not exist.") }, 404);
  const ownSite = (c: Context, b: BotRecord): PageRecord | null => {
    const page = pages.byToken(c.req.param("token") ?? "", config.publicUrl);
    return page && page.userId === user(c).id && page.botId === b.id && page.path.startsWith("sites/") ? page : null;
  };
  const view = (p: PageRecord) => ({ token: p.token, title: p.title, path: p.path, url: p.url, visibility: p.visibility, createdAt: p.createdAt });

  api.get("/bots/:id/sites", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    return c.json({ sites: pages.list(user(c).id, config.publicUrl).filter((p) => p.botId === b.id && p.path.startsWith("sites/")).map(view) });
  });

  api.post("/bots/:id/sites", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const input = await body(c);
    const slug = String(input.slug ?? "").trim().toLowerCase();
    if (!SLUG.test(slug)) return c.json({ error: refusalText(c, "Give the site a short name (letters, digits, hyphens).") }, 400);
    const html = readLibraryText(b.id, `sites/${slug}/index.html`);
    if (html === null) return c.json({ error: refusalVars(c, "No sites/{slug}/index.html in this bot's library yet — create it with the bot first.", { slug }) }, 400);
    const siblings = listFiles(b.id, `sites/${slug}`)
      .filter((f) => !f.dir && f.name !== "index.html" && (f.name.split(".").pop()?.toLowerCase() ?? "") in FILE_EXT)
      .slice(0, 20)
      .flatMap((f) => {
        const content = readLibraryText(b.id, `sites/${slug}/${f.name}`);
        return content === null ? [] : [{ path: f.name, content }];
      });
    let files;
    try { files = checkFiles(user(c).id, siblings, Buffer.byteLength(html)); }
    catch (e) { return c.json({ error: e instanceof PageFileError ? e.message : "Those files cannot be published." }, 400); }
    const rel = saveFile(b.id, `sites/${slug}/index.html`, html);
    const visibility = input.visibility === "private" ? "private" : "link";
    const existing = pages.forPath(b.id, rel, config.publicUrl);
    if (existing) {
      if (input.title) pages.retitle(existing.token, String(input.title));
      pages.setVisibility(existing.token, visibility);
    }
    const page = existing ?? pages.create(b, String(input.title ?? slug), rel, config.publicUrl, visibility);
    pageFiles.replace(b.id, rel, files);
    audit(user(c).id, "account", `Site published: ${page.title} (${b.name})`, b.id);
    return c.json({ site: view(pages.byToken(page.token, config.publicUrl)!) });
  });

  api.post("/bots/:id/sites/:token/visibility", async (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const page = ownSite(c, b);
    if (!page) return c.json({ error: refusalText(c, "That site does not exist.") }, 404);
    const visibility = String((await body(c)).visibility ?? "");
    if (visibility !== "link" && visibility !== "private") return c.json({ error: refusalText(c, "visibility must be link or private.") }, 400);
    pages.setVisibility(page.token, visibility);
    return c.json({ site: view(pages.byToken(page.token, config.publicUrl)!) });
  });

  api.delete("/bots/:id/sites/:token", (c) => {
    const b = ownAgent(c);
    if (!b) return missing(c);
    const page = ownSite(c, b);
    if (!page) return c.json({ error: refusalText(c, "That site does not exist.") }, 404);
    pages.remove(user(c).id, page.token);
    audit(user(c).id, "account", `Site unpublished: ${page.title} (${b.name})`, b.id);
    return c.json({ ok: true });
  });
}
