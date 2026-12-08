// « Compagnons »: a companion bot's chat takes its accent from the companion's colour (web/src/lib/colors.ts
// companionAccent), readable (WCAG AA, 4.5:1) on every ground of both themes, and with readable text on it; a free
// colour, a classic character or a group chat keep the palette's blue.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { companionAccent, contrastRatio } from "../src/lib/colors.ts";
import { COMPANION_IDS } from "../../server/src/companions.ts";

test("every companion gives a readable accent on both themes", () => {
  for (const id of COMPANION_IDS) {
    const a = companionAccent({ kind: "agent", character: { type: "companion", companion: id } });
    assert.ok(a, id);
    assert.equal(a.className, "bot-accent");
    const s = a.style;
    for (const g of ["#ffffff", "#f5f6f7", "#eff1f3"]) assert.ok(contrastRatio(s["--bot-accent-l"], g) >= 4.5, `${id} light on ${g}`);
    for (const g of ["#050607", "#0e1012", "#16181b"]) assert.ok(contrastRatio(s["--bot-accent-d"], g) >= 4.5, `${id} dark on ${g}`);
    assert.ok(contrastRatio(s["--bot-accent-l"], s["--bot-accent-fg-l"]) >= 4.5, `${id} text on the light accent`);
    assert.ok(contrastRatio(s["--bot-accent-d"], s["--bot-accent-fg-d"]) >= 4.5, `${id} text on the dark accent`);
    // The other accent pairs of check-contrast.mjs: hovered button, text / meta / link on the soft fill (tokens.css values).
    assert.ok(contrastRatio(s["--bot-accent-hover-l"], s["--bot-accent-fg-l"]) >= 4.5, `${id} text on the hovered light accent`);
    assert.ok(contrastRatio(s["--bot-accent-hover-d"], s["--bot-accent-fg-d"]) >= 4.5, `${id} text on the hovered dark accent`);
    for (const t of ["#0a0b0d", "#474c55", "#1a50e0"]) assert.ok(contrastRatio(s["--bot-accent-soft-l"], t) >= 4.5, `${id} ${t} on the light soft fill`);
    for (const t of ["#f4f5f7", "#aab0b9", "#7aa6ff"]) assert.ok(contrastRatio(s["--bot-accent-soft-d"], t) >= 4.5, `${id} ${t} on the dark soft fill`);
  }
});

test("free colours, classic characters and group chats keep the palette's blue", () => {
  assert.equal(companionAccent({ kind: "agent", character: { type: "companion", companion: "boule-violet", customColor: "#123456" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: { type: "mascot", companion: null } }), null);
  assert.equal(companionAccent({ kind: "room", character: { type: "companion", companion: "boule-violet" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: { type: "companion", companion: "nope" } }), null);
  assert.equal(companionAccent({ kind: "agent", character: null }), null);
});
