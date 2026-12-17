import { existsSync } from "node:fs";
import { createRequire } from "node:module";

// CI guard (.github/workflows/ci.yml): a test that would skip because something is missing FAILS instead when the CI
// says it provides that thing. Locally, without the flags, the skip stays a skip with its reason.
//   SKLUBOT_REQUIRE_BROWSER=1  Playwright and its Chromium are installed (the "browser" computer kind, page checks)
//   SKLUBOT_REQUIRE_DOCKER=1   Docker runs, with the bots' computer image (npm run computer:build) and the server image
//   SKLUBOT_REQUIRE_TOOLS=1    age, gpg, ffmpeg, python3 are installed
// SKLUBOT_A11Y_IMAGE (app-tree.test.ts, live AT-SPI run on Mousepad) names the desktop image; with SKLUBOT_REQUIRE_DOCKER=1
// it is required too (CI passes the image it built, sklubot-desktop).
//
//   { skip: mustRun("docker", !dockerUp && "Docker is not running") }
//
// Throwing while the file loads makes node --test report that file as failed, with this message.
const FLAGS = { browser: "SKLUBOT_REQUIRE_BROWSER", docker: "SKLUBOT_REQUIRE_DOCKER", tools: "SKLUBOT_REQUIRE_TOOLS" } as const;

export function mustRun(kind: keyof typeof FLAGS, why: string | false | null | undefined): string | false {
  if (!why) return false;
  if (process.env[FLAGS[kind]] === "1") throw new Error(`${FLAGS[kind]}=1: this test must run here, but ${why}`);
  return why;
}

/** Why Chromium cannot run here, or false. Playwright may be installed without its browser (no `npx playwright install`). */
export function chromiumMissing(): string | false {
  try {
    const { chromium } = createRequire(import.meta.url)("playwright") as { chromium: { executablePath(): string } };
    return existsSync(chromium.executablePath()) ? false : "Playwright's Chromium is not installed (npx playwright install chromium)";
  } catch { return "Playwright is not installed"; }
}
