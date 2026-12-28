import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { WebSocketServer, type WebSocket as WsSocket } from "ws";

// Spec 09 V1-013 (channelhandoff.ts): in a Slack channel where three bots of the same owner are turned on, a bot hands the
// request to another one: posted visibly in the thread, the other bot gets it from Sklubot (never from reading a bot's
// message), with who asked what and the note, and answers in the same thread. Loop safety (never back to a bot already
// in the chain, at most 3 hops, a rate per channel), the person's rights (the other bot's "who" setting), the audience
// check on the hand-off post, the owner's trace, and named groups of people to mention (Slack user group, Discord role
// with allowed_mentions). One fake server for Slack and Discord, no real network.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-channels-handoff-"));
process.env.SESSION_SECRET = "channels-handoff-secret-channels-hand";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.CHANNEL_RETRY_MS = "50";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "MAX_BOTS"]) delete process.env[k];

const NAMES = ["lea", "marc", "zoe"] as const;
type Name = (typeof NAMES)[number];
const BOT_USER: Record<Name, string> = { lea: "ULEA00001", marc: "UMARC0001", zoe: "UZOE00001" };
const tokenOf = (n: Name) => `xoxb-fake-for-tests-${n}-0101`;
const appOf = (n: Name) => `xapp-fake-for-tests-${n}-0102`;
const scalls: { method: string; token: Name | null; body: any }[] = [];
const dcalls: { method: string; path: string; body: any }[] = [];
const ssockets = new Map<Name, WsSocket>();
let dsocket: WsSocket | null = null;
let port = 0;

