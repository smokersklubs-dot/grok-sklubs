import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 2: a phone signs in by QR code (single-use, short-lived, never the password; rate-limited; listed and
// revocable; the new-device alert runs), and an e-mail code is a floor second factor next to TOTP and passkeys.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-qr-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://bots.example.test";
for (const k of ["SMTP_HOST", "OPEN_SIGNUP", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { users, bots, rows, approvals } = await import("../src/store.js");
const { createSession } = await import("../src/auth.js");
const { QR_MS } = await import("../src/qrsignin.js");
const { setFloorMailer, MAX_TRIES } = await import("../src/flooremail.js");
const { checkFloorApproval, hasFloorFactor } = await import("../src/floorapproval.js");

const ORIGIN = "https://bots.example.test", HOST = "bots.example.test";
const PHONE_UA = "Sklubot/1.0 (Android 14) okhttp/4.12";
async function call(method: string, url: string, body?: unknown, cookie = "", o: { origin?: string | null; ua?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", cookie, host: HOST, "user-agent": o.ua ?? "Mozilla/5.0 (Windows NT 10.0) Chrome/130.0 Safari/537.36" };
  if (o.origin !== null) headers.origin = o.origin ?? ORIGIN;
  const res = await api.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const session = (res.headers.getSetCookie?.() ?? []).map((s) => s.split(";")[0]).find((s) => s.startsWith("sklubot_session="));
  return { status: res.status, json: (await res.json().catch(() => null)) as any, session };
}

const signup = await call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa", password: "motdepasse-test", locale: "fr" });
assert.equal(signup.status, 200);
const lea = signup.session!;
const leaUser = users.byEmail("lea@example.com")!;
const marcUser = users.create("marc@example.com", "Marc", "scrypt$x$y", "en");
const marc = `sklubot_session=${createSession(marcUser.id).token}`;

test("a QR code: a deep link with the server address and a random code, never the password; valid 2 minutes", async () => {
  const r = await call("POST", "/account/qr-sign-in", {}, lea);
  assert.equal(r.status, 200, JSON.stringify(r.json));
  const u = new URL(r.json.link);
  assert.equal(u.protocol, "sklubot:");
  assert.equal(u.searchParams.get("server"), ORIGIN);
  assert.match(u.searchParams.get("code")!, /^[A-Za-z0-9_-]{32}$/);
  assert.ok(!r.json.link.includes("motdepasse-test") && !r.json.link.includes("sklubot_session"));
  assert.match(r.json.svg, /^<svg [^>]*viewBox="0 0 \d+ \d+"/);
  assert.ok(Math.abs(r.json.expiresAt - Date.now() - QR_MS) < 5000);
  assert.equal(QR_MS, 120_000);
  const stored = q.all<{ code_hash: string }>("SELECT code_hash FROM qr_sign_ins WHERE user_id = ?", leaUser.id);
  assert.ok(stored.every((s) => !s.code_hash.includes(u.searchParams.get("code")!)), "only a hash is kept");
});

test("the phone exchanges it once for a session; a second use, an unknown or an old code are refused (410)", async () => {
  const r = await call("POST", "/account/qr-sign-in", {}, lea);
  const code = new URL(r.json.link).searchParams.get("code")!;
  const phone = await call("POST", "/auth/qr-sign-in", { code }, "", { origin: null, ua: PHONE_UA });
  assert.equal(phone.status, 200, JSON.stringify(phone.json));
  assert.equal(phone.json.user.email, "lea@example.com");
  assert.ok(phone.session, "a session cookie");
  assert.equal((await call("GET", "/me", undefined, phone.session!)).json.user.id, leaUser.id);
  assert.equal((await call("POST", "/auth/qr-sign-in", { code }, "", { origin: null, ua: PHONE_UA })).status, 410, "works once");
  assert.equal((await call("POST", "/auth/qr-sign-in", { code: "x".repeat(32) }, "", { origin: null })).status, 410);
  // An older code stops working as soon as a new one is made.
  const old = new URL((await call("POST", "/account/qr-sign-in", {}, lea)).json.link).searchParams.get("code")!;
  await call("POST", "/account/qr-sign-in", {}, lea);
  assert.equal((await call("POST", "/auth/qr-sign-in", { code: old }, "", { origin: null })).status, 410);
  // Expired: 2 minutes later.
  q.run("UPDATE qr_sign_ins SET expires_at = ? WHERE used_at IS NULL", Date.now() - 1);
  assert.equal((await call("POST", "/auth/qr-sign-in", { code: old }, "", { origin: null })).status, 410);
  // Another site's page cannot use it.
  assert.equal((await call("POST", "/auth/qr-sign-in", { code }, "", { origin: "https://evil.example" })).status, 403);
});

test("the new-device alert runs for a QR sign-in (via « code QR »), and the phone is listed and can be signed out", async () => {
  const alerts = q.all<{ via: string }>("SELECT via FROM sign_in_alerts WHERE user_id = ?", leaUser.id);
  assert.ok(alerts.some((a) => a.via === "QR code"), JSON.stringify(alerts));
  const list = await call("GET", "/account/sign-ins", undefined, lea);
  assert.ok(list.json.signIns.some((s: any) => s.via === "code QR"));
  const r = await call("POST", "/account/qr-sign-in", {}, lea);
  const phone = await call("POST", "/auth/qr-sign-in", { code: new URL(r.json.link).searchParams.get("code") }, "", { origin: null, ua: PHONE_UA });
  const devices = (await call("GET", "/account/qr-sign-in", undefined, lea)).json.devices;
  assert.ok(devices.length >= 2);
  const d = devices[0];
  assert.equal(d.active, true);
  assert.match(d.family, /appli Sklubot/);
  assert.equal((await call("DELETE", `/account/qr-sign-ins/${d.id}`, undefined, marc)).status, 404, "another account cannot");
  assert.equal((await call("DELETE", `/account/qr-sign-ins/${d.id}`, undefined, phone.session!)).status, 409, "not the device in use");
  const off = await call("DELETE", `/account/qr-sign-ins/${d.id}`, undefined, lea);
  assert.equal(off.status, 200);
  assert.equal(off.json.devices[0].active, false);
  assert.equal((await call("GET", "/me", undefined, phone.session!)).json.user, null, "its session ended");
});

test("rate limits: 5 codes per account per 10 minutes; the exchange is limited per address", async () => {
  q.run("DELETE FROM qr_sign_ins WHERE user_id = ?", marcUser.id);
  for (let i = 0; i < 5; i++) assert.equal((await call("POST", "/account/qr-sign-in", {}, marc)).status, 200);
  assert.equal((await call("POST", "/account/qr-sign-in", {}, marc)).status, 429);
  let limited = false;
  for (let i = 0; i < 15 && !limited; i++) limited = (await call("POST", "/auth/qr-sign-in", { code: "y".repeat(32) }, "", { origin: null })).status === 429;
  assert.ok(limited, "too many tries from one address");
});

test("e-mail code as a floor factor: opt-in, needs mail; a code bound to that card, used once, 5 tries", async () => {
  const mails: { to: string; text: string }[] = [];
  setFloorMailer(async (to, _s, text) => { mails.push({ to, text }); });
  const bot = bots.byId((await call("GET", "/bots", undefined, lea)).json.bots[0].id)!;
  assert.equal(hasFloorFactor(leaUser.id), false);
  assert.equal((await call("PUT", "/security/settings", { floorSecondFactor: true }, lea)).status, 409, "no factor yet");
  const on = await call("PUT", "/security/floor-email", { on: true }, lea);
  assert.equal(on.status, 200, JSON.stringify(on.json));
  assert.equal(on.json.on, true);
  assert.equal(hasFloorFactor(leaUser.id), true);
  assert.equal((await call("PUT", "/security/settings", { floorSecondFactor: true }, lea)).status, 200);
  assert.equal((await call("PUT", "/security/floor-email", { on: false }, lea)).status, 409, "never the last factor while the rule is on");
  const card = (n: number) => {
    const seq = rows.append(bot, { kind: "card", card: { type: "approval", approvalId: `apr_em${n}`, title: "Payer", detail: "", tool: "pay", source: "Banque", status: "pending", irreversible: true } } as any).seq;
    return approvals.create(bot.id, leaUser.id, bot.generation, seq, "pay", `apr_em${n}`);
  };
  const a1 = card(1), a2 = card(2);
  const sent = await call("POST", "/security/floor-email/send", { purpose: `floor:${a1.id}` }, lea);
  assert.equal(sent.status, 200, JSON.stringify(sent.json));
  assert.equal(mails.at(-1)!.to, "lea@example.com");
  const digits = /(\d{6})/.exec(mails.at(-1)!.text)![1];
  assert.throws(() => checkFloorApproval(leaUser.id, leaUser.id, a2, "allow", `em:${digits}`), /not right/, "bound to its own card");
  assert.doesNotThrow(() => checkFloorApproval(leaUser.id, leaUser.id, a1, "allow", `em:${digits}`));
  assert.throws(() => checkFloorApproval(leaUser.id, leaUser.id, a1, "allow", `em:${digits}`), /not right/, "used once");
  // 5 wrong tries, then even the right code fails.
  await call("POST", "/security/floor-email/send", { purpose: `floor:${a2.id}` }, lea);
  const right = /(\d{6})/.exec(mails.at(-1)!.text)![1];
  const wrong = right === "000000" ? "111111" : "000000";
  for (let i = 0; i < MAX_TRIES; i++) assert.throws(() => checkFloorApproval(leaUser.id, leaUser.id, a2, "allow", `em:${wrong}`));
  assert.throws(() => checkFloorApproval(leaUser.id, leaUser.id, a2, "allow", `em:${right}`), /not right/);
  // At most 3 codes per 10 minutes; a made-up purpose is refused; another account cannot send to this one.
  assert.equal((await call("POST", "/security/floor-email/send", { purpose: "floor-off" }, lea)).status, 200);
  assert.equal((await call("POST", "/security/floor-email/send", { purpose: "floor-off" }, lea)).status, 429);
  assert.equal((await call("POST", "/security/floor-email/send", { purpose: "../x" }, marc)).status, 400);
  assert.equal((await call("POST", "/security/floor-email/send", { purpose: "floor-off" }, marc)).status, 409, "not on for Marc");
  // A refusal never needs a code.
  assert.doesNotThrow(() => checkFloorApproval(leaUser.id, leaUser.id, card(3), "deny", ""));
  setFloorMailer(null);
});
