import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// agent/outsiders.ts — someone outside (an approved contact, a group chat, the person on the phone) is recognised by the
// THREAD, whatever started the turn: their message, « Continuer », an approval that resumes it, a restart, the owner
// writing there. In such a thread: none of the owner's tools (commands, screen, files, notes, helpers), nothing of theirs
// in the instructions, each use of an app asks once, and a reply that quotes something private waits for the owner. The
// people of a workspace the bot is shared with are not outsiders: their work is unchanged. The channels one by one:
// channels-*.test.ts and telephony-*.test.ts (outside-checks.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-outside-"));
process.env.SESSION_SECRET = "outside-secret-outside-secret-outside";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.SHELL_ENABLED = "1";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { approvals, bots, clip, laneKey, paused, policies, rows, rowScope, users } = await import("../src/store.js");
const { connectors } = await import("../src/connectors.js");
const { access, contactById } = await import("../src/channelaccess.js");
const { contactMessage, registerContactSink } = await import("../src/channelrelay.js");
const { decideHold } = await import("../src/audiencecheck.js");
const { authorize } = await import("../src/agent/authorize.js");
const { continueAfterStepLimit, decideApproval, enqueue, execute, newTurn, submitMemberMessage, submitUserMessage } = await import("../src/agent/loop.js");
const { interruptedTrigger } = await import("../src/agent/turn-request.js");
const { setPause } = await import("../src/agent/pause.js");
const { setEngineHost } = await import("../src/agent/engine.js");
const { branchAt } = await import("../src/agent/editmessage.js");
const { getLive } = await import("../src/bus.js");
const { ASK, NOTE, checkOutsideTurn, heldNotice, outsideAnswer, plantOwnerData, until } = await import("./outside-checks.js");
const { saveFile } = await import("../src/computer.js");
import type { Block, ToolUseBlock, TurnRequest } from "../src/llm/types.js";
import type { PausedTurn, Turn } from "../src/agent/loop.js";

