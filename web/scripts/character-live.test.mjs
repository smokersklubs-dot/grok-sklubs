// The bots' characters in a real browser (Chromium, the Vite dev server, the review page ?dev=characters that mounts
// the real Character and CharacterEditor of web/src). What is checked, on the running page:
// - nothing keeps running once the characters are gone: no timer started by Character.tsx, no animation frame, no
//   IntersectionObserver, no pointer or reduced-motion listener (cleanup after unmount);
// - in the background (document.visibilityState "hidden") the characters start no timer and do not blink or glance;
// - the system's « reduce motion » preference turned on DURING the session stops the CSS animations, the timers and the
//   speaking loop at once, and turned off brings them back;
// - while speaking, the companion's talk loop and the meter follow the real Web Audio graph,
//   silences included; every speaking character shares one frame loop;
// - continuous motion runs on HTML layers the compositor can move on its own (transform and opacity only, no animation
//   inside an SVG, no animated filter), and a change of expression never makes the body jump.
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
  // HMR off: a dev-server reload mid-test would destroy the page under measurement (not a product behaviour).
  server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false, hmr: false } });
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
  w.__probe = { live, frames: 0, speakingFrames: 0, observers: 0, listeners: {}, classFlips: 0 };
  const st = w.setTimeout.bind(w), ct = w.clearTimeout.bind(w);
  w.setTimeout = (fn, ms, ...args) => {
    const id = st(() => { live.delete(id); if (typeof fn === "function") fn(...args); }, ms);
    live.set(id, new Error().stack ?? "");
    return id;
  };
  w.clearTimeout = (id) => { live.delete(id); ct(id); };
  const raf = w.requestAnimationFrame.bind(w);
  w.__probe.times = new Set();
  w.requestAnimationFrame = (fn) => {
    // Count the application's shared speaking loop separately from pointer motion and test polling.
    const speaking = /\/lib\/characterMotion\.ts(?:[?:]|$)/.test(new Error().stack ?? "");
    return raf((t) => {
      w.__probe.frames++;
      w.__probe.times.add(t);
      if (speaking) w.__probe.speakingFrames++;
      fn(t);
    });
  };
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
  await page.goto(`${base}?dev=characters`, { waitUntil: "networkidle", timeout: 90_000 });
  // Generous first-load budget: the first page of a file pays the cold Vite transform of the whole app.
  await page.waitForSelector(".character-review-grid .chr", { timeout: 90_000 });
  return { page, ctx, errors };
}