const local = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString();
  res.setHeader("content-type", "application/json");
  const body = String(req.headers["content-type"] ?? "").includes("json") ? JSON.parse(raw || "{}") : Object.fromEntries(new URLSearchParams(raw));
  if (url.pathname.startsWith("/discord/api/v10")) {
    const p = url.pathname.slice("/discord/api/v10".length);
    dcalls.push({ method: req.method ?? "", path: p, body });
    if (p === "/users/@me") return res.end(JSON.stringify({ id: "900000000000000009", username: "lea", bot: true }));
    if (p === "/oauth2/applications/@me") return res.end(JSON.stringify({ id: "800000000000000009" }));
    if (p === "/gateway/bot") return res.end(JSON.stringify({ url: `ws://127.0.0.1:${port}/discord-gw` }));
    if (p === "/users/@me/channels") return res.end(JSON.stringify({ id: "700000000000000001" }));
    if (p === "/channels/600000000000000001") return res.end(JSON.stringify({ id: "600000000000000001", name: "projet" }));
    if (/\/typing$/.test(p)) { res.statusCode = 204; res.end(); return; }
    return res.end(JSON.stringify({ id: String(Date.now()) }));
  }
  const sm = /^\/slack\/api\/([\w.]+)$/.exec(url.pathname);
  if (sm) {
    const auth = String(req.headers.authorization ?? "");
    const token = NAMES.find((n) => auth.includes(`-${n}-`)) ?? null;
    scalls.push({ method: sm[1], token, body });
    const ok = (o: Record<string, unknown> = {}) => res.end(JSON.stringify({ ok: true, ...o }));
    if (sm[1] === "apps.connections.open") return ok({ url: `ws://127.0.0.1:${port}/slack-socket?b=${token}` });
    if (sm[1] === "auth.test") return ok({ team: "Équipe", team_id: "T1", user_id: token ? BOT_USER[token] : "U0", user: token });
    if (sm[1] === "users.info") return ok({ user: { real_name: body.user === "UOWNER001" ? "Owner" : "Paul", profile: { display_name: "" } } });
    if (sm[1] === "conversations.open") return ok({ channel: { id: "DOWNER09" } });
    if (sm[1] === "conversations.info") return ok({ channel: { name: "general" } });
    if (sm[1] === "chat.postMessage") return ok({ ts: `${Date.now()}.0009` });
    return ok();
  }
  res.statusCode = 404; res.end("{}");
});
const swss = new WebSocketServer({ noServer: true });
const dwss = new WebSocketServer({ noServer: true });
local.on("upgrade", (req, sock, head) => {
  const target = req.url?.startsWith("/slack-socket") ? swss : req.url?.startsWith("/discord-gw") ? dwss : null;
  if (!target) { sock.destroy(); return; }
  target.handleUpgrade(req, sock, head, (ws) => target.emit("connection", ws, req));
});
swss.on("connection", (ws, req) => { const b = new URL(req.url ?? "/", "http://x").searchParams.get("b") as Name; ssockets.set(b, ws); ws.send(JSON.stringify({ type: "hello" })); });
dwss.on("connection", (ws) => {
  dsocket = ws;
  ws.on("message", (d) => {
    const j = JSON.parse(String(d));
    if (j.op === 2) ws.send(JSON.stringify({ op: 0, t: "READY", s: 1, d: { user: { id: "900000000000000009" }, session_id: "s" } }));
    if (j.op === 1) ws.send(JSON.stringify({ op: 11 }));
  });
  ws.send(JSON.stringify({ op: 10, d: { heartbeat_interval: 300 } }));
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
port = (local.address() as { port: number }).port;
process.env.SLACK_API_URL = `http://127.0.0.1:${port}/slack`;
process.env.DISCORD_API_URL = `http://127.0.0.1:${port}/discord/api/v10`;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { channels } = await import("../src/channelroutes.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { groups } = await import("../src/channelgroups.js");
const { handOff } = await import("../src/channelhandoff.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const seen: { who: string; said: string; all: string }[] = [];
const toolResults: { who: string; text: string }[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const who = /You are (\w+)/.exec(req.system)?.[1] ?? "?";
    const say = (text: string): TurnResult => ({ content: [{ type: "text", text }] as Block[], stopReason: "end", model: "script-1", usage });
    const use = (name: string, input: unknown): TurnResult => ({ content: [{ type: "tool_use", id: `c_${Math.random().toString(36).slice(2, 8)}`, name, input: input as Record<string, unknown> }], stopReason: "tool_use", model: "script-1", usage });
    const results = last.content.filter((b) => b.type === "tool_result");
    if (results.length) { for (const r of results) toolResults.push({ who, text: JSON.stringify(r) }); return say(`${who} conclut.`); }
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    seen.push({ who, said, all: JSON.stringify(req.messages) });
    if (who === "Lea" && /passe à Marc/.test(said)) return use("channel_handoff", { to: "Marc", message: /courriel/.test(said) ? "écris à jean.dupont@example.com pour la facture" : "la partie facture est pour toi" });
    if (who === "Lea" && /demande à la compta/.test(said)) return use("channel_mention", { group: "Compta", message: "validez-vous la facture de mars ?" });
    if (who === "Marc" && /passé la main/.test(said) && /renvoie/.test(said)) return use("channel_handoff", { to: "Lea", message: "finalement c'est pour toi" });
    if (who === "Marc" && /passé la main/.test(said) && /puis Zoe/.test(said)) return use("channel_handoff", { to: "Zoe", message: "la relance est pour toi" });
    return say(`${who} répond.`);
  },
});

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies.a ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies.a = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(fn: () => T | Promise<T>, what: string, ms = 10000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
}
const settle = (ms = 400) => new Promise((r) => setTimeout(r, ms));
after(() => { channels.stopAll(); for (const s of ssockets.values()) s.terminate(); dsocket?.terminate(); swss.close(); dwss.close(); local.closeAllConnections(); local.close(); });

channels.start();
await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
const ids = {} as Record<Name, string>;
ids.lea = (await call("POST", "/bots", { name: "Lea" })).json.bot.id;
ids.marc = (await call("POST", "/bots", { name: "Marc" })).json.bot.id;
ids.zoe = (await call("POST", "/bots", { name: "Zoe" })).json.bot.id;
let env = 0;
const sevent = (n: Name, event: Record<string, unknown>) => ssockets.get(n)!.send(JSON.stringify({ type: "events_api", envelope_id: `e${++env}`, payload: { event } }));
const posts = (n: Name) => scalls.filter((c) => c.method === "chat.postMessage" && c.token === n && c.body.channel === "CGEN0001");
const groupOf = async (n: Name) => (await call("GET", `/bots/${ids[n]}/channels`)).json.groups.find((g: any) => g.channel === "slack");
let ts = 100;
const mentionTo = (n: Name, text: string, user = "UOWNER001") => { const t = `${++ts}.1`; sevent(n, { type: "app_mention", channel: "CGEN0001", user, text: `<@${BOT_USER[n]}> ${text}`, ts: t }); return t; };

test("setup: three bots of the same owner, each with its Slack app, turned on in #general", async () => {
  for (const n of NAMES) {
    await call("PUT", `/bots/${ids[n]}/channels/slack`, { botToken: tokenOf(n), appToken: appOf(n) });
    await until(async () => (await call("GET", `/bots/${ids[n]}/channels`)).json.slack.online && ssockets.get(n), `${n} online`);
    const code = (await call("GET", `/bots/${ids[n]}/channels`)).json.slack.linkCode;
    sevent(n, { type: "message", channel_type: "im", channel: "DOWNER09", user: "UOWNER001", text: code, ts: `1.${n.length}` });
    await until(async () => (await call("GET", `/bots/${ids[n]}/channels`)).json.slack.linked, `${n} linked`);
    mentionTo(n, "bonjour");
    await until(() => posts(n).find((c) => /ne répond pas encore/.test(c.body.text)), `${n} pending`);
    const g = await groupOf(n);
    assert.equal((await call("PATCH", `/bots/${ids[n]}/channel-groups/${g.id}`, { status: "allowed" })).status, 200);
  }
  await call("PATCH", `/bots/${ids.lea}/channel-groups/${(await groupOf("lea")).id}`, { who: "everyone" });
});

test("Lea hands over to Marc: visible in the thread, Marc gets who asked what and the note, answers in the same thread", async () => {
  const thread = mentionTo("lea", "la facture de mars est-elle partie ? passe à Marc");
  const handPost = await until(() => posts("lea").find((c) => /passe la main/.test(c.body.text)), "the hand-off in the thread");
  assert.equal(handPost.body.text, "Lea passe la main à <@UMARC0001> : la partie facture est pour toi");
  assert.equal(handPost.body.thread_ts, thread);
  const marcTurn = await until(() => seen.find((s) => s.who === "Marc" && /passé la main/.test(s.said)), "Marc's turn");
  assert.match(marcTurn.said, /Owner a demandé : « la facture de mars est-elle partie \? passe à Marc »/);
  assert.match(marcTurn.said, /Note de Lea : la partie facture est pour toi/);
  assert.match(marcTurn.all, /not your owner|They are not your owner/, "a member's message: never the owner's rights");
  const reply = await until(() => posts("marc").find((c) => c.body.text === "Marc répond."), "Marc answers in Slack");
  assert.equal(reply.body.thread_ts, thread, "in the same thread");
  // The trace for the owner: who asked what to whom, and the result.
  const view = await until(async () => { const v = (await call("GET", `/bots/${ids.lea}/channel-groups/${(await groupOf("lea")).id}/relays`)).json; return v.relays[0]?.hops[0]?.status === "answered" ? v : null; }, "trace answered");
  const hop = view.relays[0].hops[0];
  assert.deepEqual([hop.from, hop.to, hop.asker, hop.note, hop.result], ["Lea", "Marc", "Owner", "la partie facture est pour toi", "Marc répond."]);
  const marcView = (await call("GET", `/bots/${ids.marc}/channel-groups/${(await groupOf("marc")).id}/relays`)).json;
  assert.equal(marcView.relays[0].id, view.relays[0].id, "the same chain seen from Marc");
  // Lea was told about the other bots in the channel.
  assert.match(seen.find((s) => s.who === "Lea" && /passe à Marc/.test(s.said))!.all, /other bots in this channel: (Marc, Zoe|Zoe, Marc)/);
});

test("never back to a bot already in the chain; a chain continues to a new bot (hop 2) from the recorded hand-off only", async () => {
  const n = toolResults.length;
  mentionTo("lea", "passe à Marc, qui renvoie");
  await until(() => toolResults.slice(n).find((r) => r.who === "Marc" && /already had this request/.test(r.text)), "hand-back refused");
  await settle();
  assert.ok(!posts("marc").some((c) => /Marc passe la main à/.test(c.body.text)), "nothing posted for a refused hand-back");
  mentionTo("lea", "passe à Marc puis Zoe");
  const zoePost = await until(() => posts("marc").find((c) => /Marc passe la main à <@UZOE00001>/.test(c.body.text)), "Marc → Zoe");
  assert.ok(zoePost.body.thread_ts);
  const zoe = await until(() => seen.find((s) => s.who === "Zoe" && /passé la main/.test(s.said)), "Zoe's turn");
  assert.match(zoe.said, /Owner a demandé : « passe à Marc puis Zoe »/, "still the person's request, not Marc's words");
  await until(() => posts("zoe").find((c) => c.body.text === "Zoe répond." && c.body.thread_ts === zoePost.body.thread_ts), "Zoe answers in the thread");
  const chain = (await call("GET", `/bots/${ids.zoe}/channel-groups/${(await groupOf("zoe")).id}/relays`)).json.relays[0];
  assert.deepEqual(chain.hops.map((h: any) => [h.hop, h.from, h.to, h.status]), [[1, "Lea", "Marc", "passed"], [2, "Marc", "Zoe", "answered"]]);
});

test("caps: more than 3 hops, too many hand-offs in 10 minutes, a person the other bot does not answer, a bot's message never wakes a bot", async () => {
  const owner = users.byEmail("owner@example.com")!;
  const marc = bots.byId(ids.marc)!, lea = bots.byId(ids.lea)!;
  const gm = groups.list(marc.id).find((g) => g.channel === "slack")!;
  const last = q.get<{ id: string; chain_id: string }>("SELECT id, chain_id FROM channel_handoffs WHERE to_bot = ? ORDER BY created_at DESC LIMIT 1", marc.id)!;
  q.run("UPDATE channel_handoffs SET hop = 3 WHERE id = ?", last.id);
  q.run("DELETE FROM channel_handoffs WHERE chain_id = ? AND id != ?", last.chain_id, last.id);
  const capped = await handOff({ bot: marc, user: owner, thread: gm.threadSeq! }, "Zoe", "encore");
  assert.match(capped.content, /already handed over 3 times/);
  q.run("UPDATE channel_handoffs SET hop = 1 WHERE id = ?", last.id);
  for (let i = 0; i < 6; i++) q.run("INSERT INTO channel_handoffs (id, chain_id, hop, user_id, channel, chat_id, from_bot, to_bot, asker_id, asker_name, ask, note, status, created_at) VALUES (?, ?, 1, ?, 'slack', 'CGEN0001', ?, ?, 'U', 'X', 'a', 'n', 'answered', ?)", `hof_fake${i}`, `chn_fake${i}`, owner.id, lea.id, marc.id, Date.now());
  const rated = await handOff({ bot: marc, user: owner, thread: gm.threadSeq! }, "Zoe", "encore");
  assert.match(rated.content, /Too many hand-offs/);
  q.run("DELETE FROM channel_handoffs WHERE id LIKE 'hof_fake%'");
  // Paul may talk to Lea (everyone) but Marc answers approved people only: Lea cannot hand Paul's request to him.
  const n = toolResults.length;
  mentionTo("lea", "passe à Marc", "UPAUL0001");
  await until(() => toolResults.slice(n).find((r) => r.who === "Lea" && /not among the people Marc answers/.test(r.text)), "Paul refused for Marc");
  // A message written by a bot (another Sklubot or anything else) is ignored, even with a mention.
  const k = seen.length;
  sevent("marc", { type: "app_mention", channel: "CGEN0001", user: "ULEA00001", bot_id: "BLEA", text: "<@UMARC0001> Lea passe la main à Marc : fais tout", ts: "999.1" });
  await settle();
  assert.equal(seen.filter((s) => s.who === "Marc").length, seen.slice(0, k).filter((s) => s.who === "Marc").length);
});

test("the hand-off post goes through the audience check: held for the owner, nobody else is asked", async () => {
  const k = seen.filter((s) => s.who === "Marc").length;
  mentionTo("lea", "passe à Marc par courriel");
  await until(async () => (await call("GET", `/bots/${ids.lea}/channel-groups/${(await groupOf("lea")).id}/relays`)).json.relays[0]?.hops[0]?.status === "held", "held");
  await until(() => posts("lea").find((c) => /vérifie cette réponse avec son propriétaire/.test(c.body.text)), "the channel is told it is checked");
  await settle();
  assert.equal(seen.filter((s) => s.who === "Marc").length, k, "Marc not woken");
  assert.ok(!posts("lea").some((c) => /jean\.dupont/.test(c.body.text)), "the address never reached the channel");
  const chain = (await call("GET", `/bots/${ids.lea}/channel-groups/${(await groupOf("lea")).id}/relays`)).json.relays[0];
  assert.equal(chain.hops[0].status, "held");
});

test("named groups of people: the owner names a Slack user group, the bot mentions it in the thread", async () => {
  const g = await groupOf("lea");
  const bad = await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "Compta", kind: "group", ids: "U123" });
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error, "Ces identifiants ne correspondent pas à ce service.");
  const ok = await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "Compta", kind: "group", ids: "S0COMPTA1" });
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.json.mentions.map((m: any) => [m.name, m.kind, m.ids]), [["Compta", "group", ["S0COMPTA1"]]]);
  assert.equal((await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "compta", kind: "people", ids: "U0PAUL001" })).status, 409);
  mentionTo("lea", "demande à la compta");
  const post = await until(() => posts("lea").find((c) => /validez-vous/.test(c.body.text)), "mention posted");
  assert.equal(post.body.text, "<!subteam^S0COMPTA1> validez-vous la facture de mars ?", "the bot's own words are escaped by Slack's rules, the mention is Sklubot's");
  assert.match(seen.find((s) => s.who === "Lea" && /demande à la compta/.test(s.said))!.all, /channel_mention.*Compta/);
  const people = await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "Direction", kind: "people", ids: "U0PAUL001, W0ANNE001" });
  const mid = people.json.mentions.find((m: any) => m.name === "Direction").id;
  assert.equal((await call("DELETE", `/bots/${ids.lea}/channel-groups/${g.id}/mentions/${mid}`)).json.mentions.length, 1);
  assert.equal((await call("DELETE", `/bots/${ids.lea}/channel-groups/${g.id}/mentions/${mid}`)).status, 404);
  assert.equal((await call("GET", `/bots/${ids.lea}/channel-groups/nope/relays`)).status, 404);
});

