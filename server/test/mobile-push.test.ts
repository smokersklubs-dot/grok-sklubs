import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// The phone app's real push (mobilepush.ts, one notifier with push.ts), the signed « Autoriser » / « Refuser » action,
// the in-app call ring (voice/appcall.ts), « Bloquer » and reporting a person's message (moderation.ts, reports.ts), and
// account deletion for every kind of account plus the public deletion page (accountdeletion.ts) — docs/STORES.md.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-mobile-push-"));
process.env.SESSION_SECRET = "mobile-push-secret-mobile-push-secret-0";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "EXPO_ACCESS_TOKEN"]) delete process.env[k];

const { api, site } = await import("../src/routes.js");
const { rows, bots, approvals, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { setExpoFetch, signAction, readAction, expoMessage, ACTION_TTL_MS } = await import("../src/mobilepush.js");
const { sendPush } = await import("../src/push.js");
const { ringOwnerApp } = await import("../src/voice/appcall.js");
const { deletionToken, deletionTarget } = await import("../src/accountdeletion.js");

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who = "owner") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

/** A fake Expo push service: keeps every message, answers a ticket per message (DeviceNotRegistered for listed tokens). */
const sent: any[] = [];
const gone = new Set<string>();
setExpoFetch(async (_url, init) => {
  const msgs = JSON.parse(String(init.body));
  sent.push(...msgs);
  return new Response(JSON.stringify({ data: msgs.map((m: any) => (gone.has(m.to) ? { status: "error", details: { error: "DeviceNotRegistered" } } : { status: "ok", id: "x" })) }), { status: 200, headers: { "content-type": "application/json" } });
});

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-1", locale: "fr" });
await call("POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-1", locale: "en" }, "other");
const ownerId = (await call("GET", "/me")).json.user.id as string;
const bot = bots.byId((await call("GET", "/bots")).json.bots[0].id)!;
const IOS = "ExponentPushToken[iosiosiosiosios1234]";
const ANDROID = "ExponentPushToken[androidandroid12345]";

test("the app registers its Expo token; a bad token or platform is refused; another account takes over a token", async () => {
  assert.equal((await call("POST", "/push/mobile", { token: "nope", platform: "ios" })).status, 400);
  assert.equal((await call("POST", "/push/mobile", { token: IOS, platform: "windows" })).status, 400);
  const r = await call("POST", "/push/mobile", { token: IOS, platform: "ios", label: "iPhone de test", appVersion: "1.3.0" });
  assert.equal(r.status, 200);
  assert.equal(r.json.device.platform, "ios");
  assert.equal(r.json.device.token, undefined, "the token is never sent back");
  await call("POST", "/push/mobile", { token: ANDROID, platform: "android" });
  assert.equal((await call("GET", "/push/mobile")).json.devices.length, 2);
  // The same phone signed in with another account: the token moves over.
  await call("POST", "/push/mobile", { token: ANDROID, platform: "android" }, "other");
  assert.equal((await call("GET", "/push/mobile")).json.devices.length, 1);
  await call("POST", "/push/mobile", { token: ANDROID, platform: "android" });
  assert.equal((await call("GET", "/push/mobile", undefined, "other")).json.devices.length, 0);
});

test("one notifier: a reply goes to the phones with its channel, a « Répondre » category, and kind switches and quiet hours apply", async () => {
  sent.length = 0;
  const n = await sendPush(ownerId, { kind: "reply", title: bot.name, body: "C'est fait.", botId: bot.id });
  assert.equal(n, 2);
  const ios = sent.find((m) => m.to === IOS);
  assert.equal(ios.channelId, "bots");
  assert.equal(ios.categoryId, "message");
  assert.equal(ios.data.botId, bot.id);
  assert.equal(ios.interruptionLevel, "active");
  await call("PUT", "/push/settings", { kinds: { reply: false } });
  sent.length = 0;
  assert.equal(await sendPush(ownerId, { kind: "reply", title: bot.name, body: "Encore.", botId: bot.id }), 0);
  assert.equal(sent.length, 0);
  await call("PUT", "/push/settings", { kinds: { reply: true }, quiet: { enabled: true, start: "00:00", end: "23:59", timezone: "UTC" } });
  assert.equal(await sendPush(ownerId, { kind: "gem", title: "Pépite", body: "Une idée", botId: bot.id }), 0);
  await call("PUT", "/push/settings", { quiet: { enabled: false } });
  // The morning summary is « passive » on iOS, on the « summary » channel.
  sent.length = 0;
  await sendPush(ownerId, { kind: "digest", title: "Aujourd'hui", body: "3 choses" });
  assert.equal(sent.find((m) => m.to === IOS).interruptionLevel, "passive");
  assert.equal(sent.find((m) => m.to === ANDROID).channelId, "summary");
});

