// The real RelayViewer and call store, synthetic JPEGs and a protocol peer that never touches a desktop.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
let browser, why;
try {
  const { chromium } = await import("playwright");
  browser = await chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
} catch (e) { why = String(e.message).split("\n")[0]; }
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why);

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<div id="root"></div><script type="module">
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { useStore } from "/src/store";
import { setLocale } from "/src/i18n";
import { RelayViewer } from "/src/components/MyComputer";
import "/src/styles/tokens.css";
import "/src/styles/base.css";
import "/src/styles/panels.css";
import "/src/styles/adaptive.css";
await setLocale("fr");
useStore.setState({ relay: [{ id: "demo", name: "Desktop", kind: "computer", platform: "linux", status: "online",
  session: { botId: "test-bot", botName: "Demo", grant: "once", since: Date.now() } }] });
window.setCall = call => useStore.setState({ call });
createRoot(document.querySelector("#root")).render(createElement(RelayViewer, { deviceId: "demo" }));
</script>`;

test("RelayViewer | opt-in, local vision, highlights, mouse, touch and keyboard annotations, Stop", { skip, timeout: 90_000 }, async t => {
  t.after(() => browser.close());
  const { createServer } = await import("vite");
  const server = await createServer({
    root, logLevel: "error", server: { host: "127.0.0.1", port: 0, hmr: false },
    // The test entry is injected below, so Vite cannot discover its React imports in index.html.
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "zustand"] },
  });
  t.after(() => server.close());
  await server.listen();
  const url = server.resolvedUrls.local[0] + "relay-test.html";
  const body = await server.transformIndexHtml("/relay-test.html", html);
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, hasTouch: true, locale: "fr-FR" });
  page.setDefaultTimeout(10_000);
  const errors = [], sent = [], requests = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.route(url, route => route.fulfill({ contentType: "text/html", body }));
  const ready = Promise.withResolvers();
  await page.routeWebSocket("**/api/relay/devices/demo/view", ws => {
    ws.onMessage(raw => {
      const m = JSON.parse(String(raw));
      sent.push(m);
      if (m.op === "probe" && m.bot === "test-bot") ws.send(JSON.stringify({ type: "reading", state: "available", bot: m.bot, id: "offer" }));
      if (m.op === "start" && m.id === "offer") {
        ws.send(JSON.stringify({ type: "reading", state: "active", id: "offer", visionAvailable: true }));
        ws.send(JSON.stringify({ type: "reading", state: "words", id: "offer", seq: 1, scene: { state: "stable", regions: 0 }, words: [
          { text: "Réglages", x: 90, y: 80, w: 200, h: 54 }, { text: "742", x: 630, y: 80, w: 100, h: 54 },
        ] }));
      }
      if (m.op === "vision" && m.id === "offer") {
        ws.send(JSON.stringify({ type: "reading", state: "vision", id: m.id, enabled: m.enabled }));
        if (m.enabled) ws.send(JSON.stringify({ type: "reading", state: "scene", id: m.id, seq: 1,
          scene: { state: "changed", regions: 3, description: "Le menu est ouvert.", target: "Réglages" } }));
      }
    });
    ready.resolve(ws);
  });
  await page.goto(url);
  await page.locator(".relay-stop").waitFor({ timeout: 35_000 });
  const peer = await ready.promise;
  const send = m => peer.send(JSON.stringify(m));
  await page.route("**/api/relay/devices/demo/stop", route => {
    requests.push(route.request().method());
    send({ type: "status", view: "stopped" });
    return route.fulfill({ json: { ok: true } });
  });
  const picture = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 900; canvas.height = 220;
    const c = canvas.getContext("2d");
    c.fillStyle = "white"; c.fillRect(0, 0, 900, 220);
    c.fillStyle = "black"; c.font = "46px sans-serif";
    c.fillText("Réglages", 90, 120); c.fillText("742", 630, 120);
    return canvas.toDataURL("image/jpeg").split(",")[1];
  });
  send({ type: "status", view: "live" });
  send({ type: "frame", seq: 1, data: picture });
  const start = page.getByRole("button", { name: /Repérer le texte/ });
  await start.waitFor();
  assert.ok(!sent.some(m => m.op === "start"));
  await start.click();
  const query = page.getByRole("searchbox");
  await query.fill("reglages");
  const marks = page.locator(".relay-stage span[aria-hidden=true]");
  await marks.first().waitFor();
  for (const [width, height] of [[1366, 768], [390, 844], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.waitForFunction(() => {
      const img = document.querySelector("img.relay-frame")?.getBoundingClientRect();
      const mark = document.querySelector(".relay-stage span[aria-hidden=true]")?.getBoundingClientRect();
      const stop = document.querySelector(".relay-stop")?.getBoundingClientRect();
      if (!img?.width || !mark || !stop) return false;
      const scale = Math.min(img.width / 900, img.height / 220);
      return Math.abs(mark.left - (img.left + img.width / 2 - 360 * scale)) < 3 &&
        Math.abs(mark.top - (img.top + img.height / 2 - 30 * scale)) < 3 &&
        document.body.scrollWidth <= innerWidth && stop.left >= 0 && stop.right <= innerWidth && stop.bottom <= innerHeight;
    });
  }
  await query.fill("entoure reglages");
  await page.locator('[data-cue="circle"]').waitFor();
  await query.fill("");
  await marks.first().waitFor({ state: "hidden" });
  // Final transcription can arrive after the VAD end signal.
  await page.evaluate(() => window.setCall({ botId: "test-bot", pipeline: "server", status: "live", hearing: false,
    muted: false, lines: [{ id: 8, role: "user", text: "Montre 742", final: true }] }));
  const arrow = page.locator('[data-cue="arrow"]');
  await arrow.waitFor();
  assert.ok((await arrow.boundingBox()).x > 844 / 2);
  await page.evaluate(() => window.setCall(null));
  await arrow.waitFor({ state: "hidden" });

  // Descriptions have separate consent. An obsolete or failed result cannot remain visible.
  await page.setViewportSize({ width: 390, height: 844 });
  const enable = page.getByRole("button", { name: /Décrire l’écran/ });
  const description = page.getByText(/Le menu est ouvert/);
  assert.ok(!sent.some(m => m.op === "vision"));
  await page.getByText("Écran stable").waitFor();
  await enable.click();
  await description.waitFor();
  await page.getByText("Écran modifié").waitFor();
  await page.getByRole("button", { name: "Arrêter la description" }).click();
  await description.waitFor({ state: "hidden" });
  send({ type: "reading", state: "scene", id: "offer", seq: 1, scene: { state: "stable", regions: 0, description: "Le menu est ouvert." } });
  await page.getByText("Écran stable").waitFor();
  assert.equal(await description.count(), 0);
  await enable.click();
  await description.waitFor();
  send({ type: "reading", state: "vision", id: "offer", enabled: false, error: true });
  await page.getByText("Description locale indisponible.").waitFor();
  await description.waitFor({ state: "hidden" });
  assert.deepEqual(sent.filter(m => m.op === "vision").map(m => m.enabled), [true, false, true]);
  await page.getByRole("button", { name: "Arrêter la lecture" }).click();
  await query.waitFor({ state: "hidden" });
  send({ type: "reading", state: "words", id: "offer", seq: 1, words: [{ text: "742", x: 12, y: 12, w: 64, h: 32 }] });

  // Drawing is local, works without OCR, and never forwards mouse, touch or keyboard input.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Annoter", exact: true }).click();
  const layer = page.locator("svg[data-relay-annotations]");
  const tool = page.getByLabel("Outil", { exact: true });
  await layer.waitFor();
  // A wrapping toolbar moves the picture before the next ResizeObserver delivery.
  // Force that layout change within one frame and check the actual hit surface.
  const alignment = await layer.evaluate(svg => {
    const toolbar = document.querySelector(".relay-annotation-tools");
    const image = document.querySelector("img.relay-frame");
    const before = image.getBoundingClientRect().top;
    const previous = toolbar.style.marginBottom;
    try {
      toolbar.style.marginBottom = "52px";
      const picture = image.getBoundingClientRect(), ink = svg.getBoundingClientRect();
      return { shift: picture.top - before, error: Math.max(Math.abs(ink.top - picture.top), Math.abs(ink.bottom - picture.bottom)) };
    } finally { toolbar.style.marginBottom = previous; }
  });
  assert.ok(Math.abs(alignment.shift) > 10, "toolbar must move the picture");
  assert.ok(alignment.error < 1, "drawing surface must move with the picture");
  const drag = async touch => {
    const rect = await layer.boundingBox();
    const p = (x, y) => ({ x: rect.x + rect.width * x, y: rect.y + rect.height * y });
    const a = p(0.2, 0.3), b = p(0.7, 0.8);
    if (touch) {
      const session = await page.context().newCDPSession(page);
      await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [a] });
      await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [b] });
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await session.detach();
    } else {
      await page.mouse.move(a.x, a.y); await page.mouse.down();
      await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up();
    }
  };
  await drag(false);
  await layer.locator('[data-mark="arrow"]').waitFor();
  await page.getByRole("button", { name: "Annuler le tracé" }).click();
  assert.equal(await layer.locator("[data-mark]").count(), 0);
  await tool.selectOption("circle");
  await drag(true);
  await layer.locator('[data-mark="circle"]').waitFor();
  await tool.selectOption("pen");
  await layer.press("Enter");
  await layer.press("ArrowRight");
  await layer.press("ArrowDown");
  await layer.press("Enter");
  await layer.locator('[data-mark="pen"]').waitFor();
  await page.getByRole("button", { name: "Tout effacer" }).click();
  assert.equal(await layer.locator("[data-mark]").count(), 0);
  await tool.selectOption("label");
  await page.getByLabel("Texte de la note").fill("NoteLocale");
  await layer.tap();
  await layer.locator('[data-mark="label"]').waitFor();
  assert.equal(await layer.locator("text").textContent(), "NoteLocale");
  await page.locator(".relay-stop").click();
  await layer.waitFor({ state: "hidden" });
  await page.locator("img.relay-frame").waitFor({ state: "hidden" });
  assert.deepEqual(requests, ["POST"]);
  assert.equal(await marks.count(), 0);
  assert.ok(sent.some(m => m.type === "ack" && m.seq === 1));
  assert.deepEqual(sent.filter(m => m.type === "reading").map(m => m.op), ["probe", "start", "vision", "vision", "vision", "stop"]);
  assert.ok(sent.every(m => m.type === "ack" || m.type === "reading"));
  assert.doesNotMatch(JSON.stringify(sent), /742|reglages|NoteLocale/i);
  assert.deepEqual(errors, []);
});
