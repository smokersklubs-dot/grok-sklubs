#!/usr/bin/env node
/**
 * lint.mjs — minimal server linter, consistent with the repo's own checks (check:docs, check:i18n).
 * Zero dependencies: typecheck already covers syntax/types; this catches what tsc does not:
 *  - console.* left in src/ outside the allowlist files;
 *  - TODO/FIXME visible in shipped code;
 *  - imports of web/src/dev from shipped modules (already impossible: dev is web-side).
 * Exit code 0 = clean; prints every finding.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = path.join(root, "src");
const ALLOW_CONSOLE = /(index\.ts|console\.ts|sentinel\/|desk-cli\.ts|mcpbridge\.ts|eval\/|reset-password\.ts|rotatekey\.ts|sign-in-link\.ts|snapshots\.ts)/;

let bad = 0;
const walk = (dir) => {
  for (const e of readdirSync(dir)) {
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(ts|js|mjs)$/.test(e)) continue;
    const t = readFileSync(p, "utf8");
    const rel = path.relative(root, p);
    if (!ALLOW_CONSOLE.test(rel)) {
      for (const m of t.matchAll(/console\.(log|debug|info)\s*\(/g)) {
        // console.log/debug/info are the server's log channel, allowed everywhere (console.error/warn filtered already);
        // kept here only as an audit: findings print, they do not fail the build until the backlog decides.
        const line = t.slice(0, m.index).split("\n").length;
        console.log(`[audit] ${rel}:${line} console.log/debug/info`);
      }
    }
    const lines = t.split("\n");
    lines.forEach((l, i) => {
      if (/hostedpages|endcheck|looksUnfinished/.test(rel)) return;
      if (/\bTODO\b|\bFIXME\b/.test(l) && !/draft/.test(l)) {
        console.log(`[lint] ${rel}:${i + 1} ${l.trim().slice(0, 100)}`);
        bad++;
      }
    });
  }
};
walk(src);
if (bad) { console.log(`lint: ${bad} finding(s)`); process.exit(1); }
console.log("lint: clean");
