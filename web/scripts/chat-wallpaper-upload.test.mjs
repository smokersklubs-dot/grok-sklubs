// « Mon fond » in real Chromium on the dev gallery: the viewer adds their own photo or video as the conversation's
// backdrop. A long, heavy video is cut to 10 seconds, made lighter and loops; a large photo is scaled down; both stay
// on this device (IndexedDB) and come back after a reload; a moving backdrop has a pause button that is remembered.
import assert from "node:assert/strict";
import { test } from "node:test";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

const playwright = await import("playwright").catch(() => null);
const skip = mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(playwright));

async function open(t, device) {
  const { createServer } = await import("vite");
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const server = await createServer({ root, logLevel: "error", server: { port: 0, strictPort: false } });
  await server.listen();
  const browser = await playwright.chromium.launch({ executablePath: process.env.SKLUBOT_CHROMIUM_EXECUTABLE });
  t.after(async () => { await browser.close(); await server.close(); });
  const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
  const page = await (await browser.newContext({ ...(device ?? { viewport: { width: 1440, height: 900 } }), locale: "fr-FR" })).newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(`${base}?dev=gallery&embed=1&section=chat&test=1&lang=fr`, { waitUntil: "networkidle" });
  await page.locator(".main.chat .chat-actions").waitFor({ timeout: 30_000 });
  assert.equal(await page.locator(".main.chat .chat-wallpaper-btn").isVisible(), false, "Simple mode hides the permanent shortcut");
  return { page, errors };
}
// In Simple mode the companion's visible menu is the supported entry point; no forced click of the hidden shortcut.
async function openPicker(page) {
  await page.locator(".main.chat .chat-actions").click();
  await page.getByRole("menuitem", { name: "Apparence du chat", exact: true }).click();
  await page.locator(".xfield-wallpaper-modal").waitFor({ state: "visible" });
}
const saved = page => page.evaluate(() => new Promise(res => {
  const r = indexedDB.open("sklubot-wallpaper");
  r.onsuccess = () => { const g = r.result.transaction("custom").objectStore("custom").getAll(); g.onsuccess = () => res(g.result.map(x => ({ kind: x.kind, bytes: x.media.size, w: x.width, h: x.height, duration: x.duration }))); };
  r.onerror = () => res([]);
}));
// A 14-second 1920×1080 noisy clip (long and heavy on purpose), recorded in the page itself so the test needs no fixture.
const makeVideo = page => page.evaluate(async () => {
  const c = Object.assign(document.createElement("canvas"), { width: 1920, height: 1080 }); const x = c.getContext("2d");
  const rec = new MediaRecorder(c.captureStream(30), { mimeType: "video/webm;codecs=vp8", videoBitsPerSecond: 4_000_000 });
  const parts = []; rec.ondataavailable = e => parts.push(e.data); const done = new Promise(r => rec.onstop = r);
  rec.start(); const t0 = performance.now();
  await new Promise(r => { const f = () => { const t = performance.now() - t0; for (let i = 0; i < 60; i++) { x.fillStyle = `hsl(${(i * 37 + t / 10) % 360} 80% 50%)`; x.fillRect(Math.random() * 1920, Math.random() * 1080, 160, 160); } if (t < 14_000) requestAnimationFrame(f); else r(); }; f(); });
  rec.stop(); await done; const b = new Blob(parts, { type: "video/webm" });
  // Returned as base64 text: a list of millions of numbers can overwhelm the browser connection.
  return await new Promise(r => { const f = new FileReader(); f.onload = () => r(String(f.result).split(",")[1]); f.readAsDataURL(b); });
});

