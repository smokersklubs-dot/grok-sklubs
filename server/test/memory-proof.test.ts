import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { Turn } from "../src/agent/loop.js";
import type { ToolUseBlock, TurnRequest, TurnResult } from "../src/llm/types.js";

const dir = mkdtempSync(join(tmpdir(), "verified-memory-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), NO_SCHEDULER: "1",
  SESSION_SECRET: "isolated-memory-proof-test-only", COMPUTER: "browser", HOSTED_MODE: "0", DEFAULT_MODEL: "memorytest:local" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];
globalThis.fetch = async () => { throw new Error("no network in this test"); };
const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { apiKeys } = await import("../src/botapi.js");
const { users, bots, memories, paused, approvals } = await import("../src/store.js");
const { decideApproval } = await import("../src/agent/loop.js");
const { memoryReplyNote, recordMemoryProof, memoryBlock, hasSavedNote, quotedMemory, prepareMemory } =
  await import("../src/agent/memoryproof.js");
const { db, q } = await import("../src/db.js");
process.once("exit", () => { db.close(); rmSync(dir, { recursive: true, force: true }); });
const caution = "I couldn’t confirm that this note was saved. Check it in Memory.";
/** What the chat and the history keep: the reply, always whole, then the caution if nothing confirms the save. */
const checkedMemoryReply = (t: Turn, text: string) => {
  const note = memoryReplyNote(t, text);
  return note ? text + "\n\n" + note : text;
};
const owner = users.create("memory-owner@example.test", "Test", "unused");
const other = users.create("memory-other@example.test", "Other", "unused");
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
let generations = 0;
registerProvider({
  id: "memorytest", label: "Local", models: ["local"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    generations++;
    const words = req.messages.at(-1)!.content.flatMap(b => b.type === "text" ? [b.text] : []).join("\n");
    if (words.includes("lecture simultanée") && req.tools.length) return {
      model: "local", stopReason: "tool_use", usage, content: [
        { type: "tool_use", id: "read", name: "memory_search", input: { query: "papier" } },
        { type: "tool_use", id: "premature", name: "memory_save", input: { text: "Le papier est bleu" } },
      ],
    };
    return { model: "local", stopReason: "end", usage, content: [{ type: "text", text: "OK" }] };
  },
});
const fact = "Les maquettes sont imprimées sur papier ivoire";
const request = "Mémorise cette note « " + fact + " »";
const save: ToolUseBlock = { type: "tool_use", name: "memory_save", id: "note1", input: { text: fact } };
const headers = (key: string) => ({ authorization: "Bearer " + key, "content-type": "application/json" });
async function send(secret: string, text = request) {
  const response = await api.request("/v1/bot/messages", { method: "POST", headers: headers(secret), body: JSON.stringify({ text }) });
  assert.equal(response.status < 300, true);
  return (await response.json() as { seq: number }).seq;
}
async function wait(secret: string, seq: number, afterDecision?: string) {
  // The owner resolves the card synchronously. Its lane resumes on the next turn of the queue.
  for (let i = 0; afterDecision && i < 200 && paused.lanes<{ approvalId: string }>(afterDecision).some(
    l => approvals.byId(l.state.approvalId)?.status !== "pending"); i++)
    await new Promise(resolve => setTimeout(resolve, 10));
  const movement = await api.request("/v1/bot/messages/" + seq + "/wait?timeout=5", { headers: headers(secret) });
  assert.equal(movement.status, 200);
  return await movement.json() as { status: string; reply: string };
}

test("an explicit note stays exact through owner approval, retries are idempotent and need no inference", async () => {
  const bot = bots.create(owner.id, { name: "Archive" });
  const { secret } = apiKeys.create(owner, bot, "Fixture", ["read", "write", "memory"]);
  const before = generations;
  for (const decision of ["deny", "allow", "allow"] as const) {
    const seq = await send(secret);
    const first = await wait(secret, seq);
    assert.equal(first.status, "needs_approval");
    const [{ state }] = paused.lanes<{ approvalId: string; pending: ToolUseBlock[] }>(bot.id);
    assert.equal(approvals.byId(state.approvalId)?.tool, "memory_save");
    assert.deepEqual(state.pending[0].input, { text: fact });
    assert.equal(decideApproval(other.id, state.approvalId, "allow"), false);
    assert.equal(decideApproval(owner.id, state.approvalId, decision), true);
    const result = await wait(secret, seq, bot.id);
    assert.equal(result.status, "done");
    assert.match(result.reply, decision === "allow" ? /^Note (?:enregistrée|saved)\.$/ : /confirm/i);
    assert.deepEqual(memories.usable(bot.id).map(m => m.text), decision === "allow" ? [fact] : []);
  }
  assert.equal(generations, before);
});

test("a revoked key cannot write at approval time even when the owner clicks Allow", async () => {
  const bot = bots.create(owner.id, { name: "Révocation" });
  const { key, secret } = apiKeys.create(owner, bot, "Revoked", ["read", "write", "memory"]);
  const reader = apiKeys.create(owner, bot, "Read", ["read"]);
  const seq = await send(secret);
  assert.equal((await wait(secret, seq)).status, "needs_approval");
  const [{ state }] = paused.lanes<{ approvalId: string }>(bot.id);
  assert.equal(apiKeys.revoke(owner, bot, key.id), true);
  assert.equal(decideApproval(owner.id, state.approvalId, "allow"), true);
  const result = await wait(reader.secret, seq, bot.id);
  assert.equal(result.status, "done");
  assert.match(result.reply, /confirm/i);
  assert.equal(memories.usable(bot.id).length, 0);
});

test("a write-only conversation key cannot use the model's OK as a save receipt", async () => {
  const bot = bots.create(owner.id, { name: "Limite" });
  const { secret } = apiKeys.create(owner, bot, "Limited", ["read", "write"]);
  const reply = await wait(secret, await send(secret));
  assert.equal(reply.status, "done");
  assert.equal(reply.reply, "OK\n\n" + caution, "the model's words stay, the caution follows");
  assert.equal(memories.usable(bot.id).length, 0);
});

test("a memory write proposed alongside its own source read never reaches approval or storage", async () => {
  const bot = bots.create(owner.id, { name: "Lecture" });
  const { secret } = apiKeys.create(owner, bot, "Read and write", ["read", "write", "memory"]);
  const seq = await send(secret, "Mémorise les résultats de la lecture simultanée.");
  let reply = await wait(secret, seq);
  if (reply.status === "needs_approval") {
    const [{ state }] = paused.lanes<{ approvalId: string }>(bot.id);
    assert.equal(approvals.byId(state.approvalId)?.tool, "private read: memory_search");
    assert.equal(decideApproval(owner.id, state.approvalId, "allow"), true);
    reply = await wait(secret, seq, bot.id);
  }
  assert.equal(reply.status, "done");
  assert.match(reply.reply, /confirm/i);
  assert.equal(memories.usable(bot.id).length, 0);
});

test("receipts depend on this turn, action, content, owner, bot, generation, status, expiry and row identity", () => {
  const bot = bots.create(owner.id, { name: "Preuve" });
  const turn = { bot, user: owner, origin: "user", generation: bot.generation } as Turn;
  prepareMemory(turn, { kind: "user", text: request }, false);
  const success = { content: "Remembered" };
  const id = memories.add(bot.id, fact, "chat").id;
  assert.equal(hasSavedNote(turn), false);
  recordMemoryProof(turn, save, { ...success, isError: true });
  assert.equal(hasSavedNote(turn), false);
  const wrong = { ...save, input: { text: "La couverture est jaune" } };
  memories.add(bot.id, wrong.input.text, "chat");
  assert.ok(memoryBlock(turn, wrong));
  recordMemoryProof(turn, wrong, success);
  assert.equal(hasSavedNote(turn), false);
  assert.ok(memoryBlock(turn, save, true));
  assert.ok(memoryBlock(turn, { ...save, input: { text: "x".repeat(501) } }));
  recordMemoryProof(turn, save, success);
  assert.equal(hasSavedNote(turn, save.id), true);
  assert.equal(hasSavedNote(turn, "other"), false);
  assert.equal(hasSavedNote({ ...turn }), false);
  assert.equal(checkedMemoryReply(turn, "Note enregistrée."), "Note enregistrée.");
  assert.match(checkedMemoryReply(turn, "Note enregistrée pour 500 brochures."), /confirm/i);
  for (const changed of [{ user: other }, { generation: bot.generation + 1 }, { bot: bots.create(owner.id, { name: "Autre" }) }]) {
    const alternate = { ...turn, ...changed };
    recordMemoryProof(alternate, save, success);
    assert.equal(hasSavedNote(alternate), false);
  }
  q.run("UPDATE memories SET until_day='2001-01-01' WHERE id=?", id);
  assert.equal(hasSavedNote(turn), false);
  q.run("UPDATE memories SET until_day=NULL, status='archived' WHERE id=?", id);
  memories.add(bot.id, fact, "chat");
  assert.equal(hasSavedNote(turn), false);
});

test("a save in another app, or a note nobody asked to remember, is not a claim about Memory", () => {
  const asked = { user: owner, memoryRequest: { requested: true }, remote: new Map([["n", { connectorName: "Carnet perso" }]]) } as unknown as Turn;
  const quiet = { user: owner, remote: new Map() } as unknown as Turn;
  for (const text of ["La note est enregistrée dans Notion, dans la page Courses.", "C’est fait.\n\nNote saved in your Google Drive.",
    "J’ai bien enregistré ta note dans carnet perso."]) assert.equal(memoryReplyNote({ ...asked, memoryRequest: undefined } as Turn, text), "", text);
  for (const text of ["La note est enregistrée dans Notion, dans la page Courses.", "Note saved in your Google Drive.", "J’ai enregistré ta note dans carnet perso."])
    assert.equal(memoryReplyNote(asked, text), "", text);
  assert.equal(memoryReplyNote(quiet, "Compte rendu : la note est enregistrée, la réunion est close."), "");
  // Memory, the project, or a place that is only part of the fact stay checked.
  for (const text of ["Note enregistrée dans Mémoire.", "Note saved in Memory.", "J’ai bien retenu que Paul travaille dans Paris.", "J’ai enregistré ta note sur Paul."])
    assert.equal(memoryReplyNote(asked, text), caution, text);
});

test("a request to remember is recognised wherever it stands in the message, and the line goes away once the save is confirmed", async () => {
  const { rows, history } = await import("../src/store.js");
  const { enqueue, isRunning } = await import("../src/agent/loop.js");
  let steps: TurnResult["content"][] = [];
  registerProvider({
    id: "savefixture", label: "Local", models: ["local"], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      const content = steps.shift() ?? [{ type: "text", text: "Voilà." }];
      for (const b of content) if (b.type === "text") req.onText?.(b.text);
      return { model: "local", stopReason: content.some(b => b.type === "tool_use") ? "tool_use" : "end", usage, content };
    },
  });
  const replies = async (text: string, ...answers: TurnResult["content"][]) => {
    const bot = bots.create(owner.id, { name: "Demande", model: "savefixture:local" });
    steps = answers;
    rows.append(bot, { kind: "message", role: "user", text });
    await enqueue(bot.id, { kind: "user", text });
    for (let i = 0; i < 500 && (isRunning(bot.id) || steps.length); i++) await new Promise(resolve => setTimeout(resolve, 10));
    return { bot, said: rows.recentMessages(bot.id, bot.generation, 12, 0).flatMap(r => r.body.kind === "message" && r.body.role === "assistant" ? [r.body.text] : []) };
  };
  const claim = "C’est fait, j’ai mémorisé que tu es végétarien.";
  const say = (text: string) => [{ type: "text" as const, text }];
  for (const text of ["Peux-tu retenir que je suis végétarien ?", "Je suis végétarien, n’oublie pas.", "Can you remember that I am vegetarian?"])
    assert.deepEqual((await replies(text, say(claim))).said, [claim + "\n\n" + caution], text);
  assert.deepEqual((await replies("Que manger ce soir ?", say(claim))).said, [claim], "nobody asked to remember anything");
  // The words often come in the same message as the save itself, before its result.
  const together = [...say("J’ai bien retenu l’heure de ta réunion."), { ...save, input: { text: "La réunion du lundi commence à 9 h" } }];
  const ask = "Retiens que ma réunion du lundi commence à 9 h et dis-moi bonjour";
  const { bot, said } = await replies(ask, together, say("Bonjour !"));
  assert.equal(memories.usable(bot.id).length, 1);
  assert.deepEqual(said, ["J’ai bien retenu l’heure de ta réunion.", "Bonjour !"]);
  assert.match(JSON.stringify(history.load(bot.id, bot.generation, 0)), /bien retenu/);
  const refused = await replies(ask, [together[0], { ...save, input: { text: "x".repeat(501) } }], say("Bonjour !"));
  assert.equal(memories.usable(refused.bot.id).length, 0);
  assert.deepEqual(refused.said, ["J’ai bien retenu l’heure de ta réunion.\n\n" + caution, "Bonjour !"], "not saved: the line stays");
});

