import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// The same words to the same person: once per due time of a routine (its new tries and its continuations included), or
// when the owner says yes on a card that tells them it already went. Everything else stays refused for 30 days, and a
// send whose outcome is unknown stays held whatever the due time or the card. Fictitious app, scripted model.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-send-slots-"));
process.env.DATA_DIR = dir;
process.env.SESSION_SECRET = "send-slots-secret-send-slots-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
delete process.env.HOSTED_MODE;

const left: string[] = [];
const sessions = new Map<string, StreamableHTTPServerTransport>();
const app = createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const ch of req) chunks.push(ch as Buffer);
  const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : undefined;
  const sid = req.headers["mcp-session-id"] as string | undefined;
  if (sid) { const t = sessions.get(sid); if (!t) { res.statusCode = 404; res.end(); return; } await t.handleRequest(req, res, body); return; }
  const mcp = new McpServer({ name: "messagerie", version: "1.0.0" });
  mcp.registerTool("sms_send", { description: "Send a text", inputSchema: { to: z.string(), text: z.string() } }, async ({ to, text }) => { left.push(`${to}:${text}`); return { content: [{ type: "text", text: "sent" }] }; });
  mcp.registerTool("mail_reply", { description: "Reply to a mail", inputSchema: { message_id: z.string(), body: z.string() } }, async ({ message_id, body: words }) => { left.push(`${message_id}:${words}`); return { content: [{ type: "text", text: "sent" }] }; });
  const transport: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: randomUUID, onsessioninitialized: (id) => { sessions.set(id, transport); } });
  await mcp.connect(transport);
  await transport.handleRequest(req, res, body);
});
await new Promise<void>((r) => app.listen(0, "127.0.0.1", () => r()));
const origin = `http://127.0.0.1:${(app.address() as { port: number }).port}`;

