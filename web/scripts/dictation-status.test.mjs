// Mode dictée: the microphone touched before the bot's voice status came back (web/src/lib/dictation.ts), in Chromium
// with the real hook and Chromium's fake microphone. A browser without its own recognition (Chrome or Firefox on iOS)
// must wait for the status and record through the server, not say « unavailable »; a failed status is not kept.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try {
    browser = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

// A browser without its own speech recognition, the real hook rendered by React.
const HTML = `<!doctype html><meta charset="utf-8"><div id="root"></div><script type="module">
window.SpeechRecognition = undefined; window.webkitSpeechRecognition = undefined;
import React from "react";
import { createRoot } from "react-dom/client";
import * as dict from "/src/lib/dictation";
const out = { unavailable: 0, errors: [], state: "idle", start: null };
function Probe({ botId }) {
  const d = dict.useDictation(botId, "fr-FR", () => {}, (m) => out.errors.push(m), () => { out.unavailable++; });
  out.state = d.state; out.start = d.start; out.cancel = d.cancel;
  return null;
}
window.__d = { out, dict, render: (botId) => createRoot(document.querySelector("#root")).render(React.createElement(Probe, { botId })) };
</script>`;

async function openPage(answers) {
  const ctx = await browser.newContext({ permissions: ["microphone"] });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let asked = 0;
  await page.route("**/api/bots/*/voice", async (route) => {
    const a = answers[Math.min(asked++, answers.length - 1)];
    await new Promise((r) => setTimeout(r, a.delay ?? 0));
    if (a.fail) await route.fulfill({ status: 500, json: { error: "down" } });
    else await route.fulfill({ json: { status: { mode: "browser", dictation: true } } });
  });
  const url = `${base}dictation-status.html`;
  const body = await server.transformIndexHtml("/dictation-status.html", HTML);
  await page.route(url, (route) => route.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.waitForFunction(() => window.__d);
  return { page, ctx, errors, asked: () => asked };
}

test("dictation touched before the voice status arrives waits for it and records through the server", { skip }, async () => {
  const { page, ctx, errors } = await openPage([{ delay: 600 }]);
  try {
    await page.evaluate(() => window.__d.render("early"));
    await page.waitForFunction(() => window.__d.out.start);
    await page.evaluate(() => window.__d.out.start());
    await page.waitForFunction(() => window.__d.out.state === "recording", null, { timeout: 5000 });
    assert.equal(await page.evaluate(() => window.__d.out.unavailable), 0, "not « unavailable »");
    await page.evaluate(() => window.__d.out.cancel());
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a failed voice status is not kept: the next request asks the server again", { skip }, async () => {
  const { page, ctx, errors, asked } = await openPage([{ fail: true }, {}]);
  try {
    const r = await page.evaluate(async () => [await window.__d.dict.botVoiceStatus("flaky"), await window.__d.dict.botVoiceStatus("flaky")]);
    assert.equal(r[0], null);
    assert.deepEqual(r[1], { mode: "browser", dictation: true });
    assert.equal(asked(), 2);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
