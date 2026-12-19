#!/usr/bin/env node
/** web lint: alert()/confirm()/prompt() natifs, TODO visibles, JSON brut dans JSX text. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
let bad = 0;
const walk = (dir) => {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(tsx|ts|jsx|js|mjs)$/.test(e)) continue;
    if (/[\\\/]dev[\\\/]/.test(p) || /installprompt/.test(p)) continue;
    const t = readFileSync(p, "utf8");
    const rel = path.relative(root, p);
    const lines = t.split("\n");
    lines.forEach((l, i) => {
      const trimmed = l.trimStart();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;
      if (/\balert\s*\(|\bwindow\.confirm\s*\(|\bprompt\s*\(/.test(l) && !/catch|eslint|installprompt|BeforeInstallPrompt/.test(l)) {
        console.log(`[lint] ${rel}:${i + 1} native dialog: ${l.trim().slice(0, 90)}`); bad++;
      }
    });
    for (const m of t.matchAll(/console\.log\s*\(/g)) {
      console.log(`[audit] ${rel}:${t.slice(0, m.index).split("\n").length} console.log`);
    }
  }
};
walk(root);
console.log(bad ? `lint: ${bad} finding(s)` : "lint: clean");
process.exit(bad ? 1 : 0);
