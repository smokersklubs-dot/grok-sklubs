import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { SMTPServer } from "smtp-server";

// Changing an account's address sends an e-mail to an address the person types: it is limited like the server's other
// e-mails of that kind (per address, one count for all of them, and per connection), and an account that has not
// confirmed its own address yet changes it twice at most. Against a local fake SMTP server.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-addrlimit-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
process.env.TRUST_PROXY = "1";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.OPEN_SIGNUP = "1";
for (const k of ["EMAIL_VERIFICATION", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY", "SMTP_HOST"]) delete process.env[k];
const sent: string[] = [];
const smtp = new SMTPServer({
  authOptional: true, disabledCommands: ["STARTTLS"], logger: false, disableReverseLookup: true,
  onData(stream, session, cb) { stream.resume(); stream.on("end", () => { sent.push(...session.envelope.rcptTo.map((r) => r.address)); cb(); }); },
});
const port: number = await new Promise((r) => { const s = smtp.listen(0, "127.0.0.1", () => r((s.address() as { port: number }).port)); });
after(() => new Promise<void>((r) => smtp.close(() => r())));
Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String(port), SMTP_TLS: "none", SMTP_USER: "", SMTP_PASS: "", SMTP_FROM: "noreply@sklubot.example" });

const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword } = await import("../src/auth.js");
const { mailConfigured } = await import("../src/accountmail.js");
const { emailGateBlocks } = await import("../src/publicsignup.js");
assert.ok(mailConfigured());

const pass = hashPassword("a-long-password");
const account = (email: string, waiting: boolean) => {
  const u = users.create(email, "", pass, "fr");
  q.run("UPDATE users SET email_verify_pending = ?, email_verified_at = ? WHERE id = ?", waiting ? 1 : 0, waiting ? null : Date.now(), u.id);
  return { ...u, cookie: `sklubot_session=${createSession(u.id).token}` };
};
const post = async (url: string, body: unknown, o: { cookie?: string; ip: string }) => {
  const r = await api.request(url, { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": o.ip, ...(o.cookie ? { cookie: o.cookie } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, json: await r.json() as any };
};
const change = (u: { cookie: string }, email: string, ip: string) => post("/account/email", { email, password: "a-long-password" }, { cookie: u.cookie, ip });
const settle = () => new Promise((r) => setTimeout(r, 400));
const to = (email: string) => sent.filter((x) => x === email).length;
account("owner@example.test", false);

test("accounts still waiting for their own confirmation cannot make the server write to someone again and again", async () => {
  const held = Array.from({ length: 5 }, (_, i) => account(`new${i}@example.test`, true));
  assert.ok(emailGateBlocks(held[0].id));
  const answers: { status: number; json: any }[] = [];
  for (const u of held) for (let i = 0; i < 8; i++) answers.push(await change(u, "someone@elsewhere.test", "198.51.100.7"));
  await settle();
  assert.ok(to("someone@elsewhere.test") <= 3, `${to("someone@elsewhere.test")} e-mails to one address`);
  assert.equal(held.filter((u) => to(u.email)).length, 0, "an address nobody confirmed gets no notice either");
  assert.ok(answers.filter((a) => a.status === 200).length <= 10, "at most ten requests per connection in a quarter of an hour");
  // Two changes in all for such an account, however long it waits and wherever it connects from.
  const u = account("typo@example.test", true);
  assert.equal((await change(u, "typo1@example.test", "198.51.100.20")).status, 200);
  assert.equal((await change(u, "typo2@example.test", "198.51.100.21")).status, 200);
  const third = await change(u, "typo3@example.test", "198.51.100.22");
  assert.equal(third.status, 403);
  assert.match(third.json.error, /deux fois/);
  await settle();
  assert.deepEqual([to("typo1@example.test"), to("typo2@example.test"), to("typo3@example.test")], [1, 1, 0]);
});

test("asking for the confirmation e-mail again is counted with the others sent to that address", async () => {
  const u = account("waiting@example.test", true);
  for (let i = 0; i < 2; i++) await post("/auth/password/forgot", { email: u.email }, { ip: `203.0.113.${50 + i}` });
  assert.equal((await post("/account/verify-email/resend", {}, { cookie: u.cookie, ip: "203.0.113.60" })).status, 200);
  assert.equal((await post("/account/verify-email/resend", {}, { cookie: u.cookie, ip: "203.0.113.61" })).status, 403);
  await settle();
  assert.ok(to(u.email) <= 3, `${to(u.email)} e-mails`);
});

test("one count per address for every way of writing to it, and the same answer once it is reached", async () => {
  const known = account("known@example.test", false), asker = account("asker@example.test", false);
  for (let i = 0; i < 2; i++) assert.equal((await post("/auth/password/forgot", { email: known.email }, { ip: `203.0.113.${i + 1}` })).status, 200);
  await post("/auth/email-link", { email: known.email }, { ip: "203.0.113.9" });
  assert.equal((await post("/auth/email-link", { email: known.email }, { ip: "203.0.113.10" })).status, 403, "the ways do not add up");
  await settle();
  assert.equal(to(known.email), 3);
  const fresh = "fresh@elsewhere.test";
  for (let i = 0; i < 3; i++) await change(asker, fresh, `203.0.113.${20 + i}`);
  const limited = await change(asker, fresh, "203.0.113.30");
  assert.equal(limited.status, 200, "nothing says whether the limit, or an account, stopped the e-mail");
  assert.equal(limited.json.applied, false);
  assert.equal(limited.json.pending.email, fresh);
  await settle();
  assert.equal(to(fresh), 3);
  assert.ok(to(asker.email) >= 3, "a confirmed address is still told about each change asked for");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM email_changes WHERE new_email = ?", fresh)!.n, 1, "the last link sent stays good");
});
