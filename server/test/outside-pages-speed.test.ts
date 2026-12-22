// What reads a page, a feed or a letter written by someone else runs on the server's only thread: a page made to be read
// again from each of its openings held everyone for seconds at 100 KB, for minutes at 1 MB (measured on 22 December 2026).
// Every such reader, on one megabyte of each odd page: well under a second. Same results as before: htmlscan.test.ts.
//
//   cd server && npx tsx --test test/outside-pages-speed.test.ts
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sklubot-outside-pages-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-outside-pages", NO_SCHEDULER: "1", COMPUTER: "browser" });
after(() => rmSync(dir, { recursive: true, force: true }));

const { htmlToMarkdown } = await import("../src/agent/webfetchmd.js");
const { judgePage } = await import("../src/agent/livecheck.js");
const { htmlToText } = await import("../src/webreading.js");
const { extractSeoTags } = await import("../src/seotags.js");
const { parsePreview } = await import("../src/linkpreview.js");
const { publishedDate } = await import("../src/researchsignals.js");
const { watchedText } = await import("../src/scheduler.js");
const { htmlText, looksMarketing, checkClaims, kindsOf } = await import("../src/claimcheck.js");
const { parseFeed } = await import("../src/social-feeds.js");
const { html2text } = await import("../src/native/tools.js");
const { parseSubtitleText } = await import("../src/studiosubtitleparse.js");
const { staticFindings } = await import("../src/pagecheck.js");
const { commonsImages, withCommonsCredits } = await import("../src/commonsphotos.js");
const { standaloneHtml, a4Html } = await import("../src/pageextras.js");
const { pageParts, lostParts } = await import("../src/pagekeep.js");
const { blockedHosts } = await import("../src/pagelegacy.js");
const { cdnProblems } = await import("../src/cdnintegrity.js");

const N = 1_000_000, SITE = "https://exemple.fr/";
/** Openings that nothing closes, alone or repeated inside one tag. */
const UNITS = ["<", "<!--", "<script>", "<script ", "<style>", "<title>", "<title ", "<h1>", "<h1 ", "<p>", "<b>", "<i>", "<li>", "<pre>", "<br ", "<a ", "<a href=\"x\">", "<a href=\"x\" ", "<img ", "<img alt=\"x\" ", "<meta ", "<meta name=\"date\" ", "<link ", "<html", "<head>", "<time ", " ", "\n", "a", "1 ", "<![CDATA[", "<item>", "<item ", "<svg>", "url(", "url( ", "url('a'", "rgb(", "/*", "<script src=\"a.js\">", "<script src=\"a.js\" ", "<source src=\"a", " srcset=\"", "from ", "<aside data-sklubot-credits>", "</body>"];
const quick = (readers: Record<string, (page: string) => unknown>) => {
  for (const [who, read] of Object.entries(readers)) test(`${who} is quick whatever the page is made of`, () => {
    for (const unit of UNITS) for (const end of ["", ">"]) {
      const page = unit.repeat(Math.ceil(N / unit.length)) + end, from = performance.now();
      read(page);
      const ms = performance.now() - from;
      assert.ok(ms < 1_000, `${JSON.stringify(unit)} : ${Math.round(ms)} ms`);
    }
  });
};

quick({
  "web_fetch (Markdown)": (p) => htmlToMarkdown(p, SITE),
  "web_fetch (tags of the page)": (p) => extractSeoTags(p, SITE),
  "the reader": htmlToText,
  "a watched page": watchedText,
  "a link's preview": (p) => parsePreview(p, SITE),
  "the check of a delivered page": (p) => judgePage(SITE, 200, "text/html", p),
  "a page's publication date": publishedDate,
  "a letter shown to the bot": html2text,
  "a feed": (p) => parseFeed(`<rss>${p}`),
  "subtitles": (p) => { try { parseSubtitleText(`00:01,000 --> 00:02,000\n${p}`); } catch { /* no cue in them */ } },
  "the check of claims": (p) => { looksMarketing(p); checkClaims(htmlText(p), [{ id: "1", text: "10 000 clients", category: "figure" }]); },
  "the static check of a page": (p) => staticFindings(p, [{ path: "a.css", content: p }]),
  "the photo credits": (p) => { commonsImages(p); void withCommonsCredits({ id: "b", userId: "u", name: "B" }, p); },
  "the single-file copy": (p) => standaloneHtml(p, [{ file: "a.js", content: "1" }]),
  "the A4 sheet": (p) => a4Html(`<style>${p}</style>`, [], "Imprimer"),
  "the parts of a page": pageParts,
  "what a new version lost": (p) => lostParts(p, `${p.slice(N / 2)}.`),
  "the outside hosts of a page": (p) => blockedHosts([p]),
  "the fingerprints of outside files": cdnProblems,
});

// ── The same results as the expressions these readers used ──
const random = ((seed) => (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; })(20261222);
const made = (of: string[], most: number) => { let s = ""; for (let k = 1 + random(most); k > 0; k--) s += of[random(of.length)]; return s; };

test("the addresses of a style sheet are put inline as before", () => {
  const files = [{ file: "a.png", content: "A" }, { file: "b c.png", content: "B" }];
  const inline = (ref: string) => { const f = files.find((x) => x.file === ref); return f && `url("data:image/png;base64,${Buffer.from(f.content).toString("base64")}")`; };
  for (let n = 0; n < 20_000; n++) {
    const css = made(["url(", "url( ", ")", " )", "'", "\"", "a.png", "b c.png", "a.png)", "'a.png'", "\"b c.png\"", " ", "\n", "x", "(", "url('a.png')", ";"], 12);
    assert.equal(standaloneHtml(`<style>${css}</style>`, files), `<style>${css.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, _q, ref: string) => inline(ref) ?? all)}</style>`, JSON.stringify(css));
  }
});

test("the texts a new version lost are those that are nowhere in it", () => {
  let lost = 0;
  for (let n = 0; n < 5_000; n++) {
    const text = () => made(["un ", "un ", "deux ", "deux ", "troisieme ", "quatrieme "], 9) + "un mot assez long pour compter".slice(random(20));
    const page = (k: number) => Array.from({ length: random(k) }, () => `<p>${text()}</p>`), before = page(6), after = [...page(9), ...before.filter(() => random(3))].join(random(2) ? "" : "\n");
    const words = ` ${after.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim()} `, texts = before.map((p) => p.slice(3, -4).replace(/\s+/g, " ").trim()).filter((t) => t.length >= 30);
    const want = [...new Set(texts)].filter((t) => !words.includes(` ${t} `));
    assert.deepEqual(lostParts(before.join(""), after).map((p) => p.text), want, `${before.join("")}\n${after}`);
    lost += want.length;
  }
  assert.ok(lost > 1_000);
});

test("the figures a text claims are found where they were", () => {
  const old = /(?<![\p{L}\p{N}])(\+ ?|plus de |over )?\d[\d .,]*\s?(clients?|ventes?|m)(?![\p{L}\p{N}])/iu;
  for (let n = 0; n < 20_000; n++) {
    const s = made(["1", "2 ", "10", " ", ", ", ".", "clients", " clients ", "m", "a", "²", "plus de ", "over ", "+", "+ ", "\t", "%"], 10);
    assert.equal(kindsOf(s).includes("figure"), old.test(s) || /\d+(?:[.,]\d+)?\s?%/u.test(s), JSON.stringify(s));
  }
});
