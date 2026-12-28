import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 4: a private bot (its bot-to-bot messages need the owner's approval each time; never in a group chat),
// and the « Tour de table » room mode (each member answers in turn, once, in the group's order).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-private-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
delete process.env.AUX_MODEL;
delete process.env.MAX_BOTS;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots } = await import("../src/store.js");
const { builtinTools } = await import("../src/agent/tools.js") as any;
const priv = await import("../src/agent/privatebots.js");
const { validMembers } = await import("../src/agent/team.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot } from "../src/shared.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const woken: string[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    const who = /You are (\w+)/.exec(req.system)?.[1] ?? "?";
    const done = (text: string): TurnResult => ({ content: [{ type: "text", text }] as Block[], stopReason: "end", model: "script-1", usage });
    if (last.content.some((b) => b.type === "tool_result")) return done("ok");
    if (!/group chat/.test(said)) return done("hello");
    woken.push(who);
    return { content: [{ type: "tool_use", id: `c_${Math.random().toString(36).slice(2, 8)}`, name: "room_post", input: { room: "Crew", text: `${who} thinks so` } }], stopReason: "tool_use", model: "script-1", usage };
  },
});

let jar = "";
async function call(method: string, url: string, body?: unknown, cookie?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookie ?? jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && cookie === undefined) jar = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, set };
}
let lea: Bot, marc: Bot, zoe: Bot, other = "";

test("setup", async () => {
  assert.equal((await call("POST", "/auth/signup", { email: "o@example.com", name: "O", password: "motdepasse-test" })).status, 200);
  lea = (await call("POST", "/bots", { name: "Lea", label: "Compta" })).json.bot;
  marc = (await call("POST", "/bots", { name: "Marc", label: "Marketing" })).json.bot;
  zoe = (await call("POST", "/bots", { name: "Zoe", label: "Juriste" })).json.bot;
  const b = await call("POST", "/auth/signup", { email: "b@example.com", name: "B", password: "motdepasse-test" }, "");
  other = (b.set ?? "").split(";")[0];
});

test("the private flag: owner only, 404 for another account, listed on the bot", async () => {
  assert.equal((await call("PUT", `/bots/${zoe.id}/private`, { on: true }, other)).status, 404);
  const r = await call("PUT", `/bots/${zoe.id}/private`, { on: true });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.private, true);
  assert.equal((await call("GET", `/bots/${zoe.id}/private`)).json.private, true);
  assert.equal(priv.isPrivateBot(zoe.id), true);
  assert.equal(priv.isPrivateBot(lea.id), false);
});

test("bot_message from or to a private bot asks every time (strict, no « always »); between ordinary bots it does not", () => {
  const t = builtinTools().find((x: any) => x.spec.name === "bot_message");
  const from = t.gate({ bot: "Lea", message: "hi" }, { botId: zoe.id, tainted: false });
  assert.ok(from, "from the private bot");
  assert.equal(from.strict, true); assert.equal(from.once, true);
  assert.ok(t.gate({ bot: "Zoe", message: "hi" }, { botId: lea.id, tainted: false }), "to the private bot");
  assert.equal(t.gate({ bot: "Marc", message: "hi" }, { botId: lea.id, tainted: false }), null);
});

test("a private bot is never a group member: refused at creation, skipped if already in", async () => {
  assert.deepEqual(validMembers(bots.byId(lea.id)!.userId, [lea.id, zoe.id]), [lea.id]);
  assert.equal(priv.awakeMembers([bots.byId(lea.id)!, bots.byId(zoe.id)!]).length, 1);
});

test("« Tour de table »: each member answers once, in order, then the round ends", async () => {
  await call("PUT", `/bots/${zoe.id}/private`, { on: false });
  const room = (await call("POST", "/rooms", { name: "Crew", botIds: [lea.id, marc.id, zoe.id] })).json.id;
  const set = await call("PATCH", `/bots/${room}`, { roomRule: "roundtable" });
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.equal(set.json.bot.roomRule, "roundtable");
  woken.length = 0;
  assert.equal((await call("POST", `/bots/${room}/messages`, { text: "Faut-il ouvrir le samedi ?" })).status, 200);
  for (let i = 0; i < 300 && woken.length < 3; i++) await sleep(25);
  await sleep(400);
  assert.deepEqual(woken, ["Lea", "Marc", "Zoe"]);
});
