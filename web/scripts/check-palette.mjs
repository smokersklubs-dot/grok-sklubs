#!/usr/bin/env node
// Palette check (docs/DESIGN.md, « La DA des compagnons »).
//
// The interface's colours come from the bots (the plush « compagnons »): every colour family of the DA is one of the
// `--bot-*` tokens of web/src/styles/tokens.css (violet, lilas, rose, corail, pêche, orange, jaune, jaune soleil,
// menthe, émeraude, turquoise, bleu ciel, bleu nuit, rouge cerise; blanc perle and charbon are the neutrals). This
// check reads those tokens (the single source), then reads every stylesheet under web/src (and web/index.html), finds
// each literal colour (#hex, rgb(), rgba(), hsl(), hsla()) and fails when it is OFF the palette:
//   - a neutral passes (OKLCH chroma under NEUTRAL_CHROMA: whites, greys, blacks, the warm off-whites of blanc perle);
//   - a coloured literal passes when its hue is within HUE_TOLERANCE° of a bot colour's hue AND it is not more vivid
//     than that family allows (chroma at most the family's most vivid swatch + CHROMA_MARGIN): a tint or a shade of a
//     bot colour is fine, a neon or a hue that no bot wears (lime, cyan, azure, indigo, magenta…) is not.
// The removed `--ember` token still fails (a stylesheet that uses it points at a variable that no longer exists).
//
// Not scanned: a line carrying `/* art: own colours */` (character art, colour pickers: their colours are their own)
// or `/* brand: third-party */` (another company's logo colours, e.g. Google's); files in CHARACTER_ART; the dev-only
// promo frames (web/src/dev/promo). Everything else, a component's own .css included, follows the palette.
//
//   npm run check:palette -w web              # fails on an off-palette colour or the removed --ember token
//   node scripts/check-palette.mjs --list     # also prints the palette families it read
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Files (relative to web/) that draw the characters: their colours are the characters' own. */
export const CHARACTER_ART = new Set([]);
/** The markers of a line that is not the interface's own colour. */
export const ART_MARKER = "/* art: own colours */";
export const BRAND_MARKER = "/* brand: third-party */";
/** Directories (relative to web/) that are not part of the app's interface. */
const SKIP_DIRS = ["src/dev/promo"];

/** Under this OKLCH chroma a colour reads as a neutral (white, grey, black, a warm off-white). */
export const NEUTRAL_CHROMA = 0.035;
/** How far (degrees of OKLCH hue) a colour may sit from a bot colour's hue. */
export const HUE_TOLERANCE = 14;
/** How much more vivid than its family's most vivid swatch a colour may be. */
export const CHROMA_MARGIN = 0.04;

/** A literal CSS colour → {r,g,b,a}, or null. */
export function parse(value) {
  const v = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(v);
  if (hex) {
    const h = hex[1].length <= 4 ? Array.from(hex[1], (c) => c + c).join("") : hex[1];
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  const rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(v);
  if (rgb) return { r: +rgb[1], g: +rgb[2], b: +rgb[3], a: rgb[4] === undefined ? 1 : rgb[5] ? +rgb[4] / 100 : +rgb[4] };
  const hs = /^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%(?:\s*[,/]\s*([\d.]+)(%?))?\s*\)$/.exec(v);
  if (hs) {
    const h = +hs[1] % 360, s = +hs[2] / 100, l = +hs[3] / 100;
    const k = (n) => (n + h / 30) % 12;
    const a = s * Math.min(l, 1 - l);
    const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
    return { r: f(0), g: f(8), b: f(4), a: hs[4] === undefined ? 1 : hs[5] ? +hs[4] / 100 : +hs[4] };
  }
  return null;
}

