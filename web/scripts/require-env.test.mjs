// The skip guard itself (require-env.mjs): a missing Chromium must be a counted skip with its reason, never a
// launch failure, and never a silent pass. Playwright importing fine is not enough — its Chromium download is a
// separate step, and that gap once blocked the whole web suite for 47 minutes behind a leaked Vite server.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { browserWhy, mustRun } from "./require-env.mjs";

const here = fileURLToPath(import.meta.url); // a file that exists, standing in for an installed executable
const missing = "/nonexistent/sklubot-test/chromium-1194/chrome-linux/chrome";

function withOverride(value, run) {
  const before = process.env.SKLUBOT_CHROMIUM_EXECUTABLE;
  if (value === undefined) delete process.env.SKLUBOT_CHROMIUM_EXECUTABLE;
  else process.env.SKLUBOT_CHROMIUM_EXECUTABLE = value;
  try { return run(); } finally {
    if (before === undefined) delete process.env.SKLUBOT_CHROMIUM_EXECUTABLE;
    else process.env.SKLUBOT_CHROMIUM_EXECUTABLE = before;
  }
}

test("browserWhy: no Playwright at all is a skip reason, not a pass", () => {
  withOverride(undefined, () => {
    assert.equal(browserWhy(null), "Playwright is not installed");
    assert.equal(browserWhy(undefined), "Playwright is not installed");
  });
});

test("browserWhy: Playwright imported but its Chromium never downloaded is a skip reason naming the fix", () => {
  withOverride(undefined, () => {
    const why = browserWhy({ executablePath: () => missing });
    assert.match(why, /Chromium is not installed/);
    assert.match(why, /playwright install chromium/);
    // The whole-module shape some files import works too.
    assert.match(browserWhy({ chromium: { executablePath: () => missing } }), /Chromium is not installed/);
  });
});

test("browserWhy: an executable that exists means the tests run (false, no skip)", () => {
  withOverride(undefined, () => {
    assert.equal(browserWhy({ executablePath: () => here }), false);
  });
  withOverride(here, () => {
    assert.equal(browserWhy({ executablePath: () => missing }), false, "the override wins over the default path");
  });
  withOverride(missing, () => {
    assert.match(browserWhy({ executablePath: () => here }), /SKLUBOT_CHROMIUM_EXECUTABLE/, "a wrong override is named");
  });
});

test("mustRun: a skip stays a skip locally and becomes a failure when the environment promises the thing", () => {
  const before = process.env.SKLUBOT_REQUIRE_BROWSER;
  try {
    // Exercise both branches regardless of the parent CI job's strict environment.
    delete process.env.SKLUBOT_REQUIRE_BROWSER;
    assert.equal(mustRun("SKLUBOT_REQUIRE_BROWSER", false), false);
    assert.equal(mustRun("SKLUBOT_REQUIRE_BROWSER", "Chromium is not installed"), "Chromium is not installed");
    process.env.SKLUBOT_REQUIRE_BROWSER = "1";
    assert.throws(() => mustRun("SKLUBOT_REQUIRE_BROWSER", "Chromium is not installed"), /must run here/);
    assert.equal(mustRun("SKLUBOT_REQUIRE_BROWSER", false), false, "nothing missing, nothing to force");
  } finally {
    if (before === undefined) delete process.env.SKLUBOT_REQUIRE_BROWSER;
    else process.env.SKLUBOT_REQUIRE_BROWSER = before;
  }
});