test("a removed app (DeviceNotRegistered) loses its token", async () => {
  const extra = "ExponentPushToken[goneegoneegonee123]";
  await call("POST", "/push/mobile", { token: extra, platform: "android" });
  gone.add(extra);
  await sendPush(ownerId, { kind: "gem", title: "Pépite", body: `idée ${Date.now()}`, botId: bot.id });
  assert.ok(!q.get("SELECT 1 FROM mobile_push_tokens WHERE token = ?", extra));
});

function pendingApproval(opts: { irreversible?: boolean } = {}) {
  const id = `apr_t${Math.random().toString(36).slice(2, 10)}`;
  const row = rows.append(bot, { kind: "card", card: { type: "approval", approvalId: id, title: "Envoyer un e-mail", detail: "À: a@b.c", tool: "send_email", source: "", status: "pending", ...(opts.irreversible ? { irreversible: true, irreversibleReason: "envoi" } : {}) } } as any);
  approvals.create(bot.id, ownerId, bot.generation, row.seq, "send_email", id);
  return id;
}

test("an approval notification carries a signed action; « Autoriser » answers once (idempotent), and only for its account", async () => {
  const id = pendingApproval();
  sent.length = 0;
  await sendPush(ownerId, { kind: "needs", title: bot.name, body: "Je peux envoyer ?", botId: bot.id, approvalId: id });
  const ios = sent.find((m) => m.to === IOS);
  assert.equal(ios.categoryId, "approval");
  assert.equal(ios.interruptionLevel, "time-sensitive");
  assert.equal(ios.priority, "high");
  assert.equal(ios.data.approvalId, id);
  const action = ios.data.action as string;
  assert.doesNotMatch(JSON.stringify(ios), /password|session|cookie/i);
  // Another account cannot use it, even signed in.
  assert.equal((await call("POST", "/push/action", { action, decision: "allow" }, "other")).status, 410);
  const first = await call("POST", "/push/action", { action, decision: "allow" });
  assert.equal(first.status, 200);
  assert.equal(first.json.result, "allowed");
  assert.notEqual(approvals.byId(id)!.status, "pending");
  const again = await call("POST", "/push/action", { action, decision: "deny" });
  assert.deepEqual(again.json, { result: "allowed", again: true });
  // A forged or expired token is refused.
  assert.equal((await call("POST", "/push/action", { action: `${action.split(".")[0]}.forged`, decision: "allow" })).status, 410);
  assert.equal(readAction(signAction(ownerId, id, Date.now() - ACTION_TTL_MS - 1000), ownerId).ok, false);
});

test("an irreversible approval has no buttons in the notification: it opens the app", async () => {
  const id = pendingApproval({ irreversible: true });
  const msg = expoMessage({ token: IOS, platform: "ios", user_id: ownerId }, { kind: "needs", title: "x", body: "y", tag: "t", url: "/", approvalId: id });
  assert.equal(msg.categoryId, undefined);
  assert.equal(msg.data.action, undefined);
  const r = await call("POST", "/push/action", { action: signAction(ownerId, id), decision: "allow" });
  assert.equal(r.json.result, "open");
  assert.equal(approvals.byId(id)!.status, "pending");
  // « Refuser » still works from the notification.
  assert.equal((await call("POST", "/push/action", { action: signAction(ownerId, id), decision: "deny" })).json.result, "denied");
});

