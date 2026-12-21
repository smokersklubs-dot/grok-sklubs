// The full-screen call (CallStage.tsx) and what the bot asks during it: a card is answered with its own buttons, so the
// full screen gives way to the chat when one arrives (the call goes on in its bar) and its state says the bot waits; it
// opens again only when the person asks. And the keyboard stays where the person put it.
// The real CallBar and store in Chromium; only the bot and its events are made up.
//
//   cd web && node --experimental-strip-types --no-warnings --test scripts/call-stage.test.mjs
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

const HTML = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div id="root"></div><script type="module">
import React from "react";
import { createRoot } from "react-dom/client";
import "/src/styles/tokens.css"; import "/src/styles/base.css"; import "/src/styles/chat.css"; import "/src/styles/atelier.css";
import { useStore, IDLE_LIVE } from "/src/store.ts";
import { CallBar } from "/src/components/CallBar.tsx";
import { localeReady } from "/src/i18n/index.ts";
const bot = { id: "b1", kind: "agent", name: "Juno", label: "", description: "", instructions: "", shape: "circle", color: "indigo", pause: null, access: null };
let seq = 0;
const row = (body, thread) => ({ botId: "b1", generation: 1, seq: ++seq, rev: 1, createdAt: Date.now(), body, ...(thread ? { thread } : {}) });
const rows = (f) => useStore.setState((s) => ({ threads: { ...s.threads, b1: { ...s.threads.b1, rows: f(s.threads.b1.rows) } } }));
const live = (patch) => useStore.setState((s) => ({ live: { ...s.live, b1: { ...IDLE_LIVE, ...patch } } }));
window.__c = {
  store: useStore, live,
  say: (role, text) => rows((r) => [...r, row({ kind: "message", role, text })]),
  card: (card, thread) => rows((r) => [...r, row({ kind: "card", card }, thread)]),
  settle: (patch) => rows((r) => r.map((x) => (x.body.kind === "card" ? { ...x, body: { ...x.body, card: { ...x.body.card, ...patch } } } : x))),
  call: () => useStore.setState({ call: { botId: "b1", status: "live", error: null, muted: false, speaking: false, listening: true, startedAt: Date.now(), lines: [], pipeline: "server", bargedAt: null } }),
};
useStore.setState({ bots: { b1: bot }, live: { b1: IDLE_LIVE }, threads: { b1: { generation: 1, rows: [], hasMore: false } } });
await localeReady;
createRoot(document.getElementById("root")).render(React.createElement(React.StrictMode, null, React.createElement(CallBar, { botId: "b1" })));
window.__ready = true;
</script></body></html>`;

async function open(viewport = { width: 1280, height: 800 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "fr-FR" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/api/**", (r) => r.fulfill({ status: 404, json: { error: "test" } }));
  const url = `${base}call-stage.html`;
  const body = await server.transformIndexHtml("/call-stage.html", HTML);
  await page.route(url, (r) => r.fulfill({ contentType: "text/html", body }));
  await page.goto(url);
  await page.waitForFunction(() => window.__ready, null, { timeout: 30_000 });
  return { page, ctx, errors };
}
const QUESTION = { type: "question", question: "Quel format veux-tu ?", options: ["Court", "Détaillé"], status: "pending" };
const APPROVAL = { type: "approval", approvalId: "apr_1", title: "Créer un bot", detail: "", tool: "team_create", source: "", status: "pending" };
const stage = (page) => page.locator(".call-stage").count();
const focused = (page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent || "");

for (const [name, viewport] of [["ordinateur", { width: 1280, height: 800 }], ["téléphone", { width: 390, height: 844 }]]) {
  test(`the keyboard stays on the button the person chose, second after second (${name})`, { skip, timeout: 90_000 }, async () => {
    const { page, ctx, errors } = await open(viewport);
    try {
      await page.evaluate(() => window.__c.call());
      await page.locator(".call-stage").waitFor();
      assert.equal(await focused(page), "Réduire", "the full screen starts on « Réduire »");
      await page.getByRole("button", { name: "Couper le micro" }).focus();
      await page.waitForTimeout(2_300); // the clock renders the stage again every second
      assert.equal(await focused(page), "Couper le micro");
      await page.keyboard.press("Tab");
      assert.equal(await focused(page), "Raccrocher");
      await page.keyboard.press("Tab");
      assert.equal(await focused(page), "Réduire", "Tab stays in the full screen, which covers the rest of the page");
      await page.keyboard.press("Escape");
      assert.equal(await stage(page), 0, "Échap goes back to the bar");
      assert.equal(await page.locator(".callbar").count(), 1, "and the call goes on");
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test("a question or an approval leaves the full screen for its card, says so, and does not close it twice", { skip, timeout: 90_000 }, async () => {
  const { page, ctx, errors } = await open();
  try {
    const status = () => page.locator(".callbar-status, .call-stage-status").innerText();
    await page.evaluate(() => { window.__c.say("user", "Prépare la note"); window.__c.call(); });
    await page.locator(".call-stage").waitFor();
    assert.equal(await status(), "T’écoute");

    await page.evaluate((c) => window.__c.card(c), QUESTION);
    await page.locator(".callbar").waitFor({ timeout: 5_000 });
    assert.equal(await stage(page), 0, "the card is no longer covered");
    assert.equal(await status(), "Attend ta réponse");
    assert.equal(await page.evaluate(() => window.__c.store.getState().call.status), "live", "the call goes on");

    // The person may open it again while the question waits: it stays open and still says the bot waits.
    await page.getByRole("button", { name: "Plein écran" }).click();
    await page.waitForTimeout(1_300);
    assert.equal(await stage(page), 1);
    assert.equal(await status(), "Attend ta réponse");

    // Answered by voice: the next words are the answer. Nothing waits any more.
    await page.evaluate(() => window.__c.say("user", "Court"));
    await page.waitForFunction(() => document.querySelector(".call-stage-status")?.textContent === "T’écoute");

    // Then an approval: the full screen gives way again, and does not come back once it is answered.
    await page.evaluate((c) => { window.__c.card(c); window.__c.live({ awaiting: { reason: "crée un bot", since: Date.now() } }); }, APPROVAL);
    await page.locator(".callbar").waitFor({ timeout: 5_000 });
    assert.equal(await status(), "Attend ta réponse");
    await page.evaluate(() => { window.__c.settle({ status: "allowed" }); });
    await page.evaluate(() => { window.__c.live({ running: true }); });
    await page.waitForTimeout(300);
    assert.equal(await stage(page), 0, "never reopened by itself");
    assert.notEqual(await status(), "Attend ta réponse");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("a call started while a card already waits opens in full screen; a card of another thread does not close it", { skip, timeout: 90_000 }, async () => {
  const { page, ctx, errors } = await open();
  try {
    await page.evaluate((c) => { window.__c.card(c); window.__c.call(); }, QUESTION);
    await page.locator(".call-stage").waitFor();
    await page.waitForTimeout(300);
    assert.equal(await stage(page), 1);
    assert.equal(await page.locator(".call-stage-status").innerText(), "Attend ta réponse");
    await page.evaluate((c) => { window.__c.say("user", "Court"); window.__c.card(c, 7); }, { ...QUESTION, question: "Autre fil ?" });
    await page.waitForTimeout(300);
    assert.equal(await stage(page), 1);
    // Waiting without a card in this chat (its own words say for what): nothing to uncover, the full screen stays.
    await page.evaluate(() => window.__c.live({ running: true, awaiting: { reason: "réponds sur MacBook", since: Date.now() } }));
    await page.waitForFunction(() => document.querySelector(".call-stage-status")?.textContent === "Attend ta réponse : réponds sur MacBook");
    assert.equal(await stage(page), 1);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