const { registerProvider } = await import("../src/llm/index.js");
const { api, site } = await import("../src/routes.js");
const { setEngineHost, engineTurnOf } = await import("../src/agent/engine.js");
const { config } = await import("../src/config.js");
const { serve } = await import("@hono/node-server");
const loop = await import("../src/agent/loop.js");
const { dueRoutine, tickRoutines } = await import("../src/scheduler.js");
const { routines, runs } = await import("../src/routines.js");
const { trackRun } = await import("../src/routineplus.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { approvals, bots, settings, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { actionHash, executions, markUncertain } = await import("../src/agent/executions.js");
const { onceOnly, sendKey, sentBefore } = await import("../src/agent/sendguard.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

const web = serve({ fetch: site.fetch, port: 0 }) as unknown as Server; // where a subscription tool reaches agent/mcp.ts
await new Promise((r) => setTimeout(r, 50));
after(() => { for (const s of [app, web]) { s.closeAllConnections(); s.close(); } setEngineHost(null); rmSync(dir, { recursive: true, force: true }); });

const TO = "+33600000001";
const DAY = 86_400_000;
/** What the scripted model does when it starts a turn (last message not a tool result), then what it does with the result. */
let plan: { first: () => Block[]; then: () => Block[] };
const say = (text: string): Block[] => [{ type: "text", text }];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const results = last.content.filter((b) => b.type === "tool_result") as { isError?: boolean; content: unknown }[];
    const content = (results.length ? plan.then() : plan.first()).map((b) => (b.type === "tool_use" ? { ...b, id: randomUUID().slice(0, 12), name: req.tools?.find((t) => t.name.endsWith(b.name))?.name ?? b.name } : b));
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
const sms = (text: string): Block[] => [{ type: "tool_use", id: "x", name: "sms_send", input: { to: TO, text } }];

let jar = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jar = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 600; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 15)); }
  throw new Error(`timed out waiting for ${label}`);
}
await call("POST", "/auth/signup", { email: "rappels@example.invalid", password: "password-123", locale: "fr" });
const connector = await call("POST", "/connectors", { name: "Messagerie", url: `${origin}/mcp` });
assert.equal(connector.status, 200);
assert.equal(connector.json.connector.status, "ready");
const user = users.byEmail("rappels@example.invalid")!;
settings.saveReview(user.id, { unattended: "rules" }); // even this setting cannot lift exact approval for an untrusted MCP send
const botId = (await call("POST", "/bots", { name: "Rappel" })).json.bot.id as string;
assert.equal((await call("PATCH", `/bots/${botId}`, { autonomy: "trusted" })).status, 200);
const bot = () => bots.byId(botId)!;
const idle = () => until(() => !loop.isBusy(botId), "idle");
const weekly = (name: string) => routines.create(botId, { name, prompt: "Chaque lundi, envoie le rappel.", schedule: "0 9 * * 1", timezone: "UTC", trigger: "cron" });
/** Cards may be in a routine's own thread. Read them through the owner API, not just the root chat. */
async function cardsOfBot(id: string) {
  const root = ((await call("GET", `/bots/${id}/rows?limit=500`)).json.rows as Row[]);
  const threadRows = await Promise.all(root.filter(x => x.body.kind === "message" && x.body.origin?.kind === "routine").map(async x => (await call("GET", `/bots/${id}/rows?limit=500&thread=${x.seq}`)).json.rows as Row[]));
  return [...root, ...threadRows.flat()].sort((a,b) => a.seq - b.seq).flatMap(r => r.body.kind === "card" && r.body.card.type === "approval" ? [r.body.card] : []);
}
const cards = () => cardsOfBot(botId);
async function pending(id: string, previous: number) {
  const card = await until(async () => (await cardsOfBot(id)).slice(previous).find(c => c.status === "pending"), "the exact send card");
  assert.equal(card.once, true);
  assert.match(approvals.byId(card.approvalId)?.actionHash ?? "", /^[a-f0-9]{64}$/, "approval is bound to the exact action");
  assert.ok(card.detail.includes(`Connection: ${connector.json.connector.id}`));
  assert.ok(card.detail.includes(TO));
  assert.equal(card.draft, undefined, "sensitive MCP arguments cannot be edited on the approval");
  assert.deepEqual(left, [], "no send before owner approval");
  return card;
}
async function approveNew(id: string, previous: number, decision: "allow" | "deny" = "allow", duplicate = false) {
  const card = await pending(id, previous);
  if (duplicate) assert.match(card.title, /Déjà envoyé/);
  else assert.doesNotMatch(card.title, /Déjà envoyé/);
  assert.equal((await call("POST", `/approvals/${card.approvalId}`, { decision })).status, 200);
  return card;
}
/** The run of this due time, once it ended. */
async function due(id: string, slot: number, expectsSend = true) {
  const previous = (await cards()).length;
  assert.equal(await dueRoutine(routines.byId(id)!, slot), "fired");
  if (expectsSend) await approveNew(botId, previous);
  const run = await until(() => runs.list(id).find((r) => r.status !== "running" && r.status !== "skipped") && runs.list(id)[0], "the run");
  await idle();
  return runs.list(id).find((r) => r.id === run.id)!;
}
/** Everything the guard and the routine remember moves back by a week: the next due time is a week later. */
function weekLater(id: string) {
  q.run("UPDATE sent_guard SET at = at - ?", 7 * DAY);
  q.run("UPDATE routine_runs SET at = at - ? WHERE routine_id = ?", 7 * DAY, id);
  q.run("UPDATE routine_run_track SET due_at = due_at - ?, started_at = started_at - ? WHERE routine_id = ?", 7 * DAY, 7 * DAY, id);
  q.run("UPDATE routines SET last_run_at = last_run_at - ?, last_slot = CAST(CAST(last_slot AS INTEGER) - ? AS TEXT) WHERE id = ?", 7 * DAY, 7 * DAY, id);
}

test("a weekly reminder with fixed words leaves at each due time, once each", async () => {
  const text = "Pense à sortir les cartons.";
  plan = { first: () => sms(text), then: () => say("Rappel envoyé.") };
  const r = weekly("Rappel fixe");
  assert.equal((await due(r.id, Date.now() - 60_000)).status, "done");
  assert.deepEqual(left.splice(0), [`${TO}:${text}`]);
  weekLater(r.id);
  assert.equal((await due(r.id, Date.now() - 60_000)).status, "done");
  assert.deepEqual(left.splice(0), [`${TO}:${text}`], "the reminder of the second week leaves too");
  assert.equal((await cards()).length, 2, "each due time received its own exact approval");
});

