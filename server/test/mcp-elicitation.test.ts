import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 5: MCP elicitation (spec 2025-06-18, client/elicitation): an app asks the owner a question in the chat
// as a card; only the owner answers it (never the bot, never automatically); accept / decline / cancel; schema checked.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-elicit-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";

const { api } = await import("../src/routes.js");
const { bots, rows } = await import("../src/store.js");
const e = await import("../src/mcpelicit.js");

let jar = "";
async function call(method: string, url: string, body?: unknown, cookie?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookie ?? jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any, set };
}
let botId = "", other = "";
const schema = { type: "object", properties: { city: { type: "string", title: "Ville", minLength: 2 }, guests: { type: "integer", minimum: 1, maximum: 10 }, terrace: { type: "boolean" }, slot: { type: "string", enum: ["midi", "soir"], enumNames: ["Midi", "Soir"] } }, required: ["city", "slot"] };

test("setup", async () => {
  await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse-test" });
  botId = (await call("POST", "/bots", { name: "Lea" })).json.bot.id;
  other = ((await call("POST", "/auth/signup", { email: "b@example.com", name: "B", password: "motdepasse-test" }, "")).set ?? "").split(";")[0];
});

test("the schema: flat primitive fields only; a nested or unknown type is refused", () => {
  const f = e.fieldsOf(schema)!;
  assert.deepEqual(f.map((x) => [x.name, x.kind, x.required]), [["city", "string", true], ["guests", "integer", false], ["terrace", "boolean", false], ["slot", "enum", true]]);
  assert.equal(e.fieldsOf({ type: "object", properties: { a: { type: "object" } } }), null);
  assert.equal(e.fieldsOf({ type: "array" }), null);
  assert.deepEqual(e.checkContent(f, { city: "Lyon", slot: "soir", guests: 4 }), { ok: true, content: { city: "Lyon", slot: "soir", guests: 4 } });
  assert.equal(e.checkContent(f, { city: "L", slot: "soir" }).ok, false, "minLength");
  assert.equal(e.checkContent(f, { city: "Lyon", slot: "nuit" }).ok, false, "not in the enum");
  assert.equal(e.checkContent(f, { city: "Lyon" }).ok, false, "required");
  assert.equal(e.checkContent(f, { city: "Lyon", slot: "midi", guests: 11 }).ok, false, "maximum");
  assert.equal(e.checkContent(f, { city: "Lyon", slot: "midi", extra: "x" } as any).ok, true, "unknown keys dropped");
});

test("a request shows a card in the calling bot's chat; the owner accepts; the app gets the answer", async () => {
  const bot = bots.byId(botId)!;
  const p = e.askOwner({ connectorId: "c1", userId: bot.userId, appName: "Resto" }, { message: "Pour quelle ville ?", requestedSchema: schema }, botId);
  const card = await waitCard();
  assert.equal(card.app, "Resto");
  assert.equal(card.status, "pending");
  assert.equal((await call("POST", `/bots/${botId}/elicitations/${card.elicitId}`, { action: "accept", content: { city: "Lyon", slot: "soir" } }, other)).status, 404, "another account");
  const bad = await call("POST", `/bots/${botId}/elicitations/${card.elicitId}`, { action: "accept", content: { city: "Lyon" } });
  assert.equal(bad.status, 400, "the answer is checked against the schema");
  const ok = await call("POST", `/bots/${botId}/elicitations/${card.elicitId}`, { action: "accept", content: { city: "Lyon", slot: "soir" } });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.deepEqual(await p, { action: "accept", content: { city: "Lyon", slot: "soir" } });
  assert.equal((await waitCard()).status, "accepted");
  assert.equal((await call("POST", `/bots/${botId}/elicitations/${card.elicitId}`, { action: "decline" })).status, 409, "answered once");
});

test("decline and cancel go back as such; a timeout cancels; a password field cannot be accepted", async () => {
  const bot = bots.byId(botId)!;
  const p1 = e.askOwner({ connectorId: "c1", userId: bot.userId, appName: "Resto" }, { message: "Ok ?", requestedSchema: { type: "object", properties: { ok: { type: "boolean" } } } }, botId);
  await call("POST", `/bots/${botId}/elicitations/${(await waitCard()).elicitId}`, { action: "decline" });
  assert.deepEqual(await p1, { action: "decline" });
  e.setElicitTiming({ waitMs: 50 });
  const p2 = e.askOwner({ connectorId: "c1", userId: bot.userId, appName: "Resto" }, { message: "Vite ?", requestedSchema: { type: "object", properties: {} } }, botId);
  assert.deepEqual(await p2, { action: "cancel" });
  assert.equal((await waitCard()).status, "expired");
  e.setElicitTiming({ waitMs: 10 * 60_000 });
  const p3 = e.askOwner({ connectorId: "c1", userId: bot.userId, appName: "Resto" }, { message: "Ton mot de passe", requestedSchema: { type: "object", properties: { password: { type: "string" } } } }, botId);
  const c3 = await waitCard();
  assert.equal(c3.sensitive, true);
  assert.equal((await call("POST", `/bots/${botId}/elicitations/${c3.elicitId}`, { action: "accept", content: { password: "x" } })).status, 400);
  await call("POST", `/bots/${botId}/elicitations/${c3.elicitId}`, { action: "cancel" });
  assert.deepEqual(await p3, { action: "cancel" });
});

test("rate limit: at most 3 questions waiting per app; more are declined at once; a bad schema is declined", async () => {
  const bot = bots.byId(botId)!;
  const ctx = { connectorId: "c2", userId: bot.userId, appName: "Spam" };
  const waiting = [0, 1, 2].map(() => e.askOwner(ctx, { message: "?", requestedSchema: { type: "object", properties: {} } }, botId));
  assert.deepEqual(await e.askOwner(ctx, { message: "?", requestedSchema: { type: "object", properties: {} } }, botId), { action: "decline" });
  assert.deepEqual(await e.askOwner({ ...ctx, connectorId: "c3" }, { message: "?", requestedSchema: { type: "object", properties: { a: { type: "object" } } } }, botId), { action: "decline" });
  for (const r of rows.list(botId, bots.byId(botId)!.generation, 50)) if (r.body.kind === "card" && (r.body.card as any).type === "elicit" && (r.body.card as any).status === "pending") await call("POST", `/bots/${botId}/elicitations/${(r.body.card as any).elicitId}`, { action: "cancel" });
  for (const w of waiting) assert.equal((await w).action, "cancel");
});

async function waitCard(): Promise<any> {
  for (let i = 0; i < 100; i++) {
    const r = rows.list(botId, bots.byId(botId)!.generation, 50).filter((x) => x.body.kind === "card" && (x.body.card as any).type === "elicit");
    if (r.length) return (r[r.length - 1].body as any).card;
    await new Promise((res) => setTimeout(res, 10));
  }
  throw new Error("no card");
}
