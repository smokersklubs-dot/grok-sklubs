import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Centre de commandement » (command.ts, GET /api/command): one call with every card of the caller's team — state word,
// mission, last result, incidents, cards waiting, today's consumption, computer — the links between bots working
// together (messages, a failure handed over, a group chat), the header figures; and who sees what: a stranger nothing,
// a workspace viewer only the shared bot's chat-visible parts (no costs, incidents, computer or owner actions).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-command-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://bots.example.test";
process.env.DEFAULT_MODEL = "cmdx:c-1";
delete process.env.HOSTED_MODE;
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "MAX_BOTS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, rows, approvals, newId } = await import("../src/store.js");
const { setLive, clearLive } = await import("../src/bus.js");
const { resetCommandCache } = await import("../src/command.js");
const { commandStateOf } = await import("../src/commandtypes.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { CommandCard, CommandView } from "../src/commandtypes.js";

registerProvider({
  id: "cmdx", label: "Command test", models: ["c-1"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> { return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "c-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } }; },
});

const ORIGIN = process.env.PUBLIC_URL!;
type Who = "a" | "b" | "v";
const jars: Record<Who, string> = { a: "", b: "", v: "" };
async function call(who: Who, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: ORIGIN, host: "bots.example.test", cookie: jars[who] }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const view = async (who: Who): Promise<{ v: CommandView; text: string }> => {
  resetCommandCache();
  const r = await call(who, "GET", "/command");
  assert.equal(r.status, 200, r.text);
  return { v: r.json, text: r.text };
};
const card = (v: CommandView, botId: string): CommandCard => v.cards.find((c) => c.botId === botId)!;
const ins = (sql: string, ...p: (string | number | null)[]) => q.run(sql, ...p);

let userA = "", userV = "";
const id: Record<string, string> = {};
const t = Date.now();

// Match production waitForApproval: the rendered card and its durable approval
// must agree on bot, generation, owner and the actual stored row sequence.
// A duplicate pending-looking historical card for the same approval is stale.
function pendingApprovalWithStaleCopy(bot: NonNullable<ReturnType<typeof bots.byId>>, tool: string, title: string) {
  const approvalId = newId("apr");
  const body = { kind: "card", card: { type: "approval", approvalId, title, detail: "", tool, source: "", status: "pending" } } as const;
  const cardRow = rows.append(bot, body);
  const approval = approvals.create(bot.id, bot.userId, bot.generation, cardRow.seq, tool, approvalId);
  const stale = rows.append(bot, body);
  assert.equal(approval.seq, cardRow.seq);
  assert.notEqual(stale.seq, approval.seq, "pending-looking duplicate is not an authoritative decision row");
  return approval;
}

test("setup: A with three bots and a group chat, a stranger B, V a viewer of A's workspace where Ada is shared", async () => {
  userA = (await call("a", "POST", "/auth/signup", { email: "a@example.com", name: "Alice", password: "mot-de-passe-test" })).json.user.id;
  await call("b", "POST", "/auth/signup", { email: "b@example.com", name: "Bob", password: "mot-de-passe-test" });
  userV = (await call("v", "POST", "/auth/signup", { email: "v@example.com", name: "Vera", password: "mot-de-passe-test" })).json.user.id;
  id.ada = (await call("a", "POST", "/bots", { name: "Ada" })).json.bot.id;
  id.bea = (await call("a", "POST", "/bots", { name: "Bea" })).json.bot.id;
  id.cid = (await call("a", "POST", "/bots", { name: "Cid" })).json.bot.id;
  id.bobBot = (await call("b", "POST", "/bots", { name: "Bobby" })).json.bot.id;
  // Signing up makes a first bot: it is put aside, so the team is exactly the bots made here.
  for (const u of [userA, userV]) for (const b of bots.list(u)) if (![id.ada, id.bea, id.cid].includes(b.id)) q.run("DELETE FROM bots WHERE id = ?", b.id);
  for (const b of bots.list(q.get<{ id: string }>("SELECT id FROM users WHERE email = 'b@example.com'")!.id)) if (b.id !== id.bobBot) q.run("DELETE FROM bots WHERE id = ?", b.id);
  const room = await call("a", "POST", "/rooms", { name: "War room", botIds: [id.ada, id.bea, id.cid] });
  assert.equal(room.status, 200, room.text);
  id.room = room.json.id;
  id.ws = (await call("a", "POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  const inv = (await call("a", "POST", `/workspaces/${id.ws}/invites`, { email: "v@example.com", role: "viewer" })).json.invite;
  assert.equal((await call("v", "POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") })).status, 200);
  assert.equal((await call("a", "PUT", `/bots/${id.ada}/share`, { workspaceId: id.ws, access: "all" })).status, 200);
});

test("the state word: paused, then waiting for you, then an incident waiting, then work under way, else asleep", () => {
  const base = { paused: false, live: null, awaiting: 0, incidentsWaiting: 0, missions: 0 };
  assert.equal(commandStateOf(base), "idle");
  assert.equal(commandStateOf({ ...base, missions: 1 }), "working");
  assert.equal(commandStateOf({ ...base, live: { running: true, awaiting: null } }), "working");
  assert.equal(commandStateOf({ ...base, missions: 1, incidentsWaiting: 1 }), "error");
  assert.equal(commandStateOf({ ...base, incidentsWaiting: 1, awaiting: 2 }), "waiting");
  assert.equal(commandStateOf({ ...base, live: { running: true, awaiting: { reason: "ok?", since: 1 } } }), "waiting");
  assert.equal(commandStateOf({ ...base, awaiting: 3, paused: true }), "paused");
});

test("A's cards: mission, last result, waiting cards, incidents, consumption, computer and actions; group chats are not cards", async () => {
  const ada = bots.byId(id.ada)!, bea = bots.byId(id.bea)!, cid = bots.byId(id.cid)!;
  // Ada: an active goal (her mission), a finished background task (her last result), today's usage.
  ins("INSERT INTO bot_goals (id, bot_id, user_id, generation, objective, status, max_rounds, created_at, updated_at) VALUES ('g1', ?, ?, ?, 'Find three suppliers', 'active', 5, ?, ?)", ada.id, userA, ada.generation, t - 60_000, t - 60_000);
  ins("INSERT INTO bg_tasks (id, bot_id, title, goal, state, result, generation, created_at, updated_at) VALUES ('bg1', ?, 'Compare prices', 'x', 'done', 'B is 12 % cheaper', ?, ?, ?)", ada.id, ada.generation, t - 120_000, t - 30_000);
  ins("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd) VALUES (?, ?, ?, 'x:y', 1000, 500, 0, 0.42)", userA, ada.id, t - 1000);
  // Bea: an approval waiting for A, and a task of the list under way.
  const appr = pendingApprovalWithStaleCopy(bea, "mail_send", "Send the invoice");
  ins("INSERT INTO tasks (id, bot_id, title, state, created_at, updated_at) VALUES ('tk1', ?, 'Weekly report', 'working', ?, ?)", bea.id, t, t);
  // Cid: an incident waiting for A, another one handled automatically.
  ins("INSERT INTO bot_failures (id, user_id, bot_id, class, detail, status, first_at, last_at) VALUES ('f1', ?, ?, 'tool_error', 'x', 'waiting', ?, ?)", userA, cid.id, t, t);
  ins("INSERT INTO bot_failures (id, user_id, bot_id, class, detail, status, first_at, last_at) VALUES ('f2', ?, ?, 'rate_limited', 'x', 'auto', ?, ?)", userA, cid.id, t, t);

  const { v } = await view("a");
  assert.deepEqual(v.cards.map((c) => c.botId).sort(), [id.ada, id.bea, id.cid].sort(), "agents only, no group chat, nothing of B");
  const a = card(v, id.ada), b = card(v, id.bea), c = card(v, id.cid);
  assert.equal(a.state, "working");
  assert.equal(a.mission?.kind, "goal");
  assert.equal(a.mission?.title, "Find three suppliers");
  assert.equal(a.lastResult?.title, "Compare prices");
  assert.equal(a.lastResult?.detail, "B is 12 % cheaper");
  assert.deepEqual(a.usage, { usd: 0.42, tokens: 1500 });
  // No computer on this test server (none started): « Voir l'ordinateur » is not offered, and the card says nothing of one.
  assert.deepEqual(a.can, { pause: true, stop: true, chat: true, computer: a.computer !== null, incidents: true });
  assert.equal(a.shared, null);
  // The model it thinks with, for the constellation's provider mark: its own ref, else the server default.
  assert.ok(a.model && typeof a.model.ref === "string" && a.model.local === false, JSON.stringify(a.model));
  assert.equal(b.state, "waiting");
  assert.equal(b.awaiting, 1, "only the authoritative approval row counts, not its stale duplicate");
  assert.equal(b.mission?.kind, "task");
  assert.equal(c.state, "error");
  assert.equal(c.incidents, 2);
  assert.equal(c.incidentsWaiting, 1);
  if (c.computer) assert.equal(c.computer.power, "absent", "no browser open yet");
  assert.equal(v.kpis.working, 1);
  assert.equal(v.kpis.waiting, 1);
  assert.equal(v.kpis.incidents, 2);
  assert.equal(v.kpis.display, "usd");
  assert.equal(v.kpis.usage.usd, 0.42);
  assert.equal(v.kpis.usage.eur, null);
  assert.equal(v.pausedAll, false);
  approvals.resolve(appr.id, "denied");
});

test("live activity and pauses change the cards; « Tout mettre en pause » shows on every card", async () => {
  setLive(userA, id.cid, { running: true, activity: { kind: "browsing", detail: "supplier.example", since: t }, startedAt: t });
  ins("UPDATE bot_failures SET status = 'resolved' WHERE id = 'f1'");
  let { v } = await view("a");
  assert.equal(card(v, id.cid).state, "working");
  assert.equal(card(v, id.cid).live.activity?.kind, "browsing");
  clearLive(userA, id.cid);
  assert.equal((await call("a", "POST", `/bots/${id.bea}/pause`)).status, 200);
  ({ v } = await view("a"));
  assert.equal(card(v, id.bea).state, "paused");
  assert.equal(v.kpis.paused, 1);
  assert.equal((await call("a", "POST", "/pauses/all", { paused: true })).status, 200);
  ({ v } = await view("a"));
  assert.equal(v.pausedAll, true);
  assert.ok(v.cards.every((c) => c.state === "paused"));
  assert.equal((await call("a", "POST", "/pauses/all", { paused: false })).status, 200);
  assert.equal((await call("a", "POST", `/bots/${id.bea}/resume`)).status, 200);
  ({ v } = await view("a"));
  assert.equal(v.pausedAll, false);
  assert.ok(!v.cards.some((c) => c.state === "paused"));
});

test("links: a message between two bots, a failure handed to a teammate, two bots talking in the same group chat", async () => {
  const ada = bots.byId(id.ada)!, bea = bots.byId(id.bea)!, room = bots.byId(id.room)!;
  // An old message (two days ago) does not count (rows are read newest first, so it comes before the others).
  const old = rows.append(bea, { kind: "message", role: "user", text: "Ancient", origin: { kind: "bot", id: id.cid, name: "Cid" } });
  ins("UPDATE rows SET created_at = ? WHERE bot_id = ? AND seq = ?", t - 2 * 86_400_000, bea.id, old.seq);
  rows.append(bea, { kind: "message", role: "user", text: "Can you check the supplier list?", origin: { kind: "bot", id: ada.id, name: ada.name } });
  rows.append(bea, { kind: "message", role: "user", text: "Thanks!", origin: { kind: "bot", id: ada.id, name: ada.name } });
  ins("INSERT INTO bot_failures (id, user_id, bot_id, class, detail, tried, status, first_at, last_at, resolved_at) VALUES ('f3', ?, ?, 'provider_down', 'x', ?, 'handed', ?, ?, ?)", userA, id.cid, JSON.stringify([{ action: "handoff", at: t, ok: true, note: "Ada" }]), t, t, t);
  rows.append(room, { kind: "message", role: "assistant", text: "I take the budget part.", origin: { kind: "bot", id: id.bea, name: "Bea" } });
  rows.append(room, { kind: "message", role: "assistant", text: "I do the timeline.", origin: { kind: "bot", id: id.cid, name: "Cid" } });
  const { v } = await view("a");
  const msg = v.links.find((l) => l.kind === "message")!;
  assert.ok(msg, JSON.stringify(v.links));
  assert.deepEqual([msg.from, msg.to], [id.ada, id.bea]);
  assert.equal(msg.count, 2);
  assert.equal(msg.exchange[0].botId, id.bea);
  assert.ok(msg.exchange.some((e) => e.text === "Can you check the supplier list?"));
  const hand = v.links.find((l) => l.kind === "handoff")!;
  assert.deepEqual([hand.from, hand.to], [id.cid, id.ada]);
  const roomLink = v.links.find((l) => l.kind === "room")!;
  assert.deepEqual([roomLink.from, roomLink.to].sort(), [id.bea, id.cid].sort());
  assert.equal(roomLink.roomName, "War room");
  assert.equal(roomLink.count, 2);
  assert.ok(!v.links.some((l) => l.exchange.some((e) => e.text === "Ancient")));
});

test("a stranger sees none of A's bots; a viewer sees the shared bot without costs, incidents, computer or owner actions", async () => {
  const b = await view("b");
  assert.deepEqual(b.v.cards.map((c) => c.botId), [id.bobBot]);
  for (const s of [id.ada, id.bea, id.cid, "Find three suppliers", "War room", "supplier list"]) assert.ok(!b.text.includes(s), `B saw ${s}`);
  assert.equal(b.v.kpis.usage.usd, 0);

  ins("INSERT INTO bot_failures (id, user_id, bot_id, class, detail, status, first_at, last_at) VALUES ('f4', ?, ?, 'tool_error', 'x', 'waiting', ?, ?)", userA, id.ada, t, t);
  // Private conversations (the default): the owner's goal is in the owner's chat, which V does not read.
  // (Resuming the bots above woke this goal, which ends without a model: it is put back as it was for each view.)
  const open = () => ins("UPDATE bot_goals SET status = 'active' WHERE id = 'g1'");
  open();
  const apart = await view("v");
  assert.deepEqual([apart.v.cards[0].mission, apart.v.cards[0].lastResult], [null, null]);
  assert.ok(!apart.text.includes("Find three suppliers"));
  assert.equal((await call("a", "PUT", `/bots/${id.ada}/member-chats`, { mode: "shared" })).status, 200);
  open();
  const v = await view("v");
  assert.deepEqual(v.v.cards.map((c) => c.botId), [id.ada], "only the shared bot");
  const ada = v.v.cards[0];
  assert.equal(ada.shared?.workspaceName, "Studio");
  assert.equal(ada.shared?.role, "viewer");
  assert.equal(ada.usage, null);
  assert.equal(ada.incidents, null);
  assert.equal(ada.computer, null);
  assert.equal(ada.model, null, "the owner's model choice stays the owner's");
  assert.deepEqual(ada.can, { pause: false, stop: false, chat: true, computer: false, incidents: false });
  assert.equal(ada.state, "working", "an incident of the owner does not make it « en erreur » for the viewer");
  assert.equal(ada.mission?.title, "Find three suppliers", "a goal is what the common chat shows");
  assert.equal(v.v.links.length, 0, "no link to a bot V cannot see");
  for (const s of [id.bea, id.cid, "Weekly report", "War room", "supplier list"]) assert.ok(!v.text.includes(s), `V saw ${s}`);
  assert.equal(v.v.kpis.incidents, 0);
  assert.equal(v.v.kpis.usage.usd, 0, "V's own consumption, not A's");
  // A viewer answers no approval: Ada's waits only for A.
  const adaRec = bots.byId(id.ada)!;
  const appr = pendingApprovalWithStaleCopy(adaRec, "x", "Ada approval");
  assert.equal(card((await view("v")).v, id.ada).awaiting, 0);
  assert.equal(card((await view("a")).v, id.ada).awaiting, 1, "owner sees only the authoritative row");
  // An admin with « owner or admins » approvals answers it: it counts for them.
  q.run("UPDATE workspace_members SET role = 'admin' WHERE user_id = ?", userV);
  q.run("UPDATE bot_shares SET approvals = 'owner_or_admins' WHERE bot_id = ?", id.ada);
  assert.equal(card((await view("v")).v, id.ada).awaiting, 1, "authorized admin sees only the authoritative row");
  q.run("UPDATE workspace_members SET role = 'viewer' WHERE user_id = ?", userV);
  q.run("UPDATE bot_shares SET approvals = 'owner' WHERE bot_id = ?", id.ada);
  approvals.resolve(appr.id, "denied");
  // Unshared: nothing of A any more.
  assert.equal((await call("a", "DELETE", `/bots/${id.ada}/share`)).status, 200);
  assert.deepEqual((await view("v")).v.cards, []);
  // The owner's actions stay the owner's: V cannot pause or stop A's bot.
  assert.equal((await call("v", "POST", `/bots/${id.ada}/pause`)).status, 404);
  assert.equal((await call("v", "POST", `/bots/${id.ada}/stop`)).status, 404);
});

test("the answer is cached briefly, so polls and bursts of events cost one build", async () => {
  resetCommandCache();
  const first = (await call("a", "GET", "/command")).json as CommandView;
  ins("INSERT INTO tasks (id, bot_id, title, state, created_at, updated_at) VALUES ('tk_cache', ?, 'Fresh task', 'working', ?, ?)", id.cid, Date.now(), Date.now());
  const second = (await call("a", "GET", "/command")).json as CommandView;
  assert.equal(second.generatedAt, first.generatedAt);
  assert.equal(card((await view("a")).v, id.cid).mission?.title, "Fresh task");
});


test("Chief of Staff reuses sections and board roles, isolates departments and excludes private agents", async () => {
  const { setPrivateBot } = await import("../src/agent/privatebots.js");
  const { roles } = await import("../src/workboardroles.js");
  const { board } = await import("../src/workboard.js");
  const dept = (await call("a", "POST", "/sections", { name: "Engineering" })).json.section;
  assert.ok(dept?.id);
  bots.patch(id.ada, { sectionId: dept.id });
  bots.patch(id.bea, { sectionId: dept.id });
  roles.set(userA, "lead", { botId: id.ada });
  const result = await call("a", "PUT", `/command/departments/${dept.id}/lead`, { botId: id.ada });
  assert.equal(result.status, 200, result.text);
  assert.equal(result.json.chiefId, id.ada);
  assert.equal(result.json.departments.find((d: any) => d.id === dept.id).leadId, id.ada);
  assert.deepEqual(result.json.departments.find((d: any) => d.id === dept.id).memberIds.sort(), [id.ada,id.bea].sort());
  assert.equal(result.json.executionAuthorized,false);
  assert.equal(result.json.resourceGuardian.status,"not-connected");
  const task = board.create(userA,{title:"Chief test",botId:id.bea,priority:1}).task;
  try {
    assert.equal((await call("a","PUT",`/command/departments/${dept.id}/lead`,{botId:id.cid})).status,404);
    assert.equal((await call("a","PUT",`/command/departments/${dept.id}/lead`,{botId:id.bobBot})).status,404);
    assert.equal((await call("b","PUT",`/command/departments/${dept.id}/lead`,{botId:id.bobBot})).status,404);
    const stranger = await call("b","GET","/command/chief-of-staff");
    assert.equal(stranger.status,200);
    assert.ok(!stranger.text.includes(dept.id)&&!stranger.text.includes(id.ada));
    const viewer = await call("v","GET","/command/chief-of-staff");
    assert.equal(viewer.status,200);
    assert.ok(!viewer.text.includes(id.ada));
    const read = await call("a","GET","/command/chief-of-staff");
    assert.ok(read.json.members.find((m:any)=>m.id===id.bea).work.boardWaiting>=1);
    setPrivateBot(bots.byId(id.ada)!,true);
    const privateView = await call("a","GET","/command/chief-of-staff");
    assert.equal(privateView.json.chiefId,null);
    assert.equal(privateView.json.departments.find((d:any)=>d.id===dept.id).leadId,null);
    assert.ok(!privateView.text.includes(id.ada));
    assert.equal((await call("a","PUT",`/command/departments/${dept.id}/lead`,{botId:id.ada})).status,404);
    setPrivateBot(bots.byId(id.ada)!,false);
    bots.patch(id.ada,{sectionId:null});
    const moved = await call("a","GET","/command/chief-of-staff");
    assert.equal(moved.json.departments.find((d:any)=>d.id===dept.id).leadId,null);
    assert.equal((await call("a","PUT",`/command/departments/${dept.id}/lead`,{botId:null})).status,200);
  } finally {
    setPrivateBot(bots.byId(id.ada)!,false);
    board.remove(userA,task.id);
    await call("a","DELETE",`/sections/${dept.id}`);
    roles.set(userA,"lead",{botId:null});
  }
});


test("strategic objectives persist, report deadlines, and delegate only one native draft",async()=>{
 const {setPrivateBot}=await import("../src/agent/privatebots.js");
 const dept=(await call("a","POST","/sections",{name:"Strategy test"})).json.section;
 bots.patch(id.ada,{sectionId:dept.id});bots.patch(id.bea,{sectionId:dept.id});
 await call("a","PUT",`/command/departments/${dept.id}/lead`,{botId:id.ada});
 const url="/command/objectives";
 const created=await call("a","POST",url,{title:"Strategic test",brief:"Prepare verified deliverables",priority:1,deadline:Date.now()-1000,sectionId:dept.id});
 assert.equal(created.status,201,created.text);
 const o=created.json,one=url+"/"+o.id;
 assert.equal(o.status,"draft");assert.equal(o.overdue,true);
 assert.equal(o.executionAuthorized,false);
 assert.equal((await call("b","GET",url)).json.objectives.length,0);
 assert.equal((await call("b","PATCH",one,{priority:2})).status,404);
 assert.equal((await call("a","POST",one+"/draft",{plannerBotId:id.bea})).status,409);
 assert.equal((await call("a","POST",one+"/draft",{plannerBotId:id.bobBot})).status,404);
 setPrivateBot(bots.byId(id.ada)!,true);
 assert.equal((await call("a","POST",one+"/draft",{plannerBotId:id.ada})).status,404);
 setPrivateBot(bots.byId(id.ada)!,false);
 const draft=await call("a","POST",one+"/draft",{plannerBotId:id.ada});
 assert.equal(draft.status,200,draft.text);
 assert.equal(draft.json.status,"proposed");assert.ok(draft.json.chantierId);
 const replay=await call("a","POST",one+"/draft",{plannerBotId:id.ada});
 assert.equal(replay.json.chantierId,draft.json.chantierId);
 assert.equal(replay.json.history.filter((e:any)=>e.action==="native-draft-created").length,1);
 const ch=await call("a","GET","/chantiers/"+draft.json.chantierId);
 assert.equal(ch.json.chantier.status,"proposed");assert.equal(ch.json.tasks.length,0);
 assert.equal((await call("a","PATCH",one,{brief:"Different scope"})).status,409);
 const changed=await call("a","PATCH",one,{priority:2,deadline:null});
 assert.equal(changed.json.overdue,false);assert.equal(changed.json.priority,2);
 assert.equal(changed.json.history[0].action,"updated");
 const report=await call("a","GET",url);
 assert.ok(report.json.objectives.some((x:any)=>x.id===o.id));
 assert.ok(report.json.report.waitingOwner>=1);
 const {chantiers}=await import("../src/chantiers.js");
 const {plannerPrompt}=await import("../src/chantierplanner.js");
 const {articleCardsPlan}=await import("../src/chantierexample.js");
 const plan=articleCardsPlan({research:id.ada,build:id.bea,review:id.cid});
 plan.unknowns=plan.unknowns.map(x=>({...x,answer:"12"}));
 setPrivateBot(bots.byId(id.bea)!,true);
 const prompt=JSON.parse(plannerPrompt(chantiers.owned(userA,draft.json.chantierId)!));
 assert.ok(!prompt.team.some((x:any)=>x.id===id.bea));
 assert.deepEqual(prompt.lessons,[]);
 const refused=await call("a","POST","/chantiers/"+draft.json.chantierId+"/approve",{plan});
 assert.equal(refused.status,400,refused.text);
 assert.ok(refused.json.problems.some((x:string)=>x.includes("non-private")));
 setPrivateBot(bots.byId(id.bea)!,false);
 setPrivateBot(bots.byId(id.ada)!,true);
 const restricted=await call("a","GET",url);
 assert.equal(restricted.json.objectives.find((x:any)=>x.id===o.id).status,"unavailable");
 assert.equal(restricted.json.objectives.find((x:any)=>x.id===o.id).chantierId,null);
 setPrivateBot(bots.byId(id.ada)!,false);
 await call("a","DELETE",`/sections/${dept.id}`);
});


test("strategic objective never recreates a deleted native project implicitly",async()=>{
 const url="/command/objectives";
 const created=await call("a","POST",url,{title:"Deleted project guard",brief:"Prepare an isolated draft"});
 assert.equal(created.status,201,created.text);
 const idObjective=created.json.id,one=url+"/"+idObjective;
 const draft=await call("a","POST",one+"/draft",{plannerBotId:id.ada});
 assert.equal(draft.status,200,draft.text);
 assert.ok(draft.json.chantierId);
 try {
  // Simulate native project removal; the objective FK is ON DELETE SET NULL.
  q.run("DELETE FROM chantiers WHERE id=?",draft.json.chantierId);
  const stored=q.get<{chantier_id:string|null}>("SELECT chantier_id FROM chief_objectives WHERE id=?",idObjective);
  assert.equal(stored?.chantier_id,null);
  const report=await call("a","GET",url);
  const objective=report.json.objectives.find((o:any)=>o.id===idObjective);
  assert.equal(objective.status,"unavailable");assert.equal(objective.chantierId,null);
  assert.ok(report.json.report.unavailable>=1);
  assert.equal((await call("a","PATCH",one,{brief:"Change scope"})).status,409);
  assert.equal((await call("a","POST",one+"/draft",{plannerBotId:id.ada})).status,409);
  assert.equal((await call("b","POST",one+"/draft",{plannerBotId:id.bobBot})).status,404);
  const events=q.get<{n:number}>("SELECT COUNT(*) AS n FROM chief_objective_events WHERE objective_id=? AND action='native-draft-created'",idObjective);
  assert.equal(events?.n,1);
 } finally {
  q.run("DELETE FROM chief_objectives WHERE id=?",idObjective);
 }
});

test("command link direction and bounded history reflect the latest reciprocal exchanges", async () => {
  const ada = bots.byId(id.ada)!, bea = bots.byId(id.bea)!;
  const at = Date.now();
  for(let i=0;i<5;i++){
    const row = rows.append(bea,{kind:"message",role:"user",text:"direction request "+i,origin:{kind:"bot",id:ada.id,name:ada.name}});
    ins("UPDATE rows SET created_at = ? WHERE bot_id = ? AND generation = ? AND seq = ?",at-100-i,bea.id,bea.generation,row.seq);
  }
  const reply=rows.append(ada,{kind:"message",role:"user",text:"direction latest reply",origin:{kind:"bot",id:bea.id,name:bea.name}});
  ins("UPDATE rows SET created_at = ? WHERE bot_id = ? AND generation = ? AND seq = ?",at,ada.id,ada.generation,reply.seq);
  const {v}=await view("a");
  const link=v.links.find(l=>l.kind==="message" && [l.from,l.to].includes(ada.id) && [l.from,l.to].includes(bea.id))!;
  assert.ok(link);
  assert.deepEqual([link.from,link.to,link.lastAt],[bea.id,ada.id,at]);
  assert.equal(link.exchange[0].text,"direction latest reply");
  assert.equal(link.exchange.length,4);
  assert.ok(link.exchange.every((m,i,a)=>i===0||a[i-1].at>=m.at));
});
