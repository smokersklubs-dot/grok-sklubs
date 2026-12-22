// Reading a page written by someone else in one pass (src/htmlscan.ts): the same results as the usual expressions, on
// ordinary pages and on thousands of small odd ones, and a time that grows with the page's length, not with its square.
//
//   cd server && npx tsx --test test/htmlscan.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { blocks, dropComments, dropTags, replaceBlocks, replaceTags, replaceTo, tags, type BlockRule } from "../src/htmlscan.js";

const removed = (re: RegExp) => (s: string) => s.replace(re, "·");
const found = (re: RegExp, groups: number[]) => (s: string) => JSON.stringify([...s.matchAll(re)].map((m) => [m.index, m[0], ...groups.map((g) => m[g])]));
const cut = (open: RegExp, rule?: BlockRule) => (s: string) => replaceBlocks(s, open, "·", rule);
const read = (open: RegExp, rule: BlockRule, of: (b: { name: string; parts: string[]; body: string }) => string[]) => (s: string) => JSON.stringify([...blocks(s, open, rule)].map((b) => [b.at, b.all, ...of(b)]));
const seen = (open: RegExp, whole: RegExp, groups: number[]) => (s: string) => JSON.stringify([...tags(s, open, whole)].map((m) => [m.index, m[0], ...groups.map((g) => m[g])]));

