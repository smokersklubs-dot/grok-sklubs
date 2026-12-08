// « Compagnons »: turns the owner's source art (transparent PNG, 512×512, named "<NN>-<shape>-<colour>.png") into the
// small WebP files the apps show: web/public/companions/<px>/<shape>-<colour>.webp, at 256 px and 96 px.
//
//   node scripts/companions/build-companions.mjs <folder of PNGs>
//
// Each picture: stray specks of the cut-out are dropped (only the figure and its soft shadow stay), the figure is
// framed the same way in every file (centred, 4 % margin), then encoded as WebP with alpha. Uses sharp, already a
// dependency of the server (server/package.json). The list of companions comes from server/src/companions.ts: a
// missing or extra picture stops the script. Licence and origin of the art: docs/COMPAGNONS.md.
import { createRequire } from "node:module";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");
const sharp = createRequire(join(ROOT, "server/package.json"))("sharp");
const SIZES = [{ px: 256, quality: 72 }, { px: 96, quality: 76 }];
const MARGIN = 0.04;

const src = process.argv[2];
if (!src) { console.error("Usage: node scripts/companions/build-companions.mjs <folder of PNGs>"); process.exit(1); }

// The expected ids, read from the shared data module (plain TypeScript: Node strips the types).
const { COMPANION_IDS } = await import(join(ROOT, "server/src/companions.ts"));
const files = new Map(readdirSync(src).filter((f) => /^\d\d-.+\.png$/.test(f)).map((f) => [f.replace(/^\d\d-/, "").replace(/\.png$/, ""), f]));
const missing = COMPANION_IDS.filter((id) => !files.has(id));
const extra = [...files.keys()].filter((id) => !COMPANION_IDS.includes(id));
if (missing.length || extra.length) { console.error("Missing:", missing, "Extra:", extra); process.exit(1); }

/**
 * Drops what is not the figure: leftovers of the art sheet's labels and stray specks. The figure is the biggest blob of
 * clearly opaque pixels (alpha ≥ 64); faint pixels stay only next to it (its fur's soft edge) or under it (its shadow).
 */
function dropSpecks(data, w, h) {
  const STRONG = 64, NEAR = 8;
  const seen = new Int32Array(w * h).fill(-1);
  const sizes = [];
  const stack = [];
  for (let start = 0; start < w * h; start++) {
    if (seen[start] !== -1 || data[start * 4 + 3] < STRONG) continue;
    const id = sizes.length;
    let n = 0;
    stack.push(start); seen[start] = id;
    while (stack.length) {
      const p = stack.pop(); n++;
      const x = p % w, y = (p - x) / w;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const q = ny * w + nx;
        if (seen[q] === -1 && data[q * 4 + 3] >= STRONG) { seen[q] = id; stack.push(q); }
      }
    }
    sizes.push(n);
  }
  const big = sizes.indexOf(Math.max(...sizes));
  const keep = new Uint8Array(w * h);
  let bottom = 0, left = w, right = 0;
  for (let p = 0; p < w * h; p++) if (seen[p] === big) { keep[p] = 1; bottom = Math.max(bottom, Math.floor(p / w)); left = Math.min(left, p % w); right = Math.max(right, p % w); }
  // Square dilation by NEAR pixels (rows, then columns).
  const rowNear = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    let last = -1e9;
    for (let x = 0; x < w; x++) { if (keep[y * w + x]) last = x; if (x - last <= NEAR) rowNear[y * w + x] = 1; }
    last = 1e9;
    for (let x = w - 1; x >= 0; x--) { if (keep[y * w + x]) last = x; if (last - x <= NEAR) rowNear[y * w + x] = 1; }
  }
  const near = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let last = -1e9;
    for (let y = 0; y < h; y++) { if (rowNear[y * w + x]) last = y; if (y - last <= NEAR) near[y * w + x] = 1; }
    last = 1e9;
    for (let y = h - 1; y >= 0; y--) { if (rowNear[y * w + x]) last = y; if (last - y <= NEAR) near[y * w + x] = 1; }
  }
  for (let p = 0; p < w * h; p++) {
    if (keep[p]) continue;
    const y = Math.floor(p / w);
    const x = p % w;
    const shadow = data[p * 4 + 3] < STRONG && y > bottom - 24 && x > left - 16 && x < right + 16;
    if (!near[p] || seen[p] !== -1 && seen[p] !== big) { if (!shadow) data[p * 4 + 3] = 0; }
  }
}

let total = 0;
for (const { px } of SIZES) mkdirSync(join(ROOT, "web/public/companions", String(px)), { recursive: true });
for (const id of COMPANION_IDS) {
  const { data, info } = await sharp(join(src, files.get(id))).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  dropSpecks(data, info.width, info.height);
  // The figure's box (alpha ≥ 24, so the faint shadow's edge does not widen it).
  let x0 = info.width, y0 = info.height, x1 = 0, y1 = 0;
  for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) {
    if (data[(y * info.width + x) * 4 + 3] < 24) continue;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  const cw = x1 - x0 + 1, ch = y1 - y0 + 1;
  const side = Math.round(Math.max(cw, ch) / (1 - 2 * MARGIN));
  const framed = await sharp(data, { raw: info })
    .extract({ left: x0, top: y0, width: cw, height: ch })
    .extend({ top: Math.floor((side - ch) / 2), bottom: Math.ceil((side - ch) / 2), left: Math.floor((side - cw) / 2), right: Math.ceil((side - cw) / 2), background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png().toBuffer();
  for (const { px, quality } of SIZES) {
    const out = join(ROOT, "web/public/companions", String(px), `${id}.webp`);
    await sharp(framed).resize(px, px, { kernel: "lanczos3" }).webp({ quality, alphaQuality: 80, effort: 6, smartSubsample: true }).toFile(out);
    total += statSync(out).size;
  }
}
console.log(`${COMPANION_IDS.length} companions × ${SIZES.length} sizes: ${(total / 1024).toFixed(0)} KB`);
