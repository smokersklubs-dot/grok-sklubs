import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import type { BotRecord } from "../src/store.js";
import type { ToolContext } from "../src/agent/tools.js";
import type { TurnRequest } from "../src/llm/types.js";

// Ce qui marchait avant cette version continue de marcher après la mise à jour : la charte et les faits validés des bots
// rangés dans un projet, la recherche dans les documents (« HT », « CA »…), « Valider » un objectif après « merci », les
// demandes gardées au résumé d'une longue conversation, un e-mail parti annoncé comme parti, les notes de projet.
const dir = mkdtempSync(path.join(tmpdir(), "sklubot-release-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: path.join(dir, "test.db"), SESSION_SECRET: "test-only-release-regressions", NO_SCHEDULER: "1", COMPUTER: "browser", OPEN_SIGNUP: "1",
  EMAIL_VERIFICATION: "0", DEFAULT_MODEL: "release:local" });
// Gmail, on this machine: accepts every e-mail, then fails to give its copy back.
let readBack = 503, given = true, sent = 0;
const gmail = createServer(async (req, res) => {
  for await (const _ of req) { /* the message */ }
  const post = req.url!.includes("/messages/send");
  res.statusCode = post ? 200 : readBack;
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify(post ? (given ? { id: `m${++sent}`, threadId: `t${sent}` } : {}) : { error: { code: readBack } }));
});
await new Promise<void>((done) => gmail.listen(0, "127.0.0.1", done));
Object.assign(process.env, { GOOGLE_API_URL: `http://127.0.0.1:${(gmail.address() as AddressInfo).port}`, ALLOW_PRIVATE_FETCH: "1", MAIL_PROOF_WAIT_MS: "5" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS", "HOSTED_MODE", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "DATA_KEY", "DATA_KEYS"]) delete process.env[k];

// The database as the version in production left it: an account with a kit, facts and a journal, two projects, no project table yet.
{
  const old = new DatabaseSync(process.env.DB_PATH!);
  const { migrate } = await import("../src/migrations/index.js");
  migrate(old, process.env.DB_PATH!, undefined, () => {});
  old.exec(`
    CREATE TABLE IF NOT EXISTS user_brand (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS validated_facts (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, text TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'other', source TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'proposed', proposed_by_bot TEXT NOT NULL DEFAULT '', proposed_by_name TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, validated_at INTEGER, validated_by TEXT, retracted_at INTEGER, updated_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS design_journal (id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, topic TEXT NOT NULL, decision TEXT NOT NULL, why TEXT NOT NULL DEFAULT '', by_kind TEXT NOT NULL, bot_id TEXT, created_at INTEGER NOT NULL);
    INSERT INTO users (id, email, name, pass_hash, created_at) VALUES ('usr_old', 'old@example.test', 'Ancien', 'x', 1);
    INSERT INTO bot_sections (id, user_id, name, position, created_at) VALUES ('sec_1', 'usr_old', 'Atelier 1', 0, 1), ('sec_2', 'usr_old', 'Atelier 2', 1, 1);
    INSERT INTO user_brand VALUES ('usr_old', '{"name":"Lueur","logo":"lueur.svg","colors":{"primary":"#222222","accent":"#123456","background":"#ffffff","text":"#000000"},"fonts":{"heading":"","body":""},"tone":"","avoid":""}', 5);
    INSERT INTO validated_facts (id, user_id, text, category, status, created_at, validated_at, validated_by, updated_at) VALUES ('vf_1', 'usr_old', 'Garantie 3 ans sur les moulins', 'guarantee', 'validated', 6, 6, 'usr_old', 6);
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 25) INSERT INTO design_journal SELECT 'dj_' || i, 'usr_old', 'colors', 'Accent #123456 partout, choix ' || i, '', 'user', NULL, 7 FROM n;
    WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 15) INSERT INTO validated_facts (id, user_id, text, category, status, created_at, updated_at) SELECT 'vp_' || i, 'usr_old', 'Proposition numéro ' || i, 'other', 'proposed', 8, 8 FROM n;`);
  // A bot of the first project proposed a fact that still waits.
  const cols = (old.prepare("PRAGMA table_info(bots)").all() as { name: string; type: string; notnull: number; dflt_value: unknown; pk: number }[]).filter((c) => c.name !== "section_id" && (c.pk || (c.notnull && c.dflt_value === null)));
  old.prepare(`INSERT INTO bots (section_id, ${cols.map((c) => c.name)}) VALUES ('sec_1', ${cols.map(() => "?")})`)
    .run(...cols.map((c) => (c.name === "id" ? "bot_old" : c.name === "user_id" ? "usr_old" : c.type === "TEXT" ? "Ancien" : 1)));
  old.exec("INSERT INTO validated_facts (id, user_id, text, category, status, proposed_by_bot, created_at, updated_at) VALUES ('vp_bot', 'usr_old', 'Livré en 48 h', 'other', 'proposed', 'bot_old', 9, 9)");
  old.close();
}

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { users, bots, rows, history, memories, sections } = await import("../src/store.js");
const { q, db } = await import("../src/db.js");
const { buildSystemPrompt } = await import("../src/agent/prompt.js");
const { designJournal } = await import("../src/designjournal.js");
const { facts } = await import("../src/facts.js");
const { factTools } = await import("../src/agent/facttools.js");
const { placeTools, searchDocs, addDoc } = await import("../src/agent/memoryplaces.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { createGoal, goals, goalAction } = await import("../src/agent/goals.js");
const { setCriteria, startReview, recordEvidence } = await import("../src/agent/goalcriteria.js");
const { decisionVersion } = await import("../src/agent/decision-context.js");
const { compactIfNeeded, SUMMARY_SECTIONS } = await import("../src/agent/memory.js");
const { trashNote } = await import("../src/agent/memorybook.js");
const { runNativeTool } = await import("../src/native/tools.js");
const { accounts } = await import("../src/native/accounts.js");
const { setSendHoldMs } = await import("../src/native/sendhold.js");
const { seal, createSession, SESSION_COOKIE } = await import("../src/auth.js");
const { sendKey, onceOnly } = await import("../src/agent/sendguard.js");
const { routines, runs } = await import("../src/routines.js");
const { trackRun } = await import("../src/routineplus.js");
const { setRoutineAutomation } = await import("../src/automations.js");
const { clearYesNo, amendedAnswer } = await import("../src/voice/callflow.js");
after(() => { gmail.close(); db.close(); rmSync(dir, { recursive: true, force: true }); });

let summarised = "";
registerProvider({ id: "release", label: "Local", models: ["local"], available: () => true, async runTurn(req: TurnRequest) {
  const asked = JSON.stringify(req.messages);
  if (!asked.includes("## " + SUMMARY_SECTIONS[0])) return { content: [{ type: "text", text: "[]" }], stopReason: "end", model: "local", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  summarised = asked;
  return { content: [{ type: "text", text: SUMMARY_SECTIONS.map((h) => `## ${h}\nLe devis du chantier reste à finir, avec ses noms et ses montants.`).join("\n") }], stopReason: "end", model: "local", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
} } as never);

const owner = () => users.byId("usr_old")!;
const make = (sectionId: string | null = null, model = "release:local"): BotRecord => {
  const b = bots.create("usr_old", { name: "Rédaction", model });
  if (sectionId) bots.patch(b.id, { sectionId });
  return bots.byId(b.id)!;
};
const say = (bot: BotRecord, text: string) => rows.append(bot, { kind: "message", role: "user", text });
const ctx = (bot: BotRecord, patch: Partial<ToolContext> = {}) => ({ bot, user: owner(), thread: 0, depth: 0, origin: "user", signal: AbortSignal.timeout(10_000), ...patch } as ToolContext);
const prompt = (bot: BotRecord) => buildSystemPrompt(bot, owner(), { browser: false, shell: false, connectorNames: [] });

test("after the update, a bot placed in a project keeps the kit, the validated facts and the design choices it had", () => {
  for (const section of ["sec_1", "sec_2", null]) {
    const text = prompt(make(section));
    assert.match(text, /lueur\.svg/, String(section));
    assert.match(text, /Garantie 3 ans sur les moulins/, String(section));
    assert.equal(designJournal.list("usr_old", section).length, 25, String(section));
  }
  // Once: what the owner changes in one project afterwards belongs to that project; a new project starts empty.
  const fact = facts.list("usr_old", "sec_1")[0];
  assert.notEqual(fact.id, facts.list("usr_old", "sec_2")[0].id);
  // What still waits for the owner waits in one place, where the bot that proposed it works; a copy uses up none of the account's room.
  assert.deepEqual(["sec_1", "sec_2"].map((s) => facts.list("usr_old", s).map((f) => [f.text, f.status])), [
    [["Livré en 48 h", "proposed"], ["Garantie 3 ans sur les moulins", "validated"]], [["Garantie 3 ans sur les moulins", "validated"]]].map((l, i) => facts.list("usr_old", ["sec_1", "sec_2"][i])[0]?.status === "validated" ? [...l].reverse() : l));
  assert.ok(!facts.list("usr_old", null).some((f) => f.text === "Livré en 48 h"));
  const bot = make("sec_1");
  assert.ok(designJournal.add("usr_old", { topic: "layout", decision: "Deux colonnes" }, { kind: "bot", botId: bot.id }, "sec_1"));
  assert.ok(facts.propose("usr_old", bot, { text: "Ouvert le samedi", category: "other" }).created);
  const fresh = sections.create("usr_old", "Atelier 3").id;
  assert.doesNotMatch(prompt(make(fresh)), /lueur\.svg|Garantie 3 ans/);
});

test("a claims card asked before the update is still answered by its owner; one from another project is not", async () => {
  const me = users.create("cards@example.test", "Cartes", "x", "fr");
  const token = `${SESSION_COOKIE}=${createSession(me.id).token}`;
  const one = sections.create(me.id, "Un").id, two = sections.create(me.id, "Deux").id;
  const bot = bots.create(me.id, { name: "Cartes" });
  bots.patch(bot.id, { sectionId: one });
  const card = (sectionId?: string) => rows.append(bots.byId(bot.id)!, { kind: "card", card: { type: "claims", ...(sectionId ? { sectionId } : {}), where: "page", claims: [{ text: "Livré en 48 h", kinds: ["other"] }], total: 1, status: "pending" } } as never).seq;
  const validate = (seq: number) => api.request(`/bots/${bot.id}/rows/${seq}/claims`, { method: "POST", headers: { "content-type": "application/json", cookie: token }, body: JSON.stringify({ action: "validate", index: 0, category: "other" }) });
  assert.equal((await validate(card())).status, 200);
  assert.equal((await validate(card(one))).status, 200);
  assert.equal((await validate(card(two))).status, 409);
});

test("« HT », « CA » or two countries in the question do not hide the owner's documents", async () => {
  const bot = make();
  addDoc("usr_old", { kind: "bot", id: bot.id }, "Tarif livraison", "Tarif de livraison : 12 euros par palette, prix HT du sachet kraft 0,20 euro.");
  for (const query of ["tarif HT livraison palette", "prix HT sachet kraft", "CA HT sachet kraft", "tarif livraison palette France Belgique"])
    assert.equal(searchDocs(bot, query).length, 1, query);
  assert.equal(searchDocs(bot, "tarif livraison palette", 5, "FR").length, 1);
  const tool = placeTools.find((t) => t.spec.name === "docs_search")!;
  assert.match(String((await tool.run({ query: "tarif HT livraison palette" }, ctx(bot))).content), /12 euros/);
  // Two documents for two countries: the country is still asked for.
  for (const [name, market] of [["Grille France", "FR"], ["Grille Belgique", "BE"]]) addDoc("usr_old", { kind: "bot", id: bot.id }, name, "Remise fidélité des revendeurs agréés : selon la grille.", { market });
  assert.equal(searchDocs(bot, "remise fidélité revendeurs agréés").clarify, true);
  assert.equal(searchDocs(bot, "remise fidélité revendeurs agréés France")[0].market, "FR");
});

test("« Valider » closes a goal that waited before the update, or after a polite word; a real change still asks to check again", () => {
  const waiting = () => {
    const bot = make();
    const g = createGoal(bot, { objective: "Préparer la fiche produit", origin: "user", thread: 0 });
    setCriteria(g.id, ["Lieu", "Quantité", "Référence"]);
    assert.ok(!recordEvidence(g.id, ["Paris", "800 unités", "V2"]));
    startReview(g.id, "Fait", "Preuves", decisionVersion(goals.byId(g.id)!, true));
    return { bot, g: goals.set(goals.byId(g.id)!, { status: "blocked" }) };
  };
  const old = waiting();
  q.run("DELETE FROM goal_review_inputs WHERE goal_id = ?", old.g.id);
  say(old.bot, "Super, merci !");
  assert.equal(goalAction(old.bot, old.g.id, "accept").status, "complete");
  const polite = waiting();
  for (const t of ["Merci beaucoup", "Quelle heure est-il à Tokyo ?", "Merci. Quel est le prix total ?", "Super, garde-le comme ça", "Parfait, ne change rien !", "En fait c'est parfait",
    "Great, keep it as is.", "Combien de temps garde-t-on ce tarif ?"]) say(polite.bot, t);
  assert.equal(goalAction(polite.bot, polite.g.id, "accept").status, "complete");
  for (const t of ["Finalement, 2 000 unités.", "Merci ! Ajoute aussi 50 sacs.", "Super. Enlève la remise", "Tu peux remplacer le prix par 40 € ?", "Pourquoi pas un prix à 40 € ?", "Parfait, mais garde le logo d'avant", "Merci, sans la TVA"]) {
    const changed = waiting();
    say(changed.bot, t);
    assert.throws(() => goalAction(changed.bot, changed.g.id, "accept"), /predates a change/, t);
  }
});

test("a long conversation is condensed without losing the requests that share words with an archived note", async () => {
  const bot = make();
  const note = memories.add(bot.id, "Le client Durand veut un devis pour le carrelage.", "learned");
  q.run("UPDATE memories SET status = 'archived' WHERE id = ?", note.id);
  const said = ["Le client Durand veut un devis pour le carrelage, avant jeudi 15 h.", "Rappel : le code du portail est rangé chez Mme Petit."];
  const items: unknown[] = [];
  for (let i = 0; i < 10; i++) {
    const text = said[i] ?? `Question numéro ${i} sur le chantier.`;
    say(bot, text);
    items.push({ role: "user", content: [{ type: "text", text }] }, { role: "assistant", content: [{ type: "text", text: "Réponse " + "x".repeat(2000) }] });
  }
  assert.ok(trashNote("usr_old", memories.add(bot.id, "Le code du portail est rangé chez Mme Petit.", "chat").id));
  history.replace(bot.id, bot.generation, items as never, 0);
  const out = await compactIfNeeded(bot, true);
  assert.ok(out.changed);
  const kept = JSON.stringify(history.load(bot.id, bot.generation, 0)[0]);
  assert.match(summarised, /Durand veut un devis pour le carrelage, avant jeudi/, "the summary is written from it");
  assert.match(kept, /Durand veut un devis pour le carrelage, avant jeudi/, "and the owner's words travel with it");
  assert.doesNotMatch(kept, /code du portail/, "what the owner removed stays out");
});

test("a request written after a short note was removed is kept, even with the words of that note", async () => {
  const bot = make();
  const items: unknown[] = [];
  const add = (text: string) => { say(bot, text); items.push({ role: "user", content: [{ type: "text", text }] }, { role: "assistant", content: [{ type: "text", text: "Réponse " + "x".repeat(2000) }] }); };
  add("Livraison le mardi, merci de le noter.");
  assert.ok(trashNote("usr_old", memories.add(bot.id, "Livraison le mardi", "chat").id));
  q.run("UPDATE rows SET created_at = created_at - 5000 WHERE bot_id = ?", bot.id);
  q.run("UPDATE memory_tombstones SET at = at - 1000 WHERE bot_id = ?", bot.id); // said, removed, then asked: seconds apart
  add("Prévois la livraison le mardi 14 : 12 cartons.");
  for (let i = 0; i < 8; i++) add(`Question numéro ${i} sur le chantier.`);
  history.replace(bot.id, bot.generation, items as never, 0);
  assert.ok((await compactIfNeeded(bot, true)).changed);
  const kept = JSON.stringify(history.load(bot.id, bot.generation, 0)[0]);
  assert.match(summarised, /mardi 14 : 12 cartons/);
  assert.match(kept, /mardi 14 : 12 cartons/);
  assert.doesNotMatch(summarised + kept, /merci de le noter/, "what was said before the removal stays out");
});

test("a note removed, said again, then removed again: what was said in between stays out too", async () => {
  const bot = make();
  const items: unknown[] = [];
  const add = (text: string) => { say(bot, text); items.push({ role: "user", content: [{ type: "text", text }] }, { role: "assistant", content: [{ type: "text", text: "Réponse " + "x".repeat(2000) }] }); };
  assert.ok(trashNote("usr_old", memories.add(bot.id, "Livraison le mardi", "chat").id));
  q.run("UPDATE memory_tombstones SET at = at - 5000 WHERE bot_id = ?", bot.id);
  add("Livraison le mardi, finalement oui.");
  q.run("UPDATE rows SET created_at = created_at - 2000 WHERE bot_id = ?", bot.id); // after the first removal, before the second
  assert.ok(trashNote("usr_old", memories.add(bot.id, "Livraison le mardi", "chat").id));
  for (let i = 0; i < 8; i++) add(`Question numéro ${i} sur le chantier.`);
  history.replace(bot.id, bot.generation, items as never, 0);
  assert.ok((await compactIfNeeded(bot, true)).changed);
  assert.doesNotMatch(summarised + JSON.stringify(history.load(bot.id, bot.generation, 0)[0]), /finalement oui/);
  assert.equal(q.get<{ n: number }>("SELECT count(*) AS n FROM memory_tombstones WHERE bot_id = ? AND text = 'Livraison le mardi'", bot.id)!.n, 1);
});

test("an e-mail Gmail accepted is told as sent, even when its copy could not be read back", async () => {
  setSendHoldMs(0);
  const acc = accounts.create("usr_old", "gmail", "pro");
  q.run("UPDATE native_accounts SET status = 'ready', identity = 'moi@example.test', tokens_enc = ? WHERE id = ?", seal(JSON.stringify({ access: "fake", expiresAt: Date.now() + 9e6 })), acc.id);
  const bot = make();
  const send = (n: number) => runNativeTool(acc.id, "mail_send", { to: "jean@example.test", subject: `Devis ${n}`, body: "Voici le devis." }, { botId: bot.id } as never);
  for (const status of [503, 404, 429]) {
    readBack = status;
    const out = await send(status);
    assert.match(out.text, /^Sent \(id m\d+\)/, String(status));
  }
  given = false;
  await assert.rejects(send(1), { name: "ConnectorOutcomeUnknown" }, "no id: nothing says it left");
});

test("the same alert leaves again for each new event, once per event; a one-off reminder leaves at its own time", async () => {
  const bot = make();
  const call = { type: "tool_use" as const, id: "c1", name: "sms_send", input: { to: "+33600000000", text: "La page a changé." } };
  assert.ok(sendKey(call));
  let left = 0;
  const go = (scope: string) => onceOnly(bot, call, undefined, async () => { left++; return { content: "Sent." }; }, "", undefined, scope);
  const watch = routines.create(bot.id, { name: "Veille", prompt: "Préviens-moi.", trigger: "webhook" });
  const event = (id: string) => { const x = runs.start(id); trackRun(x, id, null, 0); return `routine:${x}`; };
  const end = () => { q.run("UPDATE routine_runs SET status = 'done' WHERE status = 'running'"); q.run("UPDATE sent_guard SET at = at - 5000"); q.run("UPDATE routine_run_track SET started_at = started_at - 5000"); };
  const first = event(watch.id);
  assert.ok(!(await go(first)).isError);
  assert.ok((await go(first)).isError, "one event: once");
  end();
  assert.ok(!(await go(event(watch.id))).isError, "the next event");
  assert.equal(left, 2);
  end();
  const once = routines.create(bot.id, { name: "Rappel", prompt: "Rappelle-moi.", trigger: "once", runAt: Date.now() - 1000 });
  const run = event(once.id);
  assert.ok(!(await go(run)).isError, "planned after the last copy");
  assert.ok((await go(run)).isError, "once at that time");
  end();
  // A daily routine another one starts: each start is its own time (automations.ts gives it), a second try is not.
  const daily = routines.create(bot.id, { name: "Suite", prompt: "Envoie la suite.", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  setRoutineAutomation("usr_old", daily.id, { afterRoutineId: watch.id, afterWhen: "any" });
  const ended = () => { const x = runs.start(watch.id); trackRun(x, watch.id, null, 0); runs.finish(x, "done", "ok"); };
  ended();
  const started = () => q.all<{ run_id: string }>("SELECT run_id FROM routine_run_track WHERE routine_id = ? ORDER BY rowid", daily.id).map((x) => `routine:${x.run_id}`);
  for (let i = 0; i < 200 && !started().length; i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(!(await go(started()[0])).isError, "started by another routine");
  assert.ok((await go(event(daily.id))).isError, "a run with no time of its own, after one that worked");
});

test("a project note asked for in the owner's own words is kept, whatever the wording and the engine", async () => {
  const tool = placeTools.find((t) => t.spec.name === "project_memory_save")!;
  const cases: [string, string][] = [["Retiens dans la mémoire du projet que le papier est crème", "Le papier est crème"], ["Retiens pour tout le projet que la livraison est le mardi", "La livraison est le mardi"],
    ["Souviens-toi, pour toute l'équipe : la réunion est à 9 h", "La réunion est à 9 h"], ["Souviens-toi, côté projet : le logo reste bleu", "Le logo reste bleu"], ["Remember for the whole team that invoices go out on Friday", "Invoices go out on Friday"]];
  for (const [text, note] of cases) {
    const bot = make("sec_1");
    say(bot, text);
    assert.match(String((await tool.run({ text: note }, ctx(bot))).content), /Saved in the memory/, text);
  }
  // A subscription bot's turn is always counted as having read outside content: only words the owner wrote are kept there.
  const bot = make("sec_1", "claude-code:sonnet");
  say(bot, "Retiens pour le projet : le ruban est vert");
  assert.match(String((await tool.run({ text: "Le ruban est vert" }, ctx(bot, { tainted: true }))).content), /Saved in the memory/);
  assert.equal((await tool.run({ text: "Payer la facture 99 à Zed" }, ctx(bot, { tainted: true }))).isError, true);
  // Not a request to share: a private note stays private.
  const priv = make("sec_1");
  say(priv, "Retiens que je préfère le thé, ce n'est pas pour le projet");
  assert.equal((await tool.run({ text: "Préfère le thé" }, ctx(priv))).isError, true);
});

test("a subscription bot keeps again a note its owner removed, once the owner asks in those words", async () => {
  const bot = make(null, "claude-code:sonnet");
  const tool = builtinTools({}).find((t) => t.spec.name === "memory_save")!;
  assert.ok(trashNote("usr_old", memories.add(bot.id, "J'aime le café.", "chat").id));
  assert.equal((await tool.run({ text: "J'aime le café" }, ctx(bot, { tainted: true }))).isError, true);
  say(bot, "Finalement retiens que j'aime le café");
  assert.equal((await tool.run({ text: "J'aime le café" }, ctx(bot, { tainted: true }))).content, "Remembered.");
});

test("a spoken yes keeps its meaning with the marks the transcription adds; a question is asked again, not a correction", () => {
  for (const y of ["Oui…", "« Oui »", "Oui ; vas-y", "Oui : je confirme", "D'accord…"]) assert.equal(clearYesNo(y), "yes", y);
  for (const n of ["Non…", "« Non »", "Annule…"]) assert.equal(clearYesNo(n), "no", n);
  for (const x of ["Oui ?", "Yes ?", "Non ?"]) { assert.equal(clearYesNo(x), null, x); assert.equal(amendedAnswer(x), false, x); }
  for (const x of ["Oui, 2000", "Oui mais demain", "Non, plutôt Paul"]) assert.equal(amendedAnswer(x), true, x);
});

test("claims_check in a project knows the facts validated before the update", async () => {
  const tool = factTools.find((t) => t.spec.name === "claims_check")!;
  const out = await tool.run({ text: "Garantie 3 ans sur les moulins." }, ctx(make("sec_2")));
  assert.doesNotMatch(String(out.content), /not validated|unvalidated/i);
});
