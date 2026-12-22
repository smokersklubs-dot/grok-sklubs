import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The day, the daily summary and the caps follow the time zone of the user's device until they choose one (profile, or
// their own daily check-ins): a new account used to stay on UTC, the check-ins' default.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-devicetz-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.HOSTED_MODE = "1";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "demo:demo";
for (const k of ["SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { settings } = await import("../src/store.js");
const { userTimezone, checkinTimezone } = await import("../src/usagecaps.js");
const { noteBrowserTimezone } = await import("../src/agent/turnstamp.js");

let cookie = "", user = "";
async function call(method: string, url: string, body?: unknown, tz?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie, origin: "https://bots.example.test", host: "bots.example.test", ...(tz ? { "x-time-zone": tz } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any };
}
async function signup(email: string) {
  cookie = "";
  const r = await call("POST", "/auth/signup", { name: "Test", email, password: "example-only-Pass123", locale: "fr", acceptTerms: true, terms: true });
  assert.ok(r.status < 300, JSON.stringify(r.json));
  user = r.json.user.id;
}
await signup("owner@example.com");

test("the first-run guide notes the device's zone, and the account's day follows it", async () => {
  await signup("guide@example.com");
  assert.equal(userTimezone(user), "UTC", "nothing known yet");
  assert.equal((await call("POST", "/onboarding/skip", {}, "Europe/Paris")).status, 200);
  assert.equal(userTimezone(user), "Europe/Paris");
  await signup("commit@example.com");
  assert.equal((await call("POST", "/onboarding/commit", { name: "Nova" }, "America/Montreal")).status, 200);
  assert.equal(userTimezone(user), "America/Montreal");
});

test("a chosen zone wins over the device's: the profile's first, then the one of check-ins that are on", async () => {
  await signup("chosen@example.com");
  noteBrowserTimezone(user, "Europe/Paris");
  settings.saveCheckins(user, { ...settings.checkins(user), enabled: true, timezone: "Asia/Tokyo" });
  assert.equal(userTimezone(user), "Asia/Tokyo");
  settings.saveCheckins(user, { ...settings.checkins(user), enabled: false });
  assert.equal(userTimezone(user), "Europe/Paris", "check-ins that are off decide nothing");
  settings.saveProfile(user, { ...settings.profile(user), timezone: "Pacific/Auckland" });
  assert.equal(userTimezone(user), "Pacific/Auckland");
});

test("check-ins turned on without a zone take the account's; a zone already in use never changes by itself", async () => {
  await signup("checkins@example.com");
  noteBrowserTimezone(user, "Europe/Paris");
  assert.equal((await call("GET", "/checkins")).json.timezone, "Europe/Paris", "shown before they are turned on");
  assert.equal((await call("PUT", "/checkins", { enabled: true })).json.timezone, "Europe/Paris");
  assert.equal(settings.checkins(user).timezone, "Europe/Paris", "saved: the scheduler uses it");
  noteBrowserTimezone(user, "America/New_York");
  assert.equal(checkinTimezone(user), "Europe/Paris");
  assert.equal((await call("PUT", "/checkins", { times: ["08:00"] })).json.timezone, "Europe/Paris");
  await signup("utc@example.com");
  noteBrowserTimezone(user, "Europe/Paris");
  settings.saveCheckins(user, { ...settings.checkins(user), enabled: true }); // on since before, in UTC
  assert.equal((await call("PUT", "/checkins", { times: ["08:00"] })).json.timezone, "UTC");
});