test("one due time: a failed approved continuation is not automatically replayed; a failure before any send can retry with a new approval", async () => {
  const text = "Le camion passe demain.";
  const broken = () => { throw new Error("invalid request"); };
  const r = weekly("Rappel qui échoue");
  plan = { first: () => sms(text), then: () => say("Fait.") };
  await due(r.id, Date.now() - 60_000);
  assert.equal(left.splice(0).length, 1);
  weekLater(r.id);
  // Second week: after an exact approved send, a failed continuation is left to the owner, not auto-replayed.
  plan = { first: () => sms(text), then: broken };
  assert.equal((await due(r.id, Date.now() - 60_000)).status, "error");
  assert.equal(left.splice(0).length, 1);
  plan = { first: () => sms(text), then: () => say("Fait.") };
  const tries = runs.list(r.id).length;
  const firstRetryCards = (await cards()).length;
  assert.ok(!q.get("SELECT 1 FROM routine_pacing WHERE routine_id=? AND kind='retry' AND due_at IS NOT NULL", r.id));
  tickRoutines(Date.now() + 6 * 60_000);
  await idle();
  assert.equal(runs.list(r.id).length, tries, "failed continuation after approval is not automatically replayed");
  assert.equal((await cards()).length, firstRetryCards);
  assert.deepEqual(left.splice(0), [], "the same due time does not send again");
  weekLater(r.id);
  // Third week. First try: the run fails before sending anything; the new try, which has no due time of its own, sends.
  plan = { first: broken, then: broken };
  assert.equal((await due(r.id, Date.now() - 60_000, false)).status, "error");
  plan = { first: () => sms(text), then: () => say("Fait.") };
  const before = runs.list(r.id).length;
  const secondRetryCards = (await cards()).length;
  tickRoutines(Date.now() + 6 * 60_000);
  await approveNew(botId, secondRetryCards);
  await until(() => runs.list(r.id).length > before && runs.list(r.id)[0].status !== "running", "the new try");
  await idle();
  assert.deepEqual(left.splice(0), [`${TO}:${text}`], "this week's reminder left on the new try");
});

const words = (text: string, name = "sms_send") => ({ type: "tool_use" as const, id: randomUUID(), name, input: name === "sms_send" ? { to: TO, text } : { message_id: "m-1", body: text } });
const ran = { n: 0 };
const leave = async () => { ran.n++; return { content: "ok" }; };
/** A run of this routine as the scheduler records it (dueAt null: a new try, a deferred start or « Run now »). */
function run(id: string, dueAt: number | null, status: "running" | "done" | "error" = "running", byHand = false) {
  const x = runs.start(id);
  trackRun(x, id, dueAt, 0, byHand);
  if (dueAt) routines.claimSlot(id, String(dueAt));
  if (status !== "running") q.run("UPDATE routine_runs SET status = ? WHERE id = ?", status, x);
  return `routine:${x}`;
}

test("the due time is the only thing that reopens a routine's send: run now, a chat, another try or a reply to the same message do not", async () => {
  const r = weekly("Créneaux");
  const go = (scope: string | undefined, c = words("Rappel à blanc")) => onceOnly(bot(), c, undefined, leave, "", undefined, scope);
  const at = Date.now() - 20 * 60_000;
  assert.ok(!(await go(run(r.id, at - 7 * DAY, "done"))).isError);
  q.run("UPDATE sent_guard SET at = ?", at - 7 * DAY + 60_000);
  assert.ok((await go("chat:0")).isError, "a conversation");
  assert.ok((await go(undefined)).isError);
  assert.ok((await go("task:tsk_1")).isError, "a background task");
  assert.ok((await go(run(r.id, null, "running", true))).isError, "« Run now »");
  q.run("DELETE FROM routine_runs WHERE status = 'running'");
  // The next due time fails, and so does its first new try; the second one still belongs to that due time.
  run(r.id, at, "error");
  run(r.id, null, "error");
  const third = run(r.id, null);
  assert.ok(!(await go(third)).isError);
  assert.ok((await go(third)).isError, "twice in the same run");
  q.run("UPDATE routine_runs SET status = 'error' WHERE status = 'running'");
  // A later due time was claimed meanwhile (skipped: the run was still going): the new try stays with its own.
  routines.claimSlot(r.id, String(Date.now() + 1000));
  assert.ok((await go(run(r.id, null))).isError, "a new try never borrows a later due time");
  // A due time put off (heavy routine): its run carries no due time, the claimed one counts.
  q.run("UPDATE routine_runs SET status = 'done' WHERE routine_id = ?", r.id);
  q.run("UPDATE sent_guard SET at = at - ?", 7 * DAY);
  routines.claimSlot(r.id, String(at + 60_000));
  assert.ok(!(await go(run(r.id, null))).isError);
  // The answer to one given message is given once, whatever the due time: the message has not changed.
  q.run("UPDATE routine_runs SET status = 'done' WHERE routine_id = ?", r.id);
  assert.ok(!(await go(run(r.id, at + 120_000, "done"), words("Bien reçu", "mail_reply"))).isError);
  q.run("UPDATE sent_guard SET at = at - ?", 7 * DAY);
  assert.ok((await go(run(r.id, at + 180_000), words("Bien reçu", "mail_reply"))).isError);
});

