// Discussion resilience: the real ChatView, Composer, SideChat, event stream (src/events.ts) and API client, in
// Chromium, with every API request served by fixtures and a fake EventSource. No model or user data is contacted.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: a silent stream (phone woken from sleep) is reopened by the watchdog while pings keep it alive; the
// first connection reloads the open chat and the live state; a request past its deadline ends in a readable error; a
// side chat loads its own thread and reloads it after a reconnection; a failed goal-pill action keeps its buttons; a
// phone shows the lost server with « Réessayer »; choosing another bot leaves a display error of one chat.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium, browser, server, cacheDir, base = "", why = "Playwright is not installed";
try { ({ chromium } = await import("playwright")); } catch { /* Optional outside CI. */ }
if (chromium) {
  try { browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE }); }
  catch (error) { why = `Chromium did not start (${error.message.split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);
const entry = "/discussion-resilience.mjs";
before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  cacheDir = await mkdtemp(join(tmpdir(), "sklubot-discussion-"));
  server = await createServer({ root, cacheDir, logLevel: "error", server: { port: 0 }, plugins: [{
    name: "discussion-resilience", enforce: "pre",
    resolveId(id) { return id === entry ? `\0${entry}` : undefined; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { ChatView } from "/src/components/ChatView.tsx";
        import { SideChat, useSideBots } from "/src/components/SideChat.tsx";
        import { useStore, IDLE_LIVE } from "/src/store.ts";
        import { DEFAULT_CHARACTER } from "/src/types.ts";
        import { useSideChat, layoutClass } from "/src/lib/sidechat.ts";
        import * as events from "/src/events.ts";
        import * as api from "/src/api.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/chat.css";
        import "/src/styles/panels.css";
        const h = React.createElement;
        const params = new URLSearchParams(location.search);
        const bot = (id, name, kind = "room") => ({ id, name, kind, label: "", description: "", instructions: "",
          shape: "circle", color: "indigo", pause: null, access: null, primary: id === "main_a", mode: "personal",
          model: "", character: { ...DEFAULT_CHARACTER }, generation: 1, disabledTools: [], voice: { lang: "fr" },
          unread: 0, lastActivityAt: 1, sectionId: null });
        const bots = [bot("main_a", "Conversation A"), bot("side_bot", "Conversation à côté"), bot("agent_bot", "Agent de test", "agent")];
        const selected = params.get("selected") ?? "main_a";
        useStore.setState({ boot: "ready", locale: "fr", user: { id: "chat-fixture", name: "Test", email: "test@example.invalid" },
          bots: Object.fromEntries(bots.map(b => [b.id, b])), selectedId: selected, view: "chat", detailsOpen: false,
          sidebarCollapsed: false, mobileNav: false, tasks: [], sections: [], connectors: [], drafts: {}, uploads: {},
          live: Object.fromEntries(bots.map(b => [b.id, { ...IDLE_LIVE }])),
          threads: { [selected]: { generation: 1, loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null, rows: [] } } });
        useSideChat.getState().set(params.get("side") === "room" ? ["side_bot"] : []);
        window.__store = useStore;
        window.__events = events;
        window.__api = api;
        function Shell() {
          const sides = useSideBots();
          return h("div", { className: "shell " + layoutClass(sides.length) }, h(ChatView), ...sides.map(id => h(SideChat, { key: id, botId: id })));
        }
        createRoot(document.getElementById("root")).render(h(React.StrictMode, null, h(Shell)));
      `;
    },
    configureServer(vite) {
      vite.middlewares.use("/__discussion", async (_request, response) => {
        response.setHeader("content-type", "text/html");
        response.end(await vite.transformIndexHtml("/__discussion", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Discussion resilience</title></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await server.listen();
  base = server.resolvedUrls.local[0];
});
after(async () => { await browser?.close(); await server?.close(); if (cacheDir) await rm(cacheDir, { recursive: true, force: true }); });

const reply = (route, value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
const row = (botId, text, seq = 1) => ({ botId, generation: 1, seq, rev: 1, createdAt: 1, body: { kind: "message", role: "user", text } });
/** A fake EventSource the test drives: window.__es lists every stream the app opened. */
const fakeEventSource = () => {
  window.__es = [];
  window.EventSource = class { constructor(url) { this.url = url; this.closed = false; window.__es.push(this); } close() { this.closed = true; } };
};
async function open(query = "", intercept = async () => false, { width = 1440, clock = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "fr-FR" });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(fakeEventSource);
  if (clock) await page.clock.install({ time: new Date("2026-12-21T10:00:00Z") });
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    requests.push(`${request.method()} ${path}`);
    if (await intercept(route, path, request)) return;
    const value = path === "/bots" ? { bots: [], live: {} } : path.endsWith("/rows") ? { rows: [], generation: 1 }
      : path.endsWith("/bundle") ? { memories: [], routines: [], skills: [] } : path === "/bell" ? { items: [], unread: 0 }
      : path.endsWith("/goals") ? { goal: null } : path === "/bots/stop-causes" ? { causes: {} } : {};
    await reply(route, value);
  });
  await page.goto(`${base}__discussion${query}`, { waitUntil: "load" });
  await page.waitForFunction(() => !!window.__store);
  return { page, context, errors, requests };
}
const botsReply = page => page.evaluate(() => { const s = window.__store.getState(); return { bots: Object.values(s.bots), live: s.live }; });

test("the event stream: the first connection reloads the open chat, a silent stream is reopened, pings keep it", { skip }, async () => {
  let bots = null;
  const { page, context, requests } = await open("", async (route, path) => {
    if (path === "/bots" && bots) { await reply(route, bots); return true; }
    return false;
  }, { clock: true });
  try {
    bots = await botsReply(page);
    await page.evaluate(() => window.__events.connectEvents());
    assert.equal(await page.evaluate(() => window.__es.length), 1);
    const before = requests.length;
    await page.evaluate(() => window.__es[0].onopen());
    await page.waitForFunction(() => window.__store.getState().online === true);
    for (let i = 0; i < 50 && !(requests.slice(before).includes("GET /bots") && requests.slice(before).includes("GET /bots/main_a/rows")); i++) await page.clock.runFor(100);
    assert(requests.slice(before).includes("GET /bots"), "the first connection reads the live state again");
    assert(requests.slice(before).includes("GET /bots/main_a/rows"), "the first connection reads the open chat again");

    // Pings every 20 s: the stream is alive, nothing is reopened.
    for (let i = 0; i < 3; i++) {
      await page.clock.runFor(20_000);
      await page.evaluate(() => window.__es[0].onmessage({ data: JSON.stringify({ type: "ping" }) }));
    }
    assert.equal(await page.evaluate(() => window.__es.length), 1, "a pinging stream is never reopened");
    // Then silence (half-open connection after the phone slept): the watchdog reopens it and says the server is lost.
    await page.clock.runFor(60_000);
    assert.equal(await page.evaluate(() => window.__es.length), 2, "a silent stream is reopened");
    assert.equal(await page.evaluate(() => window.__es[0].closed), true);
    assert.equal(await page.evaluate(() => window.__store.getState().online), false);
    await page.evaluate(() => window.__es[1].onopen());
    assert.equal(await page.evaluate(() => window.__store.getState().online), true);
  } finally { await context.close(); }
});

test("a request past its deadline ends in a readable error, and the send and the chat load have one", { skip }, async () => {
  const { page, context } = await open("", async (_route, path) => path === "/hang");
  try {
    const result = await page.evaluate(() => window.__api.api("GET", "/hang", undefined, AbortSignal.timeout(100))
      .then(() => null, (e) => ({ name: e.name, status: e.status, message: e.message })));
    assert.deepEqual(result, { name: "ApiError", status: 0, message: "Impossible de joindre le serveur. Vérifie ta connexion et réessaie." });
    const aborted = await page.evaluate(() => { const c = new AbortController(); const p = window.__api.api("GET", "/hang", undefined, c.signal).then(() => null, (e) => e.name); c.abort(); return p; });
    assert.equal(aborted, "AbortError", "a cancel asked by the app stays a cancel");
  } finally { await context.close(); }
  const composer = readFileSync(join(root, "src/components/Composer.tsx"), "utf8");
  const store = readFileSync(join(root, "src/store.ts"), "utf8");
  assert.match(composer, /"POST", `\/bots\/\$\{bot\.id\}\/messages`[^\n]*AbortSignal\.timeout\(SEND_TIMEOUT_MS\)/);
  assert.match(store, /"GET", `\/bots\/\$\{id\}\/rows`, undefined, AbortSignal\.timeout\(SEND_TIMEOUT_MS\)/);
});

test("a side chat loads its own thread and reloads it after a reconnection", { skip }, async () => {
  let loads = 0, bots = null;
  const { page, context, errors } = await open("?side=room", async (route, path) => {
    if (path === "/bots/side_bot/rows") { loads++; await reply(route, { generation: 1, rows: [row("side_bot", `Historique à côté ${loads}`)] }); return true; }
    if (path === "/bots" && bots) { await reply(route, bots); return true; }
    return false;
  });
  try {
    const side = page.locator(".side-chat");
    await side.getByText("Historique à côté 1", { exact: true }).waitFor();
    bots = await botsReply(page);
    await page.evaluate(() => window.__store.getState().resync());
    await side.getByText("Historique à côté 2", { exact: true }).waitFor();
    assert.equal(loads, 2);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("a failed goal-pill action keeps the pill and its buttons; the next refresh clears the error", { skip }, async () => {
  const goal = { id: "g1", objective: "Objectif de test", status: "active", rounds: 1, maxRounds: 5, summary: "", reason: "" };
  const { page, context } = await open("?selected=agent_bot", async (route, path, request) => {
    if (path === "/bots/agent_bot/goals") { await reply(route, { goal }); return true; }
    if (path === "/bots/agent_bot/goals/g1" && request.method() === "POST") { await reply(route, { error: "Échec simulé de l’objectif" }, 503); return true; }
    return false;
  }, { clock: true });
  try {
    const pill = page.locator(".goal-pill");
    await pill.getByText("Objectif de test").waitFor();
    await pill.getByRole("button", { name: "Arrêter" }).click();
    await pill.getByRole("alert").filter({ hasText: "Échec simulé de l’objectif" }).waitFor();
    assert(await pill.getByRole("button", { name: "Arrêter" }).isEnabled(), "the actions stay after an error");
    assert(await pill.getByRole("button", { name: "Pause" }).isVisible());
    await page.clock.runFor(21_000);
    await page.waitForFunction(() => !document.querySelector(".goal-pill [role=alert]"));
  } finally { await context.close(); }
});

test("on a phone, a lost server is said above the composer with « Réessayer »", { skip }, async () => {
  const { page, context } = await open("", undefined, { width: 390 });
  try {
    const hint = page.getByRole("status").filter({ hasText: "n’arrive plus à joindre le serveur" });
    assert.equal(await hint.count(), 0);
    await page.evaluate(() => window.__store.setState({ online: false }));
    await hint.waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await hint.getByRole("button", { name: "Réessayer" }).click();
    await page.waitForFunction(() => window.__es.length === 1, undefined, { timeout: 5000 });
    await page.evaluate(() => window.__es[0].onopen());
    await hint.waitFor({ state: "detached" });
  } finally { await context.close(); }
});

test("choosing another bot leaves a display error of one chat (App's main error boundary)", () => {
  const app = readFileSync(join(root, "src/App.tsx"), "utf8");
  assert.match(app, /<ErrorBoundary area="main" resetKey=\{view === "chat" \? `chat:\$\{selectedId \?\? ""\}` : view/);
  assert.match(app, /const selectedId = useStore\(\(s\) => s\.selectedId\);/);
});