test("a confirmed note stays confirmed whatever numbers the rest of the reply holds", () => {
  const bot = bots.create(owner.id, { name: "Nombres" });
  const turn = { bot, user: owner, origin: "user", generation: bot.generation, memoryRequest: { requested: true } } as Turn;
  memories.add(bot.id, fact, "chat");
  recordMemoryProof(turn, save, { content: "Remembered" });
  const reply = "C’est enregistré. Voici 3 idées pour la suite :\n1. Papier ivoire 300 g\n2. Papier kraft";
  assert.equal(checkedMemoryReply(turn, reply), reply);
});

test("preserves unrelated replies, quoted examples and refusals, prevents false confirmations", () => {
  const turn = { user: owner, memoryRequest: { requested: true } } as Turn;
  for (const text of ["OK", "Ok !", "J’ai bien retenu la note.", "Je l’ai bien enregistré.", "Saved in memory.", "Note saved."])
    assert.equal(checkedMemoryReply(turn, text), text + "\n\n" + caution, text);
  for (const text of ["OK, je ne peux pas sauvegarder.", "Exemple « Note enregistrée »", "No note saved.", "Voici le code `Note saved`", "La note est enregistrée ?"])
    assert.equal(checkedMemoryReply(turn, text), text);
  assert.equal(checkedMemoryReply({ user: owner } as Turn, "OK"), "OK");
});

