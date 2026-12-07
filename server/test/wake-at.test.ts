import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Réveille-toi à 9 h » : wait_until with a clock time in the owner's time zone (waitlater.ts resolveWakeAt).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-wakeat-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { resolveWakeAt, MAX_AT_DAYS } = await import("../src/agent/waitlater.js");

// 2026-12-07 15:00 UTC = 16:00 in Paris (winter, UTC+1).
const NOW = Date.UTC(2026, 11, 7, 15, 0);

test("HH:MM is the next time the owner's clock shows it", () => {
  const later = resolveWakeAt("18:30", "Europe/Paris", NOW);
  assert.ok("due" in later);
  assert.equal(later.due, Date.UTC(2026, 11, 7, 17, 30));
  const tomorrow = resolveWakeAt("09:00", "Europe/Paris", NOW);
  assert.ok("due" in tomorrow);
  assert.equal(tomorrow.due, Date.UTC(2026, 11, 8, 8, 0));
  const h = resolveWakeAt("9h05", "UTC", NOW);
  assert.ok("due" in h);
  assert.equal(h.due, Date.UTC(2026, 11, 8, 9, 5));
});

test("a dated time is that day, in the owner's zone, daylight saving included", () => {
  const r = resolveWakeAt("2026-12-10 08:00", "America/New_York", NOW);
  assert.ok("due" in r);
  assert.equal(r.due, Date.UTC(2026, 11, 10, 13, 0));
  const tokyo = resolveWakeAt("2026-12-08 07:15", "Asia/Tokyo", NOW);
  assert.ok("due" in tokyo);
  assert.equal(tokyo.due, Date.UTC(2026, 11, 7, 22, 15));
});

test("past, too far, malformed: an error the bot can act on", () => {
  assert.ok("error" in resolveWakeAt("2026-12-07 10:00", "Europe/Paris", NOW), "earlier today");
  assert.ok("error" in resolveWakeAt("2026-01-05 10:00", "Europe/Paris", NOW), "earlier this year");
  assert.match((resolveWakeAt("2026-12-20 10:00", "Europe/Paris", NOW) as { error: string }).error, new RegExp(`${MAX_AT_DAYS} days`));
  assert.ok("error" in resolveWakeAt("demain", "Europe/Paris", NOW));
  assert.ok("error" in resolveWakeAt("25:00", "Europe/Paris", NOW));
});
