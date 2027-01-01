// L176 — browser tests of the chat (the real ChatView, Transcript, Composer and cards of web/src, in Chromium, on the
// dev gallery's chat page with its fake API: ?dev=gallery&section=chat&test=1, GalleryChat.tsx). Server events are
// played into the real store (window.__galleryStore, gallery only) exactly as the live channel delivers them.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked: the chat opens at the bottom and follows new rows; scrolled up, new rows never move the view and the
// « Aller au dernier message » button brings it back; a streaming reply grows in place (same DOM node, never twice) while
// the view follows; sending carries an idempotency key, the SAME key when a lost send is retried and a new one for the
// next message, and Enter sends while Shift+Enter makes a new line; cards render from events and their buttons call the
// right route (approval → /approvals/:id with the decision, a trajectory card's compare).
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
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)
const BOT = "bot_gallery";

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** The chat page at 390 × 844 (a phone), the store ready, the transcript drawn. */
async function openChat(query = "", init = null) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: "fr-FR" });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=chat&test=1&lang=fr${query}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !!window.__galleryStore && !!document.querySelector(".transcript [data-seq]"), null, { timeout: 15000 });
  await page.waitForTimeout(200);
  return { page, ctx, errors };
}
/** Plays a "rows" event (as the server sends it) into the store. */
const play = (page, rows) => page.evaluate(([bot, rows]) => {
  const s = window.__galleryStore.getState();
  s.applyEvent({ type: "rows", botId: bot, generation: s.threads[bot].generation, rows: rows.map((r) => ({ botId: bot, generation: s.threads[bot].generation, createdAt: Date.now(), ...r })) });
}, [BOT, rows]);
const lastSeq = (page) => page.evaluate((bot) => Math.max(...window.__galleryStore.getState().threads[bot].rows.map((r) => r.seq)), BOT);
const frame = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const gap = (page) => page.evaluate(() => { const el = document.querySelector(".transcript"); return el.scrollHeight - el.scrollTop - el.clientHeight; });
const long = (n) => Array.from({ length: n }, (_, i) => `Ligne ${i + 1} de la réponse, avec assez de mots pour remplir l'écran d'un téléphone.`).join("\n\n");

test("the conversation model picker fits a phone, scrolls and searches the full catalog", { skip }, async () => {
  const { page, ctx } = await openChat();
  try {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.evaluate(() => {
      const original = window.fetch;
      const models = [
        { ref: "monservice:ergo-1-0", model: "ergo-1-0", provider: "Coarena", kind: "api", free: true },
        { ref: "codex:gpt-6", model: "gpt-6", provider: "ChatGPT / Codex", kind: "subscription" },
        ...Array.from({ length: 36 }, (_, i) => ({ ref: `up-saved:example/test-${i}`, model: `example/test-${i}`, provider: "OpenRouter", kind: "api" })),
        { ref: "up-nvidia:nvidia/nemotron-3.5-bolt-e4b", model: "nvidia/nemotron-3.5-bolt-e4b", provider: "NVIDIA Build (essai gratuit)", kind: "api", free: true },
      ];
      window.fetch = (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
        if (path === "/api/models") return Promise.resolve(Response.json({ models }));
        if (path.includes("/conversations/") && init?.method === "PATCH") {
          window.__pickedModel = JSON.parse(String(init.body)).model;
          return Promise.resolve(Response.json({ ok: true }));
        }
        return original(input, init);
      };
    });
    await page.getByRole("button", { name: /^Modèle :/ }).click();
    const dialog = page.getByRole("dialog", { name: "Modèle de cette conversation" });
    await dialog.getByRole("button", { name: /^example\/test-35/ }).waitFor();
    const bounds = await dialog.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 360 && bounds.y + bounds.height <= 640);
    const list = dialog.locator(".conversation-model-list");
    const box = await list.evaluate((el) => ({ scrollHeight: el.scrollHeight, clientHeight: el.clientHeight, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth }));
    assert.ok(box.scrollHeight > box.clientHeight && box.scrollWidth <= box.clientWidth);
    await dialog.getByRole("button", { name: /^example\/test-35/ }).scrollIntoViewIfNeeded();
    assert.ok(await list.evaluate((el) => el.scrollTop > 0));
    const search = dialog.getByRole("searchbox");
    await search.fill("nvidia bolt");
    await dialog.getByRole("button", { name: /^nvidia\/nemotron-3.5-bolt-e4b/i }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.evaluate(() => window.__pickedModel), "up-nvidia:nvidia/nemotron-3.5-bolt-e4b");
  } finally { await ctx.close(); }
});

