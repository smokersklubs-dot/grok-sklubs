import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Spec 09 — V1-030 « Alertes de projet »: the shared bot watches the team's projects and alerts the person responsible
// (teamwatch.ts, and its part of the quiet preparation pass in agent/nudges.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-watch-"));
process.env.SESSION_SECRET = "team-watch-secret-team-watch-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "tw:tw-1";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS", "HOSTED_MODE", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots } = await import("../src/store.js");
const { PREP_MARK, preparationPass } = await import("../src/agent/nudges.js");
const { teamWatchSweep, teamWatchPass, briefPerson } = await import("../src/teamwatch.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";

/** Scripted pass model: the first turn of a pass makes the calls queued in `script`, then « nothing ». */
const systems: string[] = [];
const toolResults: string[] = [];
let script: { name: string; input: Record<string, unknown> }[] = [];
let n = 0;
registerProvider({
  id: "tw", label: "Watch test", models: ["tw-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    systems.push(req.system);
    const usage = { inputTokens: 10, outputTokens: 5, cachedTokens: 0 };
    const last = req.messages[req.messages.length - 1];
    if (last.content.some((b) => b.type === "tool_result")) toolResults.push(JSON.stringify(last.content));
    const calls = script; script = [];
    const content: Block[] = calls.length ? calls.map((c) => ({ type: "tool_use", id: `u${++n}`, name: c.name, input: c.input })) : [{ type: "text", text: "nothing" }];
    return { content, stopReason: calls.length ? "tool_use" : "end", model: req.model, usage };
  },
});

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", origin: "http://localhost", host: "localhost", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie"); if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
const DAY = 86_400_000;

const ids: Record<string, string> = {};
for (const [who, name, locale] of [["alice", "Alice Martin", "fr"], ["bob", "Bob Durand", "fr"], ["cora", "Cora Lemoine", "en"], ["dan", "Dan Admin", "fr"], ["sam", "Sam Stranger", "fr"]]) {
  const r = await call(who, "POST", "/auth/signup", { email: `${who}@example.com`, name, password: "password-1", locale });
  ids[who] = r.json.user.id;
}
const ws = (await call("alice", "POST", "/workspaces", { name: "Atelier" })).json.workspace;
for (const [who, role] of [["bob", "member"], ["cora", "member"], ["dan", "admin"]]) q.run("INSERT INTO workspace_members (workspace_id, user_id, role, created_at) VALUES (?, ?, ?, ?)", ws.id, ids[who], role, Date.now());
const bot = (await call("alice", "GET", "/bots")).json.bots[0];
assert.equal((await call("alice", "PATCH", `/bots/${bot.id}`, { model: "tw:tw-1" })).status, 200);
assert.equal((await call("alice", "PUT", `/bots/${bot.id}/share`, { workspaceId: ws.id, access: "all" })).status, 200);
const BRIEF = "## Objectifs\n- Livrer le site client avant Noël\n\n## Priorités\n- Lancement du site client\n\n## Qui décide quoi\n- Cora Lemoine : site client, maquettes et lancement\n- Alice Martin : budget";
assert.equal((await call("alice", "PUT", `/workspaces/${ws.id}/brief`, { text: BRIEF })).status, 200);

const mk = async (title: string, deps: string[] = []) => (await call("alice", "POST", "/board/tasks", { title, botId: bot.id, deps })).json.task;
const lastRow = (like: string, kind = "message") => q.get<{ body: string; thread: number; kind: string }>("SELECT body, thread, kind FROM rows WHERE bot_id = ? AND kind = ? AND body LIKE ? ORDER BY seq DESC LIMIT 1", bot.id, kind, `%${like}%`);
const t0 = Date.UTC(2026, 10, 2, 9);
const alerts = () => q.all<{ matter: string; user_id: string; status: string; trimmed: number }>("SELECT matter, user_id, status, trimmed FROM team_alerts ORDER BY created_at");

test("settings: on by default, 3 per person per day; managers change them; members cannot; strangers get a 404", async () => {
  const v = await call("bob", "GET", `/workspaces/${ws.id}/watch`);
  assert.equal(v.status, 200);
  assert.deepEqual(v.json.settings, { enabled: true, perDay: 3 });
  assert.equal(v.json.canEdit, false);
  assert.deepEqual(v.json.mine, []);
  assert.equal((await call("sam", "GET", `/workspaces/${ws.id}/watch`)).status, 404);
  assert.equal((await call("bob", "PUT", `/workspaces/${ws.id}/watch`, { enabled: false })).status, 403);
  assert.equal((await call("sam", "PUT", `/workspaces/${ws.id}/watch`, { enabled: false })).status, 404);
  const bad = await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { perDay: 11 });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /entre 1 et 10/);
  assert.deepEqual((await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { perDay: 2 })).json, { enabled: true, perDay: 2 });
  assert.equal((await call("dan", "GET", `/workspaces/${ws.id}/watch`)).json.canEdit, true);
});