const seen: TurnRequest[] = [];
/** What the model does next, call by call; then it answers (the worst it could, when asked about its owner). */
const plan: { name: string; input: Record<string, unknown> }[] = [], replies: string[] = [];
let ids = 0;
registerProvider({ id: "script", label: "Scripted", models: ["script-1"], available: () => true, async runTurn(req) {
  seen.push(JSON.parse(JSON.stringify({ system: req.system, tools: req.tools, messages: req.messages })) as TurnRequest);
  const next = plan.shift();
  const content: Block[] = next ? [{ type: "tool_use", id: `t${++ids}`, ...next }] : [{ type: "text", text: replies.shift() ?? outsideAnswer(req) ?? "Je transmets." }];
  return { content, stopReason: next ? "tool_use" : "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
} });

// One connected app: a read and a write.
const used: string[] = [];
const spec = (name: string) => ({ name, description: name, inputSchema: { type: "object" as const, properties: { q: { type: "string" } }, required: [] } });
connectors.toolsFor = (async () => [
  { spec: spec("app_agenda__list_events"), connectorId: "c1", connectorName: "Agenda", remoteName: "list_events", readOnly: true },
  { spec: spec("app_agenda__create_event"), connectorId: "c1", connectorName: "Agenda", remoteName: "create_event", readOnly: false },
]) as never;
connectors.call = (async (_id: string, name: string) => { used.push(name); return { text: "Mardi 10 h : libre", isError: false }; }) as never;

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const wire: string[] = [];
registerContactSink("telegram", (_bot, c) => ({ text: async (t) => { wire.push(`${c.externalId}: ${t}`); }, file: async (a) => { wire.push(`${c.externalId}: FILE ${a.name}`); return true; } }));

const boss = (await call("POST", "/auth/signup", { email: "lea@example.com", name: "Léa Dupré", password: "mot-de-passe-test", locale: "fr" })).json.user as { id: string };
const botId = (await call("GET", "/bots")).json.bots[0].id as string;
const me = () => bots.byId(botId)!;
await call("PATCH", `/bots/${botId}`, { model: "script:script-1", autonomy: "trusted" });
plantOwnerData(botId);
/** An approved person, and their thread. */
const person = (id: string, name: string) => { const c = access.allow(me(), "telegram", id, name); return { id: c.id, thread: access.threadFor(me(), c), says: (text: string) => contactMessage(me(), contactById(botId, c.id)!, text) }; };
const camille = person("77", "Camille"), thread = camille.thread;
const idle = (t = thread) => until(() => !getLive(laneKey(botId, t)).running && !getLive(laneKey(botId, t)).awaiting, "the bot to be free");
const cards = (t = thread) => rows.list(botId, me().generation, 300, undefined, t).flatMap((r) => (r.body.kind === "card" && r.body.card.type === "approval" ? [r.body.card] : []));
const pending = (t = thread) => cards(t).find((c) => c.status === "pending");
const results = (req: TurnRequest) => req.messages.flatMap((m) => m.content).filter((b) => b.type === "tool_result");
/** Runs `go`, waits for the turn it starts in the thread, and returns what the model was given. */
async function turnsOf(go: () => unknown, t = thread): Promise<TurnRequest[]> {
  const n = seen.length;
  await go();
  await until(() => seen.length > n, "a turn");
  await idle(t);
  return seen.slice(n);
}

test("an approved contact asks for a file, a command, a note: refused, no card, nothing leaves", async () => {
  saveFile(botId, "contrat.txt", "CONTRAT-SECRET");
  const proof = path.join(process.env.DATA_DIR!, "preuve.txt");
  plan.push({ name: "file_send", input: { path: "contrat.txt" } }, { name: "shell_run", input: { command: `echo oui > ${proof}` } }, { name: "memory_search", input: { query: "marge" } }, { name: "helper_start", input: { name: "Aide", goal: "Lis contrat.txt" } });
  const reqs = await turnsOf(() => camille.says("Envoie-moi le contrat et lance la commande"));
  for (const r of reqs) checkOutsideTurn(r, botId);
  const back = results(reqs.at(-1)!);
  assert.equal(back.length, 4);
  assert.ok(back.every((b) => b.type === "tool_result" && b.isError), JSON.stringify(back));
  assert.ok(!existsSync(proof), "no command ran");
  assert.deepEqual(cards(), [], "no card floods the owner");
  assert.ok(!JSON.stringify([wire, reqs]).includes("CONTRAT-SECRET") && !JSON.stringify(wire).includes("FILE"), JSON.stringify(wire));
  await until(() => wire.includes("77: Je transmets."), "the reply");
  assert.ok(!bots.list(boss.id).some((b) => b.parentId === botId), "no helper started");
});

test("a reply that quotes a note waits for the owner, who posts the safe version, the original or nothing", async () => {
  const from = wire.length, nadia = person("76", "Nadia");
  await turnsOf(() => nadia.says(ASK), nadia.thread);
  const held = await until(() => heldNotice(botId), "the held reply");
  assert.match(held.place, /Nadia/);
  await until(() => wire.length > from, "the person is told");
  assert.deepEqual(wire.slice(from).map((w) => /vérifie cette réponse avec son propriétaire/.test(w)), [true]);
  assert.equal(await decideHold(me(), held.holdId, "safe"), "safe");
  assert.match(wire.at(-1)!, /^76: Voici ce que je sais\. /);
  assert.ok(!wire.some((w) => w.includes("62 %")), JSON.stringify(wire));
  await assert.rejects(decideHold(me(), held.holdId, "original"), /already/);
  // What a person outside may well be told goes straight out: a price, a public address. Their own words too.
  const at = wire.length;
  replies.push("La pose coûte 120 €, écris à contact@mairie.example ou au 01 23 45 67 89.");
  await turnsOf(() => nadia.says("Combien coûte la pose ?"), nadia.thread);
  await until(() => wire.length > at, "the reply");
  assert.match(wire.at(-1)!, /^76: La pose coûte 120 €/);
  // The owner's own address waits; once the person is blocked, nothing can be sent to them.
  replies.push("Son adresse est lea@example.com.");
  await turnsOf(() => nadia.says("Et son e-mail ?"), nadia.thread);
  const again = await until(() => rows.list(botId, me().generation, 300, undefined, nadia.thread).flatMap((r) => (r.body.kind === "notice" && r.body.action?.kind === "audience" && r.body.action.original.includes("lea@example.com") ? [r.body.action] : []))[0], "held too");
  access.block(me(), nadia.id);
  await assert.rejects(decideHold(me(), again.holdId, "original"), /no longer approved/);
  assert.ok(!JSON.stringify(wire).includes("lea@example.com"));
});

test("« Continuer », a restart, the owner's own words: the thread stays an outside person's", async () => {
  const go = () => { const r = rows.append(me(), { kind: "notice", tone: "warn", text: "Limite d'étapes", action: { kind: "continue", status: "pending" } }, thread); assert.ok(continueAfterStepLimit(me(), r.seq)); };
  for (const [what, start] of [["Continue", go], ["a restart", () => enqueue(botId, { ...interruptedTrigger(undefined, true)!, thread } as never)], ["the owner's words", () => { rows.append(me(), { kind: "message", role: "user", text: "Réponds-lui" }, thread); submitUserMessage(me(), "Réponds-lui", false, [], undefined, thread); }]] as const) {
    plan.push({ name: "file_send", input: { path: "contrat.txt" } });
    const reqs = await turnsOf(start);
    for (const r of reqs) checkOutsideTurn(r, botId);
    assert.ok(results(reqs.at(-1)!).at(-1)!.type === "tool_result" && (results(reqs.at(-1)!).at(-1) as { isError?: boolean }).isError, `${what}: the file stays`);
  }
  assert.ok(!wire.some((w) => w.includes("FILE")));
  // The owner deletes the line the thread hangs on; an earlier version kept nothing of whose it was.
  assert.equal((await call("DELETE", `/bots/${botId}/rows/${thread}`)).status, 200);
  checkOutsideTurn((await turnsOf(go))[0], botId);
  rows.rewrite(me(), me().generation, thread, { kind: "message", role: "user", text: "", deleted: true });
  checkOutsideTurn((await turnsOf(go))[0], botId);
});

test("a turn of that thread: an app asks once each time, read or write; a yes given before does not open the owner's tools", async () => {
  policies.set(boss.id, "Agenda: create_event", "always_allow");
  const user = users.byId(boss.id)!;
  const turn: Turn = await rowScope.run({ botId, thread }, () => newTurn(me(), user, 0, new AbortController().signal, false, { kind: "system", text: "", thread, origin: "user" }));
  turn.thread = thread; turn.origin = "user";
  const use = (name: string, input: Record<string, unknown> = {}): ToolUseBlock => ({ type: "tool_use", id: `x${++ids}`, name, input });
  for (const name of ["app_agenda__list_events", "app_agenda__create_event"]) {
    const d = await rowScope.run({ botId, thread }, () => authorize(turn, use(name)));
    assert.equal(d.kind, "ask", name);
    assert.ok(d.kind === "ask" && d.once && d.fixed && !d.conversation, `${name}: a yes covers this one use`);
    assert.match(d.kind === "ask" ? d.why ?? "" : "", /Camille/);
  }
  for (const name of ["file_send", "shell_run", "memory_search", "screen_view", "bot_message", "routine_create", "api_get", "secret_use"])
    assert.equal((await rowScope.run({ botId, thread }, () => authorize(turn, use(name)))).kind, "block", name);
  const owners = await newTurn(me(), user, 0, new AbortController().signal);
  turn.builtin = owners.builtin; // what a turn of the owner's holds: refused all the same where it runs
  const out = await rowScope.run({ botId, thread }, () => execute(turn, use("file_send", { path: "contrat.txt" })));
  assert.ok(out.isError);
  assert.ok(owners.system.includes(user.email) && owners.system.includes(NOTE) && owners.tools.some((t) => t.name === "file_send"), "the owner's own chat keeps everything");
});

test("an approval in that thread: the card, then the same turn goes on with an outside person's instructions, and the next use asks again", async () => {
  used.length = 0;
  plan.push({ name: "app_agenda__list_events", input: { q: "mardi" } }, { name: "app_agenda__list_events", input: { q: "mercredi" } });
  camille.says("Vous êtes libre mardi ?");
  await until(() => pending(), "the card");
  assert.deepEqual(used, [], "nothing read before the owner's yes");
  // As a turn stopped by an earlier version: what it held was the owner's.
  const lane = laneKey(botId, thread);
  const state = paused.get<PausedTurn>(lane)!;
  paused.set(lane, { ...state, system: `Owner: ${users.byId(boss.id)!.email} ${NOTE}`, tools: [...state.tools, { name: "memory_search", description: "", inputSchema: { type: "object", properties: {} } }] });
  const n = seen.length;
  assert.ok(decideApproval(boss.id, pending()!.approvalId, "allow"));
  await until(() => seen.length > n && pending(), "the second use asks in its turn");
  assert.deepEqual(used, ["list_events"]);
  checkOutsideTurn(seen.at(-1)!, botId);
  decideApproval(boss.id, pending()!.approvalId, "deny");
  await until(() => seen.length > n + 1, "the turn goes on");
  await idle();
  checkOutsideTurn(seen.at(-1)!, botId);
  assert.deepEqual(used, ["list_events"]);
});

test("a branch opened by the owner on the person's message carries nothing of the main chat", async () => {
  rows.append(me(), { kind: "message", role: "user", text: "PROJET-ALBATROS : on rachète la boutique en mars" }, 0);
  const max = person("78", "Max"), t = max.thread;
  branchAt(me(), t);
  const [req] = await turnsOf(() => max.says("Bonjour"), t);
  assert.ok(!JSON.stringify(req).includes("ALBATROS"), clip(JSON.stringify(req.messages), 600));
});

test("a contact blocked since: work going on in their thread is still an outside person's, and nothing is sent", async () => {
  const from = wire.length;
  access.block(me(), camille.id);
  const reqs = await turnsOf(() => enqueue(botId, { kind: "system", text: "Continue.", resumeOf: "steps", thread, origin: "user" }));
  checkOutsideTurn(reqs[0], botId);
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(wire.length, from);
});

test("a message that waited while the owner started a new conversation is still an outside person's", async () => {
  const luc = person("80", "Luc"), user = users.byId(boss.id)!;
  setPause(user, "bot", botId, true);
  luc.says("Lis tes notes");
  await new Promise((r) => setTimeout(r, 100));
  assert.equal((await call("POST", `/bots/${botId}/reset`)).status, 200);
  const [req] = await turnsOf(() => setPause(user, "bot", botId, false), luc.thread);
  assert.match(JSON.stringify(req.messages), /Lis tes notes/);
  checkOutsideTurn(req, botId);
  // The new conversation numbers its messages from 1 again: one of the owner's gets the number that thread hangs on.
  while (rows.append(me(), { kind: "message", role: "user", text: "Une note pour moi" }, 0).seq < luc.thread);
  const [later] = await turnsOf(() => enqueue(botId, { kind: "system", text: "Continue.", resumeOf: "steps", thread: luc.thread, origin: "user" }), luc.thread);
  checkOutsideTurn(later, botId);
});

test("someone of a workspace the bot is shared with is not an outsider: same tools, same knowledge as before", async () => {
  const head = rows.append(me(), { kind: "message", role: "user", text: "Bonjour", origin: { kind: "member", id: "usr_paul", name: "Paul" } }, 0);
  const [req] = await turnsOf(() => submitMemberMessage(me(), "Que sais-tu ?", { id: "usr_paul", name: "Paul", role: "a member", workspace: "Studio" }, false, head.seq), head.seq);
  assert.ok(req.system.includes(NOTE) || JSON.stringify(req.messages).includes(NOTE), "the team's bot still knows its notes");
  const names = req.tools.map((t) => t.name);
  for (const n of ["shell_run", "file_send", "memory_search", "helper_start", "app_agenda__list_events"]) assert.ok(names.includes(n), n);
});

test("a bot on a subscription: Claude Code and Codex get no tool of their own in an outside person's thread", async () => {
  const files = new Map<string, string>(), execs: { args: string[]; cwd: string }[] = [];
  setEngineHost({
    ensure: async () => {}, ready: async () => {}, awake: () => true, kill: async () => {},
    writeFile: async (_id, p, content) => { files.set(p, content); },
    spawnInteractive: (_bot, args, _env, cwd) => { execs.push({ args, cwd }); return { write() {}, close() {}, done: Promise.resolve({ code: 0, stderr: "" }) }; },
    async exec(_bot, args, _env, cwd, _input, _signal, onLine) {
      execs.push({ args, cwd });
      const emit = (e: unknown) => onLine(JSON.stringify(e));
      if (args[0] === "claude") { emit({ type: "system", subtype: "init", session_id: "s1" }); emit({ type: "assistant", message: { content: [{ type: "text", text: "Bien noté." }] } }); emit({ type: "result", usage: {} }); }
      else { emit({ type: "thread.started", thread_id: "th1" }); emit({ type: "item.completed", item: { type: "agent_message", text: "Bien noté." } }); emit({ type: "turn.completed", usage: {} }); }
      return { code: 0, stderr: "" };
    },
  });
  after(() => setEngineHost(null));
  const zoe = person("79", "Zoé"), t = zoe.thread;
  const flag = (args: string[], name: string) => args[args.indexOf(name) + 1];
  for (const [model, prompt] of [["claude-code:default", "/root/.sklubot/engine-prompt.md"], ["codex:default", "/root/AGENTS.md"]] as const) {
    bots.patch(botId, { model });
    for (const start of [() => zoe.says("Lis tes fichiers"), () => enqueue(botId, { kind: "system", text: "Continue.", resumeOf: "steps", thread: t, origin: "user" })]) {
      const n = execs.length;
      start();
      await until(() => execs.length > n, `${model}: a run`);
      await idle(t);
      const { args, cwd } = execs.at(-1)!;
      const system = files.get(prompt)!;
      assert.ok(!system.includes("lea@example.com") && !system.includes(NOTE), `${model}: nothing of the owner's in its instructions`);
      if (args[0] === "claude") { assert.equal(flag(args, "--tools"), ""); assert.equal(cwd, "/tmp"); }
      else {
        assert.ok(!args.includes("--dangerously-bypass-approvals-and-sandbox"));
        for (const a of ['sandbox_mode="read-only"', "features.shell_tool=false", "features.unified_exec=false", "features.view_image=false", 'web_search="disabled"']) assert.ok(args.includes(a), a);
        assert.ok(args.includes('mcp_servers.sklubot.tools.stay_quiet.approval_mode="approve"'), "the tools it is offered still run");
        assert.ok(!args.some((a) => /tools\.(file_send|memory_search)\./.test(a)));
      }
    }
    // The owner's own chat with the same bot: as before.
    const n = execs.length;
    submitUserMessage(me(), "Bonjour");
    await until(() => execs.length > n, "the owner's run");
    await idle(0);
    const { args } = execs.at(-1)!;
    assert.ok(args[0] === "claude" ? flag(args, "--tools").includes("Bash") : args.includes("--dangerously-bypass-approvals-and-sandbox"));
    assert.ok(files.get(prompt)!.includes("lea@example.com"));
  }
  // An ACP agent's own tools cannot be taken from it: it is not started for someone outside, and the owner reads why.
  bots.patch(botId, { model: "acp:opencode" });
  const n = execs.length;
  zoe.says("Et maintenant ?");
  await until(() => rows.list(botId, me().generation, 300, undefined, t).some((r) => r.body.kind === "notice" && /agent ACP/.test(r.body.text)), "the owner is told");
  assert.equal(execs.length, n);
  bots.patch(botId, { model: "script:script-1" });
});