test("top model action and power slider use independent conversation fields", { skip }, async () => {
  const { page, ctx } = await openChat();
  try {
    await page.evaluate(() => {
      const original = window.fetch;
      window.__powerWrites = [];
      window.fetch = (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
        if (path.includes("/conversations/") && init?.method === "PATCH") {
          window.__powerWrites.push(JSON.parse(String(init.body)));
          return Promise.resolve(Response.json({ ok: true }));
        }
        return original(input, init);
      };
    });
    await page.getByRole("button", { name: "Modèle de cette conversation" }).click();
    await page.getByRole("dialog", { name: "Modèle de cette conversation" }).waitFor();
    await page.keyboard.press("Escape");
    const slider = page.getByRole("slider", { name: "Réflexion dans cette conversation" });
    await slider.focus();
    await slider.press("End");
    await page.waitForFunction(() => window.__powerWrites.some(p => p.effort === "xhigh"));
    assert.equal(await slider.getAttribute("aria-valuetext"), "Maximum");
    await slider.press("Home");
    await page.waitForFunction(() => window.__powerWrites.some(p => p.effort === ""));
    await slider.press("ArrowRight");
    await page.waitForFunction(() => window.__powerWrites.some(p => p.effort === "auto"));
    assert.equal(await slider.getAttribute("aria-valuetext"), "Auto");
    assert.ok(await page.evaluate(() => window.__powerWrites.every(p => Object.keys(p).join() === "effort")));
  } finally { await ctx.close(); }
});

test("opens at the bottom and follows new rows", { skip }, async () => {
  const { page, ctx, errors } = await openChat();
  assert.ok((await gap(page)) <= 2, "opened at the bottom");
  const seq = (await lastSeq(page)) + 1;
  await play(page, [{ seq, rev: 1, body: { kind: "message", role: "user", text: "Une question de plus" } }, { seq: seq + 1, rev: 1, body: { kind: "message", role: "assistant", text: long(12) } }]);
  await frame(page);
  await page.waitForSelector(`[data-seq="${seq + 1}"]`);
  assert.ok((await gap(page)) <= 2, "still at the bottom after a long reply");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a shrinking phone viewport follows the last row only while pinned", { skip }, async () => {
  const { page, ctx } = await openChat();
  try {
    await page.setViewportSize({ width: 390, height: 630 });
    await frame(page);
    assert.ok((await gap(page)) <= 2, "stays at the bottom when the viewport shrinks");
    await page.evaluate(() => { document.querySelector(".transcript").scrollTop = 100; });
    await frame(page);
    await page.setViewportSize({ width: 390, height: 540 });
    await frame(page);
    assert.equal(await page.locator(".transcript").evaluate((el) => el.scrollTop), 100, "keeps the reader's place");
  } finally { await ctx.close(); }
});

test("scrolled up: new rows never move the view; the jump button brings it back", { skip }, async () => {
  const { page, ctx } = await openChat("&long=1");
  await page.evaluate(() => { const el = document.querySelector(".transcript"); el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); });
  await frame(page);
  const top = await page.evaluate(() => document.querySelector(".transcript").scrollTop);
  const seq = (await lastSeq(page)) + 1;
  await play(page, [{ seq, rev: 1, body: { kind: "message", role: "assistant", text: long(8) } }]);
  await frame(page);
  assert.equal(await page.evaluate(() => document.querySelector(".transcript").scrollTop), top, "the reader's place is kept");
  const jump = page.getByRole("button", { name: "Aller au dernier message" });
  await jump.waitFor({ state: "visible" });
  await jump.click();
  await frame(page);
  assert.ok((await gap(page)) <= 2, "back at the bottom");
  assert.equal(await jump.count(), 0, "the button goes once at the bottom");
  await play(page, [{ seq: seq + 1, rev: 1, body: { kind: "message", role: "assistant", text: long(4) } }]);
  await frame(page);
  assert.ok((await gap(page)) <= 2, "follows again");
  await ctx.close();
});

