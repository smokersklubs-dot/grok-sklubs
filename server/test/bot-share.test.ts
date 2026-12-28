import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Partager ce bot » (botshare.ts): a public link to a copy of one bot — page without secrets, import by another
// account through the native team import, revocation and expiry, owner isolation. Synthetic texts only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-botshare-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const bs = await import("../src/botshare.js");

const SECRET = "sk-proj-fake-for-tests-abcdefghijklmnop0123";
const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const visitor = users.create("moi@ailleurs.fr", "Moi", hashPassword("mot-de-passe-test"), "fr");
const cookieOf = (u: typeof owner) => `${SESSION_COOKIE}=${createSession(u.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });
bots.patch(bot.id, { instructions: `Tu es Plume, l'assistante de l'atelier.\n\nVoici la clé ${SECRET} à ne pas diffuser.` });

async function call(method: string, url: string, who: typeof owner | null, body?: unknown, accept?: string) {
  const res = await api.request(url, {
    method,
    headers: { "content-type": "application/json", ...(accept ? { accept } : {}), ...(who ? { cookie: cookieOf(who) } : {}), origin: "https://sklubot.example", host: "sklubot.example" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* HTML page */ }
  return { status: res.status, text, json, headers: res.headers };
}
const tokenOf = (url: string) => url.split("/api/bot-share/")[1];

test("share link: create, public page without the secret, import by another account, revoke", async () => {
  const created = await call("POST", `/bots/${bot.id}/share`, owner, { days: 7 });
  assert.equal(created.status, 200, created.text);
  const share = created.json.share;
  assert.ok(share.url.startsWith("https://sklubot.example/api/bot-share/"));
  const token = tokenOf(share.url);
  assert.ok(token.length >= 32);
  assert.equal(created.json.shares.length, 1);

  // Public page: the bot's card, the persona's start — never the secret, never the token.
  const page = await call("GET", `/bot-share/${token}`, null);
  assert.equal(page.status, 200);
  assert.match(page.text, /Plume/);
  assert.match(page.headers.get("content-type") ?? "", /text\/html/);
  assert.match(page.headers.get("cache-control") ?? "", /no-store/);
  assert.equal(page.headers.get("referrer-policy"),"no-referrer");
  assert.match(page.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
  assert.equal((await call("POST", "/bot-share/"+token+"/import", null)).status,401);
  assert.equal((await call("DELETE", "/bots/"+bot.id+"/shares/"+share.id, visitor)).status,404);
  assert.ok(page.text.includes("assistante de l"), "persona preview shown");
  assert.ok(!page.text.includes(SECRET), "the secret is masked at export");
  assert.ok(!page.text.includes(token), "the token itself is never printed");

  // Another account cannot manage the owner's links.
  assert.equal((await call("GET", `/bots/${bot.id}/shares`, visitor)).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/share`, visitor, { days: 7 })).status, 404);

  // Import: a copy lands on the visitor's account, on its default model, persona kept, secret still masked.
  const imported = await call("POST", `/bot-share/${token}/import`, visitor, undefined, "application/json");
  assert.equal(imported.status, 200, imported.text);
  const copy = bots.byId(imported.json.bot.id)!;
  assert.equal(copy.userId, visitor.id);
  assert.match(copy.instructions, /assistante de l'atelier/);
  assert.ok(!copy.instructions.includes(SECRET));
  assert.notEqual(copy.id, bot.id);

  // Revoke: the page stops validly and the import refuses.
  assert.equal((await call("DELETE", `/bots/${bot.id}/shares/${share.id}`, visitor)).status, 404);
  const gone = await call("DELETE", `/bots/${bot.id}/shares/${share.id}`, owner);
  assert.equal(gone.status, 200);
  assert.equal(gone.json.shares.length, 0);
  const dead = await call("GET", `/bot-share/${token}`, null);
  assert.equal(dead.status, 404);
  assert.match(dead.text, /Link no longer valid/);
  assert.equal((await call("POST", `/bot-share/${token}/import`, visitor, undefined, "application/json")).status, 404);
});

test("expiry and bad input: a link past its days stops working; days outside 1/7/30 refused", async () => {
  assert.equal((await call("POST", `/bots/${bot.id}/share`, owner, { days: 3 })).status, 400);
  const past = Date.now() - 8 * 86_400_000;
  const share = bs.createBotShare(owner, bots.byId(bot.id)!, 7, past);
  const token = tokenOf(share.url);
  assert.equal(bs.sharedBot(token), null);
  await assert.rejects(() => bs.importSharedBot(visitor, token), /does not exist or has ended/);
  assert.equal(bs.revokeBotShare(owner, bots.byId(bot.id)!, share.id), true);
  assert.equal((await call("GET", `/bot-share/${"x".repeat(40)}`, null)).status, 404);
});