test("only bounded, literal save requests are eligible, never secrets, conditions or second tasks", () => {
  for (const prefix of ["Retiens", "Mémorise cette note", "Remember this", "Recuerda", "Merke dir", "Ricorda", "Memorize", "记住"])
    assert.deepEqual(quotedMemory(prefix + " « " + fact + " »"), { text: fact, brief: false });
  for (const text of ["Retiens que " + fact, "Mémorise : " + fact, "Remember that " + fact])
    assert.equal(quotedMemory(text)?.text, fact);
  for (const text of ["Mémorise uniquement si je confirme « test »", "Mémorise « exemple » puis publie-le",
    "Retiens que le papier est gris et envoie un devis", "Mémorise : le projet est terminé jusqu’à demain",
    "Retiens que mon mot de passe est Azerty123!", "Ne mémorise pas « test »", "Mémorise « in\u200bvisible »",
    "Remember this until next week « expiry »", "Mémorise « première » « deuxième »", "Mémorise « mot\ndeux »",
    "Retiens que les boîtes sont vertes ?", "Remember that if it rains I may close", "Remember « " + "x".repeat(501) + " »"])
    assert.equal(quotedMemory(text), undefined, text);
});

test("a project receipt needs the exact project, active note and membership, never confirms private storage", async () => {
  const { sections } = await import("../src/store.js");
  const { teamNotes } = await import("../src/teammemory.js");
  const section = sections.create(owner.id, "Atelier");
  const b = bots.create(owner.id, { name: "Suivi" });
  bots.patch(b.id, { sectionId: section.id });
  const bot = bots.byId(b.id)!;
  const turn = { bot, user: owner, origin: "user", generation: bot.generation, memoryRequest: { requested: true } } as Turn;
  const project = { ...save, name: "project_memory_save" };
  const id = teamNotes.add(owner.id, { kind: "section", id: section.id }, { text: fact }).id;
  const reply = "Note enregistrée dans le projet.";
  recordMemoryProof(turn, project, { content: "ok", projectNoteId: "other" });
  assert.match(checkedMemoryReply(turn, reply), /confirm/i);
  recordMemoryProof(turn, project, { content: "ok", projectNoteId: id });
  assert.equal(checkedMemoryReply(turn, reply), reply);
  assert.match(checkedMemoryReply(turn, "Note enregistrée dans ma mémoire privée."), /confirm/i);
  bots.patch(b.id, { sectionId: null });
  assert.match(checkedMemoryReply(turn, reply), /confirm/i);
});

