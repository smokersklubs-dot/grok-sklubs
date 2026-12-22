/**
 * Replies written in Markdown, turned into each messaging service's own formatting (Hermes line 90, OpenClaw I14, nod
 * row 68, DS-Bot row 129 — our own code). Before this, Telegram and Slack showed the raw `**`, `#` and `[label](url)`.
 *
 * Telegram (https://core.telegram.org/bots/api#formatting-options, "HTML style"): parse_mode "HTML" with the tags
 * <b>, <i>, <s>, <code>, <pre>, <pre><code class="language-…">, <a href="…">, <blockquote>. Every <, > and & that is not
 * part of a tag must be written &lt; &gt; &amp; — so the text is escaped FIRST and the tags added after, and nothing the
 * model wrote can become a tag. When Telegram still refuses ("can't parse entities", HTTP 400) the caller sends the plain
 * text instead (telegramout.ts): a reply is never lost to a formatting mistake.
 *
 * Slack (https://docs.slack.dev/messaging/formatting-message-text): mrkdwn — *bold*, _italic_, ~strike~, `code`,
 * ```block```, <url|label>, "> " quotes; &, < and > escaped as &amp; &lt; &gt; outside our own <…|…> links.
 *
 * Images written in Markdown (`![alt](https://…)`) are taken out of the text (their alt text stays) so each service can
 * send them as images (markdownImages). Only http(s) addresses on a public host are kept; anything else stays a link.
 */

import { headingLine } from "./htmlscan.js";

const FENCE = /```([\w#+.-]*)[^\S\n]*\n?([\s\S]*?)```/g;
const INLINE = /`([^`\n]+)`/g;
const SAFE_URL = /^(https?:\/\/|mailto:|tg:\/\/)[^\s"<>]+$/i;

const escHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const escSlack = escHtml; // the same three characters (Slack docs, "Escaping text")
const PH = (i: number) => `\u0000${i}\u0000`;

/** Code first (kept verbatim, escaped), then the rest; `restore` puts the code back. */
function protect(md: string, fence: (lang: string, body: string) => string, inline: (body: string) => string) {
  const kept: string[] = [];
  const keep = (s: string) => { kept.push(s); return PH(kept.length - 1); };
  let text = md.replace(/\r\n/g, "\n").replace(FENCE, (_m, lang: string, body: string) => keep(fence(lang, body.replace(/\n$/, ""))));
  text = text.replace(INLINE, (_m, body: string) => keep(inline(body)));
  return { text, restore: (s: string) => s.replace(/\u0000(\d+)\u0000/g, (_m, i) => kept[Number(i)] ?? "") };
}

const HEADING = headingLine("\\s{0,3}#{1,6}");
/** Line-level Markdown shared by both services: headings, bullets, rules, quotes (quote lines handed to `quote`). */
function lines(text: string, heading: (s: string) => string, quote: (block: string[]) => string): string {
  const out: string[] = [];
  let quoted: string[] = [];
  const flush = () => { if (quoted.length) { out.push(quote(quoted)); quoted = []; } };
  for (const line of text.split("\n")) {
    const q = /^\s{0,3}(?:>|&gt;)\s?(.*)$/.exec(line);
    if (q) { quoted.push(q[1]); continue; }
    flush();
    const h = HEADING.exec(line);
    if (h) { out.push(heading(h[1])); continue; }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push("———"); continue; }
    out.push(line.replace(/^(\s*)[-*+]\s+(?=\S)/, "$1• "));
  }
  flush();
  return out.join("\n");
}

/** Markdown → the HTML Telegram accepts. Always returns well-escaped text; tags only from Markdown we understood. */
export function toTelegramHtml(md: string): string {
  const p = protect(md,
    (lang, body) => (lang ? `<pre><code class="language-${escHtml(lang)}">${escHtml(body)}</code></pre>` : `<pre>${escHtml(body)}</pre>`),
    (body) => `<code>${escHtml(body)}</code>`);
  let t = escHtml(p.text);
  t = lines(t, (s) => `<b>${s}</b>`, (block) => `<blockquote>${block.join("\n")}</blockquote>`);
  t = inlineMarks(t, {
    bold: (s) => `<b>${s}</b>`, italic: (s) => `<i>${s}</i>`, strike: (s) => `<s>${s}</s>`,
    link: (label, url) => `<a href="${url.replace(/"/g, "&quot;")}">${label}</a>`,
  }, true);
  return p.restore(t);
}