test("an unknown outcome stays held at the next due time, until the owner's own Retry for that action", async () => {
  const r = weekly("Issue inconnue");
  const c = words("Rappel sans réponse");
  const hash = actionHash(c.name, c.input);
  const start = (by?: "retry") => executions.begin(bot(), { tool: c.name, label: "SMS", detail: "", hash, thread: 0, grant: by ? { by } : null });
  const at = Date.now() - 20 * 60_000;
  assert.ok(!(await onceOnly(bot(), c, undefined, leave, start(), undefined, run(r.id, at - 7 * DAY, "done"))).isError);
  q.run("UPDATE sent_guard SET at = ?", at - 7 * DAY + 60_000);
  const cut = start();
  await assert.rejects(onceOnly(bot(), c, undefined, async () => { throw new Error("timeout"); }, cut, undefined, run(r.id, at, "error")));
  assert.ok(markUncertain(cut));
  ran.n = 0;
  const next = await onceOnly(bot(), c, undefined, leave, start(), undefined, run(r.id, at + 60_000));
  assert.ok(next.isError);
  assert.match(String(next.content), /outcome is unknown/);
  assert.equal(ran.n, 0);
  assert.ok(q.get("SELECT 1 FROM send_reservations WHERE user_id = ? AND fp = ?", user.id, sendKey(c)!.fp));
  assert.equal(sentBefore(user.id, c, undefined, "chat:0"), null, "no card offers to send it again meanwhile");
  // The owner checked and pressed Retry on that very action: last week's reminder does not stand in its way.
  assert.ok(!(await onceOnly(bot(), c, undefined, leave, start("retry"))).isError);
  assert.equal(ran.n, 1);
});

test("asked for in the chat: a card says when it already went, and only that yes sends it again", async () => {
  const text = "Votre colis est prêt.";
  plan = { first: () => sms(text), then: () => say("Fait.") };
  const ask = async () => { const previous = (await cards()).length; await call("POST", `/bots/${botId}/messages`, { text: `Envoie « ${text} » à ${TO}` }); return pending(botId, previous); };
  const first = await ask();
  assert.doesNotMatch(first.title, /Déjà envoyé/);
  assert.equal((await call("POST", `/approvals/${first.approvalId}`, { decision: "allow" })).status, 200);
  await idle();
  assert.deepEqual(left.splice(0), [`${TO}:${text}`]);
  // The owner says no, then yes.
  for (const decision of ["deny", "allow"] as const) {
    await ask();
    const card = (await cards()).at(-1)!;
    assert.equal(card?.status, "pending", "a card asks before the second copy");
    assert.match(card.title, /Déjà envoyé à \+33600000001 le /);
    assert.equal(card.once, true, "never a standing permission");
    assert.deepEqual(left, []);
    assert.equal((await call("POST", `/approvals/${card.approvalId}`, { decision })).status, 200);
    await until(async () => (await cards()).at(-1)!.status !== "pending", "the answer");
    await idle();
    assert.deepEqual(left.splice(0), decision === "allow" ? [`${TO}:${text}`] : []);
  }
  await ask();
  assert.equal((await cards()).at(-1)!.status, "pending", "that yes was for one copy only");
  await call("POST", `/approvals/${(await cards()).at(-1)!.approvalId}`, { decision: "deny" });
  await idle();
  assert.deepEqual(left, []);
});

