// Platform item 3: HTTPS without a domain in deploy/install.sh — a <ip-with-dashes>.sslip.io name (sslip.io maps
// "1-2-3-4.sslip.io" to 1.2.3.4, https://sslip.io), only for a public IPv4 address; else the plain-http fallback.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../deploy/install.sh", import.meta.url), "utf8");
const fn = /# >>> sslip[\s\S]*?# <<< sslip/.exec(src)?.[0];
const host = (ip) => execFileSync("bash", ["-c", `${fn}\nsslip_host "$1"`, "x", ip], { encoding: "utf8" }).trim();

test("install.sh has the sslip_host function and explains the plain-http fallback", () => {
  assert.ok(fn, "the marked block exists");
  assert.match(src, /SKLUBOT_NO_SSLIP/);
  assert.match(src, /sans chiffrement|non chiffré/);
});
test("a public IPv4 gets a sslip.io name; private, local or malformed addresses get none", () => {
  assert.equal(host("51.15.7.9"), "51-15-7-9.sslip.io");
  for (const ip of ["10.0.0.4", "192.168.1.20", "172.16.3.1", "172.31.255.1", "127.0.0.1", "100.64.1.1", "169.254.1.1", "0.0.0.0", "1.2.3", "999.1.1.1", "abc", "::1", ""]) assert.equal(host(ip), "", ip);
  assert.equal(host("172.32.0.1"), "172-32-0-1.sslip.io");
});