test("shared tool entry points reject mismatches both before approval and immediately before execution", async () => {
  const { authorize } = await import("../src/agent/authorize.js");
  const { execute } = await import("../src/agent/loop.js");
  const bot = bots.create(owner.id, { name: "Commun" });
  let ran = 0;
  const builtin = new Map([["memory_save", { spec: { name: "memory_save", inputSchema: { type: "object", properties: { text: { type: "string" } } } },
    run: async () => { ran++; return { content: "unexpected" }; } }]]);
  const turn = { bot, user: owner, origin: "api", generation: bot.generation, thread: 0, remote: new Map(),
    signal: new AbortController().signal, repeats: new Map(), builtin } as unknown as Turn;
  assert.equal((await authorize(turn, save)).kind, "block");
  const result = await execute(turn, save);
  assert.equal(result.isError, true);
  assert.match(String(result.content), /permission/i);
  assert.equal(ran, 0);
});

test("an invalid list is withheld, corrected once by a private text-only model, and never written to chat or history", async () => {
  const { history, rows } = await import("../src/store.js");
  const calls: TurnRequest[] = [];
  const first = "1. Lire le dossier\n2. Lire le dossier\n3. Brouillon périmé";
  const corrected = "1. Vérifier la référence\n2. Confirmer le nombre de pièces";
  registerProvider({
    id: "qwenprive", label: "Simulated private model", models: ["draft"], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      calls.push(req);
      const text = calls.length === 2 ? corrected : first;
      req.onText?.(text);
      return { model: "draft", stopReason: "end", usage, content: [{ type: "text", text }] };
    },
  });
  const bot = bots.create(owner.id, { name: "Format", model: "qwenprive:draft" });
  const { secret } = apiKeys.create(owner, bot, "Fixture", ["read", "write"]);
  const text = "Donne un plan en 2 étapes numérotées pour contrôler une commande. Une étape par ligne.";
  const result = await wait(secret, await send(secret, text));
  assert.equal(result.reply, corrected);
  assert.equal(calls.length, 2);
  assert.match(calls[0].system, /exactly 2/);
  assert.equal(calls[1].tools.length, 0);
  assert.equal(calls[1].webSearch, false);
  assert.doesNotMatch(JSON.stringify(calls[1].messages), /périmé/);
  assert.doesNotMatch(JSON.stringify(rows.recentMessages(bot.id, bot.generation, 12, 0)), /périmé/);
  assert.doesNotMatch(JSON.stringify(history.load(bot.id, bot.generation, 0)), /périmé/);
  const retry = await wait(secret, await send(secret, text));
  assert.equal(calls.length, 4, "a second incorrect draft is terminal");
  assert.equal(retry.reply, first, "with no try left, the last answer is shown as the model wrote it");
});

