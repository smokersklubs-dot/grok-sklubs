// One life of the server for test/approval-restart.test.ts: same database, one process per phase, scripted model, a
// fictitious app served by the test. Prints "RESULT {json}", or kills itself at the exact moment the test asks for.
process.env.SESSION_SECRET = "cut-approval-secret-cut-approval-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";

import type { Block, LlmProvider, TurnRequest, TurnResult } from "../../src/llm/types.js";
import type { Row } from "../../src/shared.js";
const [phase, where, origin] = process.argv.slice(2);
const { registerProvider } = await import("../../src/llm/index.js");
const { api } = await import("../../src/routes.js");
const loop = await import("../../src/agent/loop.js");
const { sweepUncertain } = await import("../../src/agent/executions.js");
const { activeTurns, approvals, bots, paused, users } = await import("../../src/store.js");
const { q } = await import("../../src/db.js");

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const asked: string[] = [];
const provider: LlmProvider = {
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    // Like the real APIs: a tool call must be followed by its result, and a result must follow its call.
    req.messages.forEach((m, i) => {
      const uses = m.content.filter((b) => b.type === "tool_use").map((b) => (b as { id: string }).id);
      const next = req.messages[i + 1]?.content.filter((b) => b.type === "tool_result").map((b) => (b as { toolUseId: string }).toolUseId) ?? [];
      if (m.role === "assistant" && uses.join() !== next.join()) throw new Error(`broken transcript: calls ${uses} then results ${next}`);
    });
    const last = req.messages[req.messages.length - 1];
    const said = last.content.map((b) => (b.type === "text" ? b.text : b.type === "tool_result" ? JSON.stringify(b.content) : "")).join("\n");
    asked.push(said);
    const tool = req.tools?.find((t) => t.name.includes("publish_note"))?.name;
    const content: Block[] = /publie la note/.test(said) && tool
      ? [{ type: "tool_use", id: "call_a", name: tool, input: { text: "un" } }, { type: "tool_use", id: "call_b", name: tool, input: { text: "deux" } }]
      : [{ type: "text", text: `Lu : ${said.slice(-60)}` }];
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: req.model, usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
};
registerProvider(provider);

let jar = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jar = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 600; i++) { const v = await probe(); if (v) return v; await sleep(20); }
  throw new Error(`timed out waiting for ${label}`);
}
const rowsOf = async (id: string, thread = 0): Promise<Row[]> => (await call("GET", `/bots/${id}/rows?limit=500${thread ? `&thread=${thread}` : ""}`)).json.rows;
const die = () => { process.kill(process.pid, "SIGKILL"); return new Promise<never>(() => {}); };
const cardIn = (list: Row[]) => list.flatMap((r) => (r.body.kind === "card" && r.body.card.type === "approval" ? [r.body.card] : [])).at(-1);

if (phase === "setup") {
  await call("POST", "/auth/signup", { email: "coupure@example.invalid", password: "password-123", locale: "fr" });
  await call("POST", "/connectors", { name: "Carnet", url: `${origin}/mcp` });
  const bot = (await call("POST", "/bots", { name: "Coupé" })).json.bot;
  let thread = 0;
  if (where === "thread") {
    await call("POST", `/bots/${bot.id}/messages`, { text: "bonjour" });
    thread = (await until(async () => (await rowsOf(bot.id)).find((r) => r.body.kind === "message" && r.body.role === "assistant" && !r.body.streaming), "a message to answer")).seq;
    await until(() => !loop.isBusy(bot.id), "idle");
  }
  await call("POST", `/bots/${bot.id}/messages`, { text: "publie la note", ...(thread ? { thread } : {}) });
  const card = await until(async () => { const c = cardIn(await rowsOf(bot.id, thread)); return c?.status === "pending" && c; }, "the approval card");
  await until(() => !loop.isBusy(bot.id), "the turn to wait");
  await call("POST", `/bots/${bot.id}/messages`, { text: "et ensuite, ça va ?", ...(thread ? { thread } : {}) }); // kept behind the card
  await until(() => q.get("SELECT 1 FROM bot_queue WHERE bot_id = ? AND status = 'deferred'", bot.id), "the message kept behind the card");
  console.log(`RESULT ${JSON.stringify({ bot: bot.id, thread, approval: card.approvalId, cookie: jar })}`);
  process.exit(0);
}

const { bot: botId, thread, approval, cookie } = JSON.parse(process.argv[5]) as { bot: string; thread: number; approval: string; cookie: string };
jar = cookie;
const user = users.byId(bots.byId(botId)!.userId)!;
const atCalls = async (n: number) => until(async () => (await (await fetch(`${origin}/calls`)).json() as string[]).length >= n, `${n} call(s) of the app`);

if (phase === "cut-before") { // the owner says yes, the server dies before the work starts again
  loop.decideApproval(user.id, approval, "allow");
  await die();
}
if (phase === "cut-starting") { // … or just after the turn is back, before the approved action
  loop.decideApproval(user.id, approval, "allow");
  while (!activeTurns.leftover().length) await new Promise((r) => setImmediate(r));
  if (approvals.byId(approval)!.consumedAt) throw new Error("too late: the action had started");
  await die();
}
if (phase === "cut-during") { // … or while the approved action runs
  loop.decideApproval(user.id, approval, "allow");
  await atCalls(1);
  await die();
}

if (phase === "as-before" || phase === "on-a-cap") { // the state an earlier version left after its own restart: no turn under way, nothing in the queue
  q.run("DELETE FROM active_turns WHERE bot_id = ?", botId);
  q.run("UPDATE bot_queue SET status = 'done' WHERE bot_id = ? AND status = 'running'", botId);
}
if (phase === "on-a-cap") // … or the work is set aside on the card of a usage cap (usagecaps.ts capCard)
  q.run("INSERT INTO usage_cap_stops (id, user_id, card_bot_id, cap_key, period_key, generation, held, created_at) VALUES ('cap_1', ?, ?, 'all', 'x', ?, ?, 1)", user.id, botId, bots.byId(botId)!.generation, JSON.stringify([{ botId, trigger: { kind: "resume" } }]));

// The next life: what index.ts does at start, then what the owner sees.
if (phase === "restart") {
  sweepUncertain();
  loop.recoverInterruptedTurns();
  loop.expireOrphanApprovals();
  await sleep(700);
  await until(() => !loop.isBusy(botId), "idle");
}
if (phase === "continue") {
  const notice = (await rowsOf(botId, thread)).filter((r) => r.body.kind === "notice" && r.body.action?.kind === "continue").at(-1);
  await call("POST", `/bots/${botId}/rows/${notice?.seq}/continue`);
  await sleep(300);
  await until(() => !loop.isBusy(botId), "idle");
}
const list = await rowsOf(botId, thread);
console.log(`RESULT ${JSON.stringify({
  asked,
  paused: paused.lanes(botId).length,
  kept: q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_queue WHERE bot_id = ? AND status = 'deferred'", botId)!.n,
  card: cardIn(list),
  steps: list.flatMap((r) => (r.body.kind === "step" ? [r.body.status] : [])),
  notices: list.flatMap((r) => (r.body.kind === "notice" ? [{ text: r.body.text, action: r.body.action ?? null }] : [])),
  unsure: list.filter((r) => r.body.kind === "card" && r.body.card.type === "uncertain").length,
  replies: list.flatMap((r) => (r.body.kind === "message" && r.body.role === "assistant" ? [r.body.text] : [])),
})}`);
process.exit(0);
