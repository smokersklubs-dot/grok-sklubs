// Fluidity of the bots' characters, measured in Chromium (Playwright + the Chrome DevTools Protocol) on the review page
// ?dev=characters (the real Character and CharacterEditor: 3 families × 4 sizes + the editor's previews and choices).
// A 2-minute animated session per width, the CPU slowed down 4× (Emulation.setCPUThrottlingRate): the characters go
// through rest → listening → thinking → working → speaking (with the real control signal through Web Audio) → waiting
// → euphoric, and the pointer moves over them. Reported per width: frames (rAF intervals) and those over 1.5 frames
// ("dropped"), long tasks (> 50 ms) and long animation frames, main-thread busy time (CDP TaskDuration / wall time), JS
// heap and DOM nodes at the start and the end. The same session without the characters gives the page's own cost.
//
//   node web/scripts/perf-character.mjs [seconds=120] [widths=390,1440] [--throttle=4] [--baseline] [--grid-only] [--one]
//                                       [--state=euphoric] [--root=<another checkout's web/ folder>]
// --grid-only: the 12 characters of the families grid alone (the editor's ~50 previews and choices removed).
// --one: a single large character (the 144 px Mascotte), everything else removed.
// --state=<state>: hold one expression for the whole session instead of going through them (euphoric = celebration).
// --root: measure another copy of the web app (an older commit unpacked elsewhere), for before/after comparisons.
// --no-counter: no requestAnimationFrame counter on the page (that counter makes every frame a main-thread frame, which
//   the app does not do on its own); frames are then counted from a trace of the compositor (frames drawn and swapped).
//
// A headless desktop Chromium is not a phone: these numbers compare versions of the code and find jank, they do not
// validate a real device (docs/release/RECETTE.md lists what to check on one).
import { createServer } from "vite";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2);
const ROOT = args.find((a) => a.startsWith("--root="))?.slice(7) ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const seconds = Number(args.find((a) => /^\d+$/.test(a)) ?? 120);
const widths = (args.find((a) => /^\d+(,\d+)*$/.test(a) && a.includes(",")) ?? "390,1440").split(",").map(Number);
const throttle = Number(args.find((a) => a.startsWith("--throttle="))?.split("=")[1] ?? 4);
const withBaseline = args.includes("--baseline");
const one = args.includes("--one");
const gridOnly = one || args.includes("--grid-only");
const noCounter = args.includes("--no-counter");
const held = args.find((a) => a.startsWith("--state="))?.slice(8);
const { chromium } = await import("playwright");

const STATES = held ? [held] : ["idle", "listening", "thinking", "working", "speaking", "waiting", "euphoric"];

