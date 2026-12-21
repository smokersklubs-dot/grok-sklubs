// Real React controls and state, with every API request served by fixtures. No model or user data is contacted.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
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
const entry = "/chat-navigation-regression.mjs";
before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  cacheDir = await mkdtemp(join(tmpdir(), "sklubot-chat-navigation-"));
  server = await createServer({ root, cacheDir, logLevel: "error", server: { host: "127.0.0.1", port: 0 }, plugins: [{
    name: "chat-navigation-regression", enforce: "pre",
    resolveId(id) { return id === entry ? `\0${entry}` : undefined; },
    load(id) {
      if (id !== `\0${entry}`) return;
      return `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { ChatView } from "/src/components/ChatView.tsx";
        import { Sidebar } from "/src/components/Sidebar.tsx";
        import { SideChat, useSideBots } from "/src/components/SideChat.tsx";
        import { MessageMore } from "/src/components/MessageMore.tsx";
        import { useStore, IDLE_LIVE } from "/src/store.ts";
        import { DEFAULT_CHARACTER } from "/src/types.ts";
        import { useSideChat, layoutClass } from "/src/lib/sidechat.ts";
        import "/src/styles/tokens.css";
        import "/src/styles/base.css";
        import "/src/styles/shell.css";
        import "/src/styles/chat.css";
        import "/src/styles/panels.css";
        const h = React.createElement;
        const params = new URLSearchParams(location.search);
        const bot = (id, name, kind = "room") => ({ id, name, kind, label: "", description: "", instructions: "",
          shape: "circle", color: "indigo", pause: null, access: null, primary: id === "main_a", mode: "personal",
          model: "", character: { ...DEFAULT_CHARACTER, ...(params.has("face") ? { companion: "boule-violet" } : {}) }, generation: 1, disabledTools: [], voice: { lang: "fr" },
          unread: 0, lastActivityAt: 1, sectionId: null });
        const bots = [bot("main_a", "Conversation A"), bot("main_b", "Conversation B"), bot("side_bot", "Conversation à côté"),
          bot("parallel_bot", "Agent de test", "agent"), bot("extra_bot", "Discussion ajoutée")];
        const row = (seq, text) => ({ botId: "parallel_bot", generation: 1, seq, rev: 1, createdAt: 1,
          body: { kind: "message", role: "user", text } });
        useStore.setState({ boot: "ready", locale: "fr", user: { id: "chat-fixture", name: "Test", email: "test@example.invalid" },
          bots: Object.fromEntries(bots.map(b => [b.id, b])), selectedId: "main_a", view: "chat", detailsOpen: false,
          sidebarCollapsed: false, mobileNav: false, tasks: [], sections: [], connectors: [], drafts: {}, uploads: {},
          live: Object.fromEntries(bots.map(b => [b.id, { ...IDLE_LIVE }])),
          threads: Object.fromEntries(bots.map(b => [b.id, { generation: 1, loaded: true, loading: false,
            loadingEarlier: false, hasMore: false, error: null,
            rows: b.id === "parallel_bot" ? [row(7, "Mission de test : vérifier le devis"), row(8, "Deuxième message de test")] : [] }])) });
        useSideChat.getState().set(params.get("side") === "new" ? ["parallel_bot~new"] : params.get("side") === "parallel" ? ["parallel_bot~7"] : params.get("side") === "room" ? ["side_bot"] : []);
        window.__chatStore = useStore;
        window.__chatSides = useSideChat;
        function Shell() {
          const sides = useSideBots();
          return h("div", { className: "shell " + layoutClass(sides.length) },
            h(Sidebar), h(ChatView), ...sides.map(id => h(SideChat, { key: id, botId: id })));
        }
        function MemoryControls() {
          const rows = useStore(state => state.threads.parallel_bot.rows);
          const toast = useStore(state => state.toast);
          return h("main", { style: { padding: 24 } }, h("h1", null, "Contrôle de la mémoire des messages"),
            ...rows.map(row => h("div", { key: row.generation + ":" + row.seq, "data-memory-seq": row.seq },
              h("p", null, row.body.text), h(MessageMore, { row, mine: true }))),
            h("output", { "aria-label": "Retour mémoire" }, toast?.text ?? ""));
        }
        createRoot(document.getElementById("root")).render(h(React.StrictMode, null, h(params.has("memory") ? MemoryControls : Shell)));
      `;
    },
    configureServer(vite) {
      vite.middlewares.use("/__chat_navigation", async (_request, response) => {
        response.setHeader("content-type", "text/html");
        response.end(await vite.transformIndexHtml("/__chat_navigation", `<!doctype html><html lang="fr"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Chat navigation regression</title></head><body><div id="root"></div><script type="module" src="${entry}"></script></body></html>`));
      });
    },
  }] });
  await server.listen();
  base = server.resolvedUrls.local[0];
});
after(async () => { await browser?.close(); await server?.close(); if (cacheDir) await rm(cacheDir, { recursive: true, force: true }); });

