import type { Hono } from "hono";
import { guardedFetch } from "./net.js";
import { blocks, dropTags, replaceBlocks, replaceTo } from "./htmlscan.js";
import { RateWindow } from "./hardening.js";

import { bots } from "./store.js";
import { publishedDate } from "./researchsignals.js";
import { refusalText } from "./apierrors.js";

const searches = new RateWindow(12, 60000);
const budget = new RateWindow(35, 60000);
export function registerReader(api: Hono<any>) {
  api.post("/bots/:id/workspace/web/search", async (c) => {
    const user = c.get("user");
    const bot = bots.owned(user.id, c.req.param("id"));
    if (!bot || bot.kind !== "agent" || bot.hidden) return c.json({ error: refusalText(c, "Bot not found.") }, 404);
    if (bot.disabledTools.includes("web")) return c.json({ error: refusalText(c, "Web search is turned off for this bot.") }, 403);
    const body = await c.req.json().catch(() => null);
    const query = typeof body?.query === "string" ? body.query.trim() : "";
    if (!query || query.length > 400) return c.json({ error: refusalText(c, "Enter a search of 1 to 400 characters.") }, 400);
    if (searches.over(user.id)) return c.json({ error: refusalText(c, "Too many searches. Try again in a minute.") }, 429);
    c.header("Cache-Control", "no-store");
    const { runChain, searchProviders } = await import("./providers.js");
    const providers = searchProviders().filter((p) => p.tier !== "paid");
    try {
      const outcome = await runChain("web search", providers, { query }, {
        bot, signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(25000)]),
      });
      const results = (outcome.result ?? []).filter((result) => {
        try {
          const u = new URL(result.url);
          return ["https:", "http:"].includes(u.protocol) && !u.username && !u.password;
        } catch { return false; }
      }).slice(0, 8);
      return c.json({ query, results, provider: outcome.servedBy });
    } catch {
      return c.json({ error: refusalText(c, "The search was interrupted.") }, 503);
    }
  });
  api.post("/workspace/web/read", async (c) => {
    if (budget.over(c.get("user").id)) return c.json({ error: refusalText(c, "Too many reads. Try again in a minute.") }, 429);
    const body = await c.req.json().catch(() => null);
    try {
      c.header("Cache-Control", "no-store");
      return c.json(await readPublicPage(String(body?.url ?? ""), c.req.raw.signal));
    } catch (err) {
      if (err instanceof ReaderError) return c.json({ error: refusalText(c, err.message) }, err.status);
      return c.json({ error: refusalText(c, "Could not read it. Check the address, or open the site on the bot's desktop.") }, 400);
    }
  });
}

class ReaderError extends Error {
  constructor(message: string, readonly status: 400 | 403 | 422) { super(message); }
}

export async function readPublicPage(rawUrl: string, parent: AbortSignal, allowed?: (url: URL) => boolean) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(15000)]);
  let url = new URL(rawUrl);

  for (let hop = 0; hop < 6; hop++) {
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.href.length > 3000)
      throw new ReaderError("Adresse web invalide.", 400);
    if (allowed && !allowed(url)) throw new ReaderError("Adresse non autorisée.", 403);
    const res = await guardedFetch(url, {
      signal,
      redirect: "manual",
      headers: { accept: "text/html,text/plain", "user-agent": "Sklubot reader" },
    });
    const to = res.headers.get("location");
    if ([301, 302, 303, 307, 308].includes(res.status) && to) {
      await res.body?.cancel();
      url = new URL(to, url);
      continue;
    }
    const type = res.headers.get("content-type") ?? "";
    if (!res.ok || !/^text\/(html|plain)/i.test(type)) {
      await res.body?.cancel();
      throw new ReaderError("Cette page nécessite le navigateur interactif.", 422);
    }
    const reader = res.body?.getReader();
    if (!reader) throw Error();
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      while (size < 512000) {
        const v = await reader.read();
        if (v.done) break;
        const part = v.value.subarray(0, 512000 - size);
        chunks.push(Buffer.from(part));
        size += part.length;
      }
    } finally {
      await reader.cancel();
      reader.releaseLock();
    }
    const raw = Buffer.concat(chunks).toString("utf8");
    const links: { label: string; url: string }[] = [];
    if (type.includes("html"))
      for (const { parts: [address], body: inside } of blocks(raw, /<(a)\b/, {
        tag: /<a\b[^>]{0,1600}?\bhref=["']([^"']{1,3000})["'][^>]*>/, min: 1, fits: (b) => b.length <= 800,
      })) {
        try {
          const href = new URL(address.replaceAll("&amp;", "&"), url),
            label = htmlToText(inside).slice(0, 100);
          if (
            label &&
            ["http:", "https:"].includes(href.protocol) &&
            !href.username &&
            !href.password &&
            !links.some((l) => l.url === href.href)
          )
            links.push({ label, url: href.href });
        } catch {
          /* invalid link */
        }
        if (links.length >= 24) break;
      }

    return {
      url: url.href,
      title: htmlToText(blocks(raw, /<(title)/, { tag: true, min: 1, fits: (b) => b.length <= 300 }).next().value?.body ?? url.hostname),
      text: (type.includes("html") ? htmlToText(raw) : raw).slice(0, 45000),
      links,
      /** L87: the publication date the page declares (deep research time window), when it declares one. */
      published: type.includes("html") ? publishedDate(raw) : undefined,
    };
  }
  throw new ReaderError('Trop de redirections.', 400);
}

/** Crude but dependable HTML → text: enough for a model to read an article or a docs page. */
export function htmlToText(html: string): string {
  const read = replaceBlocks(html, /<(script|style|noscript|svg|template)/, " ");
  return dropTags(replaceTo(read, ">", /<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n"))
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*/g, "\n\n")
    .trim();
}
