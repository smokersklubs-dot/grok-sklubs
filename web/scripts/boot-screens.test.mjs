// What shows before the app does. On a phone the code takes seconds to arrive: index.html itself draws a neutral first
// screen (the logo on the theme's background), kept until the account is known. And a server that does not answer is
// said as such, and tried again: it is not « signed out », nor « sign-ups are closed ».
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/boot-screens.test.mjs
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const index = readFileSync(join(ROOT, "index.html"), "utf8");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

test("index.html: the first screen needs nothing else, sells nothing, and adds no script", () => {
  const root = index.match(/<div id="root">([\s\S]*?)<\/div>\s*<script type="module"/)?.[1] ?? "";
  assert.match(root, /class="boot first-screen"/);
  assert.doesNotMatch(root, /<script|<img|\son\w+=|url\((?!#)/, "no request, no handler (the page's security policy)");
  assert.equal(root.replace(/<[^>]*>/g, "").trim(), "", "the same page serves the connected app and the shared pages: a logo, no words");
  assert.equal([...index.matchAll(/<script/g)].length, 2, "the theme script and the app");
  const shown = readFileSync(join(ROOT, "src/components/BootScreen.tsx"), "utf8");
  for (const d of root.matchAll(/ d="([^"]+)"/g)) assert.ok(shown.includes(d[1]), "the app goes on with the same logo");
});

for (const [name, viewport] of [["ordinateur", { width: 1280, height: 800 }], ["téléphone", { width: 390, height: 664 }]]) for (const theme of ["light", "dark"]) {
  test(`before the code arrives: the logo, centred, on the theme's background (${name}, ${theme})`, { skip, timeout: 30_000 }, async () => {
    const page = await browser.newPage({ viewport, colorScheme: theme });
    try {
      await page.route("**/*", (r) => (r.request().resourceType() === "document" ? r.fulfill({ contentType: "text/html", body: index }) : r.abort()));
      await page.goto("http://first.screen/");
      const s = await page.evaluate(() => {
        const box = document.querySelector("#root .first-screen"), logo = box?.querySelector("svg");
        if (!logo) return null;
        const r = logo.getBoundingClientRect();
        return { w: r.width, dx: Math.abs(r.x + r.width / 2 - innerWidth / 2), dy: Math.abs(r.y + r.height / 2 - innerHeight / 2), bg: getComputedStyle(box).backgroundColor, h: box.getBoundingClientRect().height, sideways: document.documentElement.scrollWidth > innerWidth };
      });
      assert.ok(s, "something shows");
      assert.ok(s.w >= 48 && s.dx < 12 && s.dy < 12, JSON.stringify(s));
      assert.equal(s.bg, theme === "dark" ? "rgb(18, 17, 21)" : "rgb(247, 244, 240)", "the same colours as the theme-color above it");
      assert.equal(s.sideways, false);
    } finally { await page.close(); }
  });
}

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module">
const timeout = AbortSignal.timeout.bind(AbortSignal);
AbortSignal.timeout = (ms) => { window.__deadline = ms; return timeout(Math.min(ms, 400)); };
import("/src/store.ts").then(({ useStore }) => {
  window.__seen = [useStore.getState().boot];
  useStore.subscribe((s, p) => { if (s.boot !== p.boot) window.__seen.push(s.boot); });
  window.__store = useStore;
});
</script></body></html>`;

/** Each answer of /api/me in turn (the last one repeats): a status and a body, or nothing at all. */
async function boot(answers) {
  const ctx = await browser.newContext({ locale: "fr-FR" });
  const page = await ctx.newPage();
  let asked = 0;
  await page.route("**/api/**", async (r) => {
    if (new URL(r.request().url()).pathname !== "/api/me") return r.fulfill({ status: 404, json: { error: "test" } });
    const a = answers[Math.min(asked++, answers.length - 1)];
    if (a === "silence") return;
    if (a === "offline") return r.abort("internetdisconnected");
    return typeof a.body === "string" ? r.fulfill({ status: a.status, contentType: "text/html", body: a.body }) : r.fulfill({ status: a.status ?? 200, json: a.body });
  });
  const url = `${base}boot-screens.html`;
  const body = await server.transformIndexHtml("/boot-screens.html", HTML);
  await page.route(url, (r) => r.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.waitForFunction(() => window.__store, null, { timeout: 40_000 });
  await page.evaluate(() => { void window.__store.getState().init(); });
  const until = (state) => page.waitForFunction((s) => window.__store.getState().boot === s, state, { timeout: 10_000 });
  return { page, ctx, until, asked: () => asked, seen: () => page.evaluate(() => window.__seen) };
}
const VISITOR = { body: { user: null, signupOpen: true, landing: true } };

for (const [name, down] of [["an error of the server", { status: 502, body: "<h1>502 Bad Gateway</h1>" }], ["no network", "offline"], ["no answer at all", "silence"], ["another page in its place (a hotel's Wi-Fi)", { status: 200, body: "<h1>Welcome</h1>" }]]) {
  test(`${name}: « unreachable », then the app by itself once the server answers`, { skip, timeout: 60_000 }, async () => {
    const b = await boot([down, VISITOR]);
    try {
      await b.until("signedOut");
      assert.deepEqual(await b.seen(), ["loading", "unreachable", "signedOut"], "never signed out in between");
      assert.equal(await b.page.evaluate(() => window.__store.getState().signupOpen), true, "what the server says, not a default");
      assert.equal(b.asked(), 2);
      const deadline = await b.page.evaluate(() => window.__deadline);
      assert.ok(deadline >= 5_000 && deadline <= 20_000, `a deadline on the request: ${deadline}`);
    } finally { await b.ctx.close(); }
  });
}

test("a real refusal is still « signed out », and the tries are spaced out", { skip, timeout: 60_000 }, async () => {
  const refused = await boot([{ status: 403, body: { error: "no" } }]);
  try {
    await refused.until("signedOut");
    assert.deepEqual(await refused.seen(), ["loading", "signedOut"]);
  } finally { await refused.ctx.close(); }
  const down = await boot([{ status: 503, body: "" }]);
  try {
    await down.until("unreachable");
    await down.page.waitForTimeout(7_000);
    assert.ok(down.asked() >= 2 && down.asked() <= 4, `${down.asked()} requests in 7 s`);
    assert.deepEqual(await down.seen(), ["loading", "unreachable"]);
  } finally { await down.ctx.close(); }
});

test("the app and a creation opened alone say that the server is lost, with the texts of the ten languages", () => {
  const read = (p) => readFileSync(join(ROOT, "src/components", p), "utf8");
  assert.match(readFileSync(join(ROOT, "src/App.tsx"), "utf8"), /boot === "unreachable"[^;]*<BootScreen lost/);
  assert.match(read("AppMode.tsx"), /boot === "unreachable"[^;]*<BootScreen lost/);
  assert.match(read("BootScreen.tsx"), /role="status"[\s\S]*details\.serverLost"[\s\S]*details\.serverLostHint"/);
});
