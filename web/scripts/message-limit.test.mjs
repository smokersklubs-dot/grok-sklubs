// The message limit (server/src/clientshared/messagelimit.ts): one number for the web box, the mobile box and the
// server refusal. The counter only shows near the limit; over it, sending is blocked with a clear line — never a
// silent truncation (no maxLength on the box) and never a surprise 413.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MAX_MESSAGE_CHARS, MESSAGE_COUNTER_FROM, MESSAGE_TOO_LONG, messageChars, messageLength } from "../../server/src/clientshared/messagelimit.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";

test("the limit is 32,000 characters and the refusal text says so", () => {
  assert.equal(MAX_MESSAGE_CHARS, 32_000);
  assert.ok(MESSAGE_TOO_LONG.includes("32,000"), MESSAGE_TOO_LONG);
  assert.equal(MESSAGE_COUNTER_FROM, MAX_MESSAGE_CHARS - 4_000);
});

test("counted trimmed, like the server; the counter shows only near the limit", () => {
  assert.equal(messageChars("  bonjour  "), 7);
  assert.deepEqual(messageLength("bonjour"), { chars: 7, over: false, showCounter: false });
  assert.equal(messageLength("x".repeat(MESSAGE_COUNTER_FROM - 1)).showCounter, false);
  assert.equal(messageLength("x".repeat(MESSAGE_COUNTER_FROM)).showCounter, true);
  // A long legitimate message under the limit (the hard test's 20,000) passes, counter hidden.
  assert.deepEqual(messageLength("x".repeat(20_000)), { chars: 20_000, over: false, showCounter: false });
  assert.equal(messageLength("x".repeat(MAX_MESSAGE_CHARS)).over, false, "exactly at the limit: allowed");
  assert.equal(messageLength("x".repeat(MAX_MESSAGE_CHARS + 1)).over, true, "one over: blocked");
  assert.equal(messageLength("  " + "x".repeat(MAX_MESSAGE_CHARS) + "  ").over, false, "padding spaces do not count");
});

test("the texts exist in French and English, with the numbers", () => {
  for (const k of ["composer.charCount", "composer.tooLong", "composer.tooLongSend"]) { assert.ok(fr[k], k); assert.ok(en[k], k); }
  assert.ok(fr["composer.tooLong"].includes("{max}"));
  assert.ok(fr["composer.tooLong"].includes("fichier"), "the way out is named: attach the text as a file");
});

test("the web and mobile boxes block the send instead of truncating", () => {
  const web = readFileSync(new URL("../src/components/Composer.tsx", import.meta.url), "utf8");
  assert.ok(web.includes("messageLength(draft)"), "web composer counts with the shared helper");
  assert.ok(web.includes("!length.over"), "web send is blocked over the limit");
  assert.ok(web.includes("composer-count"), "web counter line exists");
  assert.ok(!/maxLength/.test(web), "no silent truncation in the web box");
  const mobile = readFileSync(new URL("../../mobile/src/components/Composer.tsx", import.meta.url), "utf8");
  assert.ok(mobile.includes("messageLength(text)"), "mobile composer counts with the shared helper");
  assert.ok(mobile.includes("!length.over"), "mobile send is blocked over the limit");
  assert.ok(!/maxLength=\{100_000\}/.test(mobile), "the old silent 100,000 truncation is gone");
});
