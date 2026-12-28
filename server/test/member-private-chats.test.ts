import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Platform item 9 (EQU07): two members of a workspace using the same shared bot never see each other's messages;
// workspace admins follow the documented policy (only their own conversation); the owner sees every conversation.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-memberchats-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;
delete process.env.AUX_MODEL;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots, rows, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { createGoal, goals } = await import("../src/agent/goals.js");
const { resetCommandCache } = await import("../src/command.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { clearLive, emit, setLive, subscribe } = await import("../src/bus.js");
const { memberLiveView } = await import("../src/memberchats.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Live, Row, ServerEvent } from "../src/shared.js";

registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    const m = /(SECRET-\w+)/.exec(said);
    return { content: [{ type: "text", text: `Reply to ${m?.[1] ?? "?"}` }] as Block[], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

let alice = "";
async function call(method: string, url: string, body?: unknown, as = alice, expectedAccount?: string) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: as, origin: "https://sklubot.example", host: "sklubot.example", ...(expectedAccount ? { "x-sklubot-account": expectedAccount } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, cookie: set ? set.split(";")[0] : "" };
}
const person = (email: string, name: string) => { const u = users.create(email, name, hashPassword("mot-de-passe-test"), "en"); return { id: u.id, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` }; };
async function until<T>(probe: () => Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 800; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const texts = (rows: Row[]) => rows.filter((r) => r.body.kind === "message").map((r) => (r.body as { text: string }).text).join(" | ");
let botId = "", wsId = "";
let bob = { id: "", cookie: "" }, carl = { id: "", cookie: "" }, dave = { id: "", cookie: "" };
const bobEvents: ServerEvent[] = [];

test("setup: Alice shares her bot with Bob and Carl (members) and Dave (admin)", async () => {
  const r = await call("POST", "/auth/signup", { email: "alice@example.com", name: "Alice", password: "mot-de-passe-test" });
  alice = r.cookie;
  botId = (await call("GET", "/bots")).json.bots[0].id;
  await call("PATCH", `/bots/${botId}`, { model: "script:script-1", autonomy: "trusted" });
  bob = person("bob@example.com", "Bob"); carl = person("carl@example.com", "Carl"); dave = person("dave@example.com", "Dave");
  wsId = (await call("POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  for (const [p, role] of [[bob, "member"], [carl, "member"], [dave, "admin"]] as const) {
    const inv = (await call("POST", `/workspaces/${wsId}/invites`, { email: users.byId(p.id)!.email, role })).json.invite;
    assert.equal((await call("POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") }, p.cookie)).status, 200);
  }
  assert.equal((await call("PUT", `/bots/${botId}/share`, { workspaceId: wsId, access: "all" })).status, 200);
  assert.equal((await call("GET", `/bots/${botId}/member-chats`)).json.mode, "private", "private by default");
  await call("POST", `/bots/${botId}/messages`, { text: "SECRET-alice owner chat" });
  await until(async () => texts((await call("GET", `/bots/${botId}/rows`)).json.rows).includes("Reply to SECRET-alice"), "alice reply");
  subscribe(bob.id, (e) => bobEvents.push(e));
});

test("a private member cannot record to the main chat, or replay a request with another account's session", async () => {
  const callPath = `/bots/${botId}/calls`;
  const opened = await call("POST", callPath);
  assert.equal(opened.status, 200);
  const end = `${callPath}/${opened.json.callId}/end`;
  assert.equal((await call("POST", callPath, {}, bob.cookie)).status, 403);
  assert.equal((await call("POST", end, { transcript: [] }, bob.cookie)).status, 403);
  const wrongBeacon = await call("POST", end, { transcript: [], expectedAccount: bob.id });
  assert.equal(wrongBeacon.json.code, "account_changed");
  assert.equal(wrongBeacon.status, 409);
  const replay = await call("POST", `/bots/${botId}/messages`, { text: "voice from Bob" }, carl.cookie, bob.id);
  assert.equal(replay.status, 409);
  assert.equal(replay.json.code, "account_changed");
  assert.deepEqual((await call("POST", end, { transcript: [] })).json, { ok: true });
});

test("Bob and Carl write to the same bot: each sees only their own messages and its replies to them", async () => {
  assert.equal((await call("POST", `/bots/${botId}/messages`, { text: "SECRET-bob mon salaire" }, bob.cookie)).status, 200);
  assert.equal((await call("POST", `/bots/${botId}/messages`, { text: "SECRET-carl mon dossier" }, carl.cookie)).status, 200);
  const bobRows = await until(async () => { const t = texts((await call("GET", `/bots/${botId}/rows`, undefined, bob.cookie)).json.rows); return t.includes("Reply to SECRET-bob") && t; }, "bob reply");
  const carlRows = await until(async () => { const t = texts((await call("GET", `/bots/${botId}/rows`, undefined, carl.cookie)).json.rows); return t.includes("Reply to SECRET-carl") && t; }, "carl reply");
  assert.ok(bobRows.includes("SECRET-bob") && !bobRows.includes("SECRET-carl") && !bobRows.includes("SECRET-alice"), bobRows);
  assert.ok(carlRows.includes("SECRET-carl") && !carlRows.includes("SECRET-bob") && !carlRows.includes("SECRET-alice"), carlRows);
});

test("no way around it: another thread number, live events, the bot list preview, the admin, the export", async () => {
  const main = (await call("GET", `/bots/${botId}/rows`)).json.rows as Row[];
  const carlAnchor = main.find((r) => r.body.kind === "message" && (r.body as any).origin?.id === carl.id)!;
  assert.ok(carlAnchor, "the owner sees each member's conversation in the main chat");
  assert.ok(!texts((await call("GET", `/bots/${botId}/rows?thread=${carlAnchor.seq}`, undefined, bob.cookie)).json.rows).includes("SECRET-carl"));
  assert.equal((await call("POST", `/bots/${botId}/messages`, { text: "x", thread: carlAnchor.seq }, bob.cookie)).status, 200, "a thread number is ignored for a member");
  assert.ok(!texts((await call("GET", `/bots/${botId}/rows?thread=${carlAnchor.seq}`)).json.rows).includes("x |"), "nothing landed in Carl's conversation");
  const leaked = bobEvents.filter((e) => e.type === "rows").flatMap((e) => (e as any).rows as Row[]).filter((r) => /SECRET-(carl|alice)/.test(JSON.stringify(r.body)));
  assert.equal(leaked.length, 0, JSON.stringify(leaked.slice(0, 1)));
  assert.ok(bobEvents.some((e) => e.type === "rows" && JSON.stringify(e).includes("SECRET-bob")), "Bob's own rows reach him live");
  const list = JSON.stringify((await call("GET", "/bots", undefined, bob.cookie)).json);
  assert.ok(!/SECRET-(carl|alice)/.test(list), "no preview of others' messages");
  const adminRows = texts((await call("GET", `/bots/${botId}/rows`, undefined, dave.cookie)).json.rows);
  assert.ok(!/SECRET-(bob|carl|alice)/.test(adminRows), "an admin sees only their own conversation");
  const exp = await call("GET", `/workspaces/${wsId}/export`, undefined, dave.cookie);
  assert.equal(exp.status, 200, exp.text);
  assert.ok(!/SECRET-(bob|carl)/.test(exp.text), "the admin export holds no private conversation");
  // The owner reads each member's conversation (documented: the bot, its budget and its approvals are the owner's).
  assert.ok(texts((await call("GET", `/bots/${botId}/rows?thread=${carlAnchor.seq}`)).json.rows).includes("SECRET-carl"));
});

test("the policy is the owner's: « shared » lets the workspace read the bot's conversation as before; only the owner sets it", async () => {
  assert.equal((await call("PUT", `/bots/${botId}/member-chats`, { mode: "shared" }, dave.cookie)).status, 404);
  assert.equal((await call("PUT", `/bots/${botId}/member-chats`, { mode: "nope" })).status, 400);
  assert.equal((await call("PUT", `/bots/${botId}/member-chats`, { mode: "shared" })).json.mode, "shared");
  assert.ok(texts((await call("GET", `/bots/${botId}/rows`, undefined, bob.cookie)).json.rows).includes("SECRET-alice"));
  await call("PUT", `/bots/${botId}/member-chats`, { mode: "private" });
  assert.ok(!texts((await call("GET", `/bots/${botId}/rows`, undefined, bob.cookie)).json.rows).includes("SECRET-alice"));
});

const seqOf = async (as: string, text: string, thread?: number) => ((await call("GET", `/bots/${botId}/rows${thread ? `?thread=${thread}` : ""}`, undefined, as)).json.rows as Row[]).find((r) => r.body.kind === "message" && r.body.role === "assistant" && r.body.text.includes(text))!.seq;
const threadOfPerson = async (id: string) => ((await call("GET", `/bots/${botId}/rows`)).json.rows as Row[]).find((r) => r.body.kind === "message" && (r.body as any).origin?.id === id)!.seq;

test("listening to a reply follows the conversation it is in, like reading it", async () => {
  const carlSeq = await seqOf(alice, "Reply to SECRET-carl", await threadOfPerson(carl.id));
  const aliceSeq = await seqOf(alice, "Reply to SECRET-alice");
  const bobSeq = await seqOf(bob.cookie, "Reply to SECRET-bob");
  const eve = person("eve@example.com", "Eve"); // a viewer who never wrote: no conversation of her own
  const inv = (await call("POST", `/workspaces/${wsId}/invites`, { email: "eve@example.com", role: "viewer" })).json.invite;
  assert.equal((await call("POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") }, eve.cookie)).status, 200);
  const missing = await call("POST", `/bots/${botId}/rows/99999/speak`, {}, bob.cookie);
  for (const [who, seq] of [[bob, carlSeq], [bob, aliceSeq], [dave, bobSeq], [dave, aliceSeq], [eve, aliceSeq], [eve, bobSeq]] as const) {
    const r = await call("POST", `/bots/${botId}/rows/${seq}/speak`, {}, who.cookie);
    assert.deepEqual([r.status, r.json], [missing.status, missing.json], "same answer as a message that does not exist");
  }
  assert.equal(missing.status, 404);
  // No speech service here: 409 says the message itself was accepted.
  assert.equal((await call("POST", `/bots/${botId}/rows/${bobSeq}/speak`, {}, bob.cookie)).json.code, "no_tts", "their own replies");
  assert.equal((await call("POST", `/bots/${botId}/rows/${carlSeq}/speak`, {})).json.code, "no_tts", "the owner reads every conversation");
});

test("the live state: a member sees their own conversation's, and only « busy » for the others (events and bot list)", async () => {
  const aliceId = bots.byId(botId)!.userId, bobThread = await threadOfPerson(bob.id), carlThread = await threadOfPerson(carl.id);
  const at = Date.now();
  const state = (thread: number): Partial<Live> => ({ running: true, thread, startedAt: at, steps: 3, queued: 2, caption: "SECRET-caption", activity: { kind: "connector", detail: "SECRET-detail", since: at }, awaiting: { reason: "SECRET-reason", since: at } });
  const seen = async (as: string) => (await call("GET", "/bots", undefined, as)).json.live[botId] as Live;
  const last = () => (bobEvents.filter((e) => e.type === "live").at(-1) as { live: Live }).live;
  for (const thread of [0, carlThread]) {
    setLive(aliceId, botId, state(thread));
    for (const [label, live] of [["event", last()], ["list", await seen(bob.cookie)]] as const) assert.deepEqual(live, { running: true, activity: null, awaiting: null, startedAt: null, queued: 0 }, `${label}, thread ${thread}`);
    assert.ok(!JSON.stringify(await seen(dave.cookie)).includes("SECRET"), "an admin either");
  }
  setLive(aliceId, botId, state(bobThread));
  for (const live of [last(), await seen(bob.cookie)]) {
    assert.equal(live.caption, "SECRET-caption"); assert.equal(live.activity!.detail, "SECRET-detail"); assert.equal(live.awaiting!.reason, "SECRET-reason"); assert.equal(live.steps, 3);
    assert.ok(!live.thread, "shown in their chat, like its messages");
  }
  assert.equal((await seen(alice)).caption, "SECRET-caption", "the owner's view is unchanged");
  // Several tasks at once: the list of tasks stays the owner's; their own task is still followed.
  const lane = (thread: number, detail: string) => ({ thread, running: true, activity: { kind: "connector" as const, detail, since: at }, awaiting: null, startedAt: at });
  const both = { ...state(0), tasks: [lane(0, "SECRET-main"), lane(bobThread, "bob-step"), lane(carlThread, "SECRET-carl-step")] } as Live;
  const view = memberLiveView(bob.id, bots.byId(botId)!, both);
  assert.ok(!JSON.stringify(view).includes("SECRET") && view.tasks === undefined, JSON.stringify(view));
  assert.equal(view.activity!.detail, "bob-step");
  // A celebration says what was found: it stays with the owner in private mode.
  emit(aliceId, { type: "cheer", botId, reason: "SECRET-gem" });
  assert.equal(bobEvents.some((e) => e.type === "cheer"), false);
  clearLive(aliceId, botId);
  assert.equal(last().running, false);
  // « Communes »: one conversation read by everyone, its state included.
  await call("PUT", `/bots/${botId}/member-chats`, { mode: "shared" });
  setLive(aliceId, botId, state(0));
  assert.equal(last().caption, "SECRET-caption"); assert.equal((await seen(bob.cookie)).caption, "SECRET-caption");
  emit(aliceId, { type: "cheer", botId, reason: "gem" });
  assert.equal(bobEvents.some((e) => e.type === "cheer"), true);
  clearLive(aliceId, botId);
  await call("PUT", `/bots/${botId}/member-chats`, { mode: "private" });
});

test("the team pages (Centre de commande, Aujourd'hui, the recap) follow the conversations too", async () => {
  const bot = bots.byId(botId)!, aliceId = bot.userId, bobThread = await threadOfPerson(bob.id), carlThread = await threadOfPerson(carl.id);
  const mate = bots.create(aliceId, { name: "Mate" });
  assert.equal((await call("PUT", `/bots/${mate.id}/share`, { workspaceId: wsId, access: "all" })).status, 200);
  for (const [thread, word] of [[0, "SECRET-main"], [carlThread, "SECRET-carl"], [bobThread, "bobs"]] as const) {
    goals.set(createGoal(bot, { objective: `${word} finished goal`, thread, origin: "user" }), { status: "complete", evidence: `${word} evidence` });
    createGoal(bot, { objective: `${word} open goal`, thread, origin: "user" });
    rows.append(bot, { kind: "card", card: { type: "files", files: [{ path: `${word}.csv` }], more: 0, status: "done" } as any }, thread);
    rows.append(bot, { kind: "message", role: "user", text: `${word} line`, origin: { kind: "bot", id: mate.id, name: "Mate" } }, thread);
  }
  // A background task's card is in the owner's chat, whoever asked for it.
  for (const [id, state] of [["bgt_run", "running"], ["bgt_done", "done"]]) q.run("INSERT INTO bg_tasks (id, bot_id, helper_id, title, goal, state, result, generation, card_seq, created_at, updated_at) VALUES (?, ?, NULL, 'SECRET-task', 'g', ?, 'SECRET-result', ?, 1, ?, ?)", id, botId, state, bot.generation, Date.now(), Date.now());
  setLive(aliceId, botId, { running: true, thread: carlThread, startedAt: 1, steps: 3, caption: "SECRET-caption", activity: { kind: "connector", detail: "SECRET-detail", since: 1 }, awaiting: { reason: "SECRET-reason", since: 1 } });
  const pages = async (as: string) => { resetCommandCache(); const [command, today, recap] = await Promise.all(["/command", "/today", "/recap"].map((u) => call("GET", u, undefined, as))); return { command, today, recap, all: command.text + today.text + recap.text }; };
  const card = (p: Awaited<ReturnType<typeof pages>>) => p.command.json.cards.find((c: any) => c.botId === botId);
  const mine = await pages(bob.cookie), admin = await pages(dave.cookie);
  for (const [who, p] of [["a member", mine], ["an admin", admin]] as const) {
    assert.deepEqual([p.command.status, p.today.status, p.recap.status], [200, 200, 200]);
    for (const [page, r] of Object.entries({ command: p.command, today: p.today, recap: p.recap })) assert.equal(/SECRET-[\w-]+/.exec(r.text)?.[0], undefined, `${who}, ${page}`);
    assert.deepEqual([card(p).state, card(p).live.running], ["working", true], "still seen at work");
  }
  assert.ok(!admin.all.includes("bobs "), "an admin sees only their own conversation here too");
  // What is in their own conversation stays, and opens in their chat.
  assert.equal(card(mine).mission.title, "bobs open goal"); assert.equal(card(mine).missions, 1);
  assert.equal(card(mine).lastResult.title, "bobs finished goal");
  assert.equal(card(mine).mission.link.kind, "row"); assert.equal(card(mine).mission.link.thread, undefined);
  assert.deepEqual(mine.command.json.links.flatMap((l: any) => l.exchange.map((e: any) => [e.text, e.thread])), [["bobs line", 0]]);
  const done = mine.today.json.done.find((g: any) => g.botId === botId).items;
  assert.deepEqual(done.map((i: any) => [i.kind, i.title, i.link.thread]).sort(), [["fileEdit", "bobs.csv", undefined], ["goal", "bobs finished goal", undefined]]);
  assert.deepEqual(mine.recap.json.bots.find((b: any) => b.botId === botId).openGoals, ["bobs open goal"]);
  // The owner, and everyone in « Communes », see it all as before.
  const everything = ["SECRET-main open goal", "SECRET-carl open goal", "SECRET-task", "SECRET-result", "SECRET-carl line", "SECRET-carl evidence", "SECRET-main.csv", "SECRET-caption"];
  const owner = await pages(alice);
  for (const x of everything) assert.ok(owner.all.includes(x), `the owner: ${x}`);
  await call("PUT", `/bots/${botId}/member-chats`, { mode: "shared" });
  await call("PUT", `/bots/${mate.id}/member-chats`, { mode: "shared" });
  const common = await pages(bob.cookie);
  for (const x of everything) assert.ok(common.all.includes(x), `« Communes »: ${x}`);
  await call("PUT", `/bots/${botId}/member-chats`, { mode: "private" });
  clearLive(aliceId, botId);
});

test("a shared bot's instructions reach only the people who may change them", async () => {
  await call("PATCH", `/bots/${botId}`, { instructions: "RULE-internal" });
  const of = async (as: string) => (await call("GET", "/bots", undefined, as)).json.bots.find((b: any) => b.id === botId);
  assert.equal((await of(alice)).instructions, "RULE-internal");
  assert.equal((await of(dave.cookie)).instructions, "RULE-internal", "an admin edits them");
  const mine = await of(bob.cookie);
  assert.equal(mine.instructions, "");
  assert.equal(mine.access.canTalk, true);
  assert.ok(!bobEvents.some((e) => JSON.stringify(e).includes("RULE-internal")), "live events either");
  assert.equal((await call("POST", `/bots/${botId}/messages`, { text: "SECRET-bob again" }, bob.cookie)).status, 200, "and talking to it works as before");
});
