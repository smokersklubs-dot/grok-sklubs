// Product screenshots for the public landing page and the promo film: the REAL components of the dev gallery
// (web/src/dev/Gallery.tsx, fake data, no server), photographed in light and dark, written to web/public/promo/shots/.
//
//   npm run promo:shots          (starts its own Vite dev server; needs Playwright's Chromium and ffmpeg with libwebp)
//
// Each picture is an element of a gallery page (no gallery toolbar: embed=1), taken at 2× and saved as WebP at
// 1600 px wide: the landing shows it at most ~800 px wide, the film zooms into it. Nothing here is a mock-up.
import { execFileSync } from "node:child_process";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const WEB = join(ROOT, "web");
const OUT = join(WEB, "public/promo/shots");
const TMP = join(OUT, ".tmp");

/** name → gallery query, the element to photograph (null: the viewport), and the most height to keep (CSS px). */
export const SHOTS = [
  { name: "chat", q: "section=chat", sel: null, w: 1280, h: 800 },
  { name: "command", q: "section=command", sel: ".command-view", w: 1280, h: 860, maxH: 760 },
  { name: "today", q: "section=today", sel: ".today-view", w: 1280, h: 900, maxH: 720 },
  { name: "board", q: "section=tableau", sel: ".wb-board", w: 1280, h: 900, maxH: 640 },
  { name: "routine", q: "section=routines", sel: "form.new-work", w: 1280, h: 900, maxH: 520 },
  { name: "meeting", q: "section=reunion", sel: "[role=dialog]", w: 1280, h: 1100, maxH: 640 },
];

const { chromium } = await import("playwright");
const { createServer } = await import(join(WEB, "node_modules/vite/dist/node/index.js")).catch(() => import("vite"));

const server = await createServer({ root: WEB, configFile: join(WEB, "vite.config.ts"), logLevel: "error", server: { port: 0, strictPort: false, hmr: false, watch: null } }); // no reload while the sources change
await server.listen();
const base = server.resolvedUrls?.local?.[0] ?? `http://localhost:${server.config.server.port}/`;
mkdirSync(TMP, { recursive: true });
const browser = await chromium.launch();
try {
  for (const theme of ["light", "dark"]) {
    for (const s of SHOTS) {
      const ctx = await browser.newContext({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: 2, locale: "fr-FR", reducedMotion: "reduce" });
      const page = await ctx.newPage();
      await page.goto(`${base}?dev=gallery&embed=1&lang=fr&theme=${theme}&${s.q}`, { waitUntil: "networkidle" });
      await page.waitForTimeout(700);
      const png = join(TMP, `${s.name}-${theme}.png`);
      if (s.sel) {
        const el = page.locator(s.sel).first();
        const box = await el.boundingBox();
        if (!box) throw new Error(`${s.name}: ${s.sel} not found`);
        await page.screenshot({ path: png, clip: { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, s.maxH ?? box.height) }, fullPage: true });
      } else {
        await page.screenshot({ path: png });
      }
      await ctx.close();
      const webp = join(OUT, `${s.name}-${theme}.webp`);
      execFileSync("ffmpeg", ["-loglevel", "error", "-y", "-i", png, "-vf", "scale='min(1600,iw)':-2:flags=lanczos", "-c:v", "libwebp", "-quality", "80", "-compression_level", "6", webp]);
      console.log(`${webp.slice(ROOT.length + 1)}  ${Math.round(statSync(webp).size / 1024)} KB`);
    }
  }
} finally {
  await browser.close();
  await server.close();
  rmSync(TMP, { recursive: true, force: true });
}
