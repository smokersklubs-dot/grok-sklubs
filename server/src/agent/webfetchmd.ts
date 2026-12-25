import { dropComments, dropTags, replaceBlocks, replaceTags, replaceTo } from "../htmlscan.js"; import { firstText } from "../textdecode.js";

/**
 * L75 — web_fetch reads a page as Markdown when it can (agent-browser audit, "read": `Accept: text/markdown`, `.md`,
 * `llms.txt`; our own code):
 *  - the request says it prefers Markdown (`Accept: text/markdown, text/html;q=0.9, …`): a site that serves Markdown
 *    (content negotiation, e.g. docs sites behind Cloudflare's "Markdown for agents") answers with it, kept as is;
 *  - an HTML page is turned into light Markdown (headings, links, lists, emphasis, code) instead of flat text, so the bot
 *    sees the structure and the link addresses;
 *  - `llms: true` reads the site's /llms.txt first (the proposal at https://llmstxt.org: a Markdown index of the site
 *    for language models, at the root), then the page; a page's own Markdown copy (the same address + ".md", also from
 *    llmstxt.org) is tried first with `markdown_copy: true`.
 */
export const MARKDOWN_ACCEPT = "text/markdown, text/x-markdown;q=0.95, text/html;q=0.9, text/plain;q=0.8, */*;q=0.5";

/** Whether an answer is Markdown (by its type, or a text answer to a ".md" / llms.txt address). */
export const isMarkdown = (type: string, url = "") => /markdown/i.test(type) || (/text\/plain/i.test(type) && /(\.md|\/llms(-full)?\.txt)(\?|#|$)/i.test(url));

/** "https://www.Example.com/login" → "example.com". Empty when there is no usable host. */
export function siteHost(site: string): string {
  const s = site.trim();
  if (!s) return "";
  try { return new URL(/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : `https://${s}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return ""; }
}
/** Library paths as the bot writes them ("~/files/x", "/root/files/x" or "x") → path inside the library. */
export const libraryPath = (p: string) => p.trim().replace(/^(~|\/root)\/files\//, "").replace(/^\.\//, "");
/** A vault item may only go to its own site: the host in front, or one of its subdomains. */
export const sameSite = (here: string, wanted: string) => here === wanted || here.endsWith("." + wanted);
export const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,64}$/;
/** Headers a bot may not set on a request that carries a secret (they would change where or how it goes). */
export const FORBIDDEN_HEADERS = new Set(["host", "cookie", "content-length", "connection", "transfer-encoding", "proxy-authorization", "te", "upgrade", "keep-alive"]);
export const allowHttp = () => process.env.ALLOW_PRIVATE_FETCH === "1" || process.env.ALLOW_PRIVATE_FETCH === "true";

/** The site's llms.txt address for a page address. */
export const llmsTxtOf = (url: string) => { try { return new URL("/llms.txt", url).toString(); } catch { return ""; } };
/** The page's own Markdown copy address (llmstxt.org: the page's address + ".md"; "index.html.md" for a folder). */
export function markdownCopyOf(url: string): string {
  try {
    const u = new URL(url);
    if (/\.md$/i.test(u.pathname)) return "";
    u.pathname = u.pathname.endsWith("/") ? `${u.pathname}index.html.md` : `${u.pathname}.md`;
    u.hash = "";
    return u.toString();
  } catch { return ""; }
}

const decode = (s: string) => s.replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n) || 32)).replace(/&amp;/g, "&");
const flat = (s: string) => decode(dropTags(s)).replace(/\s+/g, " ").trim();

/** Light HTML → Markdown: enough structure for a model (headings, links with addresses, lists, emphasis, code, quotes). */
export function htmlToMarkdown(html: string, base = ""): string {
  const abs = (href: string) => { try { return base ? new URL(decode(href), base).toString() : decode(href); } catch { return decode(href); } };
  let s = replaceBlocks(dropComments(html, ""), /<(script|style|noscript|svg|template|head|iframe)/, " ");
  s = replaceBlocks(s, /<(nav|footer)\b/, (b) => (b.all.length > 4000 ? " " : b.all));
  // Code first, so what is inside is kept as written.
  const code: string[] = [];
  s = replaceBlocks(s, /<(pre)/, ({ body }) => { code.push(decode(dropTags(body, ""))); return `\n\n\u0000${code.length - 1}\u0000\n\n`; }, { tag: true });
  s = replaceBlocks(s, /<(code)/, ({ body }) => `\`${flat(body)}\``, { tag: true });
  s = replaceBlocks(s, /<(h[1-6])/, ({ name, body }) => `\n\n${"#".repeat(Number(name[1]))} ${flat(body)}\n\n`, { tag: true });
  s = replaceBlocks(s, /<(a)\b/, ({ parts: [href], body }) => {
    const text = flat(body);
    if (!text) return " ";
    return /^(javascript:|#)/i.test(href) ? text : `[${text.replace(/[[\]]/g, "")}](${abs(href)})`;
  }, { tag: /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/ });
  s = replaceBlocks(s, /<(strong|b)\b/, ({ body }) => { const t = flat(body); return t ? `**${t}**` : " "; }, { tag: true });
  s = replaceBlocks(s, /<(em|i)\b/, ({ body }) => { const t = flat(body); return t ? `*${t}*` : " "; }, { tag: true });
  s = replaceTo(s, ">", /<li[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "");
  s = replaceBlocks(s, /<(blockquote)/, ({ body }) => `\n\n> ${flat(body)}\n\n`, { tag: true });
  s = replaceTags(s, /<img\b/, /<img\b[^>]*alt\s*=\s*["']([^"']+)["'][^>]*>/, ([, alt]) => ` [image: ${decode(alt)}] `);
  s = s.replace(/<(br)\s*\/?>/gi, "\n").replace(/<\/(p|div|section|article|tr|ul|ol|table|header|main|h[1-6])>/gi, "\n\n").replace(/<\/t[dh]>/gi, " | ");
  s = decode(dropTags(s));
  s = s.split("\n").map((l) => l.replace(/[ \t]+/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => `\`\`\`\n${code[Number(i)].replace(/(?<!\n)\n+$/, "")}\n\`\`\``);
}

type Get = (url: string, accept: string) => Promise<Response>;
/** A text answer of at most 60 000 characters, or null (not found, not text, an error). */
async function textOf(get: Get, url: string): Promise<{ url: string; type: string; text: string } | null> {
  if (!url) return null;
  try {
    const r = await get(url, MARKDOWN_ACCEPT);
    const type = r.headers.get("content-type") ?? "";
    if (!r.ok || !/text|markdown/i.test(type) || /html/i.test(type)) { await r.body?.cancel().catch(() => undefined); return null; }
    return { url: r.url || url, type, text: (await firstText(r, 200_000)).slice(0, 60_000) };
  } catch { return null; }
}
/** What web_fetch reads before (or instead of) the page: the site's llms.txt, the page's own Markdown copy. */
export async function markdownExtras(url: string, a: { llms?: unknown; markdown_copy?: unknown }, get: Get): Promise<{ prefix: string; copy: { url: string; text: string } | null }> {
  const llms = a.llms === true ? await textOf(get, llmsTxtOf(url)) : null;
  const copy = a.markdown_copy === true ? await textOf(get, markdownCopyOf(url)) : null;
  const prefix = a.llms === true ? (llms ? `llms.txt of this site (${llms.url}):\n${llms.text.slice(0, 12_000)}\n\n---\n\n` : "This site has no llms.txt.\n\n") : "";
  return { prefix, copy: copy && isMarkdown(copy.type, copy.url) ? copy : null };
}
