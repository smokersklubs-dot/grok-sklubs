// « Compagnons »: a companion bot's chat takes its accent from the companion's colour (web/src/lib/colors.ts
// companionAccent), readable (WCAG AA, 4.5:1) on every ground of both themes, and with readable text on it; a free
// colour, a classic character or a group chat keep the palette's blue.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { companionAccent, contrastRatio, LIGHT_GROUNDS, DARK_GROUNDS } from "../src/lib/colors.ts";
import { COMPANION_IDS } from "../../server/src/companions.ts";
import { parseThemes } from "./check-contrast.mjs";

const T = parseThemes(readFileSync(new URL("../src/styles/tokens.css", import.meta.url), "utf8"));
const grounds = (m) => ["--surface", "--bg", "--surface-2"].map((k) => T[m][k]);

test("the accent's grounds are the themes' own (tokens.css)", () => {
  assert.deepEqual(LIGHT_GROUNDS, grounds("light"));
  assert.deepEqual(DARK_GROUNDS, grounds("dark"));
});

test("every companion gives a readable accent on both themes", () => {
  for (const id of COMPANION_IDS) {
    const a = companionAccent({ kind: "agent", character: { type: "companion", companion: id } });
    assert.ok(a, id);
    assert.equal(a.className, "bot-accent");
    const s = a.style;
    for (const g of grounds("light")) assert.ok(contrastRatio(s["--bot-accent-l"], g) >= 4.5, `${id} light on ${g}`);
    for (const g of grounds("dark")) assert.ok(contrastRatio(s["--bot-accent-d"], g) >= 4.5, `${id} dark on ${g}`);
    assert.ok(contrastRatio(s["--bot-accent-l"], s["--bot-accent-fg-l"]) >= 4.5, `${id} text on the light accent`);
    assert.ok(contrastRatio(s["--bot-accent-d"], s["--bot-accent-fg-d"]) >= 4.5, `${id} text on the dark accent`);
    // The other accent pairs of check-contrast.mjs: hovered button, text / meta / link on the soft fill (tokens.css values).
    assert.ok(contrastRatio(s["--bot-accent-hover-l"], s["--bot-accent-fg-l"]) >= 4.5, `${id} text on the hovered light accent`);
    assert.ok(contrastRatio(s["--bot-accent-hover-d"], s["--bot-accent-fg-d"]) >= 4.5, `${id} text on the hovered dark accent`);
    for (const t of ["--text", "--text-2", "--brand"].map((k) => T.light[k])) assert.ok(contrastRatio(s["--bot-accent-soft-l"], t) >= 4.5, `${id} ${t} on the light soft fill`);
    for (const t of ["--text", "--text-2", "--brand"].map((k) => T.dark[k])) assert.ok(contrastRatio(s["--bot-accent-soft-d"], t) >= 4.5, `${id} ${t} on the dark soft fill`);
  }
});

test("free colours, classic characters and group chats keep the palette's blue", () => {
  assert.equal(companionAccent({ kind: "agent", character: { type: "companion", companion: "boule-violet", customColor: "#123456" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: { type: "mascot", companion: null } }), null);
  assert.equal(companionAccent({ kind: "room", character: { type: "companion", companion: "boule-violet" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: { type: "companion", companion: "nope" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: null }), null);
});
