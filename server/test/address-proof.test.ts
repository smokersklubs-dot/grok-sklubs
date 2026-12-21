import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { simpleParser } from "mailparser";
import { SMTPServer } from "smtp-server";

// Who an account belongs to once its address is proven (publicsignup.ts): an account opened with an address nobody has
// confirmed yet goes to the person who proves that address, with nothing left of what was set on it before. The Google
// way in is covered by google-login.test.ts. A fake SMTP server receives the e-mails.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-proof-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.TRUST_PROXY = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.OPEN_SIGNUP = "1";
process.env.SIGNUP_PER_IP = "100";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "EMAIL_VERIFICATION", "HOSTED_MODE", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SIGNUP_GLOBAL"]) delete process.env[k];

const inbox: { to: string[]; text: string }[] = [];
const smtp = new SMTPServer({
  authOptional: true, allowInsecureAuth: true, disabledCommands: ["STARTTLS", "AUTH"], logger: false, disableReverseLookup: true,
  onData(stream, session, cb) {
    const chunks: Buffer[] = [];
    stream.on("data", (c: Buffer) => chunks.push(c));
    stream.on("end", async () => { const p = await simpleParser(Buffer.concat(chunks)); inbox.push({ to: session.envelope.rcptTo.map((r) => r.address), text: p.text ?? "" }); cb(); });
  },
});
const smtpPort: number = await new Promise((r) => { const s = smtp.listen(0, "127.0.0.1", () => r((s.address() as { port: number }).port)); });
after(() => new Promise<void>((r) => smtp.close(() => r())));
process.env.SMTP_HOST = "127.0.0.1"; process.env.SMTP_PORT = String(smtpPort); process.env.SMTP_TLS = "none"; process.env.SMTP_FROM = "robot@sklubot.example";

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const ps = await import("../src/publicsignup.js");

