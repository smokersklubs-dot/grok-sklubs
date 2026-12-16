// The bot's screen on a phone (TouchScreen.tsx, lib/touchView.ts, lib/remoteInput.ts, lib/phoneKeyboard.ts, lib/fullView.ts):
// browser tests with real touch input (Chrome DevTools Protocol Input.dispatchTouchEvent: touch AND pointer events, as a
// finger makes them) on the real large view (ComputerViewer.tsx) and the real noVNC client, talking to a fake remote
// computer in the page (dev/fakeVnc.ts) that logs every pointer and key message in remote pixels.
//
//   npm test -w web        (skipped, with a note, when Playwright or its Chromium is not installed)
//
// What is checked, at 390 × 844 and 360 × 740 (Android Chrome): a tap clicks the right remote pixel when fitted, at
// « Taille réelle » and after a pinch and a pan; a long press and a two-finger tap right-click; a one-finger drag turns
// the wheel when fitted and pans when zoomed, two fingers turn the wheel; a pinch zooms the screen and never the page; the
// page never scrolls; the phone keyboard (typing, composition, Backspace, Enter) and the special keys reach the remote;
// watching: double tap zooms and nothing is sent; full screen (Fullscreen API, and the CSS fallback without it) with its
// floating toolbar, and back; the view keeps clear of the keyboard; the trackpad mode; lower picture quality while a
// finger moves; the stream pauses in a background tab and closes with the view; the screenshot mode.
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { mustRun } from "./require-env.mjs";
import { execFileSync, spawn } from "node:child_process";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let chromium = null;
try { ({ chromium } = await import("playwright")); } catch { /* not installed */ }
let browser = null, server = null, base = "", why = chromium ? "" : "Playwright is not installed";
if (chromium) {
  try { browser = await chromium.launch(); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
}
const skip = browser ? false : mustRun("SKLUBOT_REQUIRE_BROWSER", why); // CI: a skip is a failure (require-env.mjs)
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const SHOTS = process.env.TOUCH_SHOTS; // a folder: the test also saves phone screenshots there

before(async () => {
  if (skip) return;
  const { createServer } = await import("vite");
  server = await createServer({ root: ROOT, logLevel: "error", server: { host: "127.0.0.1", port: 0, strictPort: false } });
  await server.listen();
  base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
});
after(async () => { await browser?.close(); await server?.close(); });

/** The large view on a phone, the fake remote connected and drawn. */
/**
 * The viewer on a phone. Opened in control mode a phone goes straight to full screen (ComputerViewer.tsx, lib/phoneFit.ts);
 * most tests start from the page view, so that full screen is left first unless `phoneFull` keeps it.
 */
async function open({ viewer = "live", control = true, width = 390, height = 844, init = null, phoneFull = false, onFail = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: "fr-FR", userAgent: ANDROID });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errors = [];
  const consoleLog = [];
  page.on("pageerror", (e) => errors.push(e.message));
  if (onFail) page.on("console", (m) => { if (consoleLog.length < 200) consoleLog.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
  // The desktop container (docker run) creates a network interface while the page loads, and Chromium then fails its requests with
  // net::ERR_NETWORK_CHANGED (seen on CI, reproduced locally by creating Docker networks during the load: the page never rendered,
  // no WebSocket opened — not a VNC problem). Retry the load after such a change; nothing else is relaxed.
  const url = `${base}?dev=gallery&embed=1&section=ecran&lang=fr&viewer=${viewer}&control=${control ? 1 : 0}`;
  let reloads = 0, reloadTimer = null;
  page.on("requestfailed", (r) => {
    if (!/ERR_NETWORK_CHANGED/.test(r.failure()?.errorText ?? "") || reloads >= 40) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => { reloads++; for (let i = errors.length - 1; i >= 0; i--) if (/Failed to fetch dynamically imported module/.test(errors[i])) errors.splice(i, 1); /* the same network change, reloaded below */ page.reload({ waitUntil: "domcontentloaded" }).catch(() => {}); }, 700);
  });
  for (let attempt = 1; ; attempt++) {
    try { await page.goto(url, { waitUntil: "domcontentloaded", timeout: 90000 }); break; }
    catch (e) { if (!/ERR_NETWORK_CHANGED/.test(String(e)) || attempt >= 40) throw e; await new Promise((r) => setTimeout(r, 700)); }
  }
  // 240 s, not 120: in CI the real bot computer (Docker) can be slow to draw its first frame under load (flaked repeatedly at 15 s, then 60 s, then 120 s when several runs queue at once).
  try {
  if (viewer === "live") await page.waitForFunction(() => { const c = document.querySelector(".live-screen canvas"); return !!c && c.width === 1280 && (window.__sklubotRealScreen || (!!window.__vnc && window.__vnc.encodings.length > 0)); }, null, { timeout: 240000 });
  else await page.waitForFunction(() => { const i = document.querySelector(".viewer-shot img"); return !!i && i.naturalWidth > 0; }, null, { timeout: 60000 });
  } catch (e) { // diagnostics only (no change to what is waited for): say WHERE the first frame is stuck, then fail as before
    if (onFail) { try { await onFail(page, consoleLog, errors); } catch (d) { console.error("diagnostics failed:", d?.message); } }
    throw e;
  }
  await page.waitForTimeout(300);
  if (control && !phoneFull && (await page.locator(".screen-frame.is-full").count())) {
    await page.getByRole("button", { name: "Afficher les commandes" }).click();
    await page.locator(".ts-float").getByRole("button", { name: "Quitter le plein écran" }).click();
    await page.waitForFunction(() => !document.querySelector(".screen-frame.is-full"));
    await page.waitForTimeout(200);
  }
  const cdp = await ctx.newCDPSession(page);
  return { ctx, page, cdp, errors };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`) }); };

// ── Fingers (CDP Input.dispatchTouchEvent) ──
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const touch = (cdp, type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((p, i) => ({ x: p.x, y: p.y, id: p.id ?? i, radiusX: 4, radiusY: 4, force: 1 })) });
async function tap(cdp, p, hold = 40) { await touch(cdp, "touchStart", [p]); await sleep(hold); await touch(cdp, "touchEnd", []); await sleep(60); }
async function drag(cdp, from, to, steps = 10) {
  await touch(cdp, "touchStart", [from]);
  for (let i = 1; i <= steps; i++) { await touch(cdp, "touchMove", [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]); await sleep(16); }
  await touch(cdp, "touchEnd", []);
  await sleep(80);
}
/** Two fingers from a0/b0 to a1/b1. */
async function two(cdp, a0, b0, a1, b1, steps = 10) {
  await touch(cdp, "touchStart", [{ ...a0, id: 0 }, { ...b0, id: 1 }]);
  for (let i = 1; i <= steps; i++) {
    const k = i / steps;
    await touch(cdp, "touchMove", [{ x: a0.x + (a1.x - a0.x) * k, y: a0.y + (a1.y - a0.y) * k, id: 0 }, { x: b0.x + (b1.x - b0.x) * k, y: b0.y + (b1.y - b0.y) * k, id: 1 }]);
    await sleep(16);
  }
  await touch(cdp, "touchEnd", []);
  await sleep(80);
}

/** Where remote pixel (x, y) is on the page now (the canvas's on-screen rectangle includes the zoom). */
const at = (page, x, y) => page.evaluate(([x, y]) => {
  const c = document.querySelector(".live-screen canvas, .viewer-shot img"), r = c.getBoundingClientRect();
  const w = c.width || c.naturalWidth, h = c.height || c.naturalHeight;
  return { x: r.left + ((x + 0.5) * r.width) / w, y: r.top + ((y + 0.5) * r.height) / h };
}, [x, y]);
const log = (page) => page.evaluate(() => JSON.parse(JSON.stringify(window.__vnc)));
const zoom = (page) => page.evaluate(() => Number(document.querySelector(".ts-viewport").dataset.zoom));
/** The presses (button mask going up) logged since index `from`. */
async function presses(page, from = 0) {
  const l = await log(page);
  const out = [];
  let prev = 0;
  l.pointer.forEach((p, i) => { if (i >= from && p.mask & ~prev) out.push({ mask: p.mask & ~prev, x: p.x, y: p.y }); prev = p.mask; });
  return out;
}
const count = async (page) => (await log(page)).pointer.length;
const near = (a, b, tol, what) => assert.ok(Math.abs(a.x - b.x) <= tol && Math.abs(a.y - b.y) <= tol, `${what}: got (${a.x}, ${a.y}), wanted (${b.x}, ${b.y}) ±${tol}`);

const BTN1 = { x: 136, y: 218 }; // the centre of button 1 on the fake screen (fakeVnc.ts)
const BTN96 = { x: 1126, y: 638 }; // the centre of button 96

for (const [width, height] of [[390, 844], [360, 740]]) {
  test(`${width}×${height}: a tap clicks the right remote pixel, fitted, at « Taille réelle » and after a pinch and a pan`, { skip }, async () => {
    const { ctx, page, cdp, errors } = await open({ width, height });
    // Fitted: one CSS pixel is about 3.5 remote pixels.
    for (const target of [BTN1, BTN96]) {
      const from = await count(page);
      await tap(cdp, await at(page, target.x, target.y));
      const p = await presses(page, from);
      assert.equal(p.length, 1, "one press");
      assert.equal(p[0].mask, 1, "left button");
      near(p[0], target, 3, "fitted tap");
    }
    // « Taille réelle »: one remote pixel per CSS pixel, centred.
    await page.getByRole("button", { name: "Taille réelle" }).click();
    await sleep(150);
    assert.ok((await zoom(page)) >= 3, "zoomed to real size");
    const centre = { x: 640, y: 400 };
    let from = await count(page);
    await tap(cdp, await at(page, centre.x, centre.y));
    near((await presses(page, from))[0], centre, 1, "tap at real size");
    await page.getByRole("button", { name: "Ajuster" }).click();
    await sleep(150);
    assert.equal(await zoom(page), 1);
    // A pinch (zoom ×2.2 around a point), then a pan with one finger, then a tap.
    const c = await at(page, 400, 300);
    await two(cdp, { x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }, { x: c.x - 66, y: c.y }, { x: c.x + 66, y: c.y });
    const z = await zoom(page);
    assert.ok(z > 1.8 && z < 2.6, `pinched to about ×2.2 (got ${z})`);
    const before = await count(page);
    await drag(cdp, { x: width / 2, y: 400 }, { x: width / 2 + 60, y: 430 });
    assert.equal(await count(page), before, "a drag while zoomed pans the view, nothing reaches the remote");
    const target = { x: 300, y: 260 };
    from = await count(page);
    await tap(cdp, await at(page, target.x, target.y));
    near((await presses(page, from))[0], target, 2, "tap after pinch and pan");
    assert.equal(await page.evaluate(() => document.getElementById("noVNC_mouse_capture_elem")?.style.display ?? "none"), "none", "noVNC's mouse capture is released after each tap");
    if (width === 390) await shot(page, "02-zoomed-control");
    assert.deepEqual(errors, []);
    await ctx.close();
  });
}

test("a long press and a two-finger tap right-click; a double tap double-clicks on the same pixel", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  let from = await count(page);
  const p = await at(page, BTN1.x, BTN1.y);
  await tap(cdp, p, 750);
  let pr = await presses(page, from);
  assert.equal(pr.length, 1);
  assert.equal(pr[0].mask, 4, "right button");
  near(pr[0], BTN1, 3, "long press");
  from = await count(page);
  const q = await at(page, 700, 500);
  await two(cdp, { x: q.x - 15, y: q.y }, { x: q.x + 15, y: q.y }, { x: q.x - 15, y: q.y }, { x: q.x + 15, y: q.y }, 1);
  pr = await presses(page, from);
  assert.equal(pr.length, 1);
  assert.equal(pr[0].mask, 4, "two-finger tap: right button");
  from = await count(page);
  await tap(cdp, p);
  await tap(cdp, { x: p.x + 4, y: p.y + 3 });
  pr = await presses(page, from);
  assert.equal(pr.length, 2, "two clicks");
  assert.deepEqual([pr[1].x, pr[1].y], [pr[0].x, pr[0].y], "the second click on the first one's pixel");
  await ctx.close();
});

test("one-finger drag turns the wheel when fitted (the page follows the finger); two fingers turn it when zoomed; the page never scrolls", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  const mid = await at(page, 640, 400);
  let from = await count(page);
  await drag(cdp, mid, { x: mid.x, y: mid.y - 120 });
  let pr = await presses(page, from);
  assert.ok(pr.length >= 3, `wheel steps sent (${pr.length})`);
  assert.ok(pr.every((p) => p.mask === 16), "finger up: the wheel turns down (button 5)");
  from = await count(page);
  await drag(cdp, mid, { x: mid.x, y: mid.y + 80 });
  pr = await presses(page, from);
  assert.ok(pr.length >= 2 && pr.every((p) => p.mask === 8), "finger down: the wheel turns up (button 4)");
  // Pull-to-refresh / page scroll: a drag down from the top of the screen moves nothing on the page.
  await page.evaluate(() => { window.__still = true; });
  await drag(cdp, { x: 200, y: 120 }, { x: 200, y: 600 }, 14);
  assert.equal(await page.evaluate(() => [window.scrollY, document.scrollingElement.scrollTop, window.visualViewport.scale, window.__still].join()), "0,0,1,true");
  const style = await page.evaluate(() => { const s = getComputedStyle(document.querySelector(".ts-viewport")); return [s.touchAction, s.overscrollBehaviorY]; });
  assert.deepEqual(style, ["none", "contain"]);
  // Zoomed: two fingers scroll the remote page.
  await page.getByRole("button", { name: "Taille réelle" }).click();
  await sleep(120);
  from = await count(page);
  await two(cdp, { x: 170, y: 420 }, { x: 230, y: 420 }, { x: 170, y: 300 }, { x: 230, y: 300 });
  pr = await presses(page, from);
  assert.ok(pr.length >= 2 && pr.every((p) => p.mask === 16), "two fingers up: wheel down");
  await ctx.close();
});

test("a pinch zooms the remote screen inside the view, never the page, and sends nothing", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  const n = await count(page);
  await two(cdp, { x: 170, y: 360 }, { x: 220, y: 360 }, { x: 80, y: 360 }, { x: 310, y: 360 }, 14);
  assert.ok((await zoom(page)) > 3, "zoomed");
  assert.equal(await count(page), n, "nothing sent");
  assert.equal(await page.evaluate(() => window.visualViewport.scale), 1, "the page itself is not zoomed");
  const box = await page.evaluate(() => { const v = document.querySelector(".ts-viewport").getBoundingClientRect(), c = document.querySelector(".live-screen canvas").getBoundingClientRect(); return { v: v.toJSON(), c: c.toJSON(), docW: document.documentElement.scrollWidth }; });
  assert.ok(box.c.width > box.v.width * 2, "the picture is larger than its view");
  assert.equal(box.docW, 390, "no sideways page scroll");
  // Pinching back out stops at « fitted ».
  await two(cdp, { x: 60, y: 360 }, { x: 330, y: 360 }, { x: 190, y: 360 }, { x: 200, y: 360 }, 14);
  assert.equal(await zoom(page), 1);
  await ctx.close();
});

test("the phone keyboard and the special keys reach the remote (typing, composition, Backspace, Enter, Échap, Ctrl+C)", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  await page.getByRole("button", { name: "Clavier" }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.className), "ts-field", "the hidden field has the focus (the phone opens its keyboard)");
  await page.keyboard.type("Bonjour");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  // An Android keyboard composing a word, then committing it (with an autocorrection of the last letter).
  await cdp.send("Input.imeSetComposition", { text: "sal", selectionStart: 3, selectionEnd: 3 });
  await cdp.send("Input.imeSetComposition", { text: "salit", selectionStart: 5, selectionEnd: 5 });
  await cdp.send("Input.insertText", { text: "salut" });
  await sleep(80);
  await page.getByRole("button", { name: "Touches" }).click();
  assert.equal(await page.evaluate(() => document.activeElement?.className), "ts-field", "the keys bar keeps the keyboard open");
  await page.getByRole("button", { name: "Échap" }).click();
  await page.getByRole("button", { name: "Copier (Ctrl+C)" }).click();
  await shot(page, "03-keyboard-keys");
  const downs = (await log(page)).keys.filter((k) => k.down).map((k) => k.keysym);
  const typed = String.fromCharCode(...downs.filter((k) => k < 0x100));
  assert.ok(typed.startsWith("Bonjour"), `typed: ${typed}`);
  assert.ok(downs.includes(0xff08) && downs.includes(0xff0d), "Backspace and Enter");
  // The composition's net effect: "salut" (s a l i t, then the i and t replaced by u t).
  const after = downs.slice(downs.indexOf(0xff0d) + 1);
  let text = "";
  for (const k of after) { if (k === 0xff08) text = text.slice(0, -1); else if (k < 0x100) text += String.fromCharCode(k); else break; }
  assert.equal(text, "salut");
  assert.ok(downs.includes(0xff1b), "Échap");
  const i = downs.lastIndexOf(0xffe3);
  assert.equal(downs[i + 1], 0x63, "Ctrl held, then c");
  await ctx.close();
});

test("watching: double tap zooms in at the point and back, a drag pans, and nothing is sent", { skip }, async () => {
  const { ctx, page, cdp } = await open({ control: false });
  await shot(page, "01-watching");
  const n = await count(page);
  const p = await at(page, 1000, 600);
  await tap(cdp, p); await tap(cdp, p);
  await sleep(100);
  assert.ok((await zoom(page)) > 2, "double tap zoomed in");
  const q = await page.evaluate(() => { const v = document.querySelector(".ts-viewport").getBoundingClientRect(); return { x: v.left + v.width / 2, y: v.top + v.height / 2 }; });
  const r = await at(page, 1000, 600);
  assert.ok(Math.hypot(r.x - q.x, r.y - q.y) < 160, "the tapped point is brought towards the middle");
  await drag(cdp, { x: 200, y: 400 }, { x: 260, y: 400 });
  await tap(cdp, { x: 200, y: 400 }); await tap(cdp, { x: 200, y: 400 });
  await sleep(100);
  assert.equal(await zoom(page), 1, "double tap again: fitted");
  assert.equal(await count(page), n, "watching never sends input");
  assert.equal(await page.getByRole("button", { name: "Clavier" }).count(), 0, "no keyboard while watching");
  await ctx.close();
});

for (const fallback of [false, true]) {
  test(`full screen${fallback ? " without the Fullscreen API (Safari on iPhone: CSS fallback)" : ""}: the screen fills the device, a floating toolbar with « Rendre la main », and back`, { skip }, async () => {
    const init = fallback ? () => { Object.defineProperty(Document.prototype, "fullscreenEnabled", { get: () => false }); } : null;
    const { ctx, page, cdp } = await open({ init });
    await page.getByRole("button", { name: "Taille réelle" }).click();
    await sleep(100);
    const zBefore = await zoom(page);
    await page.locator(".viewer-touch").getByRole("button", { name: "Plein écran" }).click();
    await page.waitForSelector(".screen-frame.is-full");
    // The browser's full-screen switch and the picture's refit settle first.
    await page.waitForFunction(() => { const r = document.querySelector(".screen-frame.is-full").getBoundingClientRect(), c = document.querySelector(".live-screen canvas").getBoundingClientRect(); return Math.round(r.width) === 390 && Math.round(r.height) === 844 && c.width >= 388; }, null, { timeout: 5000 });
    await sleep(300);
    const frame = await page.evaluate(() => { const r = document.querySelector(".screen-frame.is-full").getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round); });
    assert.deepEqual(frame, [0, 0, 390, 844], "the whole device");
    if (fallback) assert.equal(await page.locator(".screen-frame.is-pseudo-full").count(), 1, "the CSS version");
    assert.equal(await zoom(page), 1, "full screen starts fitted");
    const canvas = await page.evaluate(() => document.querySelector(".live-screen canvas").getBoundingClientRect().width);
    assert.ok(canvas >= 388, "the picture uses the device's width");
    const bar = page.locator(".ts-float");
    await bar.getByRole("button", { name: "Rendre la main à jiren" }).waitFor();
    await shot(page, fallback ? "05-fullscreen-css" : "04-fullscreen");
    // A tap in full screen still clicks the right pixel.
    const from = await count(page);
    await tap(cdp, await at(page, BTN96.x, BTN96.y));
    near((await presses(page, from))[0], BTN96, 3, "tap in full screen");
    // The toolbar hides by itself; the handle at the top edge brings it back.
    await page.waitForFunction(() => !document.querySelector(".ts-float").classList.contains("is-shown"), null, { timeout: 7000 });
    await page.getByRole("button", { name: "Afficher les commandes" }).click();
    assert.ok(await page.evaluate(() => document.querySelector(".ts-float").classList.contains("is-shown")));
    await bar.getByRole("button", { name: "Quitter le plein écran" }).click();
    await page.waitForFunction(() => !document.querySelector(".screen-frame.is-full"));
    await sleep(200);
    assert.equal(await zoom(page), zBefore, "the view from before comes back");
    await ctx.close();
  });
}

test("landscape phone (844 × 390): the screen gets the height, the toolbar stays reachable; full screen in landscape", { skip }, async () => {
  const { ctx, page } = await open({ width: 844, height: 390 });
  const r = await page.evaluate(() => document.querySelector(".live-screen canvas").getBoundingClientRect().toJSON());
  assert.ok(r.height >= 200, `screen height ${r.height}`);
  const bar = await page.evaluate(() => document.querySelector(".viewer-touch").getBoundingClientRect().toJSON());
  assert.ok(bar.bottom <= 390 && bar.top > 0, "toolbar on screen");
  await shot(page, "06-landscape");
  await page.locator(".viewer-touch").getByRole("button", { name: "Plein écran" }).click();
  await page.waitForSelector(".screen-frame.is-full");
  await sleep(300);
  const c = await page.evaluate(() => document.querySelector(".live-screen canvas").getBoundingClientRect().toJSON());
  assert.ok(c.height >= 380, `full-screen picture height ${c.height}`);
  await shot(page, "07-landscape-fullscreen");
  await ctx.close();
});

test("the phone keyboard never covers the screen: the view ends above it (VisualViewport)", { skip }, async () => {
  // A fake visual viewport, as Safari reports it while its keyboard is open (the layout viewport keeps its height).
  const init = () => {
    const vv = new EventTarget();
    Object.assign(vv, { height: 844, width: 390, offsetTop: 0, offsetLeft: 0, scale: 1, pageTop: 0, pageLeft: 0 });
    Object.defineProperty(window, "visualViewport", { get: () => vv });
    window.__vv = vv;
  };
  const { ctx, page } = await open({ init });
  await page.getByRole("button", { name: "Clavier" }).click();
  await page.evaluate(() => { window.__vv.height = 844 - 320; window.__vv.dispatchEvent(new Event("resize")); });
  await sleep(150);
  const v = await page.evaluate(() => document.querySelector(".viewer").getBoundingClientRect().bottom);
  assert.equal(Math.round(v), 844 - 320, "the view ends at the keyboard's top");
  const toolbar = await page.evaluate(() => document.querySelector(".viewer-touch").getBoundingClientRect().bottom);
  assert.ok(toolbar <= 844 - 320 + 1, "the toolbar sits above the keyboard");
  await page.evaluate(() => { window.__vv.height = 844; window.__vv.dispatchEvent(new Event("resize")); });
  await sleep(100);
  assert.equal(Math.round(await page.evaluate(() => document.querySelector(".viewer").getBoundingClientRect().bottom)), 844);
  await ctx.close();
});

test("trackpad mode: the finger moves a pointer, a tap clicks where the pointer is (not under the finger)", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  await page.getByRole("button", { name: "Pavé tactile" }).click();
  await page.waitForSelector(".ts-cursor");
  let from = await count(page);
  await drag(cdp, { x: 100, y: 500 }, { x: 160, y: 500 }, 12);
  const moves = (await log(page)).pointer.slice(from);
  assert.ok(moves.length > 0 && moves.every((m) => m.mask === 0), "moves without a button");
  const last = moves.at(-1);
  assert.ok(last.x > 640 + 100 && Math.abs(last.y - 400) <= 2, `moved right from the middle (${last.x}, ${last.y})`);
  from = await count(page);
  await tap(cdp, { x: 60, y: 560 });
  const pr = await presses(page, from);
  assert.equal(pr.length, 1);
  near(pr[0], last, 0, "clicked at the pointer");
  await ctx.close();
});

test("while a finger moves the picture quality drops, then comes back (fewer bytes per frame)", { skip }, async () => {
  const { ctx, page, cdp } = await open();
  const before = (await log(page)).encodings.length;
  await drag(cdp, { x: 200, y: 500 }, { x: 200, y: 380 });
  await sleep(700);
  const enc = (await log(page)).encodings.slice(before);
  // noVNC sends its JPEG quality as a pseudo-encoding: -32 + level (RFC 6143 §7.7.4 family, noVNC lib/encodings.js).
  assert.ok(enc.includes(-32 + 2), "quality 2 while dragging");
  assert.equal(enc.filter((e) => e >= -32 && e <= -23).at(-1), -32 + 6, "back to quality 6");
  await ctx.close();
});

test("a background tab pauses the stream, it comes back with the tab; closing the view closes it", { skip }, async () => {
  const init = () => {
    let state = "visible";
    Object.defineProperty(Document.prototype, "visibilityState", { get: () => state });
    Object.defineProperty(Document.prototype, "hidden", { get: () => state === "hidden" });
    window.__setVisible = (v) => { state = v ? "visible" : "hidden"; document.dispatchEvent(new Event("visibilitychange")); };
  };
  const { ctx, page, errors } = await open({ init });
  const l0 = await log(page);
  await page.evaluate(() => window.__setVisible(false));
  await page.waitForFunction((n) => window.__vnc.closed > n, l0.closed, { timeout: 8000 });
  assert.equal(await page.locator(".live-wait").count(), 0, "a pause is not shown as a lost connection");
  await page.evaluate(() => window.__setVisible(true));
  await page.waitForFunction((n) => window.__vnc.opened > n, l0.opened, { timeout: 4000 });
  await page.waitForFunction(() => document.querySelector(".live-screen canvas")?.width === 1280);
  const l1 = await log(page);
  await page.getByRole("button", { name: "Fermer" }).first().click();
  await page.waitForFunction((n) => window.__vnc.closed > n, l1.closed, { timeout: 4000 });
  assert.equal(await page.locator(".ts").count(), 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("screenshot mode (no live stream): a tap clicks at the screenshot's pixel, a drag scrolls, a long press says there is no right click", { skip }, async () => {
  const { ctx, page, cdp } = await open({ viewer: "shot" });
  const calls = () => page.evaluate(() => window.__viewerCalls.filter((c) => c.path.endsWith("/screen/input")).map((c) => c.body));
  // Full-screen exit can leave a moving screenshot. Wait for the real hit
  // target and for the recorded input instead of guessing the runner speed.
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".viewer-shot:not(.is-full) .ts.is-control .ts-viewport").tap({ trial: true });
  const point = await at(page, 160, 100);
  await page.touchscreen.tap(point.x, point.y);
  await page.waitForFunction(() => window.__viewerCalls.some(c => c.path.endsWith("/screen/input")), null, { timeout: 5000 });
  let c = await calls();
  assert.equal(c.length, 1);
  assert.equal(c[0].type, "click");
  near(c[0], { x: 160, y: 100 }, 1, "screenshot tap");
  await drag(cdp, await at(page, 160, 150), { ...(await at(page, 160, 150)), y: (await at(page, 160, 150)).y - 100 });
  await page.waitForFunction(() => window.__viewerCalls.some(c => c.path.endsWith("/screen/input") && c.body.type === "scroll"), null, { timeout: 5000 });
  await sleep(300); // allow the wheel queue to drain before checking the long press
  c = await calls();
  assert.equal(c.filter(call => call.type === "click").length, 1, "no delayed duplicate click");
  assert.equal(c.at(-1).type, "scroll");
  assert.ok(c.at(-1).dy > 0, "finger up: scroll down");
  const n = c.length;
  await tap(cdp, await at(page, 100, 100), 750);
  await sleep(200);
  assert.equal((await calls()).length, n, "no request for a long press");
  await page.getByText("Le clic droit n’est pas possible sur cet écran.").waitFor();
  await ctx.close();
});

test("« Rendre la main » in the full-screen toolbar hands back (the same server call as everywhere) and the view keeps watching", { skip }, async () => {
  const { ctx, page } = await open();
  await page.locator(".viewer-touch").getByRole("button", { name: "Plein écran" }).click();
  await page.waitForSelector(".screen-frame.is-full");
  await page.locator(".ts-float").getByRole("button", { name: "Rendre la main à jiren" }).click();
  await page.waitForFunction(() => window.__viewerCalls.some((c) => c.path.endsWith("/desktop/handback")));
  await page.locator(".ts-float").getByRole("button", { name: "Prendre la main" }).waitFor();
  assert.equal(await page.locator(".ts-float").getByRole("button", { name: "Clavier" }).count(), 0, "no keyboard while watching");
  assert.equal(await page.locator(".screen-frame.is-full").count(), 1, "still full screen");
  await ctx.close();
});

test("taking control from watching keeps the live stream (the old stream's late close is not a drop) and the first tap clicks", { skip }, async () => {
  const { ctx, page, cdp, errors } = await open({ control: false });
  const opened = (await log(page)).opened;
  await page.locator(".viewer-foot").getByRole("button", { name: "Prendre la main" }).click();
  await page.waitForFunction((n) => window.__vnc.opened > n && document.querySelector(".live-screen canvas")?.width === 1280, opened, { timeout: 5000 });
  await sleep(400);
  assert.equal(await page.locator(".viewer-shot").count(), 0, "no fallback to screenshots");
  assert.equal(await page.locator(".live-screen").count(), 1);
  const from = await count(page);
  await tap(cdp, await at(page, BTN1.x, BTN1.y));
  near((await presses(page, from))[0], BTN1, 3, "tap after taking control");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("« Prendre la main » on a phone: straight to full screen, and the bot's screen is asked for the phone's size (upright)", { skip }, async () => {
  const fits = (page) => page.evaluate(() => window.__viewerCalls.filter((c) => c.path.endsWith("/desktop/fit")).map((c) => c.body));
  // Opened in control mode (the details panel's « Prendre la main »).
  {
    const { ctx, page } = await open({ phoneFull: true });
    await page.waitForSelector(".screen-frame.is-full");
    const frame = await page.evaluate(() => { const r = document.querySelector(".screen-frame.is-full").getBoundingClientRect(); return [r.width, r.height].map(Math.round); });
    assert.deepEqual(frame, [390, 844], "the whole phone");
    await page.waitForFunction(() => window.__viewerCalls.some((c) => c.path.endsWith("/desktop/fit")), null, { timeout: 4000 });
    const [size] = await fits(page);
    assert.equal(size.width, 390, "the phone's width");
    assert.ok(size.height >= 800 && size.height <= 844 && size.height % 2 === 0, `the phone's height (${size.height})`);
    await shot(page, "10-phone-takeover");
    await ctx.close();
  }
  // From watching: the tap on « Prendre la main » carries the full screen.
  {
    const { ctx, page } = await open({ control: false });
    assert.equal((await fits(page)).length, 0, "watching never resizes the bot's screen");
    await page.locator(".viewer-foot").getByRole("button", { name: "Prendre la main" }).click();
    await page.waitForSelector(".screen-frame.is-full");
    await page.waitForFunction(() => window.__viewerCalls.some((c) => c.path.endsWith("/desktop/fit")), null, { timeout: 5000 });
    assert.equal((await fits(page))[0].width, 390);
    await ctx.close();
  }
});

