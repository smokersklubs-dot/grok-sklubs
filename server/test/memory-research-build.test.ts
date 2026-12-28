import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Mémoire et recherche (balayages MEM0, CLAUDE-MEM, LAST30DAYS, GDOC-DIGITAL-TWIN, NOODLE, OPENCLAW C5, DS-BOT) : leçons
// remontrées, écran Mémoire côté serveur, rappel par le sens, « reprendre où on s'était arrêté », marque « ne retiens pas »,
// dates de reconfirmation, question du bot comme contexte, conditions de routine dans le temps, échecs d'apprentissage,
// étiquette IA sur l'audio, recherche en histoires, consentement par capacité. Faux modèles et faux réseau uniquement.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-memresearch-"));
process.env.SESSION_SECRET = "test-secret-memresearch-0000000000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "mr:r";
process.env.FIRST_REPLY_RESCUE_SEC = "0";
process.env.STALL_NOTICE_MIN = "0";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.PROMPT_MEMORY_CHARS = "1500";
for (const k of ["AUX_MODEL", "FALLBACK_MODELS", "FALLBACK_MODEL", "MAX_BOTS", "OPENAI_API_KEY", "HOSTED_MODE"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const loop = await import("../src/agent/loop.js");
const { consolidate, importCandidates, learnStyle, LEARN_UNREADABLE_LIMIT } = await import("../src/agent/memory.js");
const { conversationSearchAnswer, MARKED_TEXT } = await import("../src/convsearch.js");
const { memoryKeep } = await import("../src/agent/memorykeep.js");
const { recordLesson } = await import("../src/agent/worklessons.js");
const { lessonBlock, resumeBlock } = await import("../src/agent/workrecall.js");
const { recallForTurn, setMeaningRecall, searchNotes } = await import("../src/agent/recall.js");
const { learnFailed, resetLearnFails, LEARN_FAIL_NOTICE } = await import("../src/agent/learnfail.js");
const { parseStateCondition, evaluateState, stateGate } = await import("../src/routinestate.js");
const { setRoutineOptions } = await import("../src/routineoptions.js");
const { routines, runs } = await import("../src/routines.js");
const { labelAiAudio, hasAiAudioLabel, wavChunks } = await import("../src/aiaudio.js");
const { aiAudioCaption } = await import("../src/aiaudiotext.js");
const { clonesByCapability } = await import("../src/agent/clonecapability.js");
const { cloneTarget } = await import("../src/agent/consent.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { groupStories, diversify, trendScore } = await import("../src/researchstories.js");
const { enrichCommunity, resetRedditToken } = await import("../src/researchcommunity.js");
const { setReachRunner } = await import("../src/reach.js");
const { briefFrom } = await import("../src/researchevidence.js");
const { summaries } = await import("../src/agent/memoryprefs.js");
const { bots, users, memories, rows } = await import("../src/store.js");
const { q } = await import("../src/db.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot } from "../src/shared.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sidePrompts: string[] = [];
let learnAnswer = '{"facts": []}';
const turnTexts: string[] = [];
registerProvider({
  id: "mr", label: "Scripted", models: ["r"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const all = [req.system, ...req.messages.map((m) => m.content.map((b) => (b.type === "text" ? b.text : "")).join("\n"))].join("\n---\n");
    const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
    if (!req.tools.length) { sidePrompts.push(all); return { content: [{ type: "text", text: learnAnswer }], stopReason: "end", model: "r", usage }; }
    turnTexts.push(all);
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "r", usage };
  },
});

let cookie = "";
async function call(method: string, url: string, body?: unknown, jar?: { cookie: string }) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar ? jar.cookie : cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) { if (jar) jar.cookie = set.split(";")[0]; else cookie = set.split(";")[0]; }
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
async function until<T>(probe: () => T | undefined | false | null, label: string, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = probe(); if (v) return v; await sleep(20); }
  throw new Error(`timed out waiting for ${label}`);
}
const fresh = async (name: string): Promise<Bot> => (await call("POST", "/bots", { name })).json.bot;
const user = (id: string, text: string, extra: Record<string, unknown> = {}) => rows.append(bots.byId(id)!, { kind: "message", role: "user", text, ...extra } as any, 0);
const reply = (id: string, text: string, extra: Record<string, unknown> = {}) => rows.append(bots.byId(id)!, { kind: "message", role: "assistant", text, ...extra } as any, 0);
const other = { cookie: "" };
let userId = "";

test("setup", async () => {
  assert.equal((await call("POST", "/auth/signup", { email: "memresearch@example.com", password: "password-1", locale: "fr" })).status, 200);
  userId = users.byEmail("memresearch@example.com")!.id;
  assert.equal((await call("POST", "/auth/signup", { email: "memresearch-other@example.com", password: "password-1", locale: "fr" }, other)).status, 200);
});

// ── 1 & 4. The bot's own past work ───────────────────────────────────────────
test("1: a lesson of a similar earlier task is shown before the task; not for an unrelated one", async () => {
  const b = await fresh("Leçons");
  recordLesson({ id: "goal-l1", botId: b.id, userId, status: "blocked", objective: "Envoyer la facture mensuelle au client Durand", summary: "Bloqué au portail.", evidence: "", reason: "le portail de facturation demande une double authentification" } as any);
  recordLesson({ id: "goal-l2", botId: b.id, userId, status: "complete", objective: "Réserver une salle pour la réunion", summary: "Fait.", evidence: "", reason: "" } as any);
  const block = lessonBlock(bots.byId(b.id)!, "Peux-tu envoyer la facture de novembre à Durand ?");
  assert.match(block, /## Lessons from your own past work/);
  assert.match(block, /Envoyer la facture mensuelle/);
  assert.match(block, /double authentification/);
  assert.doesNotMatch(block, /salle/);
  assert.equal(lessonBlock(bots.byId(b.id)!, "Quel temps fait-il à Lyon ?"), "", "unrelated: nothing");
  const other2 = await fresh("Autre bot");
  assert.equal(lessonBlock(bots.byId(other2.id)!, "envoyer la facture à Durand"), "", "another bot's lessons are never shown");
});

test("4: in a fresh conversation, the stored next steps are shown; once the bot answered, no more", async () => {
  const b = await fresh("Reprise");
  recordLesson({ id: "goal-r1", botId: b.id, userId, status: "complete", objective: "Préparer le devis Martin", summary: "Devis préparé.\n\nProchaines étapes :\n- envoyer le devis vendredi\n- relancer lundi", evidence: "", reason: "" } as any);
  summaries.add(b.id, 0, 10, 2, "## Still open or promised\nRappeler la banque pour le prêt.", true);
  q.run("UPDATE bots SET generation = 1 WHERE id = ?", b.id);
  const bot = bots.byId(b.id)!;
  const block = resumeBlock(bot);
  assert.match(block, /## Where you left off/);
  assert.match(block, /envoyer le devis vendredi/);
  assert.match(block, /Rappeler la banque/);
  reply(b.id, "Bonjour !");
  assert.equal(resumeBlock(bots.byId(b.id)!), "", "after the bot's first answer in this conversation: not shown again");
  // A real turn carries it in its context.
  q.run("UPDATE bots SET generation = 2 WHERE id = ?", b.id);
  turnTexts.length = 0;
  await call("POST", `/bots/${b.id}/messages`, { text: "Salut" });
  await until(() => turnTexts.length && !loop.isBusy(b.id), "turn");
  assert.match(turnTexts.join("\n"), /Where you left off[\s\S]*envoyer le devis vendredi/);
});

// ── 2. Memory screen on the server ───────────────────────────────────────────
test("2: server-side search: every note (past 500), pages, accent folding, filters; another account gets 404", async () => {
  const b = await fresh("Écran");
  for (let i = 0; i < 520; i++) memories.add(b.id, `Note numéro ${i} sur le classement`, i % 2 ? "learned" : "chat");
  const target = memories.add(b.id, "La Réunion du budget est le mardi", "chat");
  const arch = memories.add(b.id, "Ancienne réunion annulée", "chat"); memories.setStatus(arch.id, "archived");
  const page1 = (await call("GET", `/bots/${b.id}/memories/search?limit=50`)).json;
  assert.equal(page1.total, 522);
  assert.equal(page1.counts.all, 522);
  assert.equal(page1.counts.archived, 1);
  assert.equal(page1.notes.length, 50);
  const last = (await call("GET", `/bots/${b.id}/memories/search?offset=500&limit=50`)).json;
  assert.equal(last.notes.length, 22, "the notes past the 500th are reachable");
  const found = (await call("GET", `/bots/${b.id}/memories/search?q=reunion`)).json;
  assert.equal(found.notes[0].id === target.id || found.notes[0].id === arch.id, true, "« reunion » finds « Réunion » (accents folded)");
  assert.equal(found.total, 2, "archived notes are searchable on the screen");
  assert.equal((await call("GET", `/bots/${b.id}/memories/search?q=reunion&status=active`)).json.total, 1);
  assert.equal((await call("GET", `/bots/${b.id}/memories/search?source=learned`)).json.total, 260);
  const today = new Date().toISOString().slice(0, 10);
  assert.equal((await call("GET", `/bots/${b.id}/memories/search?from=${today}&to=${today}`)).json.total, 522);
  assert.equal((await call("GET", `/bots/${b.id}/memories/search?to=2020-01-01`)).json.total, 0);
  assert.equal((await call("GET", `/bots/${b.id}/memories/search`, undefined, other)).status, 404);
});

test("2: « tout oublier pour ce bot » asks first (export offered), then puts every note in the bin; « Annuler » brings them back", async () => {
  const b = await fresh("Oubli");
  const keep = await fresh("Garde");
  const ids = ["Aime le thé", "Travaille à Nantes", "Chien nommé Rex"].map((t) => memories.add(b.id, t, "chat").id);
  memories.add(keep.id, "Note d'un autre bot", "chat");
  const ask = await call("POST", `/bots/${b.id}/memories/forget-all`, {});
  assert.equal(ask.status, 409);
  assert.equal(ask.json.count, 3);
  assert.match(ask.json.exportPath, new RegExp(`/bots/${b.id}/memories/export`));
  assert.match(ask.json.error, /corbeille/);
  assert.equal(memories.list(b.id).length, 3, "nothing forgotten before the yes");
  assert.equal((await call("POST", `/bots/${b.id}/memories/forget-all`, { confirm: true }, other)).status, 404);
  const done = await call("POST", `/bots/${b.id}/memories/forget-all`, { confirm: true });
  assert.equal(done.json.forgotten, 3);
  assert.equal(memories.list(b.id).length, 0);
  assert.equal(memories.list(keep.id).length, 1, "another bot's notes are untouched");
  const back = await call("POST", "/memories/bulk", { ids: done.json.ids, action: "restore" });
  assert.equal(back.json.done.length, 3);
  assert.deepEqual(memories.list(b.id).map((m) => m.id).sort(), [...ids].sort());
});

test("2: memory_search filters by date, status and source", async () => {
  const b = await fresh("Filtres");
  const old = memories.add(b.id, "Le projet Atlas démarre", "chat");
  q.run("UPDATE memories SET created_at = ? WHERE id = ?", Date.parse("2026-01-10T10:00:00Z"), old.id);
  memories.add(b.id, "Le projet Atlas est livré", "learned");
  const all = searchNotes(b.id, "projet Atlas");
  assert.equal(all.count, 2);
  assert.equal(searchNotes(b.id, "projet Atlas", 20, { since: Date.parse("2026-06-01T00:00:00Z") }).count, 1);
  assert.equal(searchNotes(b.id, "projet Atlas", 20, { source: ["chat"] }).count, 1);
  const tool = builtinTools().find((t) => t.spec.name === "memory_search")!;
  const props = (tool.spec.inputSchema as any).properties;
  for (const k of ["since", "until", "status", "source"]) assert.ok(props[k], k);
  const r = await tool.run({ query: "projet Atlas", until: "2026-02-01" }, { bot: bots.byId(b.id)!, user: users.byId(userId)! } as any);
  assert.match(r.content, /démarre/);
  assert.doesNotMatch(r.content, /livré/);
});

// ── 3. Automatic recall by meaning ───────────────────────────────────────────
test("3: with « Mémoire par le sens » on, the automatic recall brings a note found by meaning; off by default", async () => {
  const topic = (t: string) => (/voiture|clio|auto/i.test(t) ? [1, 0, 0] : [0, 0, 1]);
  const sent: string[][] = [];
  registerProvider({ id: "fakeemb", label: "OpenAI (test)", models: [], available: () => true, baseUrl: "https://api.openai.com/v1",
    async embed(_m: string, input: string[]) { sent.push(input); return { vectors: input.map(topic), inputTokens: input.length }; },
    async runTurn(): Promise<TurnResult> { throw new Error("not for turns"); } } as any);
  const b = await fresh("Sens auto");
  memories.add(b.id, "Sa Clio grise est au garage depuis lundi : le garagiste Paul doit changer l'embrayage, la facture prévue est d'environ 800 euros et il faut la récupérer avant le départ en vacances", "chat");
  q.run("UPDATE memories SET created_at = 1 WHERE bot_id = ?", b.id);
  for (let i = 0; i < 120; i++) memories.add(b.id, `Remplissage ${i} sur un sujet sans rapport avec quoi que ce soit`, "chat");
  turnTexts.length = 0;
  await call("POST", `/bots/${b.id}/messages`, { text: "ma voiture fait un drôle de bruit" });
  await until(() => turnTexts.length && !loop.isBusy(b.id), "turn off");
  assert.doesNotMatch(turnTexts.join("\n"), /Clio grise/, "off (default): keywords only, nothing found, nothing sent");
  assert.equal(sent.length, 0);
  assert.equal((await call("PUT", "/memory/semantic", { enabled: true })).status, 200);
  turnTexts.length = 0;
  await call("POST", `/bots/${b.id}/messages`, { text: "ma voiture refait ce bruit" });
  await until(() => turnTexts.length && !loop.isBusy(b.id), "turn on");
  assert.match(turnTexts.join("\n"), /Clio grise/, "on: found by meaning before the turn");
  await call("PUT", "/memory/semantic", { enabled: false });
});

test("3: recallForTurn fuses the meaning-based ids with the keyword ranking", async () => {
  const b = await fresh("Fusion");
  const clio = memories.add(b.id, "Sa Clio grise est au garage", "chat");
  memories.add(b.id, "Le bruit du moteur inquiète", "chat");
  setMeaningRecall(() => [clio.id]);
  const r = recallForTurn(bots.byId(b.id)!, { message: "le bruit de ma voiture" });
  assert.ok(r.notes.some((n) => n.note.id === clio.id), "the note found by meaning is recalled");
  assert.ok(r.notes.some((n) => /moteur/.test(n.note.text)), "the keyword match stays");
  setMeaningRecall(() => []);
});

// ── 5. « Ne retiens pas ce message » ─────────────────────────────────────────
test("5: a marked message is not found by conversation_search, nor shown around a hit, nor used for style", async () => {
  const b = await fresh("Marque");
  const secret = user(b.id, "Mon code porte est zanzibar quarante deux, garde-le pour toi");
  user(b.id, "Parlons du zanzibar de vacances");
  memoryKeep.skip(b.id, bots.byId(b.id)!.generation, secret.seq, true);
  const r = conversationSearchAnswer(userId, b.id, { query: "zanzibar" });
  assert.doesNotMatch(r.content, /code porte/);
  assert.match(r.content, /vacances/);
  const around = conversationSearchAnswer(userId, b.id, { query: "x", around_seq: secret.seq + 1 });
  assert.ok(around.content.includes(MARKED_TEXT));
  assert.doesNotMatch(around.content, /code porte/);
  sidePrompts.length = 0;
  learnAnswer = "- ton simple";
  for (let i = 0; i < 3; i++) user(b.id, `Bonjour, voici un message normal numéro ${i} pour le style`);
  await learnStyle(userId, bots.byId(b.id)!, []);
  const p = sidePrompts.join("\n");
  assert.match(p, /message normal/);
  assert.doesNotMatch(p, /code porte/);
});

// ── 6. Re-confirmation dates, invisible characters ───────────────────────────
test("6: each re-confirmation is dated, the first date kept; imported and edited text is cleaned", async () => {
  const b = await fresh("Confirme");
  const m = memories.add(b.id, "Préfère le vouvoiement", "learned", { quote: "je préfère le vouvoiement" });
  memories.confirm(m.id);
  q.run("UPDATE memories SET confirmed_at = 1000, first_confirmed_at = 1000, created_at = 500 WHERE id = ?", m.id);
  user(b.id, "Rappel : je préfère le vouvoiement avec les clients");
  learnAnswer = '{"facts": []}';
  await consolidate(bots.byId(b.id)!);
  const after2 = memories.owned(userId, m.id)!;
  assert.ok(after2.confirmedAt! > 1000, "the new confirmation is dated");
  assert.equal(after2.firstConfirmedAt, 1000, "the first date is kept");
  const c = importCandidates(bots.byId(b.id)!, "- Aime​ le‮ café\u0007");
  assert.equal(c[0].text, "Aime le café");
  const patched = await call("PATCH", `/memories/${m.id}`, { text: "Préfère​ le tutoiement⁦" });
  assert.equal(patched.json.memory.text, "Préfère le tutoiement");
});

// ── 7. The bot's question as context ─────────────────────────────────────────
test("7: the learning pass reads the bot's question before a short answer; facts still come only from the user's words", async () => {
  const b = await fresh("Contexte");
  reply(b.id, "Quel jour préfères-tu pour la réunion d'équipe hebdomadaire ?");
  user(b.id, "mardi, celui-là");
  reply(b.id, "J'ai lu sur le site : le prix est de 40 €. Tu veux ?", { sources: [{ url: "https://example.com" }] });
  user(b.id, "oui");
  sidePrompts.length = 0;
  learnAnswer = JSON.stringify({ facts: [
    { text: "L'utilisateur préfère le mardi pour la réunion d'équipe.", quote: "mardi, celui-là" },
    { text: "La réunion d'équipe est hebdomadaire.", quote: "réunion d'équipe hebdomadaire" },
  ] });
  const r = await consolidate(bots.byId(b.id)!);
  const p = sidePrompts.join("\n");
  assert.match(p, /context — the bot had asked: "Quel jour préfères-tu pour la réunion/);
  assert.doesNotMatch(p, /le prix est de 40/, "a bot message with sources (outside content) is never sent as context");
  assert.deepEqual(r.added, ["L'utilisateur préfère le mardi pour la réunion d'équipe."], "an excerpt taken from the bot's question is refused");
});

// ── 8. Routine conditions over time ──────────────────────────────────────────
test("8: plain-language conditions over time are understood", () => {
  assert.deepEqual(parseStateCondition("si dupont@client.fr n'a pas répondu depuis 3 jours"), { kind: "no_reply", who: "dupont@client.fr", days: 3 });
  assert.deepEqual(parseStateCondition("if Acme has not replied in 5 days"), { kind: "no_reply", who: "acme", days: 5 });
  assert.deepEqual(parseStateCondition("aucune nouvelle commande depuis 2 jours"), { kind: "nothing_new", what: "commande", since: { days: 2 } });
  assert.deepEqual(parseStateCondition("no new invoice since 2026-11-20"), { kind: "nothing_new", what: "invoice", since: { day: "2026-11-20" } });
  assert.deepEqual(parseStateCondition("aucun nouveau message depuis lundi"), { kind: "nothing_new", what: "message", since: { weekday: 1 } });
  assert.equal(parseStateCondition("seulement si le prix baisse sous 50 €"), null, "not about time: left to the model check");
});

test("8: the check reads the server's own records, no model call; a scheduled run is skipped when not met", async () => {
  const b = await fresh("Relance");
  const r = routines.create(b.id, { name: "Relance Dupont", prompt: "Relance Dupont", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
  setRoutineOptions(r.id, { condition: "si dupont@client.fr n'a pas répondu depuis 3 jours" });
  const now = Date.now();
  q.run("INSERT INTO inbound_mail (id, bot_id, from_addr, to_addr, subject, text, received_at) VALUES ('im1', ?, 'Dupont <dupont@client.fr>', 'bot@x', 'Re: devis', 'ok merci', ?)", b.id, now - 86400_000);
  const before = sidePrompts.length;
  assert.equal(stateGate(routines.byId(r.id)!), false, "they wrote yesterday: skipped");
  assert.match(runs.list(r.id)[0].note ?? JSON.stringify(runs.list(r.id)[0]), /Condition non remplie/);
  q.run("UPDATE inbound_mail SET received_at = ? WHERE id = 'im1'", now - 5 * 86400_000);
  assert.equal(stateGate(routines.byId(r.id)!), true, "five days of silence: runs");
  assert.equal(sidePrompts.length, before, "no model call");
  const v = evaluateState({ kind: "nothing_new", what: "commande", since: { days: 2 } }, routines.byId(r.id)!, userId, now);
  assert.equal(v.met, true);
  user(b.id, "Nouvelle commande n° 77 de chez Martin", { origin: { kind: "email", id: "m@x", name: "Martin" } });
  assert.equal(evaluateState({ kind: "nothing_new", what: "commande", since: { days: 2 } }, routines.byId(r.id)!, userId).met, false);
  const shown = (await call("GET", `/routines/${r.id}/state-check`)).json;
  assert.equal(shown.check.kind, "no_reply");
  assert.equal(shown.met, true);
  assert.equal((await call("GET", `/routines/${r.id}/state-check`, undefined, other)).status, 404);
});

// ── 9. Learning failures ─────────────────────────────────────────────────────
test("9: repeated learning failures are counted (one log line a day), never a notice in the chat; a working pass resets the count", async () => {
  resetLearnFails();
  const b = await fresh("Panne");
  const bot = bots.byId(b.id)!;
  const notices = () => rows.list(b.id, bot.generation, 200).filter((r) => r.body.kind === "notice" && /apprendre de nos derniers messages/.test((r.body as any).text)).length;
  for (let i = 1; i < LEARN_FAIL_NOTICE; i++) assert.equal(learnFailed(bot, new Error("provider down")), false);
  assert.equal(learnFailed(bot, new Error("provider down key-sk-fake-for-tests-123456")), true);
  assert.equal(notices(), 0, "nothing in the chat");
  assert.doesNotMatch(JSON.stringify(rows.list(b.id, bot.generation, 200)), /sk-fake-for-tests-123456/, "no key-looking text in the chat");
  assert.equal(learnFailed(bot, new Error("again")), false, "at most one log line a day");
  // Unreadable answers LEARN_UNREADABLE_LIMIT times in a row (memory.ts): the notice too.
  resetLearnFails();
  const c = await fresh("Illisible");
  user(c.id, "Je travaille chez Acme depuis 2020");
  learnAnswer = "pas du JSON";
  for (let i = 0; i < LEARN_UNREADABLE_LIMIT; i++) await consolidate(bots.byId(c.id)!);
  assert.ok(!rows.list(c.id, bots.byId(c.id)!.generation, 200).some((r) => r.body.kind === "notice" && /apprendre/.test((r.body as any).text)), "unreadable answers: no notice either");
  learnAnswer = '{"facts": []}';
});

// ── 10. AI label on synthetic audio ──────────────────────────────────────────
function wav(samples = 100): Buffer {
  const data = Buffer.alloc(samples * 2), fmt = Buffer.alloc(16);
  fmt.writeUInt16LE(1, 0); fmt.writeUInt16LE(1, 2); fmt.writeUInt32LE(16000, 4); fmt.writeUInt32LE(32000, 8); fmt.writeUInt16LE(2, 12); fmt.writeUInt16LE(16, 14);
  const b = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WAVE"), Buffer.from("fmt "), Buffer.from([16, 0, 0, 0]), fmt, Buffer.from("data"), Buffer.alloc(4), data]);
  b.writeUInt32LE(data.length, 40); b.writeUInt32LE(b.length - 8, 4);
  return b;
}
test("10: synthetic WAV and MP3 get the AI marker in their metadata; audio untouched; existing provenance kept; visible mention", () => {
  const w = wav();
  const l = labelAiAudio(w);
  assert.equal(l.outcome, "labelled");
  assert.equal(l.bytes.readUInt32LE(4), l.bytes.length - 8, "RIFF size updated");
  assert.deepEqual(l.bytes.subarray(0, w.length - 0).subarray(8, w.length), w.subarray(8), "the samples did not move");
  assert.deepEqual(wavChunks(l.bytes).map((c) => c.id), ["fmt ", "data", "LIST", "_PMX"]);
  assert.ok(hasAiAudioLabel(l.bytes));
  assert.equal(labelAiAudio(l.bytes).outcome, "already");
  const mp3 = Buffer.from([0xff, 0xfb, 0x90, 0x64, ...Buffer.alloc(200)]);
  const lm = labelAiAudio(mp3);
  assert.equal(lm.outcome, "labelled");
  assert.equal(lm.bytes.toString("latin1", 0, 3), "ID3");
  assert.deepEqual(lm.bytes.subarray(lm.bytes.length - mp3.length), mp3);
  assert.ok(hasAiAudioLabel(lm.bytes));
  const tagged = Buffer.concat([Buffer.from("ID3"), Buffer.from([3, 0, 0, 0, 0, 0, 0]), mp3]);
  assert.equal(labelAiAudio(tagged).outcome, "kept", "an existing ID3 tag is never rewritten");
  assert.equal(aiAudioCaption("fr", ""), "🔊 Voix générée par IA");
  assert.equal(aiAudioCaption("en", "Hello"), "Hello\n\n🔊 Voice generated by AI");
});

// ── 11. Research ─────────────────────────────────────────────────────────────
test("11: stories, varied sources and « ce qui monte »", () => {
  const src = (url: string, title: string, origin: any = "web", extra = {}) => ({ url, title, text: title, origin, ...extra });
  const list = [
    src("https://a.com/1", "Apple lance un nouveau casque de réalité mixte"),
    src("https://a.com/2", "Apple lance un casque de réalité mixte à 3000 euros"),
    src("https://a.com/3", "Apple casque réalité mixte nouveau lancement"),
    src("https://reddit.com/r/x/comments/abc/t", "Reddit · Apple lance un nouveau casque de réalité mixte", "reddit"),
    src("https://b.com/9", "Les ventes de vélos électriques baissent"),
  ];
  const g = groupStories(list);
  assert.equal(g.stories[0].count, 4, "the four headset sources are one story");
  assert.deepEqual(g.stories[0].origins.sort(), ["reddit", "web"]);
  const d = diversify(list, g.storyOf);
  assert.equal(d.length, 5, "nothing dropped");
  assert.equal(d[2].url, "https://b.com/9", "the other story comes before the third copy of the first");
  assert.ok(trendScore({ published: new Date().toISOString().slice(0, 10), engagement: { score: 500 } }, 0.5) > trendScore({ published: "2020-01-01", engagement: { score: 500 } }, 0.5));
  const brief = briefFrom({ subject: "casques VR", plan: ["Qu'est-ce qui monte ?"], mode: "trending" } as any);
  assert.equal(brief.window, "week");
  assert.deepEqual(brief.extras, ["hn", "reddit", "youtube"]);
  assert.equal(brief.mode, "trending");
});

test("11: YouTube transcripts through the existing Agent Reach path; Reddit top comments through the official API (fake) or Agent Reach", async () => {
  const b = await fresh("Recherche");
  const calls: string[][] = [];
  setReachRunner(async (_b, _u, argv) => {
    calls.push(argv);
    if (argv[0] === "doctor") return { code: 0, stdout: JSON.stringify({ ok: true, result: { channels: [{ channel: "youtube", status: "ready" }] } }), stderr: "", timedOut: false };
    if (argv[0] === "youtube" && argv[1] === "subtitle") return { code: 0, stdout: JSON.stringify({ ok: true, items: [{ text: "Bonjour à tous, aujourd'hui on teste le casque et la batterie tient deux heures seulement." }] }), stderr: "", timedOut: false };
    if (argv[0] === "read") return { code: 0, stdout: JSON.stringify({ ok: true, items: [{ text: "post" }, { text: "Commentaire moyen", score: 3 }, { text: "Le meilleur commentaire du fil", score: 90 }] }), stderr: "", timedOut: false };
    return { code: 1, stdout: "", stderr: "?", timedOut: false };
  });
  const sources: any[] = [
    { url: "https://www.youtube.com/watch?v=abc", title: "YouTube · Test du casque", text: "Description courte", origin: "youtube" },
    { url: "https://www.reddit.com/r/vr/comments/xyz12/casque/", title: "Reddit · Casque", text: "Le fil", origin: "reddit" },
  ];
  const r = await enrichCommunity(bots.byId(b.id)!, sources, AbortSignal.timeout(5000));
  assert.deepEqual(r, { transcripts: 1, comments: 1 });
  assert.match(sources[0].text, /Transcript:[\s\S]*deux heures/);
  assert.match(sources[1].text, /Top comments:\n\nLe meilleur commentaire du fil\n\nCommentaire moyen/);
  // Official API (application-only OAuth) when the server owner configured an app: fake endpoints, fake ids.
  const seen: string[] = [];
  const fixture = createServer((req, res) => {
    seen.push(`${req.method} ${req.url?.split("?")[0]} ${req.headers.authorization?.split(" ")[0]}`);
    if (req.url === "/api/v1/access_token") return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "fake-token", expires_in: 3600 }));
    if (req.url?.startsWith("/comments/xyz12")) return res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify([{}, { data: { children: [{ kind: "t1", data: { body: "Réponse officielle la mieux notée", score: 120 } }, { kind: "t1", data: { body: "[deleted]", score: 999 } }] } }]));
    res.writeHead(404).end();
  });
  await new Promise<void>((ok) => fixture.listen(0, "127.0.0.1", ok));
  after(() => fixture.close());
  const port = (fixture.address() as any).port;
  Object.assign(process.env, { RESEARCH_REDDIT_CLIENT_ID: "fake-client-id", RESEARCH_REDDIT_CLIENT_SECRET: "fake-client-secret", RESEARCH_REDDIT_AUTH_BASE: `http://127.0.0.1:${port}`, RESEARCH_REDDIT_API_BASE: `http://127.0.0.1:${port}` });
  resetRedditToken();
  const s2: any[] = [{ url: "https://www.reddit.com/r/vr/comments/xyz12/casque/", title: "Reddit · Casque", text: "Le fil", origin: "reddit" }];
  calls.length = 0;
  await enrichCommunity(bots.byId(b.id)!, s2, AbortSignal.timeout(5000));
  assert.match(s2[0].text, /Réponse officielle la mieux notée/);
  assert.doesNotMatch(s2[0].text, /\[deleted\]/);
  assert.deepEqual(seen, ["POST /api/v1/access_token Basic", "GET /comments/xyz12 Bearer"]);
  assert.equal(calls.some((c) => c[0] === "read"), false, "the official API answered: Agent Reach not used");
  for (const k of ["RESEARCH_REDDIT_CLIENT_ID", "RESEARCH_REDDIT_CLIENT_SECRET", "RESEARCH_REDDIT_AUTH_BASE", "RESEARCH_REDDIT_API_BASE"]) delete process.env[k];
  setReachRunner(null);
});

// ── 12. Consent by capability ────────────────────────────────────────────────
test("12: the consent card follows what the action does (description, inputs), not only its name; no false alarm on our tools", () => {
  const gen = { name: "app__generate", description: "Generate speech that clones any voice from a 10-second audio sample.", inputSchema: { type: "object", properties: { text: {} } } } as any;
  assert.equal(clonesByCapability(gen), true);
  assert.equal(clonesByCapability({ description: "Make a video", inputSchema: { type: "object", properties: { source_face: {}, prompt: {} } } } as any), true);
  assert.equal(clonesByCapability({ description: "Crée une vidéo où la personne de la photo parle (lip-sync).", inputSchema: { type: "object", properties: {} } } as any), true);
  assert.equal(clonesByCapability({ description: "Read text aloud with a stock voice.", inputSchema: { type: "object", properties: { voice_id: {}, text: {} } } } as any), false);
  const turn = { remote: new Map([["app__generate", { connectorId: "c", connectorName: "VoiceApp", remoteName: "generate", readOnly: false }]]), tools: [gen] } as any;
  assert.equal(cloneTarget(turn, { name: "app__generate", input: {} } as any), "generate");
  const listTurn = { remote: new Map([["app__list_voices", { connectorId: "c", connectorName: "VoiceApp", remoteName: "list_voices", readOnly: true }]]), tools: [{ ...gen, name: "app__list_voices" }] } as any;
  assert.equal(cloneTarget(listTurn, { name: "app__list_voices", input: {} } as any), null, "listing copies nothing");
  const ours = builtinTools({ video: "api" }).filter((t) => clonesByCapability(t.spec)).map((t) => t.spec.name);
  assert.deepEqual(ours, [], "none of our own tools is mistaken for a clone");
});
