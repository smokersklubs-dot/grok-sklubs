import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Which build of Sklubot answers here: the package version, the commit it was built from and when — shown by the public
 * GET /api/health (harmless: the same thing as a release number), the doctor in Settings, the apps and the companion,
 * and compared with the repository by `npm run release:check` (docs/RECETTE.md).
 *
 * Where each value comes from, first found wins:
 *  - build-info.json at the top of the install (/app in the image), written by Dockerfile.production from its build
 *    arguments SOURCE_COMMIT and SKLUBOT_BUILT_AT. SOURCE_COMMIT is Coolify's predefined variable for the deployed Git
 *    commit; Coolify leaves it out of Docker builds unless « Advanced > Build > Source commit availability » is set to
 *    « Available during build » (https://coolify.io/docs/knowledge-base/environment-variables, and
 *    https://coolify.io/docs/knowledge-base/docker/compose: build variables are injected as build arguments);
 *  - the SKLUBOT_COMMIT / SKLUBOT_BUILT_AT environment variables (a server started by hand);
 *  - in a Git checkout (development), `git rev-parse HEAD`;
 *  - otherwise "unknown". Never a guess.
 */
export interface BuildInfo { version: string; commit: string; builtAt: string }

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", ".."); // server/src or server/dist → top
const UNKNOWN = "unknown";
const COMMIT = /^[0-9a-f]{7,40}$/i;

function readJson(file: string): Record<string, unknown> | null {
  try { const v = JSON.parse(readFileSync(file, "utf8")); return v && typeof v === "object" ? v : null; } catch { return null; }
}
const clean = (v: unknown) => (typeof v === "string" && v.trim() && v.trim() !== UNKNOWN ? v.trim() : "");

function gitCommit(): string {
  try {
    const r = spawnSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8", timeout: 3000, stdio: ["ignore", "pipe", "ignore"] });
    return r.status === 0 ? r.stdout.trim() : "";
  } catch { return ""; }
}

export function readBuildInfo(root = ROOT, env: NodeJS.ProcessEnv = process.env, git = gitCommit): BuildInfo {
  const pkg = readJson(path.join(root, "package.json"));
  const file = readJson(path.join(root, "build-info.json"));
  const commit = clean(file?.commit) || clean(env.SKLUBOT_COMMIT) || git();
  const builtAt = clean(file?.builtAt) || clean(env.SKLUBOT_BUILT_AT);
  return {
    version: clean(pkg?.version) || UNKNOWN,
    commit: COMMIT.test(commit) ? commit.toLowerCase() : UNKNOWN,
    builtAt: builtAt && !Number.isNaN(Date.parse(builtAt)) ? new Date(builtAt).toISOString() : UNKNOWN,
  };
}

let cached: BuildInfo | null = null;
/** Read once: the build does not change while the server runs. */
export function buildInfo(): BuildInfo { return (cached ??= readBuildInfo()); }