async function session(browser, base, width, shown) {
  const height = width < 600 ? 844 : 900;
  const ctx = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: "fr-FR", isMobile: width < 600, hasTouch: width < 600 });
  const page = await ctx.newPage();
  await page.goto(`${base}?dev=characters${one ? "&only=one" : gridOnly ? "&only=grid" : ""}`, { waitUntil: "networkidle" });
  if (!shown) await page.getByLabel("Afficher les personnages").uncheck();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Performance.enable");
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  let drawn = 0;
  if (noCounter) {
    cdp.on("Tracing.dataCollected", (e) => { for (const x of e.value) if (x.name === "Graphics.Pipeline.DrawAndSwap" && x.ph === "b") drawn++; });
    await cdp.send("Tracing.start", { categories: "cc,viz", transferMode: "ReportEvents" });
  }
  await page.evaluate((noCounter) => {
    const w = window;
    w.__perf = { frames: [], long: [], loaf: [] };
    let last = performance.now();
    const tick = (t) => { w.__perf.frames.push(t - last); last = t; requestAnimationFrame(tick); };
    if (!noCounter) requestAnimationFrame(tick);
    new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.long.push(e.duration); }).observe({ type: "longtask", buffered: false });
    try { new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__perf.loaf.push(e.duration); }).observe({ type: "long-animation-frame", buffered: false }); } catch { /* not supported */ }
  }, noCounter);
  const metrics = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
  await cdp.send("HeapProfiler.collectGarbage").catch(() => undefined);
  const m0 = await metrics();
  const t0 = Date.now();
  const end = t0 + seconds * 1000;
  let i = 0;
  const perState = Math.max(4000, Math.floor((seconds * 1000) / (STATES.length * 2)));
  while (Date.now() < end) {
    const state = STATES[i % STATES.length];
    if (shown) {
      if (state === "speaking") await page.getByRole("button", { name: "Jouer le signal de contrôle" }).click().catch(() => undefined);
      else {
        await page.getByLabel("Situation").selectOption(state === "euphoric" ? "idle" : state);
        await page.getByLabel("Célébration simultanée").setChecked(state === "euphoric");
      }
    }
    const stateEnd = Math.min(end, Date.now() + perState);
    while (Date.now() < stateEnd) {
      // The pointer wanders over the large characters (eyes follow it in idle, listening and happy).
      const x = 100 + Math.random() * (width - 200), y = 150 + Math.random() * 400;
      await page.mouse.move(x, y, { steps: 8 });
      await page.waitForTimeout(400);
    }
    i++;
  }
  const wall = (Date.now() - t0) / 1000;
  const m1 = await metrics();
  const p = await page.evaluate(() => window.__perf);
  if (noCounter) { const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r)); await cdp.send("Tracing.end"); await done; }
  await cdp.send("HeapProfiler.collectGarbage").catch(() => undefined);
  const m2 = await metrics();
  await ctx.close();
  // Without the counter, frames drawn by the compositor in place of rAF intervals (dropped: those short of 60 per s).
  const frames = noCounter ? [] : p.frames.slice(5);
  const frameMs = 1000 / 60;
  const dropped = frames.filter((d) => d > frameMs * 1.5).length;
  const sorted = [...frames].sort((a, b) => a - b);
  const pct = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0;
  return {
    width, characters: (shown ? (one ? "one" : gridOnly ? "grid" : "all") + (held ? `:${held}` : "") : "none") + (noCounter ? " (no counter)" : ""), seconds: Math.round(wall),
    ...(noCounter
      ? { frames: drawn, fps: +(drawn / wall).toFixed(1), dropped: Math.max(0, Math.round(60 * wall - drawn)), droppedPct: +((Math.max(0, 60 * wall - drawn) / (60 * wall)) * 100).toFixed(1) }
      : { frames: frames.length, fps: +(frames.length / wall).toFixed(1), dropped, droppedPct: +((dropped / Math.max(1, frames.length)) * 100).toFixed(1) }),
    p50: +pct(0.5).toFixed(1), p95: +pct(0.95).toFixed(1), p99: +pct(0.99).toFixed(1), worst: +(sorted[sorted.length - 1] ?? 0).toFixed(0),
    longTasks: p.long.length, longTaskMax: Math.round(Math.max(0, ...p.long)), loaf: p.loaf.length,
    busyPct: +(((m1.TaskDuration - m0.TaskDuration) / wall) * 100).toFixed(1),
    scriptPct: +(((m1.ScriptDuration - m0.ScriptDuration) / wall) * 100).toFixed(1),
    stylePct: +(((m1.RecalcStyleDuration - m0.RecalcStyleDuration) / wall) * 100).toFixed(1),
    layoutPct: +(((m1.LayoutDuration - m0.LayoutDuration) / wall) * 100).toFixed(1),
    heapStartMB: +(m0.JSHeapUsedSize / 1048576).toFixed(1), heapEndMB: +(m2.JSHeapUsedSize / 1048576).toFixed(1),
    nodesStart: m0.Nodes, nodesEnd: m2.Nodes, listenersStart: m0.JSEventListeners, listenersEnd: m2.JSEventListeners,
  };
}

const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
const results = [];
try {
  for (const width of widths) {
    results.push(await session(browser, base, width, true));
    if (withBaseline) results.push(await session(browser, base, width, false));
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`CPU throttling ${throttle}×, ${seconds} s per session`);
console.table(results);
console.log(JSON.stringify(results));
