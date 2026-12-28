import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Store rules on the server (docs/STORES.md): « Bloquer » and reporting a person's message in a shared chat
// (moderation.ts, reports.ts), account deletion for every kind of account and the public deletion page in every
// language (accountdeletion.ts). Push itself is nativepush.ts (test/native-push*.test.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-store-rules-"));
process.env.SESSION_SECRET = "store-rules-secret-store-rules-secret-0";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE"]) delete process.env[k];

const { api, site } = await import("../src/routes.js");
const { rows, bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { deletionToken, deletionTarget } = await import("../src/accountdeletion.js");
const { DELETION_TEXT } = await import("../src/accountdeletion-text.js");
const { LOCALES } = await import("../src/clientshared/locales.js");

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who = "owner") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const form = (data: Record<string, string>) => ({ method: "POST", body: new URLSearchParams(data), headers: { "content-type": "application/x-www-form-urlencoded" } });

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-123", locale: "en" }, "other");
const ownerId = (await call("GET", "/me")).json.user.id as string;
const otherId = (await call("GET", "/me", undefined, "other")).json.user.id as string;
const bot = bots.byId((await call("GET", "/bots")).json.bots[0].id)!;

test("a person's message in a shared chat can be reported, never your own; « Bloquer » hides that person's messages", async () => {
  const row = rows.append(bot, { kind: "message", role: "user", text: "Message insultant", origin: { kind: "member", id: otherId, name: "Other" } });
  const mine = rows.append(bot, { kind: "message", role: "user", text: "Mon message", origin: { kind: "member", id: ownerId, name: "Owner" } });
  const rep = await call("POST", `/bots/${bot.id}/rows/${row.seq}/report`, { reason: "offensive", note: "" });
  assert.equal(rep.status, 200);
  assert.equal(q.get<{ author: string }>("SELECT author FROM message_reports WHERE id = ?", rep.json.reportId)!.author, "Other");
  assert.equal((await call("GET", "/reports")).json.reports[0].author, "Other");
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${mine.seq}/report`, { reason: "offensive" })).status, 400, "not your own words");
  // Someone without access to the bot reaches nothing.
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${row.seq}/report`, { reason: "offensive" }, "other")).status, 404);

  assert.equal((await call("POST", "/blocks", { userId: ownerId })).status, 400, "not yourself");
  assert.equal((await call("POST", "/blocks", { userId: "../x" })).status, 400);
  const blocked = await call("POST", "/blocks", { userId: otherId, name: "Other" });
  assert.equal(blocked.json.blocks[0].name, "Other");
  assert.ok(!((await call("GET", `/bots/${bot.id}/rows`)).json.rows as any[]).some((r) => r.seq === row.seq));
  assert.equal((await call("GET", "/blocks", undefined, "other")).json.blocks.length, 0, "each account has its own list");
  assert.equal((await call("DELETE", `/blocks/${otherId}`, undefined, "other")).status, 404, "unblocking acts on the caller's list only");
  assert.equal((await call("DELETE", `/blocks/${otherId}`)).status, 200);
  assert.ok(((await call("GET", `/bots/${bot.id}/rows`)).json.rows as any[]).some((r) => r.seq === row.seq));
});

test("the public deletion page: no session, no script, every language, the same answer for any address", async () => {
  for (const p of ["/suppression-compte", "/account-deletion"]) {
    const r = await site.request(p);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("referrer-policy"), "same-origin", "with no-referrer a browser sends « Origin: null » and its form is refused");
    assert.doesNotMatch(await r.text(), /<script/i);
  }
  assert.match(await (await site.request("/suppression-compte")).text(), /Supprimer ton compte Sklubot/);
  for (const l of LOCALES) {
    const html = await (await site.request(`/account-deletion?l=${l}`)).text();
    assert.ok(html.includes(`lang="${l}"`), l);
    assert.ok(html.includes(DELETION_TEXT[l].title.replace(/'/g, "&#39;")), l);
  }
  assert.match(await (await site.request("/account-deletion?l=ar")).text(), /dir="rtl"/);
  assert.match(await (await site.request("/account-deletion", { headers: { "accept-language": "ja-JP,ja;q=0.9" } })).text(), /lang="ja"/);
  const known = await (await site.request("/account-deletion?l=en", form({ email: "other@example.com" }))).text();
  const unknown = await (await site.request("/account-deletion?l=en", form({ email: "nobody@example.com" }))).text();
  assert.equal(known, unknown);
});

test("the deletion link: forged or expired refused, opening it deletes nothing, confirming deletes the account", async () => {
  await call("POST", "/auth/signup", { email: "gone@example.com", name: "Gone", password: "password-123", locale: "de" }, "gone");
  const id = users.byEmail("gone@example.com")!.id;
  const token = deletionToken(id)!;
  assert.equal(deletionTarget(`${token}x`), null);
  assert.equal(deletionTarget(deletionToken(id, Date.now() - 2 * 3600_000)!), null);
  const page = await site.request(`/account-deletion/confirm?t=${encodeURIComponent(token)}&l=de`);
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
  assert.match(await page.text(), /Löschung bestätigen/);
  assert.ok(users.byId(id), "opening the link deletes nothing");
  assert.equal((await site.request("/account-deletion/confirm?l=de", form({ t: "nope" }))).status, 410);
  const done = await site.request("/account-deletion/confirm?l=de", form({ t: token }));
  assert.equal(done.status, 200);
  assert.equal(users.byId(id), null);
});

test("in-app deletion: the password for a password account, the e-mail address for one without", async () => {
  await call("POST", "/auth/signup", { email: "nopass@example.com", name: "No pass", password: "password-123", locale: "fr" }, "nopass");
  const id = (await call("GET", "/me", undefined, "nopass")).json.user.id as string;
  q.run("UPDATE users SET pass_hash = 'google$none' WHERE id = ?", id);
  assert.equal((await call("GET", "/account/deletion", undefined, "nopass")).json.needsPassword, false);
  assert.equal((await call("GET", "/account/deletion")).json.needsPassword, true);
  const wrong = await call("DELETE", "/account", { confirm: "wrong@example.com" }, "nopass");
  assert.equal(wrong.status, 401);
  assert.match(JSON.stringify(wrong.json), /adresse e-mail de ton compte/, "the refusal is in the account's language");
  assert.equal((await call("DELETE", "/account", { password: "password-123" }, "nopass")).status, 401, "no password to check: the address is asked");
  assert.equal((await call("DELETE", "/account", { confirm: "NoPass@example.com" }, "nopass")).status, 200);
  assert.equal(users.byId(id), null);
  assert.equal((await call("DELETE", "/account", { password: "nope" })).status, 401);
  assert.ok(users.byId(ownerId));
});

test("deleting an account also takes its name off other people's « Bloquer » lists", async () => {
  await call("POST", "/blocks", { userId: otherId, name: "Other" });
  assert.equal((await call("GET", "/blocks")).json.blocks.length, 1);
  assert.equal((await call("DELETE", "/account", { password: "password-123" }, "other")).status, 200);
  assert.equal((await call("GET", "/blocks")).json.blocks.length, 0);
});