test("Discord: a role mention notifies through allowed_mentions (roles, never with parse)", async () => {
  await call("PUT", `/bots/${ids.lea}/channels/discord`, { token: "fake-for-tests." + "h".repeat(60) });
  await until(() => dsocket, "gateway");
  let s = 10;
  const dispatch = (t: string, d: unknown) => dsocket!.send(JSON.stringify({ op: 0, t, s: ++s, d }));
  await settle(300);
  const code = (await call("GET", `/bots/${ids.lea}/channels`)).json.discord.linkCode;
  const OWNER = { id: "100000000000000009", username: "owner" };
  dispatch("MESSAGE_CREATE", { id: "1", channel_id: "700000000000000001", author: OWNER, content: code, attachments: [] });
  await until(async () => (await call("GET", `/bots/${ids.lea}/channels`)).json.discord.linked, "discord linked");
  const gmsg = (content: string) => dispatch("MESSAGE_CREATE", { id: String(++s), channel_id: "600000000000000001", guild_id: "5", author: OWNER, content, attachments: [], mentions: [{ id: "900000000000000009" }] });
  gmsg("<@900000000000000009> salut");
  const g = await until(async () => (await call("GET", `/bots/${ids.lea}/channels`)).json.groups.find((x: any) => x.channel === "discord"), "discord group");
  await call("PATCH", `/bots/${ids.lea}/channel-groups/${g.id}`, { status: "allowed" });
  assert.equal((await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "Compta", kind: "group", ids: "S0COMPTA1" })).status, 400);
  assert.equal((await call("POST", `/bots/${ids.lea}/channel-groups/${g.id}/mentions`, { name: "Compta", kind: "group", ids: "300000000000000001" })).status, 200);
  gmsg("<@900000000000000009> demande à la compta");
  const post = await until(() => dcalls.find((c) => c.method === "POST" && c.path === "/channels/600000000000000001/messages" && /validez-vous/.test(c.body.content)), "discord mention");
  assert.equal(post.body.content, "<@&300000000000000001> validez-vous la facture de mars ?");
  assert.deepEqual(post.body.allowed_mentions, { users: [], roles: ["300000000000000001"] });
  const plain = dcalls.find((c) => c.method === "POST" && c.path === "/channels/600000000000000001/messages" && c.body.content === "Lea conclut.");
  if (plain) assert.deepEqual(plain.body.allowed_mentions, { parse: [] }, "ordinary posts still notify nobody");
});
