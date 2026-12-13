#!/usr/bin/env node
// DS01 — imports the Open Design (https://github.com/nexu-io/open-design, Apache-2.0) design systems that the audit
// (docs/architecture/DS01-OPEN-DESIGN-AUDIT.md) cleared for reuse into server/templates/design-systems/open-design/:
//   catalog.json — per system: id, name, category, description, the tokens the Design Studio uses, and DESIGN.md
//   LICENSE      — Open Design's Apache-2.0 licence, unchanged
//   NOTICE       — the attribution, the pinned commit and what was changed (Apache-2.0 §4)
// Only generic STYLE systems are taken: none named after a company, product or brand (their DESIGN.md describe a
// real company's identity and source pages: trademark and impersonation risk), none with a third-party origin, none
// with its own licence file. The list is fixed below; re-running with the same commit gives the same files.
//
//   git clone https://github.com/nexu-io/open-design <dir> && git -C <dir> checkout <commit>
//   node scripts/design/import-open-design.mjs <dir> <commit>
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const PINNED_COMMIT = "7a50edc86d8bfc64dd702b3ebf33b438c4c22ac5";
export const SELECTED = [
  "atelier-zero", "default", "warm-editorial", "bento", "bold", "brutalism", "claymorphism", "clean", "colorful", "contemporary",
  "corporate", "cosmic", "creative", "dashboard", "dithered", "doodle", "dramatic", "editorial", "elegant", "energetic",
  "enterprise", "expressive", "fantasy", "flat", "friendly", "futuristic", "glassmorphism", "gradient", "luxury", "minimal",
  "modern", "mono", "neobrutalism", "neon", "neumorphism", "paper", "perspective", "premium", "professional", "publication",
  "refined", "retro", "simple", "skeumorphism", "sleek", "spacious", "storytelling", "vibrant", "vintage", "artistic",
];

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const OUT = join(ROOT, "server", "templates", "design-systems", "open-design");

function tokens(css) {
  const v = (name) => (new RegExp(`^\\s*--${name}:\\s*([^;]+);`, "m").exec(css)?.[1] ?? "").trim();
  const hex = (s, d) => (/^#[0-9a-f]{3,8}$/i.test(s) ? s.toLowerCase() : d);
  const font = (s) => s.replace(/["']/g, "").replace(/[^\p{L}\p{N} ,\-]/gu, "").slice(0, 120);
  return {
    bg: hex(v("bg"), "#ffffff"), surface: hex(v("surface"), "#ffffff"), fg: hex(v("fg"), "#111111"),
    accent: hex(v("accent"), "#1b2f5c"), muted: hex(v("muted"), "#666666"),
    fontDisplay: font(v("font-display")) || "Inter, system-ui, sans-serif", fontBody: font(v("font-body")) || "Inter, system-ui, sans-serif",
  };
}

function main() {
  const [src, commit] = process.argv.slice(2);
  if (!src || !existsSync(join(src, "design-systems"))) { console.error("usage: import-open-design.mjs <open-design checkout> <commit>"); process.exit(2); }
  if (commit !== PINNED_COMMIT) { console.error(`the audit cleared commit ${PINNED_COMMIT}; got ${commit}. Re-audit before changing it.`); process.exit(2); }
  const systems = [];
  for (const id of SELECTED) {
    const dir = join(src, "design-systems", id);
    if (readdirSync(dir).some((f) => /^LICEN[CS]E/i.test(f))) throw new Error(`${id} has its own licence: not cleared`);
    const man = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    if (man.source?.origin !== "OpenDesign curated bundled fixture") throw new Error(`${id} has a third-party origin`);
    const design = readFileSync(join(dir, "DESIGN.md"), "utf8").replace(/\r\n/g, "\n");
    systems.push({ id, name: man.name, category: man.category, description: (/^> (?!Category)(.+)$/m.exec(design)?.[1] ?? man.description).slice(0, 240), tokens: tokens(readFileSync(join(dir, "tokens.css"), "utf8")), design, source: `design-systems/${id}/DESIGN.md, tokens.css` });
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, "catalog.json"), JSON.stringify({ source: "https://github.com/nexu-io/open-design", commit, license: "Apache-2.0", systems }, null, 1) + "\n");
  copyFileSync(join(src, "LICENSE"), join(OUT, "LICENSE"));
  writeFileSync(join(OUT, "NOTICE"), `Open Design design systems
Copyright the Open Design contributors — https://github.com/nexu-io/open-design
Licensed under the Apache License, Version 2.0 (see LICENSE in this folder).

Taken from commit ${commit}: design-systems/<id>/DESIGN.md (unchanged text) and design-systems/<id>/tokens.css
for the ${systems.length} ids listed in catalog.json.
Modified by Sklubot (scripts/design/import-open-design.mjs): the files were gathered into one catalog.json; from each
tokens.css only seven values were kept (bg, surface, fg, accent, muted, font-display, font-body), quotes removed from
font names; the one-line description is the DESIGN.md summary line. Nothing else was changed.
`);
  console.log(`imported ${systems.length} design systems from ${commit}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
