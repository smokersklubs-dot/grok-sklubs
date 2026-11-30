// Renders the promo film (web/src/dev/promo/PromoFilm.tsx) frame by frame, then encodes it with ffmpeg. No audio.
//
//   npm run promo:render                       everything: 16:9 FR (MP4 + WebM), 9:16 FR, 16:9 EN, posters, Open Graph picture
//   node scripts/promo/render.mjs --only h     one cut: h | v | en | poster | og
//   node scripts/promo/render.mjs --stills 3.5,12,20 --mode v --out /tmp/frames   PNG frames at those seconds, nothing encoded
//
// Needs Playwright's Chromium, ffmpeg (libx264, libvpx-vp9) and, for the intended look, the Inter font installed
// (otherwise the system sans-serif is used). Outputs go to web/public/promo/ (served at /promo/ by the app).
//
// Determinism: the page never reads the wall clock. Playwright's fake clock (page.clock: install, pauseAt, runFor —
// https://playwright.dev/docs/clock) drives the characters' timers, requestAnimationFrame and performance.now; Math.random
// is seeded; every Web/CSS animation is paused and set to (fake now − its birth) before each screenshot; the film's own
// motion is a pure function of t (window.__promo.seek). Screenshots at deviceScaleFactor 1 are piped to ffmpeg as JPEG.
import { spawn, execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const WEB = join(ROOT, "web");
const OUT = join(WEB, "public/promo");
const FPS = 30;
const WEB_LIMIT = 12 * 1024 * 1024; // the 16:9 web MP4 must stay under 12 MB
const SIZE = { h: [1920, 1080], v: [1080, 1920], og: [1200, 630] };

const args = process.argv.slice(2);
const arg = (name, dflt = null) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : dflt; };
const only = arg("only");
const stills = arg("stills");

const { chromium } = await import("playwright");
const { createServer } = await import("vite");
const server = await createServer({ root: WEB, configFile: join(WEB, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false, watch: null } }); // no reload while the sources change
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();

const INIT = () => {
  // Seeded Math.random (mulberry32): the characters' glances and blinks happen at the same frames on every run.
  let s = 0x5eed;
  Math.random = () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let x = Math.imul(s ^ (s >>> 15), 1 | s); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const births = new WeakMap();
  window.__sync = () => {
    const now = performance.now();
    for (const a of document.getAnimations()) {
      if (!births.has(a)) births.set(a, now);
      a.pause();
      a.currentTime = now - births.get(a);
    }
  };
};

/** Opens the film in a fresh page with the fake clock paused; returns { page, frame(t) → JPEG/PNG buffer }. */
async function openFilm(mode, lang, extra = "") {
  const [w, h] = SIZE[mode];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: "no-preference", locale: lang === "en" ? "en-GB" : "fr-FR" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`[page] ${e.message}`));
  await page.addInitScript(INIT);
  await page.clock.install({ time: new Date("2026-12-01T09:00:00Z") });
  await page.goto(`${base}?dev=promo&mode=${mode}&lang=${lang}&render=1${extra}`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => window.__promo?.ready === true);
  // Every picture the film shows, decoded before the first frame.
  await page.evaluate(async () => {
    const names = ["chat-light", "command-light", "command-dark", "today-light", "today-dark", "board-light", "board-dark", "routine-dark", "meeting-light"];
    await Promise.all(names.map((n) => { const i = new Image(); i.src = `/promo/shots/${n}.webp`; return i.decode().catch(() => undefined); }));
    await document.fonts.ready;
  });
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1000);
  let clockMs = 0;
  const frame = async (t, type = "jpeg") => {
    const target = Math.round(t * 1000);
    if (target > clockMs) { await page.clock.runFor(target - clockMs); clockMs = target; }
    await page.evaluate((x) => { window.__promo.seek(x); window.__sync(); }, t);
    return page.screenshot(type === "png" ? { type: "png" } : { type: "jpeg", quality: 92 });
  };
  return { ctx, page, frame };
}

/** Every frame of [from, to) into a near-lossless master file (one encode per output after this). */
async function renderMaster(mode, lang, file, from = 0, to = null) {
  const { ctx, page, frame } = await openFilm(mode, lang);
  const end = to ?? (await page.evaluate(() => window.__promo.duration));
  const ff = spawn("ffmpeg", ["-loglevel", "error", "-y", "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-", "-c:v", "libx264", "-preset", "veryfast", "-crf", "12", "-pix_fmt", "yuv420p", file], { stdio: ["pipe", "inherit", "inherit"] });
  const done = new Promise((ok, ko) => ff.on("close", (c) => (c === 0 ? ok() : ko(new Error(`ffmpeg exited ${c}`)))));
  const n = Math.round((end - from) * FPS);
  const t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const buf = await frame(from + i / FPS);
    if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once("drain", r));
    if (i % 150 === 0) process.stdout.write(`  ${mode}/${lang} ${i}/${n} frames (${Math.round((Date.now() - t0) / 1000)} s)\n`);
  }
  ff.stdin.end();
  await done;
  await ctx.close();
}