const reply = (route, value, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(value) });
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function row(botId, text, seq = 20, thread) {
  return { botId, generation: 1, seq, rev: 1, createdAt: Date.now(), ...(thread ? { thread } : {}), body: { kind: "message", role: "user", text } };
}
async function open(query = "", intercept = async () => false, width = 1440, setup) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, locale: "fr-FR" });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/**", async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api/, "");
    if (await intercept(route, path, request)) return;
    const value = path.endsWith("/no-memory") ? { seqs: [] } : path === "/bots/stop-causes" ? { causes: {} }
      : path.endsWith("/bundle") ? { memories: [], routines: [], skills: [] } : path === "/bell" ? { items: [], unread: 0 }
      : path.endsWith("/rows") ? { rows: [], generation: 1 } : {};
    await reply(route, value);
  });
  await setup?.(page);
  await page.goto(`${base}__chat_navigation${query}`, { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.waitForFunction(() => !!window.__chatStore, undefined, { timeout: 60_000 });
  return { page, context, errors };
}
async function screenshot(page, name) {
  const directory = process.env.SKLUBOT_UI_AUDIT_SHOTS;
  if (!directory) return;
  assert(isAbsolute(directory), "SKLUBOT_UI_AUDIT_SHOTS must be an absolute path");
  await mkdir(directory, { recursive: true });
  await page.screenshot({ path: join(directory, name + ".png"), fullPage: true });
}

for (const kind of ["room", "parallel"]) test(`${kind} side conversation preserves a new draft and rejects duplicate submissions`, { skip }, async () => {
  const gate = deferred(), requests = [];
  const { page, context, errors } = await open(`?side=${kind}`, async (route, path, request) => {
    if (!path.endsWith("/messages") || request.method() !== "POST") return false;
    const data = request.postDataJSON(); requests.push(data);
    await gate.promise;
    await reply(route, { row: row(kind === "room" ? "side_bot" : "parallel_bot", data.text, 20, data.thread) });
    return true;
  });
  try {
    const side = page.locator(".side-chat");
    const input = side.locator(kind === "room" ? "input" : "textarea");
    await input.fill("Premier message de qualification");
    await side.locator("form").evaluate(form => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await page.waitForFunction(() => document.querySelector(".side-chat button[type=submit]").disabled);
    await input.fill("Brouillon suivant conservé pendant l’envoi");
    await frame(page);
    assert.equal(requests.length, 1, "two submissions in one event turn create only one request");
    gate.resolve();
    await side.locator("button[type=submit]:enabled").waitFor();
    assert.equal(await input.inputValue(), "Brouillon suivant conservé pendant l’envoi");
    assert(await side.getByText("Premier message de qualification", { exact: true }).count());
    if (kind === "parallel") for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await screenshot(page, `chat-parallel-draft-1440-${theme}`);
    }
    assert.deepEqual(errors, []);
  } finally { gate.resolve(); await context.close(); }
});

test("starting a parallel conversation preserves panels opened while the request is pending", { skip }, async () => {
  const gate = deferred(); let calls = 0;
  const { page, context, errors } = await open("?side=new", async (route, path, request) => {
    if (!path.endsWith("/parallel")) return false;
    calls++;
    await gate.promise;
    await reply(route, { row: row("parallel_bot", request.postDataJSON().text, 30), thread: 30 });
    return true;
  });
  try {
    const input = page.locator(".parallel-input");
    await input.fill("Ouvrir cette mission");
    await page.locator(".parallel-chat button[type=submit]").click();
    await page.waitForFunction(() => document.querySelector(".parallel-input").readOnly);
    await page.evaluate(() => window.__chatSides.getState().add("extra_bot"));
    gate.resolve();
    await page.waitForFunction(() => window.__chatSides.getState().ids.includes("parallel_bot~30"));
    assert.deepEqual(await page.evaluate(() => window.__chatSides.getState().ids), ["parallel_bot~30", "extra_bot"]);
    assert.equal(calls, 1);
    assert.deepEqual(errors, []);
  } finally { gate.resolve(); await context.close(); }
});

test("typing changes the companion gaze without sending or losing the draft", { skip }, async () => {
  const posts = [];
  const { page, context, errors } = await open("?face", async (route, path, request) => {
    if (!path.endsWith("/messages") || request.method() !== "POST") return false;
    posts.push(path);
    await reply(route, { row: row(path.split("/")[2], request.postDataJSON().text) });
    return true;
  }, 1440, async page => {
    await page.route("**/companions/animations.json?*", route =>
      reply(route, { "boule-violet": ["idle", "look_right"] }));
    await page.route("**/companions/**/*.webp", route => route.fulfill({
      contentType: "image/png",
      body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFElEQVR4nGPc4vaMAQaYGJAAbg4AXpIB6P1QyhsAAAAASUVORK5CYII=", "base64"),
    }));
  });
  const image = page.locator(".chat-head .cmp-art img");
  const input = page.locator(".composer-input");
  const waitImage = suffix => page.waitForFunction(
    suffix => document.querySelector(".chat-head .cmp-art img")?.currentSrc.endsWith(suffix),
    suffix,
  );
  try {
    await waitImage("-idle.webp");
    await input.pressSequentially("Brouillon A");
    await waitImage("-look_right.webp");
    assert.equal(await input.inputValue(), "Brouillon A");
    assert.deepEqual(posts, []);
    await input.blur();
    await waitImage("-idle.webp");
    assert.equal(await input.inputValue(), "Brouillon A");

    await input.press("End");
    await input.pressSequentially(" !");
    await waitImage("-look_right.webp");
    await page.evaluate(() => window.__chatStore.setState({ selectedId: "main_b" }));
    await waitImage("-idle.webp");
    assert.equal(await input.inputValue(), "");
    await input.pressSequentially("Brouillon B");
    await waitImage("-look_right.webp");
    await page.evaluate(() => window.__chatStore.setState(state => ({ threads: {
      ...state.threads, main_b: { ...state.threads.main_b, generation: 2, rows: [] },
    } })));
    await waitImage("-idle.webp");
    assert.match(await image.getAttribute("src"), /-idle\.webp$/);
    assert.deepEqual(posts, []);
    await input.fill("Message B");
    assert.deepEqual(posts, []);
    const sent = page.waitForResponse(response => response.url().endsWith("/bots/main_b/messages"));
    await page.locator(".composer-action.is-send").click();
    await sent;
    assert.deepEqual(posts, ["/bots/main_b/messages"]);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("switching or resetting conversations isolates an in-flight send and its eventual result", { skip }, async () => {
  const gate = deferred(), resetGate = deferred(); let calls = 0;
  const { page, context, errors } = await open("", async (route, path, request) => {
    if (path !== "/bots/main_a/messages") return false;
    calls++;
    if (calls === 1) {
      await gate.promise;
      await reply(route, { error: "Échec simulé dans la conversation A" }, 503);
    } else {
      await resetGate.promise;
      await reply(route, { row: row("main_a", request.postDataJSON().text) });
    }
    return true;
  });
  try {
    await page.locator(".composer-input").fill("Envoi de A");
    await page.locator(".composer-action.is-send").click();
    await page.evaluate(() => window.__chatStore.setState({ selectedId: "main_b" }));
    await page.locator(".composer-input").fill("Brouillon propre à B");
    assert(await page.locator(".composer-action.is-send").isEnabled(), "B has an independent sending state");
    const response = page.waitForResponse(response => response.url().endsWith("/bots/main_a/messages"));
    gate.resolve();
    await response;
    await frame(page);
    assert.equal(await page.locator(".composer-input").inputValue(), "Brouillon propre à B");
    assert.equal(await page.getByText("Échec simulé dans la conversation A", { exact: true }).count(), 0);
    assert.equal(calls, 1);
    await page.evaluate(() => window.__chatStore.setState({ selectedId: "main_a" }));
    await page.locator(".composer-input").fill("Texte repris dans une nouvelle conversation");
    await page.locator(".composer-action.is-send").click();
    await page.waitForFunction(() => document.querySelector(".composer-action.is-send").disabled);
    // The reset response updates the thread before the bot event arrives. The new draft may contain the same words.
    await page.evaluate(() => window.__chatStore.setState(state => ({ threads: {
      ...state.threads, main_a: { ...state.threads.main_a, generation: 2, rows: [] },
    } })));
    const resetResponse = page.waitForResponse(response => response.url().endsWith("/bots/main_a/messages"));
    resetGate.resolve();
    await resetResponse; await frame(page);
    assert.equal(await page.locator(".composer-input").inputValue(), "Texte repris dans une nouvelle conversation", "a response for the old generation cannot clear a new draft");
    assert.equal(await page.evaluate(() => window.__chatStore.getState().threads.main_a.rows.length), 0);
    assert.equal(calls, 2);
    assert.deepEqual(errors, []);
  } finally { gate.resolve(); resetGate.resolve(); await context.close(); }
});

test("mobile navigation keeps keyboard focus, closes with Escape and uses the mobile toggle", { skip }, async () => {
  const { page, context, errors } = await open("", undefined, 390);
  try {
    await page.locator(".composer-input").fill("Brouillon sur téléphone");
    const opener = page.locator(".chat-head .only-mobile");
    await opener.click();
    await page.waitForFunction(() => document.querySelector(".sidebar").contains(document.activeElement));
    const focusables = page.locator(".sidebar button:visible:not(:disabled), .sidebar input:visible:not(:disabled), .sidebar a[href]:visible");
    await focusables.last().focus();
    await page.keyboard.press("Tab");
    assert(await focusables.first().evaluate(el => el === document.activeElement));
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !window.__chatStore.getState().mobileNav);
    assert(await opener.evaluate(el => el === document.activeElement));
    await page.evaluate(() => window.__chatStore.getState().toggleSidebar());
    await page.waitForFunction(() => window.__chatStore.getState().mobileNav);
    assert.equal(await page.evaluate(() => window.__chatStore.getState().sidebarCollapsed), false);
    await page.keyboard.press("Escape");
    for (const theme of ["light", "dark"]) {
      await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
      await screenshot(page, `chat-mobile-390-${theme}`);
    }
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await opener.click();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForFunction(() => !window.__chatStore.getState().mobileNav);
    await page.evaluate(() => window.__chatStore.getState().toggleSidebar());
    assert.equal(await page.evaluate(() => window.__chatStore.getState().sidebarCollapsed), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("message memory loads once per conversation, survives reload and recovers from a failed update", { skip }, async () => {
  const skipped = new Set([7]); let reads = 0, failUpdate = false, holdUpdate = null; const writes = [];
  const { page, context, errors } = await open("?memory=1", async (route, path, request) => {
    if (path === "/bots/parallel_bot/no-memory") { reads++; await reply(route, { seqs: [...skipped] }); return true; }
    const match = /\/rows\/(\d+)\/no-memory$/.exec(path);
    if (!match) return false;
    const seq = Number(match[1]), { on } = request.postDataJSON(); writes.push({ seq, on });
    if (failUpdate) { failUpdate = false; await reply(route, { error: "Échec mémoire simulé" }, 503); return true; }
    if (holdUpdate) await holdUpdate.promise;
    if (on) skipped.add(seq); else skipped.delete(seq);
    await reply(route, { seq, noMemory: on }); return true;
  });
  try {
    const first = page.locator('[data-memory-seq="7"]');
    const second = page.locator('[data-memory-seq="8"]');
    await first.getByRole("button", { name: "Retenir à nouveau ce message", exact: true }).waitFor();
    await second.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).waitFor();
    assert.equal(reads, 1, "two messages and StrictMode share one load");
    await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
    await first.getByRole("button", { name: "Retenir à nouveau ce message", exact: true }).click();
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).waitFor();
    assert.deepEqual(writes, [{ seq: 7, on: false }], "an excluded message is re-enabled after a reload");
    assert.equal(reads, 2);
    failUpdate = true;
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).click();
    await page.getByLabel("Retour mémoire").filter({ hasText: "Échec mémoire simulé" }).waitFor();
    assert(await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).isEnabled());
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).click();
    await first.getByRole("button", { name: "Retenir à nouveau ce message", exact: true }).waitFor();
    await first.getByRole("button", { name: "Retenir à nouveau ce message", exact: true }).click();
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).waitFor();
    holdUpdate = deferred();
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).click();
    await page.waitForFunction(() => document.querySelector('[data-memory-seq="7"] button[aria-busy="true"]')?.disabled);
    skipped.clear();
    await page.evaluate(() => window.__chatStore.setState(state => ({
      bots: { ...state.bots, parallel_bot: { ...state.bots.parallel_bot, generation: 2 } },
      threads: { ...state.threads, parallel_bot: { ...state.threads.parallel_bot, generation: 2, rows: state.threads.parallel_bot.rows.map(row => ({ ...row, generation: 2 })) } },
    })));
    await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).waitFor();
    assert.equal(reads, 3, "a new conversation generation reloads its own marks");
    const response = page.waitForResponse(response => response.url().endsWith("/rows/7/no-memory") && response.request().method() === "PUT");
    holdUpdate.resolve();
    await response; await frame(page);
    assert.equal(await first.getByRole("button", { name: "Ne pas retenir ce message", exact: true }).getAttribute("aria-pressed"), "false", "a late response cannot mark a newer conversation");
    assert.deepEqual(errors, []);
  } finally { holdUpdate?.resolve(); await context.close(); }
});

test("the composer only offers resetting a conversation to its owner", { skip }, async () => {
  const { page, context, errors } = await open();
  try {
    await page.locator(".composer-plus").click();
    await page.getByRole("menuitem", { name: "Nouvelle conversation", exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await page.evaluate(() => window.__chatStore.setState(state => ({ bots: {
      ...state.bots, main_a: { ...state.bots.main_a, access: { canTalk: true, ownerName: "Propriétaire de test" } },
    } })));
    await page.locator(".composer-plus").click();
    assert.equal(await page.getByRole("menuitem", { name: "Nouvelle conversation", exact: true }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});