test("streaming: the reply grows in place, once, and the view follows", { skip }, async () => {
  const { page, ctx, errors } = await openChat();
  const seq = (await lastSeq(page)) + 1;
  await play(page, [{ seq, rev: 1, body: { kind: "message", role: "assistant", text: "Bonjour", streaming: true } }]);
  await page.waitForSelector(`[data-seq="${seq}"]`);
  await page.evaluate((s) => { document.querySelector(`[data-seq="${s}"]`).__mark = "same-node"; }, seq);
  let text = "Bonjour";
  for (let i = 1; i <= 25; i++) {
    text += ` mot${i}${i % 5 === 0 ? "\n\n" : ""}`;
    await play(page, [{ seq, rev: 1 + i, body: { kind: "message", role: "assistant", text, streaming: true } }]);
    if (i % 5 === 0) await frame(page);
  }
  await play(page, [{ seq, rev: 99, body: { kind: "message", role: "assistant", text: `${text}\n\nFin.`, streaming: false } }]);
  await frame(page);
  assert.equal(await page.locator(`[data-seq="${seq}"]`).count(), 1, "never two copies of the reply");
  assert.equal(await page.evaluate((s) => document.querySelector(`[data-seq="${s}"]`).__mark, seq), "same-node", "the same element all along (no remount)");
  assert.match(await page.locator(`[data-seq="${seq}"]`).innerText(), /mot25[\s\S]*Fin\./);
  // An older revision arriving late never rolls the text back.
  await play(page, [{ seq, rev: 3, body: { kind: "message", role: "assistant", text: "Bonjour mot1", streaming: true } }]);
  await frame(page);
  assert.match(await page.locator(`[data-seq="${seq}"]`).innerText(), /Fin\./);
  assert.ok((await gap(page)) <= 2, "followed the reply to its end");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a touch keyboard: Enter makes a new line by default (lib/enterkey.ts); the round button sends", { skip }, async () => {
  const { page, ctx } = await openChat();
  await page.evaluate(() => { const inner = window.fetch; window.__sends = []; window.fetch = (input, init) => { const url = typeof input === "string" ? input : input.url; if (/\/api\/bots\/[^/]+\/messages$/.test(url) && (init?.method ?? "GET") === "POST") window.__sends.push(JSON.parse(String(init.body))); return inner(input, init); }; });
  const box = page.locator("textarea.composer-input");
  await box.fill("Une ligne");
  await box.press("Enter");
  assert.equal(await box.inputValue(), "Une ligne\n", "Enter is a new line on a phone");
  assert.equal(await page.evaluate(() => window.__sends.length), 0);
  await box.press("Control+Enter");
  await page.waitForFunction(() => window.__sends.length === 1);
  await ctx.close();
});

