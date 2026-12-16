import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const helper = fileURLToPath(new URL("./drill-result.sh", import.meta.url));

test("release drill results propagate failures, retain the report and cleanup, and keep optional SKIP explicit", t => {
  const dir = mkdtempSync(join(tmpdir(), "sklubot-drill-result-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cases = [
    { name: "pass", command: "true", status: 0, expected: /contrôles obligatoires réussis ; aucune partie ignorée/ },
    { name: "comparison", command: 'if ! bash -c \'printf "comparison output\\n"; exit 7\' | tee -a "$REPORT"; then drill_fail "comparison differs"; fi', status: 1, expected: /ÉCHEC : comparison differs/ },
    { name: "negative", command: 'if true; then drill_fail "corrupted archive accepted"; fi; if false; then :; else drill_fail "rollback changed the database"; fi', status: 1, expected: /2 contrôle\(s\) obligatoire\(s\) en échec/ },
    { name: "skip", command: 'drill_skip "optional previous image unavailable"', status: 0, expected: /PARTIEL — contrôles obligatoires réussis ; 1 partie\(s\) optionnelle\(s\) SKIP/ },
  ];
  for (const scenario of cases) {
    const report = join(dir, `${scenario.name}.txt`), cleanup = join(dir, `${scenario.name}.cleanup`);
    const run = spawnSync("bash", ["-c", `
set -euo pipefail
REPORT="$2"
say() { printf '%s\\n' "$*" | tee -a "$REPORT"; }
source "$1"
trap 'printf cleaned > "$3"' EXIT
${scenario.command}
say "remaining diagnostics retained"
drill_finish
`, "drill-result-test", helper, report, cleanup], { encoding: "utf8", timeout: 5000 });
    assert.equal(run.error, undefined, scenario.name);
    assert.equal(run.status, scenario.status, `${scenario.name}: ${run.stderr}`);
    const saved = readFileSync(report, "utf8");
    assert.match(saved, scenario.expected, scenario.name);
    assert.match(saved, /remaining diagnostics retained/, scenario.name);
    assert.equal(readFileSync(cleanup, "utf8"), "cleaned", scenario.name);
  }
});
