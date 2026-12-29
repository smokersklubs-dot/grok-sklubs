import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Spec 09 — V1-034 « fiche objectifs et priorités de l'équipe », V1-032 follow-up on unfinished work, V1-033 a judgement
// call asked to a named person of the team (teambrief.ts, teamfollowup.ts, teamask.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-brief-"));
process.env.SESSION_SECRET = "team-brief-secret-team-brief-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "tb:tb-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS", "HOSTED_MODE", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, users } = await import("../src/store.js");
const { buildSystemPrompt } = await import("../src/agent/prompt.js");
const { PREP_MARK, preparationPass } = await import("../src/agent/nudges.js");
const { followUpSweep } = await import("../src/teamfollowup.js");
const { isOwnerOnly } = await import("../src/teamask.js");
const { BRIEF_VERSIONS_KEPT } = await import("../src/clientshared/teambrief.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

/** Scripted model: "call T {json}" → that tool call; else a short text. Every system prompt and message is recorded. */
const systems: string[] = [];
const seen: string[] = [];
const results: string[] = [];
let n = 0;
const textOf = (b: Block[]) => b.filter((x) => x.type === "text").map((x) => (x as { text: string }).text).join("\n");
registerProvider({
  id: "tb", label: "Brief test", models: ["tb-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    systems.push(req.system);
    const usage = { inputTokens: 10, outputTokens: 5, cachedTokens: 0 };
    const last = req.messages[req.messages.length - 1];
    const said = textOf(last.content);
    seen.push(said);
    if (last.content.some((b) => b.type === "tool_result")) results.push(JSON.stringify(last.content));
    const m = /call (\w+) (\{[^\n]*\})/.exec(said);
    const content: Block[] = last.content.some((b) => b.type === "tool_result") || !m ? [{ type: "text", text: "nothing" }] : [{ type: "tool_use", id: `u${++n}`, name: m[1], input: JSON.parse(m[2]) }];
    return { content, stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", model: req.model, usage };
  },
});

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const wait = async (ok: () => boolean, ms = 10_000) => { const t = Date.now(); while (!ok()) { if (Date.now() - t > ms) throw new Error("timeout"); await new Promise((r) => setTimeout(r, 20)); } };
const DAY = 86_400_000;

const ids: Record<string, string> = {};
for (const [who, name, locale] of [["alice", "Alice Martin", "fr"], ["bob", "Bob Durand", "en"], ["dan", "Dan Admin", "fr"], ["vic", "Vic Viewer", "fr"], ["sam", "Sam Stranger", "fr"]]) {
  const r = await call(who, "POST", "/auth/signup", { email: `${who}@example.com`, name, password: "password-123", locale });
  ids[who] = r.json.user.id;
}
const ws = (await call("alice", "POST", "/workspaces", { name: "Atelier" })).json.workspace;
for (const [who, role] of [["bob", "member"], ["dan", "admin"], ["vic", "viewer"]]) q.run("INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)", ws.id, ids[who], role, Date.now());
const bot = (await call("alice", "GET", "/bots")).json.bots[0];
assert.equal((await call("alice", "PATCH", `/bots/${bot.id}`, { model: "tb:tb-1", autonomy: "trusted" })).status, 200);
assert.equal((await call("alice", "PUT", `/bots/${bot.id}/share`, { workspaceId: ws.id, access: "all" })).status, 200);
const solo = (await call("alice", "POST", "/bots", { name: "Perso" })).json.bot;
const BRIEF = "## Objectifs\n- Livrer le site client avant Noël\n\n## Priorités\n- Lancement du site client\n- Répondre aux devis sous 48 h\n\n## Qui décide quoi\n- Bob Durand : textes et ton\n- Alice Martin : budget";

test("V1-034: the brief — members and viewers read it, owner and admins write it, strangers get a 404", async () => {
  assert.equal((await call("sam", "GET", `/workspaces/${ws.id}/brief`)).status, 404);
  const empty = await call("vic", "GET", `/workspaces/${ws.id}/brief`);
  assert.equal(empty.status, 200);
  assert.equal(empty.json.text, "");
  assert.equal(empty.json.version, 0);
  assert.equal(empty.json.canEdit, false);
  assert.deepEqual(empty.json.followUp, { enabled: true, days: 3 });
  assert.equal((await call("bob", "PUT", `/workspaces/${ws.id}/brief`, { text: "x" })).status, 403);
  assert.equal((await call("vic", "PUT", `/workspaces/${ws.id}/brief`, { text: "x" })).status, 403);
  assert.equal((await call("sam", "PUT", `/workspaces/${ws.id}/brief`, { text: "x" })).status, 404);
  const long = await call("dan", "PUT", `/workspaces/${ws.id}/brief`, { text: "a".repeat(6001) });
  assert.equal(long.status, 400);
  assert.match(long.json.error, /trop longue/);
  const saved = await call("dan", "PUT", `/workspaces/${ws.id}/brief`, { text: `${BRIEF}\r\n\r\n\r\n\r\nClé : sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789   ` });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.masked, 1);
  assert.equal(saved.json.brief.text, `${BRIEF}\n\nClé : [secret]`);
  assert.equal(saved.json.brief.updatedByName, "Dan Admin");
  assert.equal(saved.json.brief.canEdit, true);
  // A member reads it; a stranger never does.
  const read = await call("bob", "GET", `/workspaces/${ws.id}/brief`);
  assert.equal(read.json.text, saved.json.brief.text);
  assert.equal(read.json.canEdit, false);
  assert.ok(q.get("SELECT 1 FROM workspace_audit WHERE workspace_id = ? AND kind = 'brief'", ws.id));
});

test("V1-034: versions — who and when, the same text makes no new version, the last 20 are kept", async () => {
  const again = await call("alice", "PUT", `/workspaces/${ws.id}/brief`, { text: (await call("bob", "GET", `/workspaces/${ws.id}/brief`)).json.text });
  assert.equal(again.json.brief.version, 1, "unchanged text: no new version");
  const v2 = await call("alice", "PUT", `/workspaces/${ws.id}/brief`, { text: BRIEF });
  assert.equal(v2.json.brief.version, 2);
  assert.deepEqual(v2.json.brief.versions.map((v: any) => [v.version, v.authorName]), [[2, "Alice Martin"], [1, "Dan Admin"]]);
  const one = await call("vic", "GET", `/workspaces/${ws.id}/brief/versions/1`);
  assert.equal(one.status, 200);
  assert.match(one.json.text, /\[secret\]/);
  assert.equal((await call("sam", "GET", `/workspaces/${ws.id}/brief/versions/1`)).status, 404);
  for (let i = 0; i < BRIEF_VERSIONS_KEPT; i++) await call("alice", "PUT", `/workspaces/${ws.id}/brief`, { text: `${BRIEF}\n- essai ${i}` });
  const view = (await call("alice", "GET", `/workspaces/${ws.id}/brief`)).json;
  assert.equal(view.version, BRIEF_VERSIONS_KEPT + 2);
  assert.equal(view.versions.length, BRIEF_VERSIONS_KEPT);
  assert.equal((await call("alice", "GET", `/workspaces/${ws.id}/brief/versions/1`)).status, 404, "older versions are dropped");
  // Put back an older version: a new save.
  assert.equal((await call("alice", "PUT", `/workspaces/${ws.id}/brief`, { text: BRIEF })).json.brief.version, BRIEF_VERSIONS_KEPT + 3);
});

test("V1-034: the shared bot's prompt and its quiet preparation pass carry the brief; an unshared bot's do not", async () => {
  const sys = buildSystemPrompt(bots.byId(bot.id)!, users.byId(ids.alice)!, { connectorNames: [], browser: false, shell: false });
  assert.match(sys, /## Team brief — Atelier/);
  assert.ok(sys.includes("Lancement du site client"));
  assert.match(sys, /People of this workspace: .*Alice Martin \(your owner\).*Bob Durand \(member\)/);
  assert.match(sys, /set "person" to the member the brief names/);
  const mine = buildSystemPrompt(bots.byId(solo.id)!, users.byId(ids.alice)!, { connectorNames: [], browser: false, shell: false });
  assert.ok(!mine.includes("## Team brief"));
  // The quiet pass (nudges), read at the start of every proactive run.
  systems.length = 0;
  const r = await preparationPass(bot.id, true);
  assert.equal(r.status, "nothing");
  const pass = systems.find((s) => s.startsWith(PREP_MARK));
  assert.ok(pass && pass.includes("The team brief of Atelier") && pass.includes("Répondre aux devis sous 48 h"), pass);
  systems.length = 0;
  await preparationPass(solo.id, true);
  assert.ok(systems.length && !systems.some((s) => s.includes("team brief")));
});

test("V1-032: a started task left alone N days gets ONE reminder to its owner, priorities first; not twice per quiet spell", async () => {
  const mk = async (title: string, botId: string) => (await call("alice", "POST", "/board/tasks", { title, botId })).json.task;
  const a = await mk("Lancement du site client", bot.id);
  const b = await mk("Mettre à jour la FAQ", bot.id);
  const c = await mk("Tâche perso", solo.id);
  const fresh = await mk("Pas commencée", bot.id);
  const t0 = Date.UTC(2026, 10, 2, 9);
  q.run("UPDATE board_tasks SET state = 'running', started_at = ?, updated_at = ? WHERE id IN (?, ?)", t0, t0, a.id, c.id);
  q.run("UPDATE board_tasks SET state = 'blocked', note = 'il manque le logo', started_at = ?, updated_at = ? WHERE id = ?", t0 - DAY, t0, b.id);
  q.run("UPDATE board_tasks SET updated_at = ? WHERE id = ?", t0, fresh.id);
  assert.deepEqual(followUpSweep(t0 + 2 * DAY), [], "not yet: 3 days by default");
  const sent = followUpSweep(t0 + 3 * DAY + 1000);
  assert.deepEqual(sent, [{ userId: ids.alice, botId: bot.id, taskIds: [a.id, b.id] }], "the unshared bot's task and the unstarted one are left alone; the brief's priority first");
  const msg = q.get<{ body: string; thread: number }>("SELECT body, thread FROM rows WHERE bot_id = ? AND body LIKE '%Petite relance%' ORDER BY seq DESC LIMIT 1", bot.id)!;
  const text = JSON.parse(msg.body).text as string;
  assert.equal(msg.thread, 0, "the owner reads it in the bot's chat");
  assert.match(text, /« Lancement du site client » — toujours en cours, sans mouvement depuis 3 jour\(s\)\. \(une priorité de la fiche de l'équipe\) Prochaine étape proposée : regarde où elle en est/);
  assert.match(text, /« Mettre à jour la FAQ » — toujours bloquée.*débloque-la : il manque le logo/);
  assert.ok(text.indexOf("Lancement") < text.indexOf("FAQ"));
  assert.deepEqual(followUpSweep(t0 + 4 * DAY), [], "once");
  assert.deepEqual(followUpSweep(t0 + 20 * DAY), [], "still the same quiet spell: never again");
  // Touched again, then left again: one more reminder after N days, not before.
  q.run("UPDATE board_tasks SET updated_at = ? WHERE id = ?", t0 + 21 * DAY, a.id);
  assert.deepEqual(followUpSweep(t0 + 23 * DAY), []);
  assert.deepEqual(followUpSweep(t0 + 24 * DAY + 1000).map((s) => s.taskIds), [[a.id]]);
  ids.taskA = a.id; ids.t0 = String(t0);
});

test("V1-032: « Responsable » — the task's owner names a member; that member gets the next reminder in their own conversation", async () => {
  const list = await call("alice", "GET", `/workspaces/${ws.id}/followup/tasks`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.tasks.map((t: any) => t.title).sort(), ["Lancement du site client", "Mettre à jour la FAQ"]);
  assert.deepEqual((await call("bob", "GET", `/workspaces/${ws.id}/followup/tasks`)).json.tasks, [], "only the caller's own tasks");
  assert.equal((await call("bob", "PUT", `/workspaces/${ws.id}/followup/tasks/${ids.taskA}`, { userId: ids.bob })).status, 404);
  assert.equal((await call("sam", "PUT", `/workspaces/${ws.id}/followup/tasks/${ids.taskA}`, { userId: ids.bob })).status, 404);
  assert.equal((await call("alice", "PUT", `/workspaces/${ws.id}/followup/tasks/${ids.taskA}`, { userId: ids.sam })).status, 400, "someone outside the workspace");
  const set = await call("alice", "PUT", `/workspaces/${ws.id}/followup/tasks/${ids.taskA}`, { userId: ids.bob });
  assert.equal(set.json.tasks.find((t: any) => t.taskId === ids.taskA).assigneeName, "Bob Durand");
  const t1 = Number(ids.t0) + 30 * DAY;
  q.run("UPDATE board_tasks SET updated_at = ? WHERE id = ?", t1, ids.taskA);
  const sent = followUpSweep(t1 + 3 * DAY + 1000);
  assert.deepEqual(sent.map((s) => s.userId), [ids.bob]);
  const row = q.get<{ body: string; thread: number }>("SELECT body, thread FROM rows WHERE bot_id = ? AND body LIKE '%A gentle follow-up%' ORDER BY seq DESC LIMIT 1", bot.id)!;
  assert.ok(row.thread > 0, "Bob's own private conversation with the bot");
  assert.match(JSON.parse(row.body).text, /“Lancement du site client” — still in progress, untouched for 3 day\(s\)\. \(a priority in the team brief\)/);
  const bobRows = await call("bob", "GET", `/bots/${bot.id}/rows`);
  assert.ok(JSON.stringify(bobRows.json).includes("A gentle follow-up"), "Bob sees it in his view of the bot");
});

test("V1-032: the off switch and the delay are the managers' (1 to 30 days)", async () => {
  assert.equal((await call("bob", "PUT", `/workspaces/${ws.id}/followup`, { enabled: false })).status, 403);
  assert.equal((await call("dan", "PUT", `/workspaces/${ws.id}/followup`, { days: 0 })).status, 400);
  assert.deepEqual((await call("dan", "PUT", `/workspaces/${ws.id}/followup`, { enabled: false, days: 5 })).json, { enabled: false, days: 5 });
  const t2 = Number(ids.t0) + 60 * DAY;
  q.run("UPDATE board_tasks SET updated_at = ? WHERE id = ?", t2, ids.taskA);
  assert.deepEqual(followUpSweep(t2 + 10 * DAY), [], "off");
  await call("dan", "PUT", `/workspaces/${ws.id}/followup`, { enabled: true });
  assert.deepEqual(followUpSweep(t2 + 4 * DAY), [], "5 days now");
  assert.equal(followUpSweep(t2 + 5 * DAY + 1000).length, 1);
});

const pending = () => q.all<{ id: string; asked_user_id: string; question: string; status: string }>("SELECT id, asked_user_id, question, status FROM team_questions ORDER BY created_at");
async function say(text: string) {
  const before = seen.length;
  assert.equal((await call("alice", "POST", `/bots/${bot.id}/messages`, { text })).status, 200);
  await wait(() => seen.length > before && !bots.byId(bot.id)!.activity);
  await new Promise((r) => setTimeout(r, 150));
}

test("V1-033: a judgement call goes to the named member, who alone sees and answers it; the answer comes back to the bot", async () => {
  await say('call ask_user {"question":"Quel titre pour la réunion de lundi ?","options":["Point hebdo","Revue client"],"person":"Bob"}');
  await wait(() => pending().length === 1);
  const [qq] = pending();
  assert.equal(qq.asked_user_id, ids.bob);
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%Question envoyée à Bob Durand%'", bot.id), "the owner sees where it went");
  assert.ok(!q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%\"type\":\"question\"%'", bot.id), "no owner question card");
  const bobs = await call("bob", "GET", `/workspaces/${ws.id}/questions`);
  assert.deepEqual(bobs.json.questions.map((x: any) => [x.question, x.options, x.status]), [["Quel titre pour la réunion de lundi ?", ["Point hebdo", "Revue client"], "pending"]]);
  assert.deepEqual((await call("alice", "GET", `/workspaces/${ws.id}/questions`)).json.questions, [], "asked to Bob only");
  assert.equal((await call("sam", "GET", `/workspaces/${ws.id}/questions`)).status, 404);
  assert.equal((await call("dan", "POST", `/workspaces/${ws.id}/questions/${qq.id}/answer`, { answer: "Point hebdo" })).status, 404, "only the person asked");
  assert.equal((await call("bob", "POST", `/workspaces/${ws.id}/questions/${qq.id}/answer`, { answer: "" })).status, 400);
  const before = seen.length;
  const ans = await call("bob", "POST", `/workspaces/${ws.id}/questions/${qq.id}/answer`, { answer: "Point hebdo" });
  assert.equal(ans.status, 200);
  assert.equal(ans.json.question.status, "answered");
  await wait(() => seen.slice(before).some((s) => s.includes("[Answer from Bob Durand")));
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%Bob Durand a répondu%'", bot.id));
  assert.equal((await call("bob", "POST", `/workspaces/${ws.id}/questions/${qq.id}/answer`, { answer: "Revue client" })).status, 409);
  await wait(() => !bots.byId(bot.id)!.activity);
});

test("V1-033: owner-only matters (money, the vault, the owner's computer, deleting) never go to someone else", async () => {
  for (const s of ["Je paie la facture de 300 € ?", "Je prends le mot de passe dans le coffre ?", "J'utilise ton ordinateur pour ça ?", "Je supprime l'ancien dossier ?"]) assert.ok(isOwnerOnly(s), s);
  assert.ok(!isOwnerOnly("Quel titre pour la réunion de lundi ?"));
  const count = pending().length;
  await say('call ask_user {"question":"Je paie la facture de 300 € au fournisseur ?","person":"Bob Durand"}');
  assert.equal(pending().length, count, "nothing for Bob");
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%\"type\":\"question\"%' AND body LIKE '%facture de 300%'", bot.id), "the owner's own question card");
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%cette question reste la tienne%'", bot.id));
});

test("V1-033: an unknown name, someone outside, or an unshared bot: an error the bot can act on, nothing sent", async () => {
  const count = pending().length;
  await say('call ask_user {"question":"Quel visuel pour la bannière ?","person":"Zoé"}');
  assert.equal(pending().length, count);
  assert.ok(results.some((r) => r.includes("Nobody called") && r.includes("Atelier") && r.includes("Bob Durand")), "the bot is told who it can ask");
  await say('call ask_user {"question":"Quel visuel pour la bannière ?","person":"Sam Stranger"}');
  assert.equal(pending().length, count, "not a member of the workspace");
  assert.ok(results.some((r) => r.includes("Nobody called") && r.includes("Sam Stranger")));
  // An unshared bot cannot name anyone.
  assert.equal((await call("alice", "PATCH", `/bots/${solo.id}`, { model: "tb:tb-1", autonomy: "trusted" })).status, 200);
  assert.equal((await call("alice", "POST", `/bots/${solo.id}/messages`, { text: 'call ask_user {"question":"Quel visuel ?","person":"Bob"}' })).status, 200);
  await wait(() => results.some((r) => r.includes("You are not shared with a team")));
  assert.equal(pending().length, count);
  // The owner's own name: the usual card.
  await say('call ask_user {"question":"Quel visuel pour la bannière ?","person":"Alice Martin"}');
  assert.equal(pending().length, count);
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND body LIKE '%\"type\":\"question\"%' AND body LIKE '%bannière%'", bot.id));
});