test("sending: an idempotency key per message, the same key when a lost send is retried; Enter sends, Shift+Enter does not", { skip }, async () => {
  // « Entrée envoie » chosen in Settings → Raccourcis (on a phone the default is a new line, test above).
  const { page, ctx } = await openChat("", () => { try { localStorage.setItem("sklubot.enterKey", "enter"); } catch { /* a sandboxed frame */ } });
  // Record every send, and lose the first one on the way (the network fails before any answer).
  await page.evaluate(() => {
    const inner = window.fetch;
    window.__sends = [];
    let lose = 1;
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (/\/api\/bots\/[^/]+\/messages$/.test(url) && (init?.method ?? "GET") === "POST") {
        window.__sends.push(JSON.parse(String(init.body)));
        if (lose-- > 0) return Promise.reject(new TypeError("network lost"));
      }
      return inner(input, init);
    };
  });
  const box = page.locator("textarea.composer-input");
  await box.fill("Prépare le devis");
  await box.press("Shift+Enter");
  assert.equal(await page.evaluate(() => window.__sends.length), 0, "Shift+Enter makes a new line, it does not send");
  assert.equal(await box.inputValue(), "Prépare le devis\n");
  await box.fill("Prépare le devis");
  await box.press("Enter");
  await page.waitForFunction(() => window.__sends.length === 1);
  await page.getByText(/joindre le serveur|injoignable|unreachable/i).first().waitFor({ timeout: 5000 }).catch(() => undefined);
  assert.equal(await box.inputValue(), "Prépare le devis", "the words stay in the box after a failed send");
  await page.getByRole("button", { name: "Envoyer le message" }).click();
  await page.waitForFunction(() => window.__sends.length === 2);
  await page.waitForFunction(() => document.querySelector("textarea.composer-input").value === "");
  await box.fill("Prépare le devis"); // the same words again, once the first went through: a NEW message
  await box.press("Enter");
  await page.waitForFunction(() => window.__sends.length === 3);
  const sends = await page.evaluate(() => window.__sends);
  assert.match(sends[0].clientKey, /^[A-Za-z0-9_-]{8,100}$/);
  assert.equal(sends[1].clientKey, sends[0].clientKey, "the retry of the lost send carries the same key: never two messages");
  assert.equal(sends[1].text, "Prépare le devis");
  assert.notEqual(sends[2].clientKey, sends[0].clientKey, "the next message has its own key, even with the same words");
  await page.waitForFunction(() => [...document.querySelectorAll(".transcript .msg")].filter((m) => m.textContent.includes("Prépare le devis")).length >= 2);
  await ctx.close();
});

