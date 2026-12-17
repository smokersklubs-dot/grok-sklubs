// The download page (/telecharger, DownloadPage.tsx, DownloadPlatforms.tsx) offers only what GET /api/downloads
// lists (lib/downloads.ts): the right file first for each system, nothing for iPhone, no other way to install unless
// the server lists it; the page never hides content until a scroll (public.css), and with Playwright the gallery
// page shows every platform (the five systems and the web app) with a real link, honestly says when a file is
// missing, and fits a 390 px phone.
//
//   SKLUBOT_REQUIRE_BROWSER=1 npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import { allFiles, filesFor, installFor, mbOf } from "../src/lib/downloads.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const REL = "https://github.com/smokersklubs-dot/grok-sklubs/releases";
const desk = (os, kind, v = "1.2.0") => { const name = `Sklubot-${v}-${os === "windows" ? "win" : os}.${kind}`; return { name, url: `${REL}/download/desktop-v${v}/${name}`, os, kind, size: 120_000_000, version: v, sha256Url: `${REL}/download/desktop-v${v}/SHA256SUMS.txt`, notesUrl: `${REL}/tag/desktop-v${v}` }; };
const DATA = {
  android: { name: "sklubot-android-1.2.0.apk", url: `${REL}/download/app-v1.2.0/sklubot-android-1.2.0.apk`, size: 75_000_000, version: "1.2.0" },
  desktop: [desk("windows", "zip"), desk("windows", "exe"), desk("mac", "zip"), desk("mac", "dmg"), desk("linux", "AppImage"), desk("linux", "rpm"), desk("linux", "deb")],
  releasesUrl: REL,
};

test("each system's installer comes first, then its other files", () => {
  assert.deepEqual(filesFor(DATA, "windows").map((f) => f.kind), ["exe", "zip"]);
  assert.deepEqual(filesFor(DATA, "mac").map((f) => f.kind), ["dmg", "zip"]);
  assert.deepEqual(filesFor(DATA, "linux").map((f) => f.kind), ["deb", "rpm", "AppImage"]);
  assert.deepEqual(filesFor(DATA, "android").map((f) => [f.kind, f.name]), [["apk", "sklubot-android-1.2.0.apk"]]);
  assert.equal(filesFor(DATA, "windows")[0].sha256Url, `${REL}/download/desktop-v1.2.0/SHA256SUMS.txt`);
  assert.equal(allFiles(DATA).length, 8);
});

test("nothing is made up: no iPhone file, no legacy WebView, no file while loading or on failure", () => {
  assert.deepEqual(filesFor(DATA, "ios"), []);
  assert.deepEqual(filesFor(DATA, null), []);
  assert.deepEqual(filesFor(undefined, "windows"), []);
  assert.deepEqual(filesFor(null, "mac"), []);
  assert.deepEqual(filesFor({ ...DATA, android: { url: "/download/sklubot.apk", size: 9, legacy: true } }, "android"), []);
  assert.deepEqual(filesFor({ ...DATA, desktop: DATA.desktop.filter((f) => f.os !== "mac") }, "mac"), []);
});

test("other ways to install are only the ones the server lists, for their system", () => {
  assert.deepEqual(installFor(DATA, "windows"), []);
  const data = { ...DATA, install: [{ os: "windows", method: "winget", command: "winget install Sklubot" }, { os: "mac", method: "Homebrew", command: "brew install --cask sklubot" }, { os: "linux", method: "", command: "x" }, { os: "linux", method: "apt", command: "  " }] };
  assert.deepEqual(installFor(data, "windows").map((m) => m.method), ["winget"]);
  assert.deepEqual(installFor(data, "mac").map((m) => m.method), ["Homebrew"]);
  assert.deepEqual(installFor(data, "linux"), [], "an empty method or command is not shown");
  assert.deepEqual(installFor(data, "ios"), []);
});

test("sizes read like the systems show them (decimal megabytes, at least 1)", () => {
  assert.equal(mbOf(121_905_599), 122);
  assert.equal(mbOf(10), 1);
});

