/** Rebuild the approved mascot icons for all platforms (Python 3 + Pillow). */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const script = fileURLToPath(new URL("../../scripts/ollobu-icons.py", import.meta.url));
const result = spawnSync(process.env.PYTHON || "python3", [script], { stdio: "inherit" });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
