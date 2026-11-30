// CI guard (.github/workflows/ci.yml): a test that would skip because something is missing FAILS instead when the CI
// says it provides that thing. SKLUBOT_REQUIRE_BROWSER=1: Playwright and its Chromium are installed;
// SKLUBOT_REQUIRE_BUILD=1: web/dist and server/dist are built. Locally, without the flags, the skip stays a skip.
//
//   { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", !chromium && "Playwright is not installed") }
//
// Throwing while the file loads makes node --test report that file as failed, with this message.
export function mustRun(flag, why) {
  if (!why) return false;
  if (process.env[flag] === "1") throw new Error(`${flag}=1: this test must run here, but ${why}`);
  return why;
}