/** Timers started from Character.tsx (or its modules in components/character/) that are still pending. */
const characterTimers = (page) => page.evaluate(() => [...window.__probe.live.values()].filter((s) => /\/components\/(Character\.tsx|character\/)/.test(s)).length);
const framesDuring = async (page, ms) => {
  const before = await page.evaluate(() => window.__probe.frames);
  await page.waitForTimeout(ms);
  return (await page.evaluate(() => window.__probe.frames)) - before;
};
/** A running loop must make progress, without requiring a particular frame rate from a busy CI browser. */
const waitForSpeakingLoop = async (page, message) => {
  const before = await page.evaluate(() => window.__probe.speakingFrames);
  try {
    // Numeric polling uses timers: the assertion must not create animation frames to satisfy itself.
    await page.waitForFunction((start) => window.__probe.speakingFrames - start > 10, before, { polling: 50, timeout: 5000 });
  } catch {
    const state = await page.evaluate((start) => {
      const stop = [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Arrêter le son");
      return {
        delta: window.__probe.speakingFrames - start,
        frames: window.__probe.frames,
        speakingFrames: window.__probe.speakingFrames,
        reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
        speaking: document.querySelectorAll(".chr.st-speaking").length,
        stopEnabled: stop ? !stop.disabled : null,
        status: document.querySelector(".character-review-controls [role=status]")?.textContent ?? "",
      };
    }, before);
    assert.fail(`${message}: expected more than 10 speaking callbacks within 5000 ms (${JSON.stringify(state)})`);
  }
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
  await waitForSpeakingLoop(page, "the speaking loop runs");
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
  try {
    await setState(page, "working");
    await page.waitForTimeout(200);
    assert.ok((await runningAnimations(page)) > 0);
    await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
    await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
    await waitForSpeakingLoop(page, "the speaking loop starts");
    await page.emulateMedia({ reducedMotion: "reduce" });
    // Wait for the page to see the new preference (a slower machine takes longer than a fixed pause).
    await page.waitForFunction(() => /Mouvement réduit du système : actif/.test(document.querySelector(".character-review-controls [role=status]")?.textContent ?? ""), null, { polling: 50, timeout: 5000 });
    await page.waitForTimeout(150);
    assert.match(await page.locator(".character-review-controls [role=status]").innerText(), /Mouvement réduit du système : actif/);
    assert.equal(await runningAnimations(page), 0, "no CSS animation left on a character");
    assert.equal(await characterTimers(page), 0, "no blink or glance timer");
    assert.equal(await framesDuring(page, 600), 0, "the speaking loop stopped");
    // Keep the accessible speaking state, without running a talking loop.
    assert.equal(await page.locator(".chr.st-speaking").count() > 0, true);
    assert.doesNotMatch(await page.locator(".character-review-large .cmp-art img").first().evaluate(img => img.currentSrc), /\/anim\//);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.waitForFunction(() => /Mouvement réduit du système : inactif/.test(document.querySelector(".character-review-controls [role=status]")?.textContent ?? ""), null, { polling: 50, timeout: 5000 });
    await page.waitForTimeout(150);
    assert.match(await page.locator(".character-review-controls [role=status]").innerText(), /Mouvement réduit du système : inactif/);
    // On a slow machine the control signal may have finished meanwhile: play it again so the loop has speech to follow.
    if (!(await page.locator(".chr.st-speaking").count())) {
      await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
      await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
    }
    await waitForSpeakingLoop(page, "the speaking loop is back");
    assert.ok((await runningAnimations(page)) > 0);
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test("the companion rests during real Web Audio silences and talks again when the signal returns", { skip }, async () => {
  // Unified rendering (FIN03): Character is the official companion picture for every bot; the retired SVG
  // mascot mouth no longer exists. Speech is shown by the speaking state and, for an animated companion
  // (the review's pebble/indigo bot maps to boule-violet), its "talk" loop. The level itself is still
  // measured from the real Web Audio graph, silences included.
  const { page, ctx, errors } = await openReview();
  await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
  await page.waitForFunction(() => document.querySelector(".chr.st-speaking"));
  // The control signal: 2 s of sound (0.08), 2 s of silence, 2 s louder (0.22)… Sample the large character.
  const sample = () => page.evaluate(() => {
    const root = document.querySelector(".character-review-large .chr");
    const img = root?.querySelector(".cmp-art img");
    const meter = document.querySelector(".character-review output")?.textContent ?? "";
    return { level: parseInt(meter, 10), speaking: !!root?.classList.contains("st-speaking"), src: img?.currentSrc ? new URL(img.currentSrc).pathname : "" };
  });
  // Sample every 100 ms over the whole signal, so a playback that starts late on a busy machine does not shift
  // fixed-time samples into the wrong segment: find the sound, then the silence after it, then the louder part.
  const samples = [];
  for (let i = 0; i < 75; i++) { samples.push(await sample()); await page.waitForTimeout(100); }
  const firstSound = samples.findIndex((x) => x.level > 5);
  assert.ok(firstSound >= 0, `sound measured (${samples.map((x) => x.level).join(",")})`);
  let silenceAt = -1;
  for (let i = firstSound; i + 4 < samples.length; i++) if (samples.slice(i, i + 5).every((x) => x.level === 0)) { silenceAt = i + 2; break; }
  assert.ok(silenceAt > 0, `silence measured as silence, not an invented syllable (${samples.map((x) => x.level).join(",")})`);
  const sounds = samples.slice(firstSound, silenceAt).filter((x) => x.level > 5);
  const sound = sounds[Math.floor(sounds.length / 2)];
  const silence = samples[silenceAt];
  const louder = samples.slice(silenceAt).reduce((a, b) => (b.level > a.level ? b : a), silence);
  assert.ok(louder.level > sound.level, `louder sound measured louder (${louder.level} % > ${sound.level} %)`);
  // The speaking state spans the whole signal (silences included); the talk loop is the visual answer to speech.
  assert.ok(samples.slice(firstSound, silenceAt).every((x) => x.speaking), "speaking state held through the sound segment");
  const talking = x => /\/anim\/\d+\/boule-violet-talk\.webp$/.test(x.src);
  const talkSamples = sounds.filter(talking);
  assert.ok(talkSamples.length >= Math.ceil(sounds.length / 2), `talk loop playing while speaking (${talkSamples.length}/${sounds.length} sound samples on the speaking loop)`);
  const resumedAt = samples.findIndex((x, i) => i > silenceAt && x.level > 5);
  assert.ok(resumedAt > silenceAt, "second sound measured after silence");
  for (const pause of samples.slice(silenceAt, resumedAt).filter(x => x.level === 0)) {
    assert.ok(pause.speaking, "an audio pause must not end the speaking turn");
    assert.match(pause.src, /\/companions\/(?:anim\/\d+\/boule-violet-idle|\d+\/boule-violet)\.webp$/, "same companion at rest during silence");
  }
  const resumed = samples.slice(resumedAt).filter(x => x.level > 5);
  assert.ok(resumed.filter(talking).length >= Math.ceil(resumed.length / 2), "talk loop resumes with the sound");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("the companion can preview speech without audio and switch to thinking at phone width", { skip }, async () => {
  const { page, ctx, errors } = await openReview({ width: 390, height: 844 });
  try {
    const large = page.locator(".character-review-large .chr").first();
    await setState(page, "speaking");
    await large.scrollIntoViewIfNeeded();
    await large.locator('img[src*="-talk.webp?v="]').waitFor();
    await setState(page, "thinking");
    await large.scrollIntoViewIfNeeded();
    await large.locator('img[src*="-think.webp?v="]').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test("characters scrolled out of view pause their animations, and resume when back in view", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await setState(page, "working");
  const inGrid = () => page.evaluate(() => {
    // The endless motion (CSS-authored, run as Web Animations: components/character/drive.ts); short transitions and
    // one-off blinks finish on their own.
    const anims = document.getAnimations().filter((a) => !(a instanceof CSSTransition) && a.effect?.getTiming().iterations === Infinity && a.effect?.target?.closest?.(".character-review-grid .chr"));
    return { running: anims.filter((a) => a.playState === "running").length, paused: anims.filter((a) => a.playState === "paused").length };
  });
  await page.waitForTimeout(200);
  assert.ok((await inGrid()).running > 0);
  // Pushed far below the screen, as in a long list.
  // Scroll anchoring may follow the grid as it moves. Start at the top and
  // wait for the real observer signal before testing the animation state.
  await page.addStyleTag({ content: "html { overflow-anchor: none; } .character-review-grid { margin-top: 5000px !important; }" });
  const waitAway = async () => {
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForFunction(() => {
      const grid = document.querySelector(".character-review-grid");
      return grid.getBoundingClientRect().top > innerHeight + 64 &&
        grid.querySelector(".chr[data-away]") && !grid.querySelector(".chr:not([data-away])");
    }, null, { timeout: 5000 });
  };
  await waitAway();
  const away = await inGrid();
  assert.equal(away.running, 0, "no animation runs off screen");
  assert.ok(away.paused > 0, "they are paused, not removed (they resume where they were)");
  await page.locator(".character-review-grid").scrollIntoViewIfNeeded();
  await page.waitForSelector(".character-review-grid .chr:not([data-away])", { timeout: 5000 });
  assert.ok((await inGrid()).running > 0, "back in view: animated again");
  // A state change while away (React rewrites the class) keeps it paused.
  await waitAway();
  await setState(page, "thinking");
  await page.waitForTimeout(300);
  assert.equal((await inGrid()).running, 0, "still paused after a re-render");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("continuous motion runs on compositor-friendly HTML layers: transform and opacity only, nothing animated inside an SVG, no animated filter", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  const seen = [];
  for (const [state, celebrate] of [["idle", false], ["listening", false], ["thinking", false], ["working", false], ["waiting", false], ["sleeping", false], ["idle", true]]) {
    await setState(page, state);
    await page.getByLabel("Célébration simultanée").setChecked(celebrate);
    await page.waitForTimeout(700); // past the short hand-over between expressions
    seen.push(...await page.evaluate((label) => document.getAnimations()
      // Continuous motion only: a one-off change of expression (a short transition) may still be finishing on a slow machine.
      .filter((a) => a.playState === "running" && a.effect?.getComputedTiming?.().iterations === Infinity && a.effect?.target?.closest?.(".character-review-grid .chr"))
      .map((a) => {
        const el = a.effect.target;
        const props = [...new Set(a.effect.getKeyframes().flatMap((k) => Object.keys(k).filter((p) => !["offset", "computedOffset", "easing", "composite"].includes(p))))];
        return { label, svg: el instanceof SVGElement, css: a instanceof CSSAnimation, props, name: a.animationName ?? a.transitionProperty ?? "waapi", cls: String(el.className?.baseVal ?? el.className) };
      }), celebrate ? "euphoric" : state));
  }
  assert.ok(seen.length > 40, `the characters do move (${seen.length} animations seen)`);
  const insideSvg = seen.filter((a) => a.svg);
  assert.deepEqual(insideSvg.slice(0, 5), [], `no animation inside an SVG (${insideSvg.length}: Chromium recomputes and repaints those on the main thread every frame)`);
  // React DOM listens to `animationiteration` on its root: Chromium then ticks every CSS animation of the page on the
  // main thread, every frame (style recalculation included). The motion is written in CSS but runs as Web Animations.
  const css = seen.filter((a) => a.css);
  assert.deepEqual(css.slice(0, 5), [], `no endless motion left as a CSS animation (${css.length})`);
  const allowed = new Set(["transform", "opacity", "rotate", "scale", "translate"]);
  const other = seen.filter((a) => a.props.some((p) => !allowed.has(p)));
  assert.deepEqual(other.slice(0, 5), [], "transform and opacity only (no filter, colour, path or layout animation)");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a change of expression never makes the body jump or reloads the page", { skip }, async () => {
  // Unified rendering (FIN03): the companion picture has no squash layer to hand over — an expression
  // change swaps state/mood inside the same box. What must still hold: the large character's box does
  // not jump when the celebration starts or stops, and the page never navigates. Sampling is done from
  // Node (short evaluates) so a dev-server HMR reload cannot destroy a long in-page promise: the test
  // server below also runs with HMR off, as a reload during a test would invalidate every measurement.
  const { page, ctx, errors } = await openReview();
  const url = page.url();
  const box = () => page.evaluate(() => {
    const el = document.querySelector(".character-review-large .chr");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { y: r.top + r.height / 2, x: r.left + r.width / 2 };
  });
  const sampleFor = async (ms) => {
    const out = [];
    const end = Date.now() + ms;
    while (Date.now() < end) { out.push(await box()); await page.waitForTimeout(50); }
    return out;
  };
  await page.getByLabel("Célébration simultanée").setChecked(true);
  await page.waitForTimeout(900);
  const during = await sampleFor(1200);
  await page.getByLabel("Célébration simultanée").setChecked(false);
  const after = await sampleFor(1200);
  const all = [...during, ...after].filter(Boolean);
  assert.ok(all.length >= 30, `character box sampled (${all.length} samples)`);
  assert.equal(page.url(), url, "no navigation while the expression changes");
  const step = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  let maxStep = 0;
  for (let i = 1; i < all.length; i++) maxStep = Math.max(maxStep, step(all[i - 1], all[i]));
  assert.ok(maxStep <= 8, `no snap when the expression changes (max ${maxStep.toFixed(1)} px between samples, 144 px character)`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("every speaking character shares one frame loop", { skip }, async () => {
  const { page, ctx, errors } = await openReview();
  await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".chr.st-speaking").length >= 9);
  await page.mouse.move(2, 2); // the pointer rests: the editor's eyes stop following it
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__probe.times.clear());
  const callbacks = await framesDuring(page, 1000);
  const frames = await page.evaluate(() => window.__probe.times.size);
  // A busy CI machine may draw only a dozen frames a second: the shared loop is checked by the ratio below.
  assert.ok(frames > 5, `the speaking loop runs (${frames} frames)`);
  assert.ok(callbacks / frames < 1.5, `one callback per frame for all of them (${callbacks} callbacks in ${frames} frames)`);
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