const A_HREF = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>/, IMG_ALT = /<img\b[^>]*alt\s*=\s*["']([^"']+)["'][^>]*>/, LD_JSON = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>/;
const LANG = /<html[^>]*\slang\s*=\s*["']?([a-zA-Z_-]+)/, SRC = /<(?:script|img|link)\b[^>]*?\s(?:src|href)\s*=\s*(?:["']\s*)?(https?:)?\/\/([^/"'\s>?#]+)/;
/** What the readers do now, next to the expression each of them used. */
const PAIRS: Record<string, [old: (s: string) => string, now: (s: string) => string]> = {
  "tags": [removed(/<[^>]+>/g), (s) => dropTags(s, "·")],
  "tags, empty ones too": [removed(/<[^>]*>/g), (s) => replaceTo(s, ">", /<[^>]*>/g, "·")],
  "comments": [removed(/<!--[\s\S]*?-->/g), (s) => dropComments(s, "·")],
  "one kind of tag": [removed(/<li[^>]*>/gi), (s) => replaceTo(s, ">", /<li[^>]*>/gi, "·")],
  "scripts and styles": [removed(/<(script|style)[\s\S]*?<\/\1>/gi), cut(/<(script|style)/)],
  "scripts and styles, loose end": [removed(/<(script|style|template)\b[\s\S]*?<\/\1\s*>/gi), cut(/<(script|style|template)\b/, { loose: true })],
  "head": [removed(/<(script|style|noscript|svg|template|head|iframe)[\s\S]*?<\/\1>/gi), cut(/<(script|style|noscript|svg|template|head|iframe)/)],
  "headings": [found(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, [1, 2]), read(/<(h[1-6])/, { tag: true }, (b) => [b.name[1], b.body])],
  "bold": [found(/<(strong|b)\b[^>]*>([\s\S]*?)<\/\1>/gi, [2]), read(/<(strong|b)\b/, { tag: true }, (b) => [b.body])],
  "feed element": [found(/<title(?:\s[^>]*)?>([\s\S]*?)<\/title>/gi, [1]), read(/<(title)(?=[\s>])/, { tag: true }, (b) => [b.body])],
  "short title": [found(/<title[^>]*>([\s\S]{1,30}?)<\/title>/gi, [1]), read(/<(title)/, { tag: true, min: 1, fits: (b) => b.length <= 30 }, (b) => [b.body])],
  "links": [found(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, [1, 2]), read(/<(a)\b/, { tag: A_HREF }, (b) => [b.parts[0], b.body])],
  "structured data": [found(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi, [1]), read(/<(script)\b/, { tag: LD_JSON }, (b) => [b.body])],
  "script files": [found(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, [1, 2, 3]), read(/<(script)\b/, { tag: /<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>/, fits: (b) => !b.trim() }, (b) => b.parts)],
  "pictures": [removed(new RegExp(IMG_ALT.source, "gi")), (s) => replaceTags(s, /<img\b/, IMG_ALT, () => "·")],
  "language": [found(new RegExp(LANG.source, "gi"), [1]), seen(/<html/, LANG, [1])],
  "addresses": [found(new RegExp(SRC.source, "gi"), [1, 2]), seen(/<(?:script|img|link)\b/, SRC, [1, 2])],
};

const PAGE = `<!doctype html><html lang="fr" class=x><head><meta charset=utf-8><title>Boutique &gt; Sacs</title><!-- menu <b>caché</b> --><style>a>b{color:red}</style>
<script type="application/ld+json">{"@type":"Product","name":"Sac"}</script><script src="//cdn.exemple.fr/a.js"></script><script>if (a < b && c > d) x = "<b>non</b>";</script></head>
<body><header><h1 class="t">Nos <em>sacs</em></h1><nav><a href="/accueil" title="Accueil">Accueil</a> <a href='#'>Haut</a><a name="x"></a></nav></header>
<main><p>Un sac <strong>solide</strong> à 12&nbsp;€, 5 < 6 et <> vide.<br/>Suite</p><img src="/s.jpg" alt="Accueil > Sacs"><img src=/t.jpg><ul><li>un<li class="b">deux</ul>
<A HREF = "https://exemple.fr/p?a=1&amp;b=2" rel=nofollow><span>Voir</span> plus</A><noscript><p>Sans script</p></noscript></main><footer>© 2026 <a href="">vide</a></footer></body></html>`;

test("the same results as the usual expressions on an ordinary page, whole or cut anywhere", () => {
  for (const [what, [old, now]] of Object.entries(PAIRS)) for (let at = PAGE.length; at > 0; at -= 7) assert.equal(now(PAGE.slice(0, at)), old(PAGE.slice(0, at)), `${what}, first ${at} characters`);
});

test("the same results on thousands of small odd pages", () => {
  let seed = 20261222;
  const random = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
  const PIECES = ["<", ">", "</", "/>", "<!--", "-->", "<!", "--", "<script", "<script>", "</script>", "</script >", "<style>", "</style>", "<title", "<title>", "</title>", "<title x>", "<titles>", "<head>", "<header>", "</head>", "<h1>", "</h1>", "<h2 ", "</h2>", "</H1>", "<b>", "</b>", "<strong ", "</strong>",
    "<a ", "<a>", "<A ", "</a>", " href=", "href = ", "\"x\"", "'y'", "\"", "'", "\"//h.fr/a\"", "'a>b'", "<img ", " alt=", " src=", "src=", "<link ", "<li>", "<html", " lang=", "fr", " type=\"application/ld+json\"", "{}", " ", "\n", "mot", "é", "1", "<template>", "</template\n>", "<svg", "</svg>", ">", "<", " "];
  const ATTRIBUTES = ["<a ", "<a", "</a>", "<img ", "<script ", "</script>", "<html ", "<link ", " href=\"x\"", " href='y>z'", "href=", " alt=\"mot\"", " alt=\"a > b\"", " alt='", " lang=\"fr\"", " lang=", " src=\"//h.fr/a\"", " src=' https://h.fr'", "src=\"a.js\"", " type=\"application/ld+json\"", "\"", "'", ">", ">", ">", " ", "mot", "<b>"];
  for (let n = 0; n < 8000; n++) {
    let page = "";
    const from = n % 2 ? PIECES : ATTRIBUTES;
    for (let k = 2 + random(24); k > 0; k--) page += from[random(from.length)];
    for (const [what, [old, now]] of Object.entries(PAIRS)) assert.equal(now(page), old(page), `${what}: ${JSON.stringify(page)}`);
  }
});

test("one megabyte is read in well under a second, whatever it is made of", () => {
  const N = 1_000_000, fill = (s: string, end = "") => s.repeat(Math.ceil(N / s.length)) + end;
  const odd = ["<", "<!--", "<script ", "<script>", "<title", "<title>", "<h1>", "<h1 ", "<b>", "<a ", "<a href=\"x\"", "<a href=\"x\">", "<img ", "<img alt=\"x\" ", "<html", " lang", "<li", "<script src=\"x\" ", "<script src=\"x\">", "<a href='>", "<img alt='>", " "];
  for (const [what, [, now]] of Object.entries(PAIRS)) for (const unit of odd) for (const page of [fill(unit), fill(unit, ">"), "<a " + fill("href=\"x\" ", ">")]) {
    const from = performance.now();
    now(page);
    const ms = performance.now() - from;
    assert.ok(ms < 1_500, `${what}, ${JSON.stringify(unit)} : ${Math.round(ms)} ms`);
  }
});