const ff = (...a) => execFileSync("ffmpeg", ["-loglevel", "error", "-y", ...a], { stdio: "inherit" });
const mb = (f) => (statSync(f).size / 1048576).toFixed(2);

/** H.264 for the web: the lowest CRF (best picture) that stays under `limit`. */
function encodeMp4(master, out, limit) {
  for (let crf = 22; crf <= 34; crf += 2) {
    ff("-i", master, "-an", "-c:v", "libx264", "-preset", "slow", "-tune", "animation", "-crf", String(crf), "-pix_fmt", "yuv420p", "-profile:v", "high", "-movflags", "+faststart", out);
    if (statSync(out).size <= limit) { console.log(`${out.slice(ROOT.length + 1)}  ${mb(out)} MB (CRF ${crf})`); return; }
  }
  console.log(`${out.slice(ROOT.length + 1)}  ${mb(out)} MB (over the limit at CRF 34)`);
}

mkdirSync(OUT, { recursive: true });
const TMP = join(tmpdir(), `sklubot-promo-${process.pid}`);
mkdirSync(TMP, { recursive: true });
try {
  if (stills) {
    const dir = arg("out", join(TMP, "stills"));
    mkdirSync(dir, { recursive: true });
    const mode = arg("mode", "h"), lang = arg("lang", "fr");
    const { ctx, frame } = await openFilm(mode, lang);
    for (const s of stills.split(",").map(Number).sort((a, b) => a - b)) {
      const file = join(dir, `${mode}-${lang}-${s.toFixed(2)}.png`);
      const { writeFileSync } = await import("node:fs");
      writeFileSync(file, await frame(s, "png"));
      console.log(file);
    }
    await ctx.close();
  } else {
    const want = (k) => !only || only === k;
    if (want("h")) {
      const master = join(TMP, "h.mp4");
      await renderMaster("h", "fr", master);
      encodeMp4(master, join(OUT, "sklubot-promo.mp4"), WEB_LIMIT);
      ff("-i", master, "-an", "-c:v", "libvpx-vp9", "-b:v", "0", "-crf", "38", "-row-mt", "1", "-deadline", "good", "-cpu-used", "4", "-pix_fmt", "yuv420p", join(OUT, "sklubot-promo.webm"));
      console.log(`web/public/promo/sklubot-promo.webm  ${mb(join(OUT, "sklubot-promo.webm"))} MB`);
    }
    if (want("v")) {
      const master = join(TMP, "v.mp4");
      await renderMaster("v", "fr", master);
      encodeMp4(master, join(OUT, "sklubot-promo-vertical.mp4"), 16 * 1024 * 1024);
    }
    if (want("en")) {
      const master = join(TMP, "en.mp4");
      await renderMaster("h", "en", master);
      encodeMp4(master, join(OUT, "sklubot-promo-en.mp4"), WEB_LIMIT);
    }
    if (want("poster")) {
      // The posters: the team scene, without the caption line (the page's play button sits where it would be).
      const { writeFileSync } = await import("node:fs");
      for (const [mode, file, width] of [["h", "poster.jpg", 1280], ["v", "poster-vertical.jpg", 720]]) {
        const { ctx, frame } = await openFilm(mode, "fr", "&poster=1");
        const png = join(TMP, `${mode}-poster.png`);
        writeFileSync(png, await frame(9.6, "png"));
        ff("-i", png, "-vf", `scale=${width}:-2:flags=lanczos`, "-q:v", "4", join(OUT, file));
        console.log(`web/public/promo/${file}  ${Math.round(statSync(join(OUT, file)).size / 1024)} KB`);
        await ctx.close();
      }
    }
    if (want("og")) {
      const { ctx, frame } = await openFilm("og", "fr");
      const png = join(TMP, "og.png");
      const { writeFileSync } = await import("node:fs");
      writeFileSync(png, await frame(1, "png"));
      ff("-i", png, "-q:v", "3", join(OUT, "og.jpg"));
      console.log(`web/public/promo/og.jpg  ${Math.round(statSync(join(OUT, "og.jpg")).size / 1024)} KB`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
  if (existsSync(TMP) && !stills) rmSync(TMP, { recursive: true, force: true });
}
