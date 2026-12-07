// Screenshots and a short film of the landing hero's living network (HeroNetwork.tsx), from the dev gallery
// (section=landing): 1440 px dark, the phone at 390 px, reduced motion; and, with VIDEO=1, a 10-second film per size
// (frames captured by Playwright, joined by ffmpeg). Out: $SHOTS_OUT, else docs/screenshots/hero/.
//
//   node web/scripts/shots-hero.mjs            (starts its own Vite dev server; needs Playwright's Chromium)
//   VIDEO=1 node web/scripts/shots-hero.mjs    (also hero-demo.mp4: phone then desktop; needs ffmpeg)
import { createServer } from "vite";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = process.env.SHOTS_OUT || join(ROOT, "../docs/screenshots/hero");
const ONLY = process.env.SHOTS_ONLY || "";
mkdirSync(OUT, { recursive: true });
const server = await createServer({ root: ROOT, logLevel: "error", server: { port: 0, strictPort: false } });
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
const browser = await chromium.launch();

async function open({ w, h, mobile = false, reduced = false, theme = "dark" }) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, locale: "fr-FR", colorScheme: theme, reducedMotion: reduced ? "reduce" : "no-preference" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.error(`page error: ${e.message}`));
  await page.goto(`${base}?dev=gallery&embed=1&section=landing&theme=${theme}`, { waitUntil: "networkidle" });
  await page.waitForSelector(".ln-net-canvas.is-ready", { timeout: 60_000 });
  return { ctx, page };
}

const shots = [
  ["hero-1440-dark", { w: 1440, h: 900 }],
  ["hero-1440-light", { w: 1440, h: 900, theme: "light" }],
  ["hero-390", { w: 390, h: 844, mobile: true }],
  ["hero-reduced-motion", { w: 1440, h: 900, reduced: true }],
];
for (const [name, o] of shots) {
  if (ONLY && !name.includes(ONLY)) continue;
  const { ctx, page } = await open(o);
  await page.waitForTimeout(o.reduced ? 800 : 5000);
  await page.screenshot({ path: join(OUT, `${name}.png`) });
  await ctx.close();
}

if (process.env.VIDEO) {
  // 10 seconds per size, recorded in real time by Playwright (webm), then joined into one mp4 by ffmpeg: the phone
  // (390×844), then the computer (1440×900), each fitted into a 1280×720 frame on black. The pointer crosses the field
  // and taps a character midway, so the interaction shows too.
  const SECONDS = 10;
  const work = mkdtempSync(join(tmpdir(), "hero-film-"));
  try {
    const clips = [];
    for (const o of [{ w: 390, h: 844, mobile: true }, { w: 1440, h: 900 }]) {
      const ctx = await browser.newContext({ viewport: { width: o.w, height: o.h }, deviceScaleFactor: 1, isMobile: !!o.mobile, hasTouch: !!o.mobile, locale: "fr-FR", colorScheme: "dark", recordVideo: { dir: work, size: { width: o.w, height: o.h } } });
      const page = await ctx.newPage();
      await page.goto(`${base}?dev=gallery&embed=1&section=landing&theme=dark`, { waitUntil: "networkidle" });
      await page.waitForSelector(".ln-net-canvas.is-ready", { timeout: 60_000 });
      const t0 = Date.now();
      await page.waitForTimeout(3500);
      await page.mouse.move(o.w * 0.25, o.h * 0.75, { steps: 20 });
      await page.waitForTimeout(1500);
      await page.mouse.move(o.w * 0.8, o.h * 0.3, { steps: 40 });
      await page.mouse.click(o.w * 0.8, o.h * 0.3);
      await page.waitForTimeout(Math.max(0, SECONDS * 1000 - (Date.now() - t0) + 1500));
      const video = page.video();
      await ctx.close();
      clips.push({ file: await video.path(), skip: 0 });
    }
    // Keep the last 10 seconds of each recording (the page load and the fade-in come before).
    const file = join(OUT, "hero-demo.mp4");
    const fit = "scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30";
    const args = ["-y", "-loglevel", "error"];
    for (const c of clips) args.push("-sseof", String(-SECONDS), "-i", c.file);
    args.push("-filter_complex", `[0:v]${fit}[a];[1:v]${fit}[b];[a][b]concat=n=2:v=1[v]`, "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "27", "-preset", "veryfast", "-movflags", "+faststart", file);
    execFileSync("ffmpeg", args);
    console.log(`film: ${file}`);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

await browser.close();
await server.close();
console.log(`screenshots in ${OUT}`);
