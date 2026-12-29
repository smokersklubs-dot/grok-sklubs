import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 8: « Mettre à jour le serveur » from the interface — the status written by deploy/auto-update.sh on the
// host (deployed version vs the main branch, last attempt); a button only when that is set up; owner only.
const DATA = mkdtempSync(path.join(tmpdir(), "sklubot-update-"));
process.env.DATA_DIR = DATA;
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
let jar = "";
async function call(method: string, url: string, body?: unknown, cookie?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookie ?? jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any, set };
}
let other = "";
const STATUS = path.join(DATA, "update-status.json"), REQUEST = path.join(DATA, "update-request.json");

test("setup: the owner (first account) and a second account", async () => {
  await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse-test" });
  other = ((await call("POST", "/auth/signup", { email: "b@example.com", name: "B", password: "motdepasse-test" }, "")).set ?? "").split(";")[0];
});

test("not set up: instructions, no button; another account gets 403", async () => {
  const r = await call("GET", "/server/update");
  assert.equal(r.status, 200);
  assert.equal(r.json.configured, false);
  assert.equal(r.json.canRequest, false);
  assert.match(r.json.howTo, /auto-update\.sh install/);
  assert.equal((await call("GET", "/server/update", undefined, other)).status, 403);
  assert.equal((await call("POST", "/server/update", { confirm: true })).status, 409);
});

test("set up: the deployed version vs main, the last attempt; the button writes one request, asks first, not twice", async () => {
  writeFileSync(STATUS, JSON.stringify({ at: "2026-11-29T03:10:00Z", result: "waiting", message: "Hors du créneau calme (03:00-05:00).", version: "", current: "abc1234", currentTag: "v1.4.0", main: "def5678", auto: "1" }));
  const r = await call("GET", "/server/update");
  assert.equal(r.json.configured, true);
  assert.deepEqual([r.json.deployed, r.json.main, r.json.behind, r.json.last.result], ["abc1234", "def5678", true, "waiting"]);
  assert.equal(r.json.canRequest, true);
  assert.equal((await call("POST", "/server/update", {})).status, 400, "asks first");
  assert.equal((await call("POST", "/server/update", { confirm: true }, other)).status, 403);
  const ok = await call("POST", "/server/update", { confirm: true });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.ok(existsSync(REQUEST));
  assert.equal(JSON.parse(readFileSync(REQUEST, "utf8")).kind, "update");
  assert.equal((await call("GET", "/server/update")).json.requested, true);
  assert.equal((await call("POST", "/server/update", { confirm: true })).status, 409, "already asked");
  rmSync(REQUEST);
});

test("automatic updates off on the host: no button; a garbled status file is not trusted", async () => {
  writeFileSync(STATUS, JSON.stringify({ result: "off", message: "x", current: "abc1234", main: "abc1234", auto: "0" }));
  assert.equal((await call("GET", "/server/update")).json.canRequest, false);
  writeFileSync(STATUS, "{not json");
  assert.equal((await call("GET", "/server/update")).json.configured, false);
  writeFileSync(STATUS, JSON.stringify({ result: "<script>", current: "zz;rm -rf", main: "abc" }));
  const r = await call("GET", "/server/update");
  assert.equal(r.json.deployed, null);
  assert.equal(r.json.last.result, "unknown");
});
