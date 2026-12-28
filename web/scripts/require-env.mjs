// CI guard (.github/workflows/ci.yml): a test that would skip because something is missing FAILS instead when the CI
// says it provides that thing. SKLUBOT_REQUIRE_BROWSER=1: Playwright and its Chromium are installed;
// SKLUBOT_REQUIRE_BUILD=1: web/dist and server/dist are built. Locally, without the flags, the skip stays a skip.
//
//   { skip: mustRun("SKLUBOT_REQUIRE_BROWSER", browserWhy(chromium)) }
//
// Throwing while the file loads makes node --test report that file as failed, with this message.
// The web test script also passes --test-force-exit: a file whose tests are done but whose process leaked a
// server or a browser then exits instead of blocking the serial queue forever. It does not hide failures —
// the tests have already reported by then — it only refuses to hang on cleanup that never happened.
import { existsSync } from "node:fs";

export function mustRun(flag, why) {
  if (!why) return false;
  if (process.env[flag] === "1") throw new Error(`${flag}=1: this test must run here, but ${why}`);
  return why;
}

// Why the browser tests cannot run here, or false when they can. Playwright being importable is NOT enough: the
// package is a root devDependency, so it imports fine on a machine where its Chromium was never downloaded
// (`npx playwright install chromium` is a separate step). Checking only the import made those tests run anyway:
// they failed on launch, and the ones that had already started a Vite server without registering its cleanup
// leaked that server, so the file's process never exited and --test-concurrency=1 blocked the whole suite
// behind it (47 min, then 163 cancelled, on 2026-12-28). Checking the executable up front turns that into a
// counted skip with the reason, locally, and into an explicit failure under SKLUBOT_REQUIRE_BROWSER=1 (mustRun).
// Accepts either the `chromium` object or the whole `playwright` module, whichever the file imported.
export function browserWhy(playwrightOrChromium) {
  if (!playwrightOrChromium) return "Playwright is not installed";
  const override = process.env.SKLUBOT_CHROMIUM_EXECUTABLE;
  if (override) {
    return existsSync(override) ? false
      : `Chromium is not installed (SKLUBOT_CHROMIUM_EXECUTABLE=${override} does not exist)`;
  }
  const chromium = playwrightOrChromium.chromium ?? playwrightOrChromium;
  let executable;
  try { executable = chromium.executablePath(); } catch { return "Playwright is not installed"; }
  // Headless launches use the headless shell build, a sibling download of the full Chromium executablePath()
  // points at; either one present means a launch can work (e.g. `playwright install --only-shell chromium`).
  const shell = executable
    .replace(/chromium-(\d+)/, "chromium_headless_shell-$1")
    .replace(/chrome-linux\/chrome$/, "chrome-linux/headless_shell");
  if (existsSync(executable) || (shell !== executable && existsSync(shell))) return false;
  return `Chromium is not installed (${executable} does not exist) — run: npx playwright install chromium`;
}
