/**
 * Renders the mobile app's coloured icons from the web logo (web/public/icon.svg: the white "S" on the blue → mint
 * gradient of palette H, docs/DESIGN.md), so the phone, the web app and the desktop app carry the same mark.
 *   assets/icon.png (1024, full bleed: iOS rounds it), assets/splash-icon.png (512), assets/favicon.png (48),
 *   assets/android-icon-background.png (1024, the adaptive icon's gradient layer; app.config.ts).
 * android-icon-foreground.png / -monochrome.png are rendered from the same mascot. notification-icon.png is left as it is.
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
const defs = logo.match(/<defs>[\s\S]*?<\/defs>/)[0];
const mascot = logo.slice(logo.indexOf("<path"), logo.lastIndexOf("</svg>"));
const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs}${inner}</svg>`;
// Gradient only: the adaptive icon's background layer.
const background = wrap('<rect width="512" height="512" fill="url(#sk-g)"/>');
// Adaptive foreground: the mascot alone, inside the 66 % safe zone. Monochrome: one flat silhouette (themed icons).
const foreground = wrap(`<g transform="translate(256 256) scale(0.8) translate(-256 -256)">${mascot}</g>`);
const monochrome = wrap(`<g transform="translate(256 256) scale(0.8) translate(-256 -256)"><path fill="#000" fill-rule="evenodd" d="M256 112c-96 0-160 70-160 160 0 78 52 128 160 128s160-50 160-128c0-90-64-160-160-160zM201 214a23 23 0 0 1 23 23v50a23 23 0 0 1-46 0v-50a23 23 0 0 1 23-23zM311 214a23 23 0 0 1 23 23v50a23 23 0 0 1-46 0v-50a23 23 0 0 1 23-23z"/></g>`);

const TARGETS = [
  { svg: fullBleed, out: "icon.png", size: 1024, transparent: false },
  { svg: logo, out: "splash-icon.png", size: 512, transparent: true },
  { svg: logo, out: "favicon.png", size: 48, transparent: true },
  { svg: background, out: "android-icon-background.png", size: 1024, transparent: false },
  { svg: foreground, out: "android-icon-foreground.png", size: 1024, transparent: true },
  { svg: monochrome, out: "android-icon-monochrome.png", size: 1024, transparent: true },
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