test("a bot rings its owner in the app: time-sensitive on iOS, data-only on Android; at most one ring every 10 minutes", async () => {
  sent.length = 0;
  const n = await ringOwnerApp(ownerId, { id: bot.id, name: bot.name }, "Ton rendez-vous dans 5 minutes");
  assert.equal(n, 2);
  const ios = sent.find((m) => m.to === IOS), android = sent.find((m) => m.to === ANDROID);
  assert.equal(ios.interruptionLevel, "time-sensitive");
  assert.equal(ios.categoryId, "call");
  assert.match(ios.title, /t'appelle/);
  assert.equal(android.title, undefined);
  assert.equal(android._contentAvailable, true);
  assert.equal(android.data.call, true);
  assert.match(android.data.title, /t'appelle/);
  await assert.rejects(ringOwnerApp(ownerId, { id: bot.id, name: bot.name }, "encore"), /10 minutes/);
  // The « Appels » switch holds it back.
  await call("PUT", "/push/settings", { kinds: { call: false } });
  assert.equal(await ringOwnerApp(ownerId, { id: bot.id, name: bot.name }, "plus tard", Date.now() + 11 * 60_000), 0);
  await call("PUT", "/push/settings", { kinds: { call: true } });
});

test("a person's message in a shared chat can be reported; « Bloquer » hides that person's messages", async () => {
  const otherId = (await call("GET", "/me", undefined, "other")).json.user.id as string;
  const row = rows.append(bot, { kind: "message", role: "user", text: "Message insultant", origin: { kind: "member", id: otherId, name: "Other" } });
  const rep = await call("POST", `/bots/${bot.id}/rows/${row.seq}/report`, { reason: "offensive", note: "" });
  assert.equal(rep.status, 200);
  assert.equal(q.get<{ author: string }>("SELECT author FROM message_reports WHERE id = ?", rep.json.reportId)!.author, "Other");
  assert.equal((await call("POST", "/blocks", { userId: ownerId })).status, 400, "not yourself");
  assert.equal((await call("POST", "/blocks", { userId: otherId })).json.blocks[0].name, "Other");
  const seen = (await call("GET", `/bots/${bot.id}/rows`)).json.rows as any[];
  assert.ok(!seen.some((r) => r.seq === row.seq));
  await call("DELETE", `/blocks/${otherId}`);
  assert.ok(((await call("GET", `/bots/${bot.id}/rows`)).json.rows as any[]).some((r) => r.seq === row.seq));
});

test("the public deletion page needs no session, answers the same for any address, and its link deletes the account", async () => {
  for (const p of ["/suppression-compte", "/account-deletion"]) {
    const r = await site.request(p);
    assert.equal(r.status, 200);
    assert.doesNotMatch(await r.text(), /<script/i);
  }
  const known = await (await site.request("/account-deletion", { method: "POST", body: new URLSearchParams({ email: "other@example.com" }), headers: { "content-type": "application/x-www-form-urlencoded" } })).text();
  const unknown = await (await site.request("/account-deletion", { method: "POST", body: new URLSearchParams({ email: "nobody@example.com" }), headers: { "content-type": "application/x-www-form-urlencoded" } })).text();
  assert.equal(known, unknown);
  const otherId = users.byEmail("other@example.com")!.id;
  const token = deletionToken(otherId)!;
  assert.equal(deletionTarget(`${token}x`), null);
  assert.equal(deletionTarget(deletionToken(otherId, Date.now() - 2 * 3600_000)!), null);
  const page = await site.request(`/account-deletion/confirm?t=${encodeURIComponent(token)}&l=en`);
  assert.equal(page.status, 200);
  assert.ok(users.byId(otherId), "opening the link deletes nothing");
  const done = await site.request("/account-deletion/confirm?l=en", { method: "POST", body: new URLSearchParams({ t: token }), headers: { "content-type": "application/x-www-form-urlencoded" } });
  assert.equal(done.status, 200);
  assert.equal(users.byId(otherId), null);
});

test("in-app deletion: the password for a password account, the e-mail address for one without", async () => {
  await call("POST", "/auth/signup", { email: "nopass@example.com", name: "No pass", password: "password-1", locale: "fr" }, "nopass");
  const id = (await call("GET", "/me", undefined, "nopass")).json.user.id as string;
  q.run("UPDATE users SET pass_hash = 'google$none' WHERE id = ?", id);
  assert.equal((await call("GET", "/account/deletion", undefined, "nopass")).json.needsPassword, false);
  assert.equal((await call("GET", "/account/deletion")).json.needsPassword, true);
  assert.equal((await call("DELETE", "/account", { confirm: "wrong@example.com" }, "nopass")).status, 401);
  assert.equal((await call("DELETE", "/account", { confirm: "NoPass@example.com" }, "nopass")).status, 200);
  assert.equal(users.byId(id), null);
  assert.equal((await call("DELETE", "/account", { password: "nope" })).status, 401);
});