/** Markdown → Slack mrkdwn. */
export function toSlackMrkdwn(md: string): string {
  const p = protect(md, (_lang, body) => "```\n" + escSlack(body) + "\n```", (body) => "`" + escSlack(body) + "`");
  // Slack's bold is a single *, so the inline marks go first and a heading only wraps what is left.
  let t = inlineMarks(escSlack(p.text), { bold: (s) => `*${s}*`, italic: (s) => `_${s}_`, strike: (s) => `~${s}~`, link: (label, url) => `<${url}|${label.replace(/[|>]/g, "")}>` }, true);
  t = lines(t, (s) => `*${s.replace(/^\*(.*)\*$/, "$1")}*`, (block) => block.map((l) => `> ${l}`).join("\n"));
  return p.restore(t);
}

interface Marks { bold: (s: string) => string; italic: (s: string) => string; strike: (s: string) => string; link: (label: string, url: string) => string }
/** Inline Markdown on already-escaped text (& is &amp; in URLs, which is what both services want). */
function inlineMarks(t: string, m: Marks, escaped: boolean): string {
  const unesc = (u: string) => (escaped ? u.replace(/&amp;/g, "&") : u);
  // Links first (an image left in the text reads as a link to it), kept aside so the other marks never touch an address.
  const links: string[] = [];
  t = t.replace(/!?\[([^\]\n]{1,300})\]\(([^)\s]{1,2000})\)/g, (all, label: string, url: string) => {
    if (!SAFE_URL.test(unesc(url))) return all;
    links.push(m.link(inlineMarks(label, { ...m, link: (l) => l }, escaped), url));
    return `\u0001${links.length - 1}\u0001`;
  });
  // A bare address is kept aside too (its _ and * are not marks).
  t = t.replace(/\bhttps?:\/\/[^\s<>\u0001]+/g, (u) => { links.push(u); return `\u0001${links.length - 1}\u0001`; });
  t = t.replace(/~~(?=\S)([^~\n]+?)(?<=\S)~~/g, (_a, s: string) => m.strike(s));
  // Single * or _ only around words (snake_case, 2*3*4 and "* item" stay as they are).
  t = t.replace(/(^|[^\w*])\*(?=[^\s*])([^*\n]+?)(?<=[^\s*])\*(?![\w*])/g, (_a, pre: string, s: string) => pre + m.italic(s));
  t = t.replace(/(^|[^\w])_(?=[^\s_])([^_\n]+?)(?<=[^\s_])_(?!\w)/g, (_a, pre: string, s: string) => pre + m.italic(s));
  // Bold after italic: a single * never matches inside ** (Slack's own bold is a single *, which italic would take).
  t = t.replace(/\*\*(?=\S)([^*\n]+?)(?<=\S)\*\*/g, (_a, s: string) => m.bold(s));
  t = t.replace(/(^|[^\w])__(?=\S)([^_\n]+?)(?<=\S)__(?!\w)/g, (_a, pre: string, s: string) => pre + m.bold(s));
  return t.replace(/\u0001(\d+)\u0001/g, (_a, i) => links[Number(i)] ?? "");
}

/** The text a service shows when its formatting is refused: Markdown symbols removed, nothing else changed. */
export function plainText(md: string): string {
  const p = protect(md, (_l, body) => body, (body) => body);
  let t = lines(p.text, (s) => s, (block) => block.map((l) => `“${l}”`).join("\n"));
  t = inlineMarks(t, { bold: (s) => s, italic: (s) => s, strike: (s) => s, link: (label, url) => (label === url ? url : `${label} (${url})`) }, false);
  return p.restore(t);
}

export interface MdImage { alt: string; url: string }
/** Is this an address an image can be fetched from by the service itself (public http(s), no credentials)? */
export function publicImageUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (h === "localhost" || h.endsWith(".local") || h.endsWith(".internal") || /^\[?(::1|fe80:|fc|fd)/.test(h)) return false;
    if (/^\d+\.\d+\.\d+\.\d+$/.test(h) && /^(10|127|0|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(h)) return false;
    return true;
  } catch { return false; }
}

/** `![alt](url)` images taken out of a reply (at most `max`): the text keeps the alt words. Code is left alone. */
export function markdownImages(md: string, max = 5): { text: string; images: MdImage[] } {
  const images: MdImage[] = [];
  const p = protect(md, (lang, body) => "```" + lang + "\n" + body + "\n```", (body) => "`" + body + "`");
  const text = p.text.replace(/!\[([^\]\n]{0,300})\]\(<?([^)\s>]{1,2000})>?(?:\s+"[^"]*")?\)/g, (all, alt: string, url: string) => {
    if (images.length >= max || !publicImageUrl(url)) return all;
    images.push({ alt: alt.trim(), url });
    return alt.trim() ? `[${alt.trim()}]` : "";
  });
  return { text: p.restore(text).replace(/\n{3,}/g, "\n\n").trim(), images };
}