type Res = { status: number; json: any; text: string; cookie: string };
let ipN = 0;
async function call(method: string, url: string, o: { body?: unknown; cookie?: string; origin?: string } = {}): Promise<Res> {
  const headers: Record<string, string> = { "content-type": "application/json", "x-forwarded-for": `198.51.100.${++ipN % 250}`, origin: o.origin ?? "https://sklubot.example", host: "sklubot.example" };
  if (o.cookie) headers.cookie = o.cookie;
  const res = await api.request(url, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  const set = res.headers.getSetCookie().map((s) => s.split(";")[0]).find((s) => s.startsWith("sklubot_session=") && s.length > 20) ?? "";
  return { status: res.status, json, text, cookie: set };
}
/** The token of the newest e-mail to `to` carrying ?<param>=…, waiting for it. */
async function linkTo(to: string, param: string, nth = 1): Promise<string> {
  const re = new RegExp(`\\?${param}=([A-Za-z0-9_%-]+)`);
  for (let i = 0; i < 400; i++) {
    const found = inbox.filter((m) => m.to.includes(to) && re.test(m.text));
    if (found.length >= nth) return decodeURIComponent(re.exec(found[nth - 1].text)![1]);
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`no ${param} e-mail to ${to}`);
}
const PASS = "first-password-1";
const signUp = async (email: string) => {
  const r = await call("POST", "/auth/signup", { body: { email, password: PASS, locale: "en" } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.user.emailUnverified, true, "held until its address is confirmed");
  return { id: r.json.user.id as string, cookie: r.cookie };
};
const count = (table: string, id: string) => q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, id)!.n;
/** Nothing set before the proof opens the account any more, and the person who proved the address is in. */
async function takenOver(email: string, before: { id: string; cookie: string }, now: string) {
  assert.equal(ps.emailGateBlocks(before.id), false, "the address is proven");
  assert.equal((await call("GET", "/me", { cookie: now })).json.user.id, before.id);
  assert.equal((await call("GET", "/bots", { cookie: now })).status, 200);
  assert.equal((await call("GET", "/bots", { cookie: before.cookie })).status, 401, "the earlier session is closed");
  assert.equal((await call("POST", "/auth/login", { body: { email, password: PASS } })).status, 401, "the earlier password no longer works");
  for (const t of ["email_changes", "email_verifications", "two_factor", "passkeys"]) assert.equal(count(t, before.id), 0, t);
}

assert.equal((await call("POST", "/auth/signup", { body: { email: "owner@example.test", password: "owner-password-1", locale: "fr" } })).status, 200);

test("a sign-in link opened from the address: the account keeps nothing of what was set before", async () => {
  const early = await signUp("lea@example.org");
  // A held account may ask to change its address; it may also carry a passkey or a second factor from a time without the gate.
  assert.equal((await call("POST", "/account/email", { cookie: early.cookie, body: { email: "elsewhere@example.org", password: PASS } })).status, 200);
  const change = await linkTo("elsewhere@example.org", "email_change");
  q.run("INSERT INTO two_factor (user_id, secret_enc, enabled_at, updated_at) VALUES (?, 'x', 1, 1)", early.id);
  q.run("INSERT INTO passkeys (id, user_id, name, public_key, alg, created_at) VALUES ('pk-early', ?, 'k', 'k', -7, 1)", early.id);
  await call("POST", "/auth/email-link", { body: { email: "lea@example.org" } });
  const r = await call("POST", "/auth/email-link/use", { body: { token: await linkTo("lea@example.org", "email_link") } });
  assert.equal(r.status, 200, r.text);
  await takenOver("lea@example.org", early, r.cookie);
  // The change of address asked before the proof is void.
  assert.equal((await call("POST", "/auth/email/confirm", { body: { token: change } })).status, 400);
  assert.equal(users.byId(early.id)!.email, "lea@example.org");
});

test("a forgotten-password link proves the address too: the account is confirmed and only the new password works", async () => {
  const early = await signUp("rose@example.org");
  assert.equal((await call("POST", "/account/email", { cookie: early.cookie, body: { email: "elsewhere2@example.org", password: PASS } })).status, 200);
  const change = await linkTo("elsewhere2@example.org", "email_change");
  await call("POST", "/auth/password/forgot", { body: { email: "rose@example.org" } });
  const r = await call("POST", "/auth/password/reset", { body: { token: await linkTo("rose@example.org", "reset"), password: "second-password-2" } });
  assert.equal(r.status, 200, r.text);
  await takenOver("rose@example.org", early, r.cookie);
  assert.equal((await call("POST", "/auth/login", { body: { email: "rose@example.org", password: "second-password-2" } })).status, 200);
  assert.equal((await call("POST", "/auth/email/confirm", { body: { token: change } })).status, 400);
});

test("the confirmation link alone does not confirm someone else's sign-up: it needs that account's session or its password, and is not used up meanwhile", async () => {
  const early = await signUp("mia@example.org");
  const token = await linkTo("mia@example.org", "verify_email");
  const alone = await call("POST", "/auth/verify-email", { body: { token, locale: "fr" } });
  assert.equal(alone.status, 403, alone.text);
  assert.equal(alone.json.code, "confirm_password");
  assert.match(alone.json.error, /mot de passe/);
  assert.equal(ps.emailGateBlocks(early.id), true);
  // Another account's session is not this account's.
  const other = await signUp("noe@example.org");
  assert.equal((await call("POST", "/auth/verify-email", { body: { token }, cookie: other.cookie })).status, 403);
  assert.equal((await call("POST", "/auth/verify-email", { body: { token, password: "not-this-one" } })).status, 401);
  assert.equal(ps.emailGateBlocks(early.id), true);
  // On the phone, with the password chosen at sign-up: confirmed, and the first browser stays signed in.
  assert.equal((await call("POST", "/auth/verify-email", { body: { token, password: PASS } })).status, 200);
  assert.equal(ps.emailGateBlocks(early.id), false);
  assert.equal((await call("GET", "/bots", { cookie: early.cookie })).status, 200);
  assert.equal((await call("POST", "/auth/verify-email", { body: { token, password: PASS } })).status, 400, "single use");
  // In the browser that signed up: nothing to type.
  assert.equal((await call("POST", "/auth/verify-email", { body: { token: await linkTo("noe@example.org", "verify_email") }, cookie: other.cookie })).status, 200);
  assert.equal(ps.emailGateBlocks(other.id), false);
});

test("a change of address is confirmed by its own account only (session or password)", async () => {
  const one = await signUp("paul@example.org");
  assert.equal((await call("POST", "/account/email", { cookie: one.cookie, body: { email: "paula@example.org", password: PASS } })).status, 200);
  const token = await linkTo("paula@example.org", "email_change");
  const alone = await call("POST", "/auth/email/confirm", { body: { token } });
  assert.equal(alone.status, 403, alone.text);
  assert.equal(alone.json.code, "confirm_password");
  assert.equal((await call("POST", "/auth/email/confirm", { body: { token, password: "not-this-one" } })).status, 401);
  assert.equal(users.byId(one.id)!.email, "paul@example.org");
  assert.equal((await call("POST", "/auth/email/confirm", { body: { token, password: PASS } })).status, 200);
  assert.equal(users.byId(one.id)!.email, "paula@example.org");
  assert.equal(ps.emailGateBlocks(one.id), false, "the new address answered");
});

test("a password being checked while the address is proven opens nothing: the answer is about the password in force", async () => {
  const early = await signUp("zoe@example.org");
  const during = call("POST", "/auth/login", { body: { email: "zoe@example.org", password: PASS } });
  await new Promise((r) => setTimeout(r, 5)); // the password is hashed off the main thread meanwhile
  assert.equal(ps.claimAddress(early.id, "test"), true);
  const r = await during;
  assert.equal(r.status, 401, r.text);
  assert.equal(count("sessions", early.id), 0);
});

test("an account already confirmed keeps its password and its sessions when a sign-in link is used", async () => {
  const kept = await signUp("ines@example.org");
  assert.equal((await call("POST", "/auth/verify-email", { body: { token: await linkTo("ines@example.org", "verify_email") }, cookie: kept.cookie })).status, 200);
  await call("POST", "/auth/email-link", { body: { email: "ines@example.org" } });
  assert.equal((await call("POST", "/auth/email-link/use", { body: { token: await linkTo("ines@example.org", "email_link") } })).status, 200);
  assert.equal((await call("GET", "/bots", { cookie: kept.cookie })).status, 200);
  assert.equal((await call("POST", "/auth/login", { body: { email: "ines@example.org", password: PASS } })).status, 200);
});

test("signing in and signing up are only accepted from Sklubot's own pages (or an app, which sends no Origin)", async () => {
  const evil = "https://elsewhere.example";
  assert.equal((await call("POST", "/auth/login", { origin: evil, body: { email: "ines@example.org", password: PASS } })).status, 403);
  assert.equal((await call("POST", "/auth/signup", { origin: evil, body: { email: "new@example.org", password: PASS } })).status, 403);
  assert.equal(users.byEmail("new@example.org"), null);
});