test("a draft survives a reload and goes once sent; « / » lists the built-in commands", { skip }, async () => {
  const { page, ctx, errors } = await openChat();
  const box = page.locator("textarea.composer-input");
  await box.fill("Un brouillon pas fini");
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => !!document.querySelector(".transcript [data-seq]"));
  await page.waitForFunction(() => document.querySelector("textarea.composer-input")?.value === "Un brouillon pas fini", null, { timeout: 5000 });
  await page.getByText("Brouillon retrouvé sur cet appareil.").waitFor();
  await page.getByRole("button", { name: "Effacer le brouillon" }).click();
  assert.equal(await box.inputValue(), "");
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForFunction(() => !!document.querySelector(".transcript [data-seq]"));
  await page.waitForTimeout(300);
  assert.equal(await page.locator("textarea.composer-input").inputValue(), "", "cleared: nothing comes back");
  // The pointer rests where the list will open (as after a click just above the box): a list appearing under a still
  // pointer must not take the highlight from the first item — only a pointer that really moves does.
  const boxAt = await page.locator("textarea.composer-input").boundingBox();
  await page.mouse.move(boxAt.x + 40, boxAt.y - 30);
  await page.locator("textarea.composer-input").fill("/");
  const list = page.locator(".slash-picker");
  await list.waitFor();
  for (const name of ["/compact", "/objectif", "/modele", "/reessayer"]) assert.ok(await list.getByText(name, { exact: true }).count(), name);
  await page.locator("textarea.composer-input").fill("/obj");
  await page.locator("textarea.composer-input").press("Enter");
  const boxNow = await page.locator("textarea.composer-input").inputValue();
  // When it fails, say what happened: was the list shown, and did something go out as a message?
  const seen = boxNow === "/objectif " ? "" : await page.evaluate((bot) => {
    const s = window.__galleryStore.getState();
    const last = s.threads[bot].rows.filter((r) => r.body?.kind === "message" && r.body.role === "user").at(-1);
    return JSON.stringify({ picker: !!document.querySelector(".slash-picker"), items: [...document.querySelectorAll(".slash-picker .skill-picker-name")].map((e) => e.textContent), lastUser: last?.body?.text ?? null, draft: s.drafts[bot] ?? null, modal: !!document.querySelector("[role=dialog]") });
  }, BOT);
  assert.equal(boxNow, "/objectif ", `picking a server command puts its word in the box, nothing is sent ${seen}`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("loading older messages keeps the message being read in place, even when something above grows (lib/scrollanchor.ts)", { skip }, async () => {
  const { page, ctx, errors } = await openChat("&long=1");
  // Without the browser's own scroll anchoring (Safari before 18, some WebViews): the app must hold the place itself.
  await page.addStyleTag({ content: ".transcript, .transcript * { overflow-anchor: none !important; }" });
  const first = await page.evaluate((bot) => window.__galleryStore.getState().threads[bot].rows[0].seq, BOT);
  // Older rows, numbered below the first one (fractions are fine for the store's sort), served by the "before" request.
  await page.evaluate(([bot, first]) => {
    const s = window.__galleryStore;
    const gen = s.getState().threads[bot].generation;
    s.setState((st) => ({ threads: { ...st.threads, [bot]: { ...st.threads[bot], hasMore: true } } }));
    const older = Array.from({ length: 8 }, (_, i) => ({ botId: bot, generation: gen, seq: first - 8 + i - 0.5, rev: 1, createdAt: Date.now() - 1e7, body: { kind: "message", role: i % 2 ? "assistant" : "user", text: `Ancien message ${i + 1}\n\n` + "Des mots pour remplir une ligne entière. ".repeat(6) } }));
    const inner = window.fetch;
    window.fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if (/\/rows\?limit=\d+&before=/.test(url)) { await new Promise((r) => setTimeout(r, 300)); return new Response(JSON.stringify({ generation: gen, rows: older }), { status: 200, headers: { "content-type": "application/json" } }); }
      return inner(input, init);
    };
  }, [BOT, first]);
  await page.evaluate(() => { const el = document.querySelector(".transcript"); el.scrollTop = 0; el.dispatchEvent(new Event("scroll")); });
  await frame(page);
  const where = (seq) => page.evaluate((seq) => { const sc = document.querySelector(".transcript"); const el = sc.querySelector(`[data-seq="${seq}"]`); return el ? el.getBoundingClientRect().top - sc.getBoundingClientRect().top : null; }, seq);
  const anchored = await page.evaluate(() => { const sc = document.querySelector(".transcript"); const top = sc.getBoundingClientRect().top; return Number([...sc.querySelectorAll("[data-seq]")].find((e) => e.getBoundingClientRect().bottom > top + 1).getAttribute("data-seq")); });
  const before = await where(anchored);
  await page.getByRole("button", { name: "Charger les messages précédents" }).click();
  await page.waitForFunction((n) => document.querySelectorAll(".transcript [data-seq]").length > n, await page.locator(".transcript [data-seq]").count());
  await frame(page);
  assert.ok(Math.abs((await where(anchored)) - before) <= 2, `the same message stays at the same place (${before} → ${await where(anchored)})`);
  // A picture above finishes loading: it grows by 400 px; the place is still held.
  await page.evaluate(() => { const el = document.querySelector(".transcript [data-seq]"); const pad = document.createElement("div"); pad.style.height = "400px"; el.appendChild(pad); });
  await page.waitForTimeout(150);
  assert.ok(Math.abs((await where(anchored)) - before) <= 2, "held while something above grows");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a display error stays where it happened (ErrorBoundary.tsx): a card with « Réessayer », the rest of the page works", { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "fr-FR" });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=chatui&view=error&lang=fr`, { waitUntil: "networkidle" });
  await page.waitForSelector(".display-error");
  assert.equal(await page.locator(".display-error").count(), 2);
  assert.ok(await page.getByRole("button", { name: "OK" }).isVisible(), "the rest of the page is still drawn");
  assert.ok(await page.getByRole("button", { name: "Réessayer" }).first().isVisible());
  assert.ok(await page.getByRole("button", { name: "Recharger la page" }).isVisible());
  await ctx.close();
});

test("cards: drawn from events; an approval's buttons call its route with the decision; a trajectory compares", { skip }, async () => {
  const { page, ctx, errors } = await openChat();
  await page.evaluate(() => {
    const inner = window.fetch;
    window.__posts = [];
    window.fetch = (input, init) => {
      const url = typeof input === "string" ? input : input.url;
      if ((init?.method ?? "GET") !== "GET") window.__posts.push({ url: new URL(url, location.href).pathname, body: init.body ? JSON.parse(String(init.body)) : null });
      return inner(input, init);
    };
  });
  const seq = (await lastSeq(page)) + 1;
  await play(page, [{ seq, rev: 1, body: { kind: "card", card: { type: "approval", approvalId: "ap_test_1", title: "Envoyer l'e-mail à Paul", detail: "À : paul@example.com", tool: "mail_send", source: "Gmail", status: "pending" } } }]);
  // Cards carry no row number in the page: found by their words.
  const card = page.locator(".transcript .card", { hasText: "Envoyer l'e-mail à Paul" });
  await card.waitFor();
  await card.getByRole("button", { name: "Autoriser", exact: true }).click();
  await page.waitForFunction(() => window.__posts.some((p) => p.url === "/api/approvals/ap_test_1"));
  assert.deepEqual((await page.evaluate(() => window.__posts)).find((p) => p.url === "/api/approvals/ap_test_1").body, { decision: "allow" });
  // The server then rewrites the card: the buttons go.
  await play(page, [{ seq, rev: 2, body: { kind: "card", card: { type: "approval", approvalId: "ap_test_1", title: "Envoyer l'e-mail à Paul", detail: "À : paul@example.com", tool: "mail_send", source: "Gmail", status: "allowed" } } }]);
  await card.getByText("Autoriser", { exact: true }).waitFor({ state: "detached" });

  const renders = [1, 2, 3].map((n) => ({ id: 500 + n, n, stage: n === 1 ? "study" : "build", kind: "image", name: `affiche-${n}.png`, note: "", at: Date.now(), bytes: 1000, unchanged: n === 3, preview: true }));
  await play(page, [{ seq: seq + 1, rev: 1, body: { kind: "card", card: { type: "trajectory", creationId: "cre_t", title: "Affiche du concert", stage: "build", renders, total: 3, stalled: false } } }]);
  const traj = page.locator(".transcript .traj-card", { hasText: "Affiche du concert" });
  await traj.waitFor();
  assert.equal(await traj.locator(".traj-thumb").count(), 3);
  assert.equal(await traj.locator(".traj-same").count(), 1, "the unchanged render is marked");
  assert.equal(await traj.locator('[aria-current="step"]').innerText(), "2\nConstruire");
  await traj.getByRole("button", { name: "Comparer côte à côte" }).click();
  assert.equal(await traj.locator(".traj-side").count(), 2);
  assert.match(await traj.locator(".traj-same-note").innerText(), /Les rendus 2 et 3 sont identiques/);
  // The gallery draws its own sample pictures (trajectoryFixtures.ts setRenderSource): both sides really load.
  await page.waitForFunction(() => [...document.querySelectorAll(".traj-side img")].every((i) => i.complete && i.naturalWidth > 0));
  assert.deepEqual(errors.filter((e) => !/Failed to load resource/.test(e)), []);
  await ctx.close();
});

test("rapid model picks persist in order and the latest one stays in the header", { skip }, async () => {
  const { page, ctx, errors } = await openChat();
  try {
    await page.evaluate(() => {
      const original = window.fetch;
      window.__modelWrites = [];
      window.fetch = async (input, init) => {
        const path = new URL(typeof input === "string" ? input : input.url, location.href).pathname;
        if (path === "/api/models") return Response.json({ models: [
          { ref: "fixture:second", model: "second", provider: "Fixture", kind: "api" },
        ] });
        if (path.includes("/conversations/") && init?.method === "PATCH") {
          const model = JSON.parse(String(init.body)).model;
          window.__modelWrites.push(model);
          if (model === "auto") await new Promise(resolve => { window.__finishFirst = resolve; });
          window.__storedModel = model;
          return Response.json({ ok: true });
        }
        return original(input, init);
      };
    });
    const opener = page.getByRole("button", { name: "Modèle de cette conversation" });
    const dialog = page.getByRole("dialog", { name: "Modèle de cette conversation" });
    await opener.click();
    await dialog.getByRole("button", { name: "Auto", exact: true }).click();
    await page.waitForFunction(() => !!window.__finishFirst);
    await opener.click();
    await dialog.getByRole("button", { name: /^second/i }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await page.evaluate(() => window.__modelWrites), ["auto"]);
    await page.evaluate(() => window.__finishFirst());
    await page.waitForFunction(() => window.__storedModel === "fixture:second");
    await page.waitForFunction(() => document.querySelector(".work-model")?.textContent?.toLowerCase().includes("second"));
    assert.deepEqual(await page.evaluate(() => window.__modelWrites), ["auto", "fixture:second"]);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