test("an older computer (made before the screen could change size): said over the screen, restarted in one tap, then the phone size is asked again", { skip }, async () => {
  const { ctx, page, errors } = await open({ phoneFull: true, init: () => { window.__fitAnswer = { ok: false, reason: "outdated" }; } });
  await page.waitForSelector(".screen-frame.is-full");
  const notice = page.locator(".ts-notice");
  await notice.waitFor({ timeout: 5000 });
  assert.match(await notice.textContent(), /avant la dernière mise à jour/);
  await shot(page, "11-old-computer");
  const box = await notice.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390, "within the phone");
  await page.evaluate(() => { delete window.__fitAnswer; window.__viewerCalls.length = 0; });
  await notice.getByRole("button", { name: "Redémarrer l’ordinateur" }).click();
  await page.waitForFunction(() => window.__viewerCalls.some((c) => c.path.endsWith("/desktop/fit")), null, { timeout: 15000 });
  const order = await page.evaluate(() => window.__viewerCalls.map((c) => c.path.split("/").pop()).filter((p) => p === "sleep" || p === "wake" || p === "fit"));
  assert.deepEqual(order.slice(0, 3), ["sleep", "wake", "fit"], "put to sleep, woken (made again from the new image), then the phone size");
  assert.equal(await notice.count(), 0, "the notice is gone");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("accessibility of the viewer on a phone (the same audit as check:a11y): watching, driving, keys bar, full screen, screenshot mode", { skip }, async () => {
  const { pageAudit } = await import("./a11y-rules.mjs");
  const found = [];
  for (const [opts, step] of [[{ control: false }, null], [{}, "keys"], [{}, "full"], [{ viewer: "shot" }, null]]) {
    const { ctx, page } = await open(opts);
    if (step === "keys") { await page.getByRole("button", { name: "Clavier" }).click(); await page.getByRole("button", { name: "Touches" }).click(); }
    if (step === "full") { await page.locator(".viewer-touch").getByRole("button", { name: "Plein écran" }).click(); await page.waitForSelector(".screen-frame.is-full"); }
    for (const f of await page.evaluate(`(${pageAudit.toString()})()`)) found.push(`${JSON.stringify(opts)} ${step ?? ""}: ${f}`);
    const small = await page.evaluate(() => [...document.querySelectorAll(".ts-btn, .ts-key, .ts-edge")].filter((b) => getComputedStyle(b).display !== "none").map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent || b.getAttribute("aria-label"), w: r.width, h: r.height }; }).filter((r) => r.w < 44 || r.h < 40));
    for (const s of small) found.push(`${JSON.stringify(opts)} ${step ?? ""}: small target ${s.t} ${Math.round(s.w)}×${Math.round(s.h)}`);
    await ctx.close();
  }
  assert.deepEqual(found, []);
});

