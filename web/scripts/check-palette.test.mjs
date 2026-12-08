// The palette check (check-palette.mjs, docs/DESIGN.md « La DA des compagnons »): the palette is read from the
// companions' `--bot-*` tokens of tokens.css; the bots' colours, their tints and shades, and neutrals pass; a hue no
// companion wears (lime, cyan, azure, indigo, magenta) or a neon more vivid than its family fails; the art and
// third-party brand markers skip a line; the removed --ember token fails; and the app's stylesheets pass.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { offPalette, parse, readPalette, scan } from "./check-palette.mjs";

const palette = readPalette();
const off = (c) => offPalette(parse(c), palette);

test("the palette is the companions' colours, read from tokens.css", () => {
  const names = palette.map((f) => f.name);
  for (const n of ["violet", "lilas", "rose", "corail", "peche", "orange", "jaune", "jaune-soleil", "menthe", "emeraude", "turquoise", "bleu-ciel", "bleu-nuit", "rouge-cerise", "blanc-perle", "charbon"]) {
    assert.ok(names.includes(n), `--bot-${n} is declared`);
  }
  assert.ok(palette.find((f) => f.name === "blanc-perle").neutral && palette.find((f) => f.name === "charbon").neutral, "blanc perle and charbon are the neutrals");
});

test("the bots' colours, their tints and shades, and neutrals pass", () => {
  for (const f of palette) assert.equal(off(f.hex), null, `${f.name} ${f.hex}`);
  for (const c of ["#e8edf7", "#1c2742", "#fdf2d2", "#7a5600", "#fbe7ea", "#3a1a22", "#e2f4e9", "#0d7a45", "#dcf2ef", "#0b6a66", "#f4eaf9", "#8a48b4", "rgba(203, 155, 228, 0.2)"]) {
    assert.equal(off(c), null, `${c} should pass`);
  }
  for (const c of ["#ffffff", "#000", "#f7f4f0", "#1a191d", "#8f8994", "rgba(43, 33, 48, 0.09)", "rgba(29, 91, 255, 0.02)"]) assert.equal(off(c), null, `${c} is neutral`);
});

test("a hue no companion wears, or a neon, is off the palette", () => {
  // Lime, cyan-azure, indigo, magenta: no companion wears them.
  for (const c of ["#9be22d", "#00b7ff", "#7b2ff7", "#d63ad6"]) assert.match(off(c), /aucun compagnon/, `${c}`);
  // The old Palette H electric blue, neon blues, indigo, a neon violet: more vivid than their family allows.
  for (const c of ["#1d5bff", "#3d7bff", "#4f46e5", "rgba(29, 91, 255, 0.3)", "hsl(290 70% 55%)"]) assert.match(off(c), /trop vif/, `${c}`);
});

test("findings: off-palette literals and the removed --ember token; marked lines are skipped", () => {
  const found = scan(".a { color: #1d5bff; background: #b46ddb; } .b { color: var(--ember); }", palette);
  assert.deepEqual(found.map((f) => f.literal), ["#1d5bff", "--ember"]);
  assert.equal(scan(".g { color: #4285f4; } /* brand: third-party */", palette).length, 0);
  assert.equal(scan(".p { background: conic-gradient(#ff00aa, #00ffaa); } /* art: own colours */", palette).length, 0);
});

test("the app's stylesheets pass the check", () => {
  const script = fileURLToPath(new URL("./check-palette.mjs", import.meta.url));
  assert.doesNotThrow(() => execFileSync(process.execPath, [script], { stdio: "pipe" }));
});
