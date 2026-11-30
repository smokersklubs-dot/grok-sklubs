// L145 « mode Simple » (src/lib/simplemode.ts): which Settings sections stay listed.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { listedInSimple, SIMPLE_SECTIONS } from "../src/lib/simplemode.ts";

test("L145: Simple mode keeps the everyday sections, hides the advanced ones, never makes one unreachable", () => {
  assert.equal(listedInSimple("vault", false, false, "general"), true, "off: everything");
  assert.equal(listedInSimple("vault", true, false, "general"), false);
  assert.equal(listedInSimple("permissions", true, false, "general"), false);
  assert.equal(listedInSimple("models", true, false, "general"), true);
  assert.equal(listedInSimple("vault", true, true, "general"), true, "a search finds it");
  assert.equal(listedInSimple("vault", true, false, "vault"), true, "the open section stays");
  assert.ok(SIMPLE_SECTIONS.has("doctor") && SIMPLE_SECTIONS.has("account") && SIMPLE_SECTIONS.size === 14);
});

test("Mode Simple for the whole interface: a bot's advanced tabs and « + » entries step aside, the open tab stays", async () => {
  const { tabInSimple, composerInSimple, SIMPLE_BOT_TABS } = await import("../src/lib/simplemode.ts");
  assert.equal(tabInSimple("security", false, "general"), true, "off: every tab");
  assert.equal(tabInSimple("security", true, "general"), false);
  assert.equal(tabInSimple("api", true, "general"), false);
  assert.equal(tabInSimple("security", true, "security"), true, "the open tab stays");
  for (const id of ["general", "memories", "routines", "skills"]) assert.equal(tabInSimple(id, true, "general"), true, id);
  assert.ok(SIMPLE_BOT_TABS.has("general"));
  assert.equal(composerInSimple("studio", true), false);
  assert.equal(composerInSimple("web", true), false);
  assert.equal(composerInSimple("attach", true), true);
  assert.equal(composerInSimple("studio", false), true);
});