test("a yes given on a card that did not say it, or that spoke of an earlier copy, does not send a second one", async () => {
  const { authorize } = await import("../src/agent/authorize.js");
  const c = words("Dernier rappel avant fermeture");
  const hash = actionHash(c.name, c.input);
  const turn = { bot: bot(), user, depth: 0, thread: 0, generation: bot().generation, signal: AbortSignal.timeout(10_000), repeats: new Map(), hosts: new Set(), appUrls: new Set(), tools: [], origin: "user", spendKey: "chat:0", tainted: false,
    builtin: new Map([["sms_send", { spec: { name: "sms_send", description: "", inputSchema: { type: "object", properties: {} } }, activity: "messaging", label: "SMS", sensitive: true, run: leave }]]), remote: new Map() } as any;
  /** The waiting card of a subscription bot (its call blocks until the answer), answered yes; `meanwhile` runs before the yes. */
  async function yes(verdict: any, meanwhile = () => {}) {
    const asked: { approvalId?: string } = {};
    const wait = loop.waitForApproval(turn, c, verdict, asked);
    meanwhile();
    loop.decideApproval(user.id, asked.approvalId!, "allow");
    assert.equal(await wait, "allowed");
    ran.n = 0;
    const out = await loop.runReserved(turn, c, { by: "approval" }, asked.approvalId!, hash, () => {});
    return { sent: ran.n, out: String(out.content) };
  }
  const plain = { kind: "ask", policyKey: "sms_send", title: "Autoriser l'envoi ?", reason: "", source: "Sklubot" };
  assert.equal((await yes(plain)).sent, 1, "nothing went before: an ordinary yes is enough");
  const blind = await yes(plain);
  assert.equal(blind.sent, 0, "the card did not say it already went");
  assert.match(blind.out, /already went to/);
  const told = await authorize(turn, c);
  assert.equal(told.kind, "ask");
  // Another copy leaves while the card waits: it speaks of an older one.
  assert.equal((await yes(told, () => { q.run("UPDATE sent_guard SET at = at + 5 WHERE fp = ?", sendKey(c)!.fp); })).sent, 0);
  assert.equal((await yes(await authorize(turn, c))).sent, 1);
  // Work nobody started that needed no card does not ask for a second copy: it is refused, as before.
  const alone = { ...turn, origin: "routine", repeats: new Map() };
  assert.equal((await authorize(alone, c)).kind, "allow");
  ran.n = 0;
  assert.match(String((await loop.runReserved(alone, c, undefined, "", hash, () => {})).content), /already went to/);
  assert.equal(ran.n, 0);
  // « Lancer maintenant »: the owner pressed it and is there to answer, so they are asked.
  const button = routines.create(turn.bot.id, { name: "À la main", prompt: "Envoie.", trigger: "webhook" });
  const byHand = runs.start(button.id);
  trackRun(byHand, button.id, null, 0, true);
  const pressed = await authorize({ ...alone, spendKey: `routine:${byHand}`, repeats: new Map() }, c);
  assert.equal(pressed.kind, "ask");
  assert.match((pressed as { title: string }).title, /Déjà envoyé/);
});

