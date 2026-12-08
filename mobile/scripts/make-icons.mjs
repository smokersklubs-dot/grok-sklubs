/**
 * Renders the mobile app's coloured icons from the web logo (web/public/icon.svg: the white "S" on the blue → mint
 * gradient of palette H, docs/DESIGN.md), so the phone, the web app and the desktop app carry the same mark.
 *   assets/icon.png (1024, full bleed: iOS rounds it), assets/splash-icon.png (512), assets/favicon.png (48),
 *   assets/android-icon-background.png (1024, the adaptive icon's gradient layer; app.config.ts).
 * The white foreground and monochrome layers (android-icon-foreground.png, -monochrome.png, notification-icon.png)
 * carry no colour and are left as they are.
 * Run from the repository root: `node mobile/scripts/make-icons.mjs` (needs `playwright` with its Chromium).
 */
import { readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const assets = join(here, "..", "assets");
const logo = await readFile(join(here, "..", "..", "web", "public", "icon.svg"), "utf8");
const fullBleed = logo.replace(/<rect [^>]*\/>/, '<rect width="512" height="512" fill="url(#sk-g)"/>');
const background = fullBleed.replace(/<path [^>]*\/>/, "");

const TARGETS = [
  { svg: fullBleed, out: "icon.png", size: 1024, transparent: false },
  { svg: logo, out: "splash-icon.png", size: 512, transparent: true },
  { svg: logo, out: "favicon.png", size: 48, transparent: true },
  { svg: background, out: "android-icon-background.png", size: 1024, transparent: false },
];

const { chromium } = createRequire(import.meta.url)("playwright");
const browser = await chromium.launch();
try {
  for (const t of TARGETS) {
    const page = await browser.newPage({ viewport: { width: t.size, height: t.size }, deviceScaleFactor: 1 });
    await page.setContent(`<!doctype html><style>html,body{margin:0;background:transparent}svg{display:block;width:${t.size}px;height:${t.size}px}</style>${t.svg}`);
    await writeFile(join(assets, t.out), await page.screenshot({ type: "png", omitBackground: t.transparent, clip: { x: 0, y: 0, width: t.size, height: t.size } }));
    await page.close();
    console.log(`wrote ${t.out} (${t.size}×${t.size})`);
  }
} finally {
  await browser.close();
}
