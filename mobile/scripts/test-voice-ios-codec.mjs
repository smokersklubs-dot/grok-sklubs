import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const temp = mkdtempSync(resolve(tmpdir(), "sklubot-voice-codec-"));
try {
  const executable = resolve(temp, "VoiceWavTests");
  const build = spawnSync("swiftc", [
    resolve(root, "modules/sklubot-voice/ios/VoiceWav.swift"),
    resolve(root, "modules/sklubot-voice/iosTests/VoiceWavTests.swift"),
    "-o", executable,
  ], { stdio: "inherit" });
  if (build.error || build.status !== 0) {
    if (build.error) console.error(`Swift compiler unavailable: ${build.error.message}`);
    process.exitCode = 1;
  } else {
    const result = spawnSync(executable, [], { stdio: "inherit" });
    if (result.error) console.error(result.error.message);
    process.exitCode = result.status === 0 && !result.error ? 0 : 1;
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
