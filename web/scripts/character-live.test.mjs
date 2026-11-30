// The bots' characters in a real browser (Chromium, the Vite dev server, the review page ?dev=characters that mounts
// the real Character and CharacterEditor of web/src). What is checked, on the running page:
// - nothing keeps running once the characters are gone: no timer started by Character.tsx, no animation frame, no
//   IntersectionObserver, no pointer or reduced-motion listener (cleanup after unmount);
// - in the background (document.visibilityState "hidden") the characters start no timer and do not blink or glance;
// - the system's « reduce motion » preference turned on DURING the session stops the CSS animations, the timers and the
//   speaking loop at once, and turned off brings them back;
// - while speaking, the mouth follows the level of the audio actually played (a real Web Audio graph): open on sound,
//   closed on the signal's silences.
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
  try { browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] }); } catch (e) { why = `Chromium did not start (${String(e.message).split("\n")[0]})`; }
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

/**
 * Counts what the page keeps running: timeouts not yet fired nor cleared (with the stack that started them), animation
 * frames fired, live IntersectionObservers and window listeners. `window.__hidden = true` + a visibilitychange event
 * stands for a page in the background (a headless page is always "visible").
 */
function instrument() {
  const live = new Map();
  const w = window;
  w.__probe = { live, frames: 0, observers: 0, listeners: {}, classFlips: 0 };
  const st = w.setTimeout.bind(w), ct = w.clearTimeout.bind(w);
  w.setTimeout = (fn, ms, ...args) => {
    const id = st(() => { live.delete(id); if (typeof fn === "function") fn(...args); }, ms);
    live.set(id, new Error().stack ?? "");
    return id;
  };
  w.clearTimeout = (id) => { live.delete(id); ct(id); };
  const raf = w.requestAnimationFrame.bind(w);
  w.requestAnimationFrame = (fn) => raf((t) => { w.__probe.frames++; fn(t); });
  const IO = w.IntersectionObserver;
  w.IntersectionObserver = class extends IO {
    constructor(...a) { super(...a); w.__probe.observers++; this.__on = true; }
    disconnect() { if (this.__on) { this.__on = false; w.__probe.observers--; } super.disconnect(); }
  };
  const add = w.addEventListener.bind(w), remove = w.removeEventListener.bind(w);
  const count = (type, d) => { w.__probe.listeners[type] = (w.__probe.listeners[type] ?? 0) + d; };
  w.addEventListener = (type, fn, opts) => { count(type, 1); add(type, fn, opts); };
  w.removeEventListener = (type, fn, opts) => { count(type, -1); remove(type, fn, opts); };
  const mm = w.matchMedia.bind(w);
  w.__probe.media = 0;
  w.matchMedia = (q) => {
    const m = mm(q);
    const a = m.addEventListener.bind(m), r = m.removeEventListener.bind(m);
    m.addEventListener = (t, f) => { w.__probe.media++; a(t, f); };
    m.removeEventListener = (t, f) => { w.__probe.media--; r(t, f); };
    return m;
  };
  w.__hidden = false;
  Object.defineProperty(Document.prototype, "visibilityState", { configurable: true, get: () => (w.__hidden ? "hidden" : "visible") });
  Object.defineProperty(Document.prototype, "hidden", { configurable: true, get: () => w.__hidden });
}

