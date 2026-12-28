import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Night shift (store.ts settings.nightShift, nightshift.ts, routes.ts GET/PUT /night-shift, scheduler.ts gate):
// heavy routines of the chosen bots wait quietly for the [start, end) window in the account's timezone.
// The Agents profile page reads these settings (it used to call a route that did not exist).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-nightshift-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { SESSION_COOKIE } = await import("../src/auth.js");
const { nightHolds, nightWindowOpenAt } = await import("../src/nightshift.js");
const { settings } = await import("../src/store.js");

const ORIGIN = process.env.PUBLIC_URL!;
const jars: Record<string, string> = {};
async function call(who: string | null, method: string, url: string, body?: unknown) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test" };
  if (who && jars[who]) headers.cookie = jars[who];
  const res = await api.request(url, { method, headers, body: body === undefined || method === "GET" ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && who && set.startsWith(`${SESSION_COOKIE}=`)) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

let userA = "";
let botA = "";
let botB = "";

test("setup: A with two bots, B with one", async () => {
  userA = (await call("a", "POST", "/auth/signup", { email: "a@night.example", name: "Alice", password: "mot-de-passe-test", acceptTerms: true })).json.user.id;
  botA = (await call("a", "POST", "/bots", { name: "Night One" })).json.bot.id;
  botB = (await call("a", "POST", "/bots", { name: "Night Two" })).json.bot.id;
  await call("b", "POST", "/auth/signup", { email: "b@night.example", name: "Bob", password: "mot-de-passe-test", acceptTerms: true });
  assert.ok(botA && botB);
});

test("the window logic: day window, overnight window, edges, equal bounds, timezone", async () => {
  const at = (iso: string) => new Date(iso);
  // Day window 09:00–17:00 UTC.
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T08:59:00Z"), "UTC"), false);
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T09:00:00Z"), "UTC"), true);
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T16:59:00Z"), "UTC"), true);
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T17:00:00Z"), "UTC"), false);
  // Overnight window 23:00–07:00.
  assert.equal(nightWindowOpenAt({ start: "23:00", end: "07:00" }, at("2026-06-01T22:59:00Z"), "UTC"), false);
  assert.equal(nightWindowOpenAt({ start: "23:00", end: "07:00" }, at("2026-06-01T23:30:00Z"), "UTC"), true);
  assert.equal(nightWindowOpenAt({ start: "23:00", end: "07:00" }, at("2026-06-02T03:00:00Z"), "UTC"), true);
  assert.equal(nightWindowOpenAt({ start: "23:00", end: "07:00" }, at("2026-06-02T07:00:00Z"), "UTC"), false);
  assert.equal(nightWindowOpenAt({ start: "23:00", end: "07:00" }, at("2026-06-02T12:00:00Z"), "UTC"), false);
  // Equal bounds: no restriction.
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "09:00" }, at("2026-06-01T03:00:00Z"), "UTC"), true);
  // Europe/Paris is UTC+2 in June: 07:30Z is 09:30 local, inside 09:00–17:00.
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T07:30:00Z"), "Europe/Paris"), true);
  assert.equal(nightWindowOpenAt({ start: "09:00", end: "17:00" }, at("2026-06-01T06:30:00Z"), "Europe/Paris"), false);
  // Holds only when enabled + heavy + bot chosen (or all bots) and outside the window.
  const base = { enabled: true, heavy: true, botIds: [botA], start: "23:00", end: "07:00" };
  const noon = at("2026-06-01T12:00:00Z");
  assert.equal(nightHolds(base, botA, noon, "UTC"), true);
  assert.equal(nightHolds(base, botB, noon, "UTC"), false, "another bot is not held");
  assert.equal(nightHolds({ ...base, botIds: [] }, botB, noon, "UTC"), true, "empty list = every bot");
  assert.equal(nightHolds({ ...base, enabled: false }, botA, noon, "UTC"), false);
  assert.equal(nightHolds({ ...base, heavy: false }, botA, noon, "UTC"), false);
  assert.equal(nightHolds(base, botA, at("2026-06-01T23:30:00Z"), "UTC"), false, "inside the window it runs");
});

test("routes: defaults, update persists, botIds filtered to own agents, bad times and other accounts refused", async () => {
  const def = await call("a", "GET", "/night-shift");
  assert.equal(def.status, 200, def.text);
  assert.deepEqual(def.json, { enabled: false, heavy: false, botIds: [], start: "23:00", end: "07:00" });

  const bBot = (await call("b", "GET", "/bots")).json.bots[0].id;
  const put = await call("a", "PUT", "/night-shift", { enabled: true, heavy: true, start: "22:30", end: "06:45", botIds: [botA, bBot, "missing"] });
  assert.equal(put.status, 200, put.text);
  assert.deepEqual(put.json, { enabled: true, heavy: true, botIds: [botA], start: "22:30", end: "06:45" }, "only A's own agent stays");
  assert.deepEqual((await call("a", "GET", "/night-shift")).json, put.json, "persisted");
  assert.deepEqual(settings.nightShift(userA), put.json);

  assert.equal((await call("a", "PUT", "/night-shift", { start: "9am" })).status, 400);
  assert.equal((await call("a", "PUT", "/night-shift", { end: "24:00" })).status, 400);
  assert.equal((await call("a", "PUT", "/night-shift", { botIds: "botA" })).status, 400);
  // B cannot read or write A's settings (B sees B's own defaults, writes only B's).
  assert.deepEqual((await call("b", "GET", "/night-shift")).json, { enabled: false, heavy: false, botIds: [], start: "23:00", end: "07:00" });
  const bPut = await call("b", "PUT", "/night-shift", { enabled: true, botIds: [botA] });
  assert.deepEqual(bPut.json.botIds, [], "A's bot is dropped from B's list");
  assert.equal(settings.nightShift(userA).enabled, true, "A's settings untouched by B");
});