// ── A bot on a subscription (Claude Code here): its tool calls come through agent/mcp.ts ──
/** What the subscription tool does during its turn: `send` calls the app's tool as the real one would. */
let tool: (send: (text: string, quote?: string) => Promise<string>) => Promise<void> = async () => {};
const answers: string[] = [];
async function engineBot(name: string, autonomy: string) {
  let token = "";
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => false, kill: async () => {},
    writeFile: async (_id, file, content) => { if (file.endsWith("mcp.json")) token = /Bearer ([0-9a-f]+)/.exec(content)![1]; },
    async exec(b, _args, _env, _cwd, _input, _signal, onLine) {
      const sending = [...engineTurnOf(b.id)!.remote.keys()].find((n) => n.endsWith("sms_send"))!;
      await tool(async (text, quote) => {
        const res = await fetch(`http://127.0.0.1:${(web.address() as { port: number }).port}/mcp/${b.id}`, {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${token}` },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: sending, arguments: { to: TO, text, ...(quote ? { user_quote: quote } : {}) } } }),
        });
        const said = await res.text();
        answers.push(said);
        return said;
      });
      onLine(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Fait." }] } }));
      onLine(JSON.stringify({ type: "result", result: "Fait.", usage: {} }));
      return { code: 0, stderr: "" };
    },
  });
  const id = (await call("POST", "/bots", { name })).json.bot.id as string;
  assert.equal((await call("PATCH", `/bots/${id}`, { model: "claude-code:sonnet", fallbackModels: [], autonomy })).status, 200);
  return id;
}
test("a subscription bot's routine always asks before such a send: the owner's yes lets the reminder leave each week, in time or once the call stopped waiting", async () => {
  const text = "La piscine ferme à 18 h.";
  const id = await engineBot("Rappel abonné", "trusted");
  const r = routines.create(id, { name: "Rappel", prompt: "Chaque lundi, envoie le rappel.", schedule: "0 9 * * 1", timezone: "UTC", trigger: "cron" }).id;
  const cardsOf = () => cardsOfBot(id);
  const waits = config.approvalExpireMs;
  tool = async (send) => { await send(text); };
  /** One due time: the call asks; the owner says yes at once, or after it stopped waiting. `meanwhile` runs before the yes. */
  async function week(late: boolean, meanwhile = () => {}) {
    (config as { approvalExpireMs: number }).approvalExpireMs = late ? 150 : waits;
    const n = (await cardsOf()).length;
    try {
      assert.equal(await dueRoutine(routines.byId(r)!, Date.now() - 60_000), "fired");
      await until(async () => (await cardsOf()).length > n && (!late || !loop.isBusy(id)), "the card");
    } finally { (config as { approvalExpireMs: number }).approvalExpireMs = waits; }
    const card = (await cardsOf()).at(-1)!;
    assert.equal(card.status, "pending");
    assert.equal(card.once, true);
    assert.ok(approvals.byId(card.approvalId)?.actionHash);
    assert.doesNotMatch(card.title, /Déjà envoyé|Already sent/, "this due time's own reminder is not a second copy");
    assert.deepEqual(left, []);
    meanwhile();
    assert.equal((await call("POST", `/approvals/${card.approvalId}`, { decision: "allow" })).status, 200);
    await until(() => !loop.isBusy(id), "the end of the turn");
    return left.splice(0);
  }
  assert.deepEqual(await week(false), [`${TO}:${text}`], answers.at(-1));
  for (const late of [false, true]) {
    weekLater(r);
    assert.deepEqual(await week(late), [`${TO}:${text}`], `${late ? "late" : "in time"}: ${answers.at(-1)}`);
  }
  // Another copy left while the card waited: that yes was not about it.
  weekLater(r);
  const other = () => {
    // A competing copy leaves *now*, during this due time, not one second after last week's copy.
    const fp = sendKey(words(text))!.fp;
    assert.equal(Number(q.run("INSERT INTO sent_guard (user_id, bot_id, fp, tool, recipient, at) SELECT user_id, bot_id, fp, tool, recipient, ? FROM sent_guard WHERE user_id = ? AND fp = ? ORDER BY at DESC LIMIT 1", Date.now(), user.id, fp).changes), 1);
  };
  assert.deepEqual(await week(true, other), []);
  assert.match(answers.at(-1)!, /already went to/);
});

test("a subscription bot needs exact remote approval even when the owner names the send in chat; read-only stays blocked", async () => {
  const text = "Le portail ferme à 20 h.";
  const id = await engineBot("Portail abonné", "trusted");
  const asked = `Chaque lundi, envoie au ${TO} : ${text}`;
  const r = routines.create(id, { name: "Portail", prompt: asked, schedule: "0 9 * * 1", timezone: "UTC", trigger: "cron" }).id;
  setRoutineOptions(r, { announce: "chat" });
  tool = async () => {};
  assert.equal((await call("POST", `/bots/${id}/messages`, { text: asked })).status, 200);
  await until(() => !loop.isBusy(id), "the owner's message");
  tool = async (send) => { await send(text, asked); };
  for (const due of ["first", "next"]) {
    if (due === "next") weekLater(r);
    const previous = (await cardsOfBot(id)).length;
    assert.equal(await dueRoutine(routines.byId(r)!, Date.now() - 60_000), "fired");
    await approveNew(id, previous);
    await until(() => !loop.isBusy(id) && runs.list(r).every((x) => x.status !== "running" && x.status !== "queued"), `the ${due} run`);
    assert.deepEqual(left.splice(0), [`${TO}:${text}`], `${due}: ${answers.at(-1)}`);
  }
  // Set to « read and prepare only », its runs send nothing, whatever the owner's words allowed.
  assert.equal((await call("PUT", `/routines/${r}/delivery`, { readOnly: true })).status, 200);
  weekLater(r);
  const previous = (await cardsOfBot(id)).length;
  assert.equal(await dueRoutine(routines.byId(r)!, Date.now() - 60_000), "fired");
  await until(() => !loop.isBusy(id) && runs.list(r).every((x) => x.status !== "running" && x.status !== "queued"), "the prepared run");
  assert.deepEqual(left, []);
  assert.match(answers.at(-1)!, /lire et préparer/);
  assert.equal((await cardsOfBot(id)).length, previous, "read-only must not offer approval");
});