/** {r,g,b} 0–255 → OKLCH {l, c, h (deg)} (Björn Ottosson's OKLab, https://bottosson.github.io/posts/oklab/). */
export function oklch({ r, g, b }) {
  const lin = (x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const R = lin(r), G = lin(g), B = lin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  let h = (Math.atan2(Bb, A) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c: Math.hypot(A, Bb), h };
}

/** The palette families: `--bot-<name>: #hex;` declarations of tokens.css's light `:root`, neutrals left out. */
export function readPalette(source = readFileSync(join(WEB, "src/styles/tokens.css"), "utf8")) {
  const out = [];
  for (const [, name, value] of source.matchAll(/--bot-([a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g)) {
    if (out.some((f) => f.name === name)) continue;
    const c = parse(value);
    const o = oklch(c);
    out.push({ name, hex: value.toLowerCase(), ...o, neutral: o.c < NEUTRAL_CHROMA });
  }
  return out;
}

const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/** Why a colour is off the palette (a sentence), or null when it belongs to it. */
export function offPalette(color, palette = readPalette()) {
  if (color.a !== undefined && color.a < 0.03) return null;
  const o = oklch(color);
  if (o.c < NEUTRAL_CHROMA) return null;
  const near = palette.filter((f) => !f.neutral && hueGap(f.h, o.h) <= HUE_TOLERANCE);
  if (!near.length) return `teinte ${Math.round(o.h)}° qu'aucun compagnon ne porte`;
  const max = Math.max(...near.map((f) => f.c));
  if (o.c > max + CHROMA_MARGIN) return `trop vif pour la famille ${near.map((f) => f.name).join(" / ")} (chroma ${o.c.toFixed(2)} > ${(max + CHROMA_MARGIN).toFixed(2)})`;
  return null;
}

const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

/** Every finding of one stylesheet's source: [{line, literal, family}] (and `--ember` uses). */
export function scan(source, palette = readPalette()) {
  const out = [];
  source.split("\n").forEach((line, i) => {
    if (line.includes(ART_MARKER) || line.includes(BRAND_MARKER)) return;
    for (const m of line.matchAll(LITERAL)) {
      const c = parse(m[0]);
      if (!c) continue;
      const why = offPalette(c, palette);
      if (why) out.push({ line: i + 1, literal: m[0], family: why });
    }
    if (/--ember\b/.test(line)) out.push({ line: i + 1, literal: "--ember", family: "jeton supprimé" });
  });
  return out;
}

function walk(dir, files = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const rel = relative(WEB, path).split("\\").join("/");
    if (SKIP_DIRS.some((d) => rel === d || rel.startsWith(d + "/"))) continue;
    if (statSync(path).isDirectory()) walk(path, files);
    else if (/\.css$/.test(name)) files.push(rel);
  }
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const palette = readPalette();
  if (palette.filter((f) => !f.neutral).length < 8) {
    console.log("Palette introuvable : tokens.css doit déclarer les couleurs des compagnons (--bot-violet, --bot-menthe…).");
    process.exit(1);
  }
  if (process.argv.includes("--list")) for (const f of palette) console.log(`  --bot-${f.name.padEnd(13)} ${f.hex}  teinte ${Math.round(f.h)}°  chroma ${f.c.toFixed(3)}${f.neutral ? "  (neutre)" : ""}`);
  const files = [...walk(join(WEB, "src")), "index.html"].filter((f) => !CHARACTER_ART.has(f));
  let failures = 0;
  for (const file of files) {
    let source;
    try { source = readFileSync(join(WEB, file), "utf8"); } catch { continue; }
    for (const f of scan(source, palette)) { failures++; console.log(`${file}:${f.line}  ${f.literal}  → ${f.family}`); }
  }
  if (failures) {
    console.log(`\n${failures} couleur(s) hors de la palette des compagnons : prends un jeton de tokens.css (docs/DESIGN.md, « La DA des compagnons »).`);
    process.exit(1);
  }
  console.log(`Palette des compagnons : ${files.length} feuilles de style, ${palette.length} couleurs de référence, aucune couleur hors palette.`);
}