// ── A real computer: the bot desktop image (docker/desktop) with its real screen server (x11vnc behind
// screen-relay.sh, as server/src/linux.ts reaches it), bridged to a local WebSocket the real noVNC client opens. The
// pointer position the remote X server reports (xdotool getmouselocation) must be the remote pixel that was tapped.
let dockerWhy = "";
try { execFileSync("docker", ["image", "inspect", "sklubot-desktop"], { stdio: "ignore", timeout: 10000 }); } catch { dockerWhy = "Docker or the sklubot-desktop image (npm run computer:build) is not available"; }

test("a real bot computer (Docker): a tap, at fit and at real size, puts the remote pointer on the tapped pixel", { skip: skip || mustRun("SKLUBOT_REQUIRE_DOCKER", dockerWhy), timeout: 420000 }, async () => {
  const name = `sk-touch-${process.pid}`;
  execFileSync("docker", ["run", "-d", "--rm", "--name", name, "--init", "--shm-size", "256m", "sklubot-desktop"], { stdio: "ignore", timeout: 60000 });
  const { WebSocketServer } = await import("ws");
  let bytesOut = 0, bytesIn = 0;
  const wss = new WebSocketServer({ port: 0 });
  wss.on("connection", (ws) => {
    const relay = spawn("docker", ["exec", "-i", name, "/opt/sklubot/screen-relay.sh", "control"]);
    relay.stdout.on("data", (b) => { bytesOut += b.length; if (ws.readyState === 1) ws.send(b); });
    ws.on("message", (m) => { bytesIn += m.length; relay.stdin.write(m); });
    ws.on("close", () => relay.kill());
    relay.on("exit", () => ws.close());
  });
  const port = wss.address().port;
  const where = () => { const m = /x:(\d+) y:(\d+)/.exec(execFileSync("docker", ["exec", name, "sh", "-c", "DISPLAY=:1 xdotool getmouselocation"], { encoding: "utf8" })); return { x: Number(m[1]), y: Number(m[2]) }; };
  try {
    // X may already accept xdpyinfo while the VNC server is still starting. Wait for
    // a real RFB greeting from the same relay the viewer uses, not just for X.
    const ready = `
import subprocess, time, sys
end = time.monotonic() + 45
while time.monotonic() < end:
    if subprocess.run(["xdpyinfo", "-display", ":1"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0:
        with subprocess.Popen(["timeout", "5", "/opt/sklubot/screen-relay.sh", "control"], stdin=subprocess.PIPE, stdout=subprocess.PIPE) as relay:
            try:
                banner = relay.stdout.read(12)
                if banner.startswith(b"RFB ") and len(banner) == 12:
                    sys.exit(0)
            finally:
                relay.terminate()
    time.sleep(0.25)
sys.exit("desktop did not return an RFB greeting on display :1")
`;
    execFileSync("docker", ["exec", name, "python3", "-c", ready], { timeout: 60000 });
    const onFail = async (page, consoleLog, pageErrors) => {
      const sh = (cmd) => { try { return execFileSync("docker", ["exec", name, "sh", "-c", cmd], { encoding: "utf8", timeout: 20000 }).slice(-1500); } catch (e) { return `(${String(e.message).split("\n")[0]})`; } };
      const dom = await page.evaluate(() => { const c = document.querySelector(".live-screen canvas"); return { canvas: c ? [c.width, c.height] : null, liveScreen: !!document.querySelector(".live-screen"), status: document.querySelector(".live-screen")?.textContent?.slice(0, 200) ?? null, bodyClass: document.body.className }; }).catch((e) => ({ evalError: String(e) }));
      console.error("[touch-diag]", JSON.stringify({ dom, wsClients: wss.clients.size, relayBytesToViewer: bytesOut, relayBytesFromViewer: bytesIn, console: consoleLog.slice(-40), pageErrors, xvnc: sh("tail -5 /tmp/xvnc.log"), x11vnc: sh("tail -15 /tmp/x11vnc-5900.log; pgrep -af 'x11vnc|Xvnc|socat' | head"), geometry: sh("DISPLAY=:1 xdpyinfo | grep dimensions"), load: sh("cat /proc/loadavg") }, null, 1));
    };
    // The relay sometimes never draws its first frame on a cold start (seen in CI at 15 s, 60 s and 120 s alike):
    // reopening the view once — fresh page, same assertions — is the honest retry for that startup race.
    const openReal = () => open({ viewer: "live", onFail, init: `window.__sklubotRealScreen = "ws://127.0.0.1:${port}"` });
    let opened;
    try { opened = await openReal(); } catch (e) { if (!/Timeout/.test(String(e?.message ?? e))) throw e; opened = await openReal(); }
    const { ctx, page, cdp, errors } = opened;
    await page.waitForFunction(() => document.querySelector(".live-screen canvas")?.width === 1280, null, { timeout: 120000 });
    // Something to see on the remote screen: a terminal window (the desktop's own background is a plain colour).
    try { execFileSync("docker", ["exec", "-d", name, "sh", "-c", "DISPLAY=:1 xterm -geometry 100x30+120+90 || DISPLAY=:1 xmessage -center 'Sklubot'"], { stdio: "ignore" }); } catch { /* none */ }
    await sleep(1500);
    await shot(page, "12-real-computer-fit");
    await tap(cdp, await at(page, 300, 200));
    await sleep(500);
    near(where(), { x: 300, y: 200 }, 4, "fitted tap on the real computer");
    await page.getByRole("button", { name: "Taille réelle" }).click();
    await sleep(300);
    await tap(cdp, await at(page, 641, 403));
    await sleep(500);
    near(where(), { x: 641, y: 403 }, 1, "tap at real size on the real computer");
    await shot(page, "13-real-computer-zoomed");
    assert.deepEqual(errors, []);
    await ctx.close();
  } finally {
    wss.close();
    try { execFileSync("docker", ["rm", "-f", name], { stdio: "ignore" }); } catch { /* gone */ }
  }
});
