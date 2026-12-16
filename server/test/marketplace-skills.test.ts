import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Marketplace (skillhealthroutes GET /skills/marketplace): the bundled library plus the account's
// team catalogue, for the signed-in account only. Real routes, on-disk DB, no network.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-marketplace-"));
process.env.DATA_DIR = dir;
process.env.DB_PATH = path.join(dir, "marketplace.db");
process.env.SESSION_SECRET = "marketplace-test-secret-not-production";
process.env.NO_SCHEDULER = "1";
process.env.EMAIL_VERIFICATION = "0";

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, SESSION_COOKIE } = await import("../src/auth.js");

test("marketplace: bundled library + team catalog for the signed-in account only", async () => {
  const a = users.create("market-a@example.invalid", "Market A", "unused-test-hash");
  const ta = createSession(a.id).token;
  assert.equal((await api.request("/skills/marketplace")).status, 401);
  const res = await api.request("/skills/marketplace", { headers: { cookie: SESSION_COOKIE + "=" + ta } });
  assert.equal(res.status, 200);
  const body = await res.json() as { library: { id: string }[]; catalog: unknown[]; github: boolean };
  assert.ok(Array.isArray(body.library) && body.library.length > 0, "bundled library is listed");
  assert.ok(body.library.some((s) => s.id === "audio-ffmpeg"), "bundled entry audio-ffmpeg is listed");
  assert.deepEqual(body.catalog, []);
  assert.equal(typeof body.github, "boolean");
});