test("an ordinary model's answer that misses the exact list format is shown as written, cut off or not", async () => {
  const { history } = await import("../src/store.js");
  const plan = "Voici un plan simple :\n\n1. Trier les cartons\n2. Réserver le camion\n3. Charger\n\nBon déménagement !";
  let cut = false, calls = 0;
  registerProvider({
    id: "planfixture", label: "Local", models: ["local"], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      calls++;
      const half = plan.indexOf("3.");
      const text = !cut ? plan : calls % 2 ? plan.slice(0, half) : plan.slice(half);
      req.onText?.(text);
      return { model: "local", stopReason: cut && calls % 2 ? "max_tokens" : "end", usage, content: [{ type: "text", text }] };
    },
  });
  const bot = bots.create(owner.id, { name: "Plan", model: "planfixture:local" });
  const { secret } = apiKeys.create(owner, bot, "Fixture", ["read", "write"]);
  const text = "Fais-moi un plan numéroté en 3 étapes pour déménager.";
  assert.equal((await wait(secret, await send(secret, text))).reply, plan);
  assert.equal(calls, 1, "one paid answer, no second try");
  assert.match(JSON.stringify(history.load(bot.id, bot.generation, 0)), /Réserver le camion/);
  cut = true; calls = 0;
  assert.equal((await wait(secret, await send(secret, text))).reply, plan, "a cut-off answer is continued, not thrown away");
});

