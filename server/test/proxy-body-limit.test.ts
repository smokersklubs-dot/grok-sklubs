import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { MAX_UPLOAD_BODY } from "../src/uploadlimits.js";
import { bodyLimitFor, BODY_LIMITS, DEFAULT_BODY_LIMIT } from "../src/hardening.js";

// Task 13: the proxy's body limit must equal the largest body the application accepts (docs/DEPLOIEMENT.md).
const root = new URL("../../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");

test("the largest application body limit is MAX_UPLOAD_BODY", () => {
  assert.equal(Math.max(DEFAULT_BODY_LIMIT, ...BODY_LIMITS.map((l) => l.max)), MAX_UPLOAD_BODY);
  assert.equal(bodyLimitFor("/api/bots/b1/uploads"), MAX_UPLOAD_BODY);
});

test("Caddy's request_body max_size matches MAX_UPLOAD_BODY (Caddy MB = 1,000,000 bytes)", () => {
  const m = read("deploy/Caddyfile").match(/request_body\s*\{\s*max_size\s+(\d+)MB\s*\}/);
  assert.ok(m, "deploy/Caddyfile has a request_body max_size in MB");
  assert.equal(Number(m![1]) * 1_000_000, MAX_UPLOAD_BODY);
});

test("the documented Traefik label matches MAX_UPLOAD_BODY and keeps responses streamed", () => {
  const doc = read("docs/DEPLOIEMENT.md");
  const values = [...doc.matchAll(/buffering\.maxRequestBodyBytes=(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(values.length >= 2, "docs/DEPLOIEMENT.md gives the value in its table and in the labels");
  for (const v of values) assert.equal(v, MAX_UPLOAD_BODY);
  assert.match(doc, /buffering\.disableResponseBuffer=true/);
  assert.doesNotMatch(doc, /31457280/, "the old 30 MB value would refuse legitimate uploads");
});
