import assert from "node:assert/strict";
import { readFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

// No real OAuth exchange: distinct synthetic settings, temporary database and preprod canonical URL.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ollobu-preprod-google-"));
process.env.SESSION_SECRET = "preprod-fixture-not-a-real-secret";
process.env.PUBLIC_URL = "https://preprod.ollobu.com";
process.env.NO_SCHEDULER = "1";
process.env.NODE_ENV = "test";
process.env.SKLUBOT_HOST_ALLOWLIST = "preprod.sklubs.fr";
delete process.env.GOOGLE_LOGIN_CLIENT_ID;
delete process.env.GOOGLE_LOGIN_CLIENT_SECRET;
const { callbackUrl, credentials, googleEnabled } = await import("../src/googlelogin.js");
const { q } = await import("../src/db.js");
const { seal } = await import("../src/auth.js");

test("preprod compose uses only its dedicated Google OAuth pair; callback is the canonical public URL", () => {
  const compose = readFileSync(new URL("../../docker-compose.preprod.yml", import.meta.url), "utf8");
  const production = readFileSync(new URL("../../docker-compose.coolify.yml", import.meta.url), "utf8");
  assert.match(compose, /^      GOOGLE_LOGIN_CLIENT_ID: "\$\{SKLUBOT_PREPROD_GOOGLE_LOGIN_CLIENT_ID:-\}"$/m);
  assert.match(compose, /^      GOOGLE_LOGIN_CLIENT_SECRET: "\$\{SKLUBOT_PREPROD_GOOGLE_LOGIN_CLIENT_SECRET:-\}"$/m);
  assert.doesNotMatch(compose, /\$\{SKLUBOT_GOOGLE_LOGIN_CLIENT_(?:ID|SECRET)/);
  assert.match(production, /^      GOOGLE_LOGIN_CLIENT_ID: "\$\{SKLUBOT_GOOGLE_LOGIN_CLIENT_ID:-\}"$/m);
  assert.match(production, /^      GOOGLE_LOGIN_CLIENT_SECRET: "\$\{SKLUBOT_GOOGLE_LOGIN_CLIENT_SECRET:-\}"$/m);
  assert.equal(callbackUrl(), "https://preprod.ollobu.com/api/auth/google/callback");
});

test("missing/partial dedicated pair falls back only to isolated DB; complete pair takes precedence", () => {
  assert.equal(googleEnabled(), false);
  process.env.GOOGLE_LOGIN_CLIENT_ID = "fixture-preprod.apps.googleusercontent.com";
  assert.equal(credentials(), null);
  q.run("INSERT INTO google_login (id,client_id,secret_enc,updated_at) VALUES (1,?,?,?)", "fixture-saved.apps.googleusercontent.com", seal("fixture-saved-secret"), Date.now());
  assert.deepEqual(credentials(), { source: "saved", clientId: "fixture-saved.apps.googleusercontent.com", clientSecret: "fixture-saved-secret" });
  process.env.GOOGLE_LOGIN_CLIENT_SECRET = "fixture-preprod-secret";
  assert.deepEqual(credentials(), { source: "env", clientId: "fixture-preprod.apps.googleusercontent.com", clientSecret: "fixture-preprod-secret" });
  delete process.env.GOOGLE_LOGIN_CLIENT_ID;
  assert.equal(credentials()?.source, "saved");
  delete process.env.GOOGLE_LOGIN_CLIENT_SECRET;
});
