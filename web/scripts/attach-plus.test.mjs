// Platform item 6 (web side): a very long paste becomes a text file attachment; a HEIC photo is recognised (and turned
// into a JPEG when the browser can read it); RAR / 7z chips say what the bot will be able to do with them.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { archiveKind, isHeicFile, LONG_PASTE_CHARS, LONG_PASTE_LINES, longPasteFile, pastedName } from "../src/lib/attachplus.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";

test("a long paste (characters or lines) becomes a .txt file; a short one stays text", () => {
  assert.equal(longPasteFile("bonjour"), null);
  const big = "x".repeat(LONG_PASTE_CHARS + 1);
  const f = longPasteFile(big, new Date(2026, 10, 29, 14, 5));
  assert.ok(f);
  assert.equal(f.name, "texte-colle-2026-11-29-1405.txt");
  assert.equal(f.type, "text/plain");
  assert.equal(f.size, big.length);
  assert.ok(longPasteFile(Array.from({ length: LONG_PASTE_LINES + 1 }, () => "a").join("\n")), "many short lines");
  assert.equal(pastedName(new Date(2026, 0, 2, 3, 4)), "texte-colle-2026-01-02-0304.txt");
});

test("HEIC and archives are recognised by type or name", () => {
  assert.equal(isHeicFile({ name: "IMG_0001.HEIC", type: "" }), true);
  assert.equal(isHeicFile({ name: "x", type: "image/heif" }), true);
  assert.equal(isHeicFile({ name: "a.jpg", type: "image/jpeg" }), false);
  assert.equal(archiveKind({ name: "docs.rar", type: "" }), "rar");
  assert.equal(archiveKind({ name: "docs.7Z", type: "application/x-7z-compressed" }), "7z");
  assert.equal(archiveKind({ name: "docs.zip", type: "application/zip" }), null);
});

test("the texts exist in French and English", () => {
  for (const k of ["attach.pastedAsFile", "attach.heicConverted", "attach.heicKept", "attach.rar", "attach.7z"]) { assert.ok(fr[k], k); assert.ok(en[k], k); }
});
