#!/usr/bin/env node
// Palette check (docs/DESIGN.md, « Palette H · Noir Électrique »).
//
// Owner decision (December 2026, « on enlève la restriction de H, je fais ce que je veux »): the Palette H colour
// restriction is LIFTED. Orange and violet hues are allowed again, so they no longer fail the check: they are listed
// as information only (to keep an eye on the look). What still fails: the removed `--ember` token (a stylesheet that
// still uses it points at a variable that no longer exists). `--strict` brings back the old rule (any orange or violet
// fails), for a pass where the owner wants the strict Palette H look.
//
// Reads every stylesheet under web/src (and web/index.html), finds each literal colour (#hex, rgb(), rgba(), hsl(),
// hsla()), and fails when one is an orange / amber / red-orange (hue 5°–50°) or a violet / indigo / lavender /
// magenta (hue 245°–330°) with enough saturation to be seen as such. Greys and near-greys pass.
// The `--ember` token is gone for good: any use of it fails too.
//
// Character art keeps its own colours (each bot's colour is drawn on the character itself, never on the chrome): a line
// that draws a character (or picks a character's colour) carries the marker comment `/* art: own colours */` and is
// not scanned. Files in CHARACTER_ART would be skipped whole (none today). Nor are the dev-only promo frames
// (web/src/dev/promo) scanned: they are not part of the app.
//
//   npm run check:palette -w web              # fails only on the removed --ember token; lists orange / violet hues
//   node scripts/check-palette.mjs --strict   # also fails on an orange or violet hue (the old Palette H rule)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";

const WEB = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Files (relative to web/) that draw the characters: their colours are the characters' own. */
export const CHARACTER_ART = new Set([]);
/** The marker of a line of character art. */
export const ART_MARKER = "/* art: own colours */";
/** Directories (relative to web/) that are not part of the app's interface. */
const SKIP_DIRS = ["src/dev/promo"];

/** Hue ranges (degrees) that the interface must not use. */
export const FORBIDDEN = [
  { from: 5, to: 50, name: "orange / ambre" },
  { from: 245, to: 330, name: "violet / indigo / lavande / magenta" },
];

/** {r,g,b} 0–255 → {h (deg), s (0–1, HSL), l (0–1)}. */
export function hsl({ r, g, b }) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  if (max === R) h = ((G - B) / d) % 6;
  else if (max === G) h = (B - R) / d + 2;
  else h = (R - G) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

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

/** The forbidden family a colour belongs to, or null. Near-greys (saturation under 18 %, or nearly black / white) pass. */
export function forbidden(color) {
  const { h, s, l } = hsl(color);
  if (s < 0.18 || l < 0.06 || l > 0.97) return null;
  if (color.a !== undefined && color.a < 0.03) return null;
  for (const f of FORBIDDEN) if (h >= f.from && h <= f.to) return f.name;
  return null;
}

const LITERAL = /#[0-9a-fA-F]{3,8}\b|rgba?\([^)]*\)|hsla?\([^)]*\)/g;

/** Every finding of one stylesheet's source: [{line, literal, family}] (and `--ember` uses). */
export function scan(source) {
  const out = [];
  const lines = source.split("\n");
  lines.forEach((line, i) => {
    if (line.includes(ART_MARKER)) return;
    for (const m of line.matchAll(LITERAL)) {
      const c = parse(m[0]);
      if (!c) continue;
      const family = forbidden(c);
      if (family) out.push({ line: i + 1, literal: m[0], family });
    }
    if (/--ember\b/.test(line)) out.push({ line: i + 1, literal: "--ember", family: "jeton supprimé (orange)" });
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

/** Splits findings into what fails (the removed token; with `strict`, every hue too) and what is only listed. */
export function verdict(findings, strict = false) {
  const token = (f) => f.literal === "--ember";
  return { failing: findings.filter((f) => strict || token(f)), info: findings.filter((f) => !strict && !token(f)) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const strict = process.argv.includes("--strict");
  const files = [...walk(join(WEB, "src")), "index.html"].filter((f) => !CHARACTER_ART.has(f));
  let failures = 0, infos = 0;
  for (const file of files) {
    let source;
    try { source = readFileSync(join(WEB, file), "utf8"); } catch { continue; }
    const { failing, info } = verdict(scan(source), strict);
    for (const f of failing) { failures++; console.log(`${file}:${f.line}  ${f.literal}  → ${f.family}`); }
    for (const f of info) { infos++; console.log(`(info) ${file}:${f.line}  ${f.literal}  → ${f.family}`); }
  }
  if (failures) {
    console.log(strict
      ? `\n${failures} couleur(s) orange ou violette dans l'interface (--strict, ancienne règle de la palette H).`
      : `\n${failures} usage(s) du jeton --ember, supprimé : utilise un jeton de tokens.css (docs/DESIGN.md).`);
    process.exit(1);
  }
  console.log(`Palette : ${files.length} feuilles de style, aucun jeton supprimé${infos ? ` ; ${infos} teinte(s) orange ou violette, permises depuis la levée de la restriction (pour information)` : ", aucune teinte orange ni violette"}.`);
}