test("public pages never keep a section invisible until it scrolls into view", () => {
  const css = readFileSync(join(ROOT, "src/styles/public.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const waiting = css.match(/\.ln-reveal:not\(\.is-in\)\s*\{([^}]*)\}/)?.[1] ?? "";
  assert.ok(waiting, "the waiting state of .ln-reveal is defined");
  assert.doesNotMatch(waiting, /opacity|visibility|display/, "a card waiting for the scroll stays visible (full-page captures, crawlers, print)");
  const chrome = readFileSync(join(ROOT, "src/components/PublicChrome.tsx"), "utf8");
  assert.match(chrome, /setTimeout\(settle/, "useReveal settles every card after a while");
  assert.match(chrome, /beforeprint/, "and before printing");
});

let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }

test("the page in a browser: every system, real links, honest gaps, no sideways scroll at 390 px", { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed"), timeout: 180_000 }, async () => {
  const { createServer } = await import("vite");
  const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  let browser;
  try {
    browser = await chromium.launch();
    for (const [w, q] of [[1440, "os=windows"], [390, "os=mac&theme=dark&lang=en"], [390, "os=ios"], [1440, "os=linux&empty=1"]]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, locale: "fr-FR" });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(`${base}?dev=gallery&embed=1&section=download&${q}`, { waitUntil: "networkidle" });
      await page.waitForSelector("#os-windows");
      // useReveal settles every card after 2.5 s, then the fade-in runs: wait for the revealed
      // state instead of sampling mid-reveal on a fast machine (still fails if it never settles).
      await page.waitForFunction(() => [...document.querySelectorAll(".ln-reveal")].every((e) => Number(getComputedStyle(e).opacity) >= 0.99), undefined, { timeout: 15_000 });
      const r = await page.evaluate(() => ({
        cards: [...document.querySelectorAll(".dlp-grid > li")].map((li) => li.id),
        links: [...document.querySelectorAll(".dlp-grid a[download]")].map((a) => [a.closest(".dlp-os").id, a.getAttribute("download"), a.getAttribute("href")]),
        hero: document.querySelector(".dlp-go")?.getAttribute("href") ?? null,
        honest: document.querySelectorAll(".dlp-grid .dlp-honest").length,
        dead: [...document.querySelectorAll(".dlp a")].filter((a) => !a.getAttribute("href") || a.getAttribute("href") === "#").length,
        hidden: [...document.querySelectorAll(".ln-reveal")].filter((e) => Number(getComputedStyle(e).opacity) < 0.99).length,
        sw: document.documentElement.scrollWidth, vw: innerWidth,
      }));
      const label = `${w}px ${q}`;
      assert.deepEqual(errors, [], label);
      assert.equal(r.cards.length, 6, label);
      assert.equal(r.dead, 0, `${label}: a link that leads nowhere`);
      assert.equal(r.hidden, 0, `${label}: a section is invisible until scrolled`);
      assert.ok(r.sw <= r.vw, `${label}: scrolls sideways (${r.sw} > ${r.vw})`);
      for (const [card, name, href] of r.links) {
        const os = card.replace("os-", "");
        const want = { windows: /-win\.(exe|zip)$/, mac: /-mac\.(dmg|zip)$/, linux: /-linux\.(deb|rpm|AppImage)$/, android: /^sklubot-android-.*\.apk$/ }[os];
        assert.ok(want && want.test(name), `${label}: ${name} offered on the ${os} card`);
        assert.ok(href.endsWith(`/${name}`), `${label}: ${name} links to ${href}`);
      }
      if (q.includes("empty")) { assert.equal(r.links.length, 0); assert.equal(r.honest, 4, "each system without a file says so"); assert.equal(r.hero, null); }
      else if (q.includes("ios")) { assert.equal(r.hero, null, "no download button for iPhone"); assert.ok(r.links.length >= 7); }
      else {
        assert.ok(r.links.length >= 7, label);
        assert.match(r.hero, q.includes("windows") ? /-win\.exe$/ : /-mac\.dmg$/, `${label}: the big button downloads this system's installer`);
      }
      await ctx.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});
