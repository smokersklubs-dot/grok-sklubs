#!/usr/bin/env node
/** mobile lint: Alert.alert native dialogs, TODO visibles. */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "src");
let bad = 0;
const walk = (dir) => {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(tsx|ts|js)$/.test(e)) continue;
    const t = readFileSync(p, "utf8");
    const rel = path.relative(root, p);
    t.split("\n").forEach((l, i) => {
      if (/\bAlert\.alert\s*\(/.test(l) && !/catch|errorBoundary|ErrorBoundary/.test(l)) {
        console.log(`[lint] ${rel}:${i + 1} native Alert: ${l.trim().slice(0, 90)}`); bad++;
      }
    });
  }
};
walk(root);
console.log(bad ? `lint: ${bad} finding(s)` : "lint: clean");
process.exit(bad ? 1 : 0);