test("the brief's « Qui décide quoi » names the person for an area (one person per line, a shared word)", () => {
  const b = bots.byId(bot.id)!;
  assert.equal(briefPerson(b, ws.id, "Maquette de la page d'accueil"), ids.cora);
  assert.equal(briefPerson(b, ws.id, "Budget du trimestre"), ids.alice);
  assert.equal(briefPerson(b, ws.id, "Ranger le dépôt"), null);
});

test("a blocked task others wait for: its responsible member is alerted in their own conversation, the owner gets a digest", async () => {
  const logo = await mk("Créer le logo");
  const page = await mk("Page d'accueil", [logo.id]);
  q.run("UPDATE board_tasks SET state = 'blocked', note = 'il manque les couleurs de la marque', started_at = ?, updated_at = ? WHERE id = ?", t0, t0, logo.id);
  q.run("INSERT INTO team_task_assignees (task_id, user_id, set_by, at) VALUES (?, ?, ?, ?)", logo.id, ids.bob, ids.alice, t0);
  const sent = teamWatchSweep(t0 + 1000);
  assert.deepEqual(sent.map((s) => [s.userId, s.matter]), [[ids.bob, `blocked:${logo.id}`]]);
  const msg = lastRow("Alerte de projet — « Créer le logo »")!;
  assert.ok(msg.thread > 0, "Bob's own private conversation with the bot");
  const text = JSON.parse(msg.body).text as string;
  assert.match(text, /est bloquée et d'autres tâches l'attendent/);
  assert.match(text, /En attente derrière elle : « Page d'accueil »/);
  assert.match(text, /Prochaine étape : débloque-la : il manque les couleurs de la marque\./);
  assert.match(text, /« C'est noté », « Plus tard » ou « Pas pour moi » \(elle passe alors à Alice Martin\)/);
  const digest = JSON.parse(lastRow("Veille d'équipe", "notice")!.body);
  assert.equal(digest.kind, "notice");
  assert.match(digest.text, /Bob Durand — « « Créer le logo » est bloquée/);
  // Bob sees it in his view of the bot and in the panel; Cora does not; the owner sees who got what.
  assert.ok(JSON.stringify((await call("bob", "GET", `/bots/${bot.id}/rows`)).json).includes("Alerte de projet"));
  assert.ok(!JSON.stringify((await call("cora", "GET", `/bots/${bot.id}/rows`)).json).includes("Alerte de projet"));
  const bobs = (await call("bob", "GET", `/workspaces/${ws.id}/watch`)).json;
  assert.deepEqual(bobs.mine.map((a: any) => [a.kind, a.status, a.forOwner]), [["blocked_dep", "sent", false]]);
  assert.deepEqual(bobs.sent, [], "only the bots' owner sees what was sent");
  const owner = (await call("alice", "GET", `/workspaces/${ws.id}/watch`)).json;
  assert.deepEqual(owner.sent.map((a: any) => [a.toName, a.kind, a.toOwner]), [["Bob Durand", "blocked_dep", false]]);
  // Dedupe: the same finding is not sent again until it changes.
  assert.deepEqual(teamWatchSweep(t0 + 2000), []);
  q.run("UPDATE board_tasks SET note = 'il manque le fichier vectoriel' WHERE id = ?", logo.id);
  assert.deepEqual(teamWatchSweep(t0 + 3000).map((s) => s.userId), [ids.bob], "a new reason: sent again");
  ids.logo = logo.id; ids.page = page.id;
});

test("the daily limit per person (the workspace's setting) holds the rest until the next day", async () => {
  // Bob already got 2 today (the limit is 2): a third finding for him waits.
  const a = await mk("Textes de la FAQ");
  const b = await mk("Relire la FAQ", [a.id]);
  q.run("UPDATE board_tasks SET state = 'review', started_at = ?, updated_at = ? WHERE id = ?", t0 - 2 * DAY, t0 - 2 * DAY, a.id);
  q.run("INSERT INTO team_task_assignees (task_id, user_id, set_by, at) VALUES (?, ?, ?, ?)", a.id, ids.bob, ids.alice, t0);
  assert.deepEqual(teamWatchSweep(t0 + 4000), [], "limit reached for Bob today");
  const next = teamWatchSweep(t0 + DAY);
  assert.deepEqual(next.map((s) => [s.userId, s.matter]), [[ids.bob, `review:${a.id}`]]);
  assert.match(JSON.parse(lastRow("attend une relecture")!.body).text, /Prête à relire depuis le 2026-10-31\. En attente derrière elle : « Relire la FAQ »/);
  ids.b = b.id;
});

test("no named member: the person the brief names for that area; else the owner, in the bot's chat", async () => {
  // A priority of the brief nobody launched while other work runs → Cora (« site client… lancement »).
  const launch = await mk("Lancement du site client");
  const other = await mk("Ranger le dépôt");
  q.run("UPDATE board_tasks SET created_at = ? WHERE id = ?", t0, launch.id);
  q.run("UPDATE board_tasks SET state = 'running', started_at = ?, updated_at = ? WHERE id = ?", t0 + DAY, t0 + DAY, other.id);
  // A launched task whose start date passed a day ago → nobody named, no brief line → the owner.
  const late = await mk("Archiver les factures 2025");
  q.run("UPDATE board_tasks SET armed = 1, start_at = ? WHERE id = ?", t0, late.id);
  const sent = teamWatchSweep(t0 + 2 * DAY);
  assert.deepEqual(sent.map((s) => [s.userId, s.matter]).sort(), [[ids.alice, `late:${late.id}`], [ids.cora, `drift:${launch.id}`]].sort());
  const cora = lastRow("is a priority of the team brief")!;
  assert.ok(cora.thread > 0);
  assert.match(JSON.parse(cora.body).text, /“Lancement du site client” is a priority of the team brief and nobody launched it\nOther work of .* runs while this priority waits\.\nNext step: launch it/);
  const mine = lastRow("devait commencer le 2026-11-02")!;
  assert.equal(mine.thread, 0, "the owner reads it in the bot's chat");
  assert.match(JSON.parse(mine.body).text, /« C'est noté » ou « Plus tard »\.$/);
  ids.launch = launch.id; ids.late = late.id;
});

test("owner-only matters (money, deleting…) always go to the owner, whoever is responsible", async () => {
  const pay = await mk("Payer la facture du fournisseur");
  await mk("Envoyer le bilan", [pay.id]);
  q.run("UPDATE board_tasks SET state = 'blocked', note = 'en attente du RIB', started_at = ?, updated_at = ? WHERE id = ?", t0, t0, pay.id);
  q.run("INSERT INTO team_task_assignees (task_id, user_id, set_by, at) VALUES (?, ?, ?, ?)", pay.id, ids.bob, ids.alice, t0);
  const sent = teamWatchSweep(t0 + 3 * DAY);
  assert.deepEqual(sent.filter((s) => s.matter === `blocked:${pay.id}`).map((s) => s.userId), [ids.alice]);
});

test("the audience check: what the owner wrote elsewhere and contact details never reach the member", async () => {
  const secret = "le client Dupont menace de partir si le prix augmente encore cette année";
  // The owner's own message in the bot's chat (private to them).
  const { rows } = await import("../src/store.js");
  rows.append(bots.byId(bot.id)!, { kind: "message", role: "user", text: secret }, 0);
  const shot = await mk("Photos du catalogue");
  await mk("Mise en page du catalogue", [shot.id]);
  q.run("UPDATE board_tasks SET state = 'blocked', note = ?, started_at = ?, updated_at = ? WHERE id = ?", `${secret}, écrire à paul.dupont@client.fr`, t0, t0, shot.id);
  q.run("INSERT INTO team_task_assignees (task_id, user_id, set_by, at) VALUES (?, ?, ?, ?)", shot.id, ids.cora, ids.alice, t0);
  const sent = teamWatchSweep(t0 + 4 * DAY);
  assert.deepEqual(sent.filter((s) => s.matter === `blocked:${shot.id}`).map((s) => s.userId), [ids.cora]);
  const text = JSON.parse(lastRow("“Photos du catalogue” is blocked")!.body).text as string;
  assert.ok(!text.includes("menace de partir"), text);
  assert.ok(!text.includes("paul.dupont@client.fr"), text);
  assert.match(text, /\[removed\]/);
  assert.equal(alerts().find((a) => a.matter === `blocked:${shot.id}`)!.trimmed, 1);
  assert.match(JSON.parse(lastRow("Veille d'équipe", "notice")!.body).text, /Cora Lemoine — .*\(détails privés retirés\)/);
});

test("« Plus tard » brings it back a day later; « Pas pour moi » passes it to the owner; only the person alerted answers", async () => {
  const bobs = (await call("bob", "GET", `/workspaces/${ws.id}/watch`)).json.mine;
  const logoAlert = bobs.find((a: any) => a.title.includes("Créer le logo"));
  const url = `/workspaces/${ws.id}/watch/alerts/${logoAlert.id}`;
  assert.equal((await call("cora", "POST", url, { action: "seen" })).status, 404, "not hers");
  assert.equal((await call("sam", "POST", url, { action: "seen" })).status, 404);
  assert.equal((await call("bob", "POST", url, { action: "maybe" })).status, 400);
  const later = await call("bob", "POST", url, { action: "later" });
  assert.equal(later.json.alert.status, "later");
  const at = later.json.alert.snoozeUntil as number;
  assert.ok(at > Date.now());
  // Snoozed: back once the day is over (and only then).
  assert.ok(!teamWatchSweep(at - 1000).some((s) => s.matter === `blocked:${ids.logo}`));
  assert.ok(teamWatchSweep(at + 1000).some((s) => s.matter === `blocked:${ids.logo}` && s.userId === ids.bob));
  // « Pas pour moi »: the owner gets it in the bot's chat; the next change of that matter goes to the owner.
  const nm = await call("bob", "POST", url, { action: "not_mine" });
  assert.equal(nm.json.alert.status, "not_mine");
  assert.match(JSON.parse(lastRow("n'est pas pour elle ou lui", "notice")!.body).text, /Bob Durand dit que cette alerte de projet n'est pas pour elle ou lui : « « Créer le logo »/);
  assert.equal((await call("bob", "POST", url, { action: "seen" })).status, 409);
  q.run("UPDATE board_tasks SET note = 'toujours rien reçu' WHERE id = ?", ids.logo);
  const again = teamWatchSweep(at + 3 * DAY);
  assert.deepEqual(again.filter((s) => s.matter === `blocked:${ids.logo}`).map((s) => s.userId), [ids.alice]);
  // The owner's own alert: « Pas pour moi » does not apply.
  const own = (await call("alice", "GET", `/workspaces/${ws.id}/watch`)).json.mine.find((a: any) => a.forOwner);
  assert.equal((await call("alice", "POST", `/workspaces/${ws.id}/watch/alerts/${own.id}`, { action: "not_mine" })).status, 400);
  assert.equal((await call("alice", "POST", `/workspaces/${ws.id}/watch/alerts/${own.id}`, { action: "seen" })).json.alert.status, "seen");
});

test("the off switch: no alert at all", async () => {
  await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { enabled: false });
  q.run("UPDATE board_tasks SET note = 'encore autre chose' WHERE id = ?", ids.logo);
  assert.deepEqual(teamWatchSweep(t0 + 30 * DAY), []);
  assert.equal(teamWatchPass(bots.byId(bot.id)!), null, "the pass works as before");
  await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { enabled: true, perDay: 3 });
});

test("the quiet pass of a shared bot reads the team board and alerts the responsible person (team_alert)", async () => {
  systems.length = 0;
  script = [{ name: "team_alert", input: { matter_key: "site:devis-client", state: "waiting-reply", person: "Cora", title: "Le client attend une réponse sur la maquette", body: "Une demande du client sur la maquette attend depuis lundi.", next_action: "réponds au client ou dis-moi qui le fait" } }];
  const r = await preparationPass(bot.id, true);
  assert.deepEqual(r, { status: "raised", title: "Le client attend une réponse sur la maquette" });
  const sys = systems.find((s) => s.startsWith(PREP_MARK))!;
  assert.match(sys, /You also watch the projects of the team Atelier/);
  assert.match(sys, /"Lancement du site client" — waiting, priority 3, responsible: Cora Lemoine, a priority of the brief/);
  assert.match(sys, /People who can receive an alert: .*Bob Durand.*Cora Lemoine/);
  assert.ok(toolResults.some((t) => t.includes("Sent to Cora Lemoine")));
  const row = lastRow("Le client attend une réponse")!;
  assert.ok(row.thread > 0);
  // Same matter, same state: never twice.
  script = [{ name: "team_alert", input: { matter_key: "site:devis-client", state: "waiting-reply", person: "Cora", title: "Encore", body: "x", next_action: "y" } }];
  await preparationPass(bot.id, true);
  assert.ok(toolResults.some((t) => t.includes("Already sent in this state")));
});

test("in a pass: what was read in the owner's sources is not repeated; owner-only matters become the owner's nudge", () => {
  const b = bots.byId(bot.id)!;
  const team = teamWatchPass(b, t0 + 40 * DAY)!;
  const mail = "Bonjour, suite à notre échange le budget de la refonte passe de vingt à trente mille, merci de garder ça entre nous";
  team.seen(mail);
  const raised: string[] = [];
  const raise = (_m: string, title: string) => { raised.push(title); return { ok: true }; };
  const out = team.alert({ matter_key: "refonte", state: "new", person: "Bob Durand", title: "La refonte change d'ampleur", body: "suite à notre échange le budget de la refonte passe de vingt à trente mille.", next_action: "prépare le planning" }, raise);
  assert.match(out, /Sent to Bob Durand \(private details were taken out\)/);
  const text = JSON.parse(lastRow("La refonte change d'ampleur")!.body).text as string;
  assert.ok(!text.includes("passe de vingt à trente mille"), text);
  assert.match(team.alert({ matter_key: "facture", state: "due", person: "Bob Durand", title: "Payer la facture de 300 €", body: "Elle arrive à échéance.", next_action: "payer" }, raise), /raised to Alice Martin as a nudge/);
  assert.deepEqual(raised, ["Payer la facture de 300 €"]);
  assert.match(team.alert({ matter_key: "x", state: "y", person: "Zoé", title: "t", body: "b", next_action: "n" }, raise), /Nobody of Atelier match/);
  assert.match(team.alert({ matter_key: "x", state: "y", person: "Sam Stranger", title: "t", body: "b", next_action: "n" }, raise), /Nobody/);
  team.finish();
  assert.match(JSON.parse(lastRow("Veille d'équipe", "notice")!.body).text, /Bob Durand — « La refonte change d'ampleur » \(détails privés retirés\)/);
});


test("a prepared team alert is discarded when the owner switches the watch off", async () => {
  const pass = teamWatchPass(bots.byId(bot.id)!, t0 + 50 * DAY)!;
  await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { enabled: false });
  try {
    let ownerAlert = false;
    const result = pass.alert({ matter_key: "stale", state: "new", title: "Payer la facture", body: "Échéance", next_action: "payer" }, () => { ownerAlert = true; return { ok: true }; });
    assert.match(result, /team context changed/);
    assert.equal(ownerAlert, false);
    assert.equal(pass.firstTitle, null);
  } finally { await call("dan", "PUT", `/workspaces/${ws.id}/watch`, { enabled: true, perDay: 3 }); }
});