async function openReview(viewport = { width: 1280, height: 900 }) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1, locale: "fr-FR" });
  await ctx.addInitScript(instrument);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}?dev=characters`, { waitUntil: "networkidle" });
  await page.waitForSelector(".character-review-grid .chr");
  return { page, ctx, errors };
}

/** Timers started from Character.tsx that are still pending. */
const characterTimers = (page) => page.evaluate(() => [...window.__probe.live.values()].filter((s) => s.includes("/components/Character.tsx")).length);
const framesDuring = async (page, ms) => {
  const before = await page.evaluate(() => window.__probe.frames);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => window.__probe.frames)) - before;
};
const setState = (page, value) => page.getByLabel("Situation").selectOption(value);
/** Running CSS animations on characters. */
const runningAnimations = (page) => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running" && a.effect?.target?.closest?.(".chr")).length);

test("after the characters are removed, nothing they started keeps running", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  const probe0 = await page.evaluate(() => ({ observers: window.__probe.observers, media: window.__probe.media, move: window.__probe.listeners.pointermove ?? 0 }));
  assert.ok(probe0.observers > 0, "large characters watch whether they are on screen");
  assert.ok(probe0.move > 0, "eyes that follow the pointer listen to it");
  assert.ok(probe0.media > 0, "the reduced-motion preference is followed");
  await page.waitForTimeout(800);
  assert.ok((await characterTimers(page)) > 0, "blinks and glances are scheduled while shown");
  // Speaking with a real audio graph: the level is read every frame.
  await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
  await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
  assert.ok((await framesDuring(page, 500)) > 10, "the speaking loop runs");
  await page.getByLabel("Afficher les personnages").uncheck();
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".chr").count(), 0);
  assert.equal(await characterTimers(page), 0, "no timer of Character.tsx left");
  assert.equal(await framesDuring(page, 700), 0, "no animation frame left");
  const probe1 = await page.evaluate(() => ({ observers: window.__probe.observers, media: window.__probe.media, move: window.__probe.listeners.pointermove ?? 0 }));
  // One preference listener stays: the review page's own status line (« Mouvement réduit du système »), still mounted.
  assert.deepEqual(probe1, { observers: 0, media: 1, move: 0 });
  // Shown again: everything comes back.
  await page.getByLabel("Afficher les personnages").check();
  await page.waitForTimeout(800);
  assert.ok((await characterTimers(page)) > 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("in the background the characters schedule nothing and never blink or glance", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    window.__hidden = true;
    document.dispatchEvent(new Event("visibilitychange"));
    window.__flips = [];
    new MutationObserver((list) => { for (const m of list) window.__flips.push(`${m.attributeName}:${m.target.getAttribute(m.attributeName)}`); }).observe(document.querySelector(".character-review-grid"), { attributes: true, attributeFilter: ["class", "style"], subtree: true });
  });
  await page.waitForTimeout(300);
  assert.equal(await characterTimers(page), 0, "no blink or glance timer while hidden");
  await page.evaluate(() => { window.__flips = []; }); // hiding may close an eye mid-blink or bring a glance back, once
  await page.waitForTimeout(7000); // longer than the longest blink (6 s) and glance (4 s) delays
  assert.deepEqual(await page.evaluate(() => window.__flips), [], "no blink, glance, squeeze or jiggle while hidden");
  await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event("visibilitychange")); });
  await page.waitForTimeout(300);
  assert.ok((await characterTimers(page)) > 0, "back in front: signs of life resume");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("reduce motion turned on during the session stops animations, timers and the speaking loop; off brings them back", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await setState(page, "working");
  await page.waitForTimeout(200);
  assert.ok((await runningAnimations(page)) > 0);
  await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
  await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
  assert.ok((await framesDuring(page, 400)) > 10);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.waitForTimeout(250);
  assert.match(await page.locator("[role=status]").innerText(), /Mouvement réduit du système : actif/);
  assert.equal(await runningAnimations(page), 0, "no CSS animation left on a character");
  assert.equal(await characterTimers(page), 0, "no blink or glance timer");
  assert.equal(await framesDuring(page, 600), 0, "the speaking loop stopped");
  // Speech stays visible, without motion: an open mouth.
  assert.equal(await page.locator(".chr.st-speaking").count() > 0, true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.waitForTimeout(250);
  assert.ok((await framesDuring(page, 400)) > 10, "the speaking loop is back");
  assert.ok((await runningAnimations(page)) > 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("the speaking mouth follows the audio actually played, and closes on its silences", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
  await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
  // The control signal: 2 s of sound (0.08), 2 s of silence, 2 s louder (0.22)… Sample the large mascot's mouth.
  const sample = () => page.evaluate(() => {
    const m = document.querySelector(".character-review-large .chr.type-mascot .chr-mouth-open");
    const meter = document.querySelector(".character-review output")?.textContent ?? "";
    return { transform: m?.style.transform ?? "", level: parseInt(meter, 10) };
  });
  await page.waitForTimeout(1000);
  const sound = await sample();
  await page.waitForTimeout(2000);
  const silence = await sample();
  await page.waitForTimeout(2000);
  const louder = await sample();
  assert.ok(sound.level > 5, `sound measured (${sound.level} %)`);
  assert.equal(silence.level, 0, "silence measured as silence, not an invented syllable");
  assert.ok(louder.level > sound.level, `louder sound, wider mouth (${louder.level} % > ${sound.level} %)`);
  const open = (tr) => Number(/scale\([\d.]+, ([\d.]+)\)/.exec(tr)?.[1] ?? NaN);
  assert.ok(open(silence.transform) < 0.2, `closed on silence (${silence.transform})`);
  assert.ok(open(louder.transform) > open(sound.transform), "opens wider on louder sound");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("characters scrolled out of view pause their animations, and resume when back in view", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await setState(page, "working");
  const inGrid = () => page.evaluate(() => {
    // CSS animations only: a state's short CSS transitions finish on their own.
    const anims = document.getAnimations().filter((a) => a instanceof CSSAnimation && a.effect?.target?.closest?.(".character-review-grid .chr"));
    return { running: anims.filter((a) => a.playState === "running").length, paused: anims.filter((a) => a.playState === "paused").length };
  });
  await page.waitForTimeout(200);
  assert.ok((await inGrid()).running > 0);
  // Pushed far below the screen, as in a long list.
  await page.addStyleTag({ content: ".character-review-grid { margin-top: 5000px !important; }" });
  await page.waitForTimeout(400);
  const away = await inGrid();
  assert.equal(away.running, 0, "no animation runs off screen");
  assert.ok(away.paused > 0, "they are paused, not removed (they resume where they were)");
  await page.locator(".character-review-grid").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  assert.ok((await inGrid()).running > 0, "back in view: animated again");
  // A state change while away (React rewrites the class) keeps it paused.
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await setState(page, "thinking");
  await page.waitForTimeout(300);
  assert.equal((await inGrid()).running, 0, "still paused after a re-render");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("screen readers: next to the written name the avatar says only the live state; alone it says name and state", { skip }, async () => {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1, locale: "fr-FR" });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=gallery&embed=1&section=chat&test=1&lang=fr`, { waitUntil: "networkidle" });
  await page.waitForSelector(".bot-pill [role=img]");
  const pill = await page.locator(".bot-pill").ariaSnapshot();
  const name = await page.evaluate(() => { const s = window.__galleryStore.getState(); return s.bots[s.selectedId].name; });
  const heard = pill.split("\n")[0]; // the button's accessible name, as a screen reader reads it
  assert.equal(heard.split(name).length - 1, 1, `the bot's name is read once in the chat header (${heard})`);
  assert.match(pill, /img "(au repos|en pleine réflexion|au travail|t’attend|en train de parler|tout content|endormi|à l’écoute)/, "the live state is still read");
  // The review page's large characters stand alone: name and state.
  await page.goto(`${base}?dev=characters`, { waitUntil: "networkidle" });
  assert.equal(await page.locator(".character-review-large [role=img]").first().getAttribute("aria-label"), "Mascotte, au repos");
  await ctx.close();
});