test("a reply cut off by the length limit is continued from its own last words, the line comes once at the very end", async () => {
  const { history } = await import("../src/store.js");
  const parts = ["Note enregistrée. Voici la liste : pommes, poi", "res et prunes."], seen: string[] = [];
  registerProvider({
    id: "cutfixture", label: "Local", models: ["local"], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      const text = parts[seen.length];
      seen.push(req.messages.filter(m => m.role === "assistant").flatMap(m => m.content.flatMap(b => b.type === "text" ? [b.text] : [])).join("|"));
      req.onText?.(text);
      return { model: "local", stopReason: seen.length === 1 ? "max_tokens" : "end", usage, content: [{ type: "text", text }] };
    },
  });
  const bot = bots.create(owner.id, { name: "Coupure", model: "cutfixture:local" });
  const { secret } = apiKeys.create(owner, bot, "Fixture", ["read", "write"]);
  assert.equal((await wait(secret, await send(secret, "Mémorise ma liste de fruits et redonne-la."))).reply, parts.join("") + "\n\n" + caution);
  assert.deepEqual(seen, ["", parts[0]]);
  assert.equal(JSON.stringify(history.load(bot.id, bot.generation, 0)).split(caution).length - 1, 1);
});

test("the quantity in a proposed note must come from the same document, even across separate model calls", async () => {
  const { recordPeerReview } = await import("../src/agent/reviewproof.js");
  const turn = { signal: new AbortController().signal, builtin: new Map([["docs_search", {}]]) } as unknown as Turn;
  const read: ToolUseBlock = { type: "tool_use", id: "doc", name: "docs_search", input: { query: "Devis" } };
  recordPeerReview(turn, read, { content: "document 1\nDevis AN-558, 6389 unités, prix unitaire 1 €.\n\n---\n\ndocument 2\nDevis AN-559, 75 unités." });
  const blocked = (text: string) => memoryBlock(turn, { ...save, input: { text } });
  assert.equal(blocked("Devis AN-558, 6 389 unités."), undefined);
  assert.equal(blocked("Devis AN-559, 75 unités."), undefined);
  assert.equal(blocked("Les échantillons sont en papier kraft."), undefined);
  for (const text of ["Devis AN-558, 1 unité.", "Devis AN-558, 75 unités.", "Devis AN-556, 6389 unités.", "Devis AN-558, total 1 €."])
    assert.match(blocked(text) ?? "", /does not match/, text);
  recordPeerReview(turn, read, { content: "document 3\nDevis AN-558, 20 unités." });
  assert.ok(blocked("Devis AN-558, 6389 unités."));
  assert.ok(blocked("Devis AN-558, 20 unités."));
});
