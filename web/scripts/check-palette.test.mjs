// The palette check (check-palette.mjs): orange and violet hues are recognised, greys and palette H pass; since the
// owner lifted the Palette H colour restriction they are only listed, never failing, except with --strict; the removed
// --ember token still fails; and the app's stylesheets pass (docs/DESIGN.md, « Palette H »).
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { forbidden, parse, scan, verdict } from "./check-palette.mjs";

test("orange, amber, violet, lavender and magenta are refused", () => {
  for (const c of ["#e2552d", "#ff8d66", "#f59e0b", "#8b6cff", "#7a3f86", "#ff5fd2", "rgba(226, 85, 45, 0.3)", "hsl(270 60% 60%)"]) {
    assert.ok(forbidden(parse(c)), `${c} should be refused`);
  }
});

test("palette H and greys pass", () => {
  for (const c of ["#1d5bff", "#3d7bff", "#0f9d6b", "#3ee6a0", "#ffe31f", "#ffe94d", "#6b6100", "#c3244a", "#ff6b8a", "#050607", "#f5f6f7", "#474c55", "rgba(10, 12, 16, 0.05)"]) {
    assert.equal(forbidden(parse(c)), null, `${c} should pass`);
  }
});

test("the removed --ember token is caught", () => {
  assert.equal(scan(".a { color: var(--ember); }").length, 1);
});

test("restriction lifted: an orange or violet hue is listed, not failing; --strict and the removed token still fail", () => {
  const found = scan(".a { color: #8b6cff; background: #f59e0b; } .b { color: var(--ember); }");
  assert.equal(found.length, 3);
  const loose = verdict(found);
  assert.deepEqual(loose.failing.map((f) => f.literal), ["--ember"]);
  assert.equal(loose.info.length, 2);
  assert.equal(verdict(found, true).failing.length, 3);
});

test("the app's stylesheets pass the check (no removed token)", () => {
  const script = fileURLToPath(new URL("./check-palette.mjs", import.meta.url));
  assert.doesNotThrow(() => execFileSync(process.execPath, [script], { stdio: "pipe" }));
});
