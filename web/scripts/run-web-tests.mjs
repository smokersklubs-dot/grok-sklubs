// Node 22's --test-force-exit prematurely cancels the real Canvix API/IPC test.
// Run it normally with a bounded process lifetime, then run every other file
// with the existing force-exit protection against leaked browser handles.
import { readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const directory = new URL("./", import.meta.url);
const files = readdirSync(directory).filter(name => name.endsWith(".test.mjs")).sort();
const canvix = "canvix-persistence.test.mjs";
if (!files.includes(canvix)) throw new Error("Required Canvix integration test is missing");
const common = ["--experimental-strip-types", "--no-warnings", "--test", "--test-concurrency=1"];
const run = (names, flags, timeout) => {
  const result = spawnSync(process.execPath, [...common, ...flags, ...names.map(name => fileURLToPath(new URL(name, directory)))], {
    stdio: "inherit", ...(timeout ? { timeout } : {}),
  });
  if (result.error) console.error(result.error.message);
  return result.status === 0 && !result.error && !result.signal;
};
const persistencePassed = run([canvix], [], 180_000);
const remainingPassed = run(files.filter(name => name !== canvix), ["--test-force-exit"]);
process.exitCode = persistencePassed && remainingPassed ? 0 : 1;
