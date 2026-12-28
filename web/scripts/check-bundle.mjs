#!/usr/bin/env node
// The production build must not contain the dev state gallery (web/src/dev/, loaded by main.tsx only when
// `import.meta.env.DEV` is true). Run after `npm run build -w web`:
//
//   npm run check:bundle -w web
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const dist = join(dirname(fileURLToPath(import.meta.url)), "../dist");
// Strings only the gallery has: its root marker, its title, its fake-API error text, its source path.
const MARKERS = ["sklubot-dev-gallery", "galerie des états", "Exemple d'erreur : le serveur", "dev/Gallery", "gallery-swatch", "character-review-controls", "Jouer le signal de contrôle"];

if (!existsSync(dist)) {
  console.error("web/dist is missing: run `npm run build -w web` first.");
  process.exit(1);
}
const files = [];
const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(join(d, e.name)) : /\.(js|css|html)$/.test(e.name) && files.push(join(d, e.name)); };
walk(dist);
const found = [];
for (const f of files) {
  const text = readFileSync(f, "utf8");
  for (const m of MARKERS) if (text.includes(m)) found.push(`${f.slice(dist.length + 1)} contains "${m}"`);
}
if (found.length) {
  console.error(`The dev gallery leaked into the production build:\n${found.join("\n")}\nKeep its import behind \`import.meta.env.DEV\` (web/src/main.tsx).`);
  process.exit(1);
}
// Every language, French and English included, is loaded on demand (src/i18n/index.ts LOADERS): its texts must be in a
// chunk of their own, never in the entry script, so the first load carries one language, not two (docs/LANGUES.md).
const { readDict, ROOT } = await import("../../scripts/i18n/dicts.mjs");
const indexHtml = readFileSync(join(dist, "index.html"), "utf8");
const entryName = /<script[^>]+src="\/?assets\/([^"]+\.js)"/.exec(indexHtml)?.[1];
// The whole first load (entry + modulepreload + stylesheets), not just the entry script: a dictionary grouped into a
// preloaded shared chunk would still be downloaded by everyone.
const firstLoad = [...new Set([...indexHtml.matchAll(/(?:src|href)="\/?(assets\/[^"]+\.(?:js|css))"/g)].map((m) => m[1]))];
const firstText = firstLoad.map((f) => readFileSync(join(dist, f), "utf8")).join("\n");
const lazy = readdirSync(join(ROOT, "web/src/i18n")).map((f) => /^([a-z]{2})\.ts$/.exec(f)?.[1]).filter(Boolean);
const dicts = new Map(lazy.map((l) => [l, [...readDict(`web/src/i18n/${l}.ts`, new RegExp(`^${l}$`)).map.values()]]));
const leaks = [];
for (const lang of lazy) {
  const others = new Set(lazy.filter((l) => l !== lang).flatMap((l) => dicts.get(l)));
  // A long text only this language has (JSON-escaped, as the bundler writes it, without the surrounding quotes).
  const marker = dicts.get(lang).filter((v) => typeof v === "string" && !others.has(v) && /^[^"\\]{40,200}$/.test(v)).sort((a, b) => b.length - a.length)[0];
  if (!marker) continue;
  if (firstText.includes(marker)) leaks.push(`${lang}: its texts are in the first load (${entryName} and its preloads)`);
  else if (!files.some((f) => readFileSync(f, "utf8").includes(marker))) leaks.push(`${lang}: its texts are in no chunk (is it registered in src/i18n/index.ts LOADERS?)`);
}
if (leaks.length) {
  console.error(`Language dictionaries must be loaded on demand:\n${leaks.join("\n")}\nRegister them with import() in web/src/i18n/index.ts (docs/LANGUES.md).`);
  process.exit(1);
}
// What every visitor downloads before the first real screen, on a phone too: the files index.html asks for itself. The
// limit is just above today's weight: a big screen belongs in a lazy() import (web/src/App.tsx), not in this list. It is
// lowered when the weight goes down.
const ENTRY_LIMIT_KB = 760; // 689 KB measured 2026-12-28 after lazy studios/viewers/settings and on-demand fr/en (was 1636, limit 1720)
const { gzipSync } = await import("node:zlib");
const first = firstLoad;
const weightKb = Math.round(first.reduce((n, f) => n + gzipSync(readFileSync(join(dist, f))).length, 0) / 1024);
if (weightKb > ENTRY_LIMIT_KB) {
  console.error(`The first load weighs ${weightKb} KB compressed (${first.length} files), over its limit of ${ENTRY_LIMIT_KB} KB: load the new screen on demand, with lazy() (web/src/App.tsx).`);
  process.exit(1);
}
console.log(`Production build clean: ${files.length} files, no dev gallery code; ${lazy.length} language(s) loaded on demand (${lazy.join(", ") || "none"}); first load ${weightKb} KB compressed (limit ${ENTRY_LIMIT_KB}).`);
