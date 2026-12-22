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
Object.assign(process.env, { DATA_DIR: dir, DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-outside-pages", NO_SCHEDULER: "1", COMPUTER: "browser" });
after(() => rmSync(dir, { recursive: true, force: true }));

const { htmlToMarkdown } = await import("../src/agent/webfetchmd.js");
const { judgePage } = await import("../src/agent/livecheck.js");
const { htmlToText } = await import("../src/webreading.js");
const { extractSeoTags } = await import("../src/seotags.js");
const { parsePreview } = await import("../src/linkpreview.js");
const { publishedDate } = await import("../src/researchsignals.js");
const { watchedText } = await import("../src/scheduler.js");

const N = 1_000_000, SITE = "https://exemple.fr/";
/** Openings that nothing closes, alone or repeated inside one tag. */
const UNITS = ["<", "<!--", "<script>", "<script ", "<style>", "<title>", "<title ", "<h1>", "<h1 ", "<p>", "<b>", "<i>", "<li>", "<pre>", "<br ", "<a ", "<a href=\"x\">", "<a href=\"x\" ", "<img ", "<img alt=\"x\" ", "<meta ", "<meta name=\"date\" ", "<link ", "<html", "<head>", "<time ", " ", "\n", "a"];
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
});
