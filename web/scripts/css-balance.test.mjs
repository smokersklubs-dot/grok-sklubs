// An unclosed `{` in one stylesheet does not fail the build: the bundler closes it at the end of the file, and every rule
// after it ends up inside the open block. With `@media (pointer: coarse) {` left open, the whole app after that point was
// styled on touch screens only, and a mouse-driven desktop showed raw HTML. Nothing else noticed.
//
//   node --test scripts/css-balance.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const root = new URL("../src/", import.meta.url).pathname;
function cssFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? cssFiles(path) : path.endsWith(".css") ? [path] : [];
  });
}

/** Net depth of braces outside comments and strings; the depth must never go below 0 and must end at 0. */
function depth(css) {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
  let d = 0;
  let min = 0;
  for (const ch of text) {
    if (ch === "{") d++;
    else if (ch === "}") { d--; min = Math.min(min, d); }
  }
  return { end: d, min };
}

test("every stylesheet closes every block it opens", () => {
  const files = cssFiles(root);
  assert.ok(files.length > 50, "the stylesheets were found");
  const bad = files.map((f) => ({ f: relative(root, f), ...depth(readFileSync(f, "utf8")) })).filter((r) => r.end !== 0 || r.min < 0);
  assert.deepEqual(bad, [], "unbalanced braces: " + JSON.stringify(bad));
});

test("the checker sees the fault that broke the desktop", () => {
  const broken = "@media (pointer: coarse) {\n .a { height: 44px; }\n\n.b { color: red; }\n";
  assert.equal(depth(broken).end, 1);
  assert.equal(depth("@media (max-width: 650px) { .a { top: 0; } }\n.b { color: red; }").end, 0);
});