test("desktop: a long video is cut to 10 s, made lighter, loops, pauses and survives a reload", { skip, timeout: 180_000 }, async t => {
  const { page, errors } = await open(t);
  // Recorded on a blank page of its own: a dev-server reload of the app cannot interrupt it.
  const blank = await page.context().newPage(); await blank.setContent("<!doctype html><title>clip</title>");
  const bytes = Buffer.from(await makeVideo(blank), "base64"); await blank.close();
  await openPicker(page);
  await page.locator(".wallpaper-tile.is-add").click(); // opens the file picker
  await page.locator(".wallpaper-settings input[type=file]").setInputFiles({ name: "clip.webm", mimeType: "video/webm", buffer: bytes });
  await page.locator(".wallpaper-tile.is-custom").waitFor({ timeout: 60_000 });
  const [v] = await saved(page);
  assert.equal(v.kind, "video");
  assert.ok(v.duration <= 10, `cut to 10 s: ${v.duration}`);
  assert.ok(v.w <= 1280 && v.h <= 1280, `scaled down: ${v.w}×${v.h}`);
  assert.ok(v.bytes < bytes.length && v.bytes <= 12 * 1024 * 1024, `lighter: ${bytes.length} → ${v.bytes}`);
  await page.locator(".wallpaper-actions .btn-primary").click();
  await page.locator(".main.chat.has-wallpaper .chat-wallpaper-layer video").waitFor();
  // It loops: well past its 10 seconds it is still playing.
  await page.waitForTimeout(12_000);
  assert.equal(await page.locator(".chat-wallpaper-layer video").evaluate(el => !el.paused && !el.ended), true, "the video loops");
  const pause = page.locator(".chat-wallpaper-pause");
  assert.equal(await pause.getAttribute("aria-label"), "Mettre le fond en pause");
  await pause.click();
  assert.equal(await page.locator(".chat-wallpaper-layer video").count(), 0, "paused: the still picture stays");
  await page.reload({ waitUntil: "networkidle" });
  await page.locator(".main.chat.has-wallpaper .chat-wallpaper-layer img").waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".chat-wallpaper-pause").getAttribute("aria-label"), "Relancer le fond", "the pause is remembered");
  assert.deepEqual(errors, []);
});

test("phone: a large photo is scaled down, removed with « Retirer », and 44 px controls", { skip, timeout: 120_000 }, async t => {
  const { page, errors } = await open(t, playwright.devices["iPhone 13"]);
  const png = await page.evaluate(() => { const c = Object.assign(document.createElement("canvas"), { width: 3600, height: 2400 }); const x = c.getContext("2d"); const g = x.createLinearGradient(0, 0, 3600, 2400); g.addColorStop(0, "#1b2f5c"); g.addColorStop(1, "#f6cd58"); x.fillStyle = g; x.fillRect(0, 0, 3600, 2400); return c.toDataURL("image/png").split(",")[1]; });
  await openPicker(page);
  await page.locator(".wallpaper-settings input[type=file]").setInputFiles({ name: "photo.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.locator(".wallpaper-tile.is-custom").waitFor({ timeout: 30_000 });
  const [p] = await saved(page);
  assert.equal(p.kind, "image"); assert.ok(Math.max(p.w, p.h) <= 2400, `${p.w}×${p.h}`);
  assert.equal(await page.locator(".wallpaper-segment").count(), 0, "a photo has no still/animated choice");
  for (const b of await page.locator(".wallpaper-own-actions > .btn").all()) assert.ok((await b.boundingBox()).height >= 44);
  await page.locator(".wallpaper-own-actions > .btn", { hasText: "Retirer" }).click();
  await page.locator(".wallpaper-tile.is-add").waitFor();
  assert.deepEqual(await saved(page), []);
  assert.deepEqual(errors, []);
});

test("a file that is not a picture or a video is refused with a clear message", { skip, timeout: 120_000 }, async t => {
  const { page } = await open(t);
  await openPicker(page);
  await page.locator(".wallpaper-settings input[type=file]").setInputFiles({ name: "notes.mp4", mimeType: "video/mp4", buffer: Buffer.from("not a video") });
  await page.locator(".wallpaper-error").waitFor({ timeout: 30_000 });
  assert.match(await page.locator(".wallpaper-error").textContent(), /ne peut pas être lu/);
  assert.deepEqual(await saved(page), []);
});
