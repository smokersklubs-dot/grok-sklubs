import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/** The operator's settings of .env.example must reach the server in Docker, and an empty value must change nothing. */
const NAMES = ["SKLUBOT_HOST_ALLOWLIST", "AGENTPHONE_WEBHOOK_SECRET", "SKLUBOT_PHONE_ROUTES", "BACKUP_EXPECTED"];
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-compose-env-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "http://localhost:3000";
for (const k of NAMES) process.env[k] = ""; // what the Compose files give when nothing is set

const root = new URL("../../", import.meta.url);
/** The environment lines of one service of a Compose file (two-space indentation, as in this repository). */
function environmentOf(file: string, service: string): Map<string, string> {
  const text = readFileSync(new URL(file, root), "utf8");
  const start = text.indexOf(`\n  ${service}:\n`);
  assert.ok(start > 0, `${file}: service ${service}`);
  const block = text.slice(start + 1).split(/\n {2}(?=[A-Za-z0-9_-]+:\n)/)[0];
  return new Map([...block.matchAll(/^ {6}([A-Z][A-Z0-9_]*):\s*(.*)$/gm)].map((m) => [m[1], m[2]]));
}

test("the host allowlist, the phone settings and the backup alert are passed to the server by every Compose file, empty by default", () => {
  for (const [file, service] of [["docker-compose.coolify.yml", "sklubot"], ["docker-compose.vps.yml", "sklubot"], ["docker-compose.preprod.yml", "sklubot-preprod"]]) {
    const env = environmentOf(file, service);
    for (const k of NAMES) assert.equal(env.get(k), `"\${${k}:-}"`, `${file} ${k}`);
  }
});

test("empty values behave like absent ones: no host is refused, the phone webhook stays off", async () => {
  const { api } = await import("../src/routes.js");
  const { phoneRoutes } = await import("../src/phoneinbound.js");
  assert.equal((await api.request("/plans", { headers: { host: "another.example.test" } })).status !== 403, true);
  assert.equal((await api.request("/webhooks/agentphone", { method: "POST", headers: { host: "localhost" }, body: "{}" })).status, 501);
  assert.deepEqual(phoneRoutes(), {});
});
