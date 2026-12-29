import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const preprod = readFileSync(new URL("../../docker-compose.preprod.yml", import.meta.url), "utf8");
const prod = readFileSync(new URL("../../docker-compose.coolify.yml", import.meta.url), "utf8");

test("preproduction pages origin is optional and cannot inherit the production setting", () => {
  assert.match(preprod, /^      PAGES_ORIGIN: "\$\{SKLUBOT_PREPROD_PAGES_ORIGIN:-\}"$/m);
  assert.doesNotMatch(preprod, /\$\{SKLUBOT_PAGES_ORIGIN(?=[:}])/);
  assert.match(prod, /^      PAGES_ORIGIN: "\$\{SKLUBOT_PAGES_ORIGIN:-\}"$/m);
});

test("preproduction data mount, local port, and canonical host settings are independent of production", () => {
  assert.match(preprod, /^  sklubot-preprod:$/m);
  assert.match(preprod, /^      - sklubot_preprod_data_v2:\/data$/m);
  assert.match(preprod, /^    name: sklubot_preprod_data_v2$/m);
  assert.doesNotMatch(preprod, /^      - sklubot_data:\/data(?:$|:)/m);
  assert.match(prod, /^      - sklubot_data:\/data$/m);
  assert.match(preprod, /^      - "127\.0\.0\.1:13090:3000"$/m);
  assert.match(preprod, /^      PUBLIC_URL: "\$\{SKLUBOT_PUBLIC_URL\}"$/m);
  assert.match(preprod, /^      SKLUBOT_HOST_ALLOWLIST: "\$\{SKLUBOT_HOST_ALLOWLIST:-\}"$/m);
  assert.match(preprod, /^      COMPANIONS_R2_FLAT_PROOF_FILE: "\$\{COMPANIONS_R2_FLAT_PROOF_FILE:-\}"$/m);
  assert.match(preprod, /^      OPEN_SIGNUP: "0"$/m);
});
