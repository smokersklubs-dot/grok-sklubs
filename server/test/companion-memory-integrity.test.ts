import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "companion-memory-"));
Object.assign(process.env, {
  SESSION_SECRET: "test-secret-test-secret-test-secret", NO_SCHEDULER: "1", COMPUTER: "browser",
  OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", DEFAULT_MODEL: "memorytest:m",
});
delete process.env.AUX_MODEL;
delete process.env.HOSTED_MODE;
delete process.env.OPENAI_API_KEY;
delete process.env.MISTRAL_API_KEY;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { bots, users, memories, rows, history } = await import("../src/store.js");
const { similar, consolidate } = await import("../src/agent/memory.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { changeNote, trashNote, restoreNote } = await import("../src/agent/memorybook.js");
const { memoryKeep } = await import("../src/agent/memorykeep.js");
const { undoChange } = await import("../src/agent/undoable.js");
const { recordLesson, workLessons, weekReview } = await import("../src/agent/worklessons.js");
const { lessonBlock, resumeBlock } = await import("../src/agent/workrecall.js");
const { summaries } = await import("../src/agent/memoryprefs.js");
const { q } = await import("../src/db.js");

let result: object[] = [];
let beforeMemoryReply: (() => void) | null = null;
registerProvider({
  id: "memorytest", label: "Scripted", models: ["m"], available: () => true,
  async runTurn() {
    const callback = beforeMemoryReply; beforeMemoryReply = null; callback?.();
    return { content: [{ type: "text", text: JSON.stringify({ facts: result }) }], stopReason: "end", model: "m",
      usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
const owner = users.create("memory-owner@example.com", "A", "x", "fr");
const other = users.create("memory-other@example.com", "B", "x", "fr");
const make = (user = owner) => bots.create(user.id, { name: "Guide", model: "memorytest:m" });
const tool = builtinTools({}).find((t) => t.spec.name === "memory_save")!;
const day = (offset: number) => new Date(Date.now() + offset * 86400_000).toISOString().slice(0, 10);
const ctx = (bot: ReturnType<typeof make>) => ({ bot, user: owner, origin: "user", depth: 0, signal: AbortSignal.timeout(10000) });
const say = (bot: ReturnType<typeof make>, text: string) => rows.append(bot, { kind: "message", role: "user", text });
const undo = (bot: ReturnType<typeof make>) => {
  const match = rows.list(bot.id, bot.generation, 20).find((r) => r.body.kind === "notice" && r.body.action?.kind === "undo");
  assert.ok(match?.body.kind === "notice" && match.body.action?.kind === "undo");
  return undoChange(bot, match.body.action.undoId);
};

test("opposite terms are decisions, not discarded query noise", () => {
  for (const [a, b] of [
    ["Devis avec TVA", "Devis sans TVA"],
    ["Prix HT du devis à envoyer au client", "Prix TTC du devis à envoyer au client"],
    ["On livre le samedi", "On ne livre pas le samedi"],
    ["Devis avec TVA et sans transport", "Devis avec transport et sans TVA"],
    ["Le devis doit inclure le transport", "Le devis ne doit pas inclure le transport"],
    ["Je veux les devis en anglais", "Je ne veux plus les devis en anglais"],
    ["Include shipping on every quote", "Do not include shipping on every quote"],
    ["Confirm all orders with deposit", "Confirm all orders without deposit"],
    ["每次发票都包含运输成本", "每次发票都不包含运输成本"],
    ["Paiement de 500 €", "Paiement de 800 €"], ["Remise 2,50 %", "Remise 2,50 €"],
  ]) assert.equal(similar(a, b), false, a);
  for (const op of ["not", "no", "never", "none", "don't", "doesn't", "isn't", "can't", "won't"]) {
    assert.equal(similar("We include transport in every international quotation", `We ${op} include transport in every international quotation`), false, op);
  }
  assert.ok(similar("Le client Durand paie à 30 jours", "client durand paie a 30 jours."));
});

test("a direct correction replaces a single note, changes its date and can be undone atomically", async () => {
  const bot = make();
  const first = "Je veux les devis en anglais";
  const next = "Je ne veux plus les devis en anglais";
  const note = changeNote(owner, memories.add(bot.id, first).id, { until: day(1) });
  say(bot, `Retiens que ${next}, jusqu'au ${day(12)}.`);
  const result = await tool.run({ text: next, until: day(12) }, ctx(bot));
  assert.equal(result.isError, undefined);
  const updated = memories.usable(bot.id);
  assert.equal(updated.length, 1);
  assert.equal(updated[0].id, note.id);
  assert.equal(updated[0].text, next);
  assert.equal(updated[0].until, day(12));
  assert.equal(memoryKeep.derivativeFilter(bot.id)(first), "");
  assert.equal(memoryKeep.derivativeFilter(bot.id)(next), next);
  assert.equal(undo(bot), "done");
  assert.deepEqual(memories.owned(owner.id, note.id), note);
});

test("the learning pass carries expiry and rejects undo after a later date edit", async () => {
  const bot = make();
  const note = changeNote(owner, memories.add(bot.id, "Envoyer les devis avec TVA").id, { until: day(1) });
  const quote = "Finalement envoyer les devis sans TVA";
  say(bot, quote + " jusqu'au " + day(21));
  result = [{ text: "Envoyer les devis sans TVA", quote, until: day(21) }];
  await consolidate(bot);
  assert.equal(memories.owned(owner.id, note.id)?.until, day(21));
  assert.equal(memories.usable(bot.id).length, 1);
  changeNote(owner, note.id, { until: day(35) });
  assert.equal(undo(bot), "gone");
  assert.equal(memories.owned(owner.id, note.id)?.until, day(35));
});

test("repeating a quote with a revised deadline changes it before confidence is raised", async () => {
  const bot = make();
  const text = "Utiliser le modèle de devis bleu";
  const note = changeNote(owner, memories.add(bot.id, text, "learned", { quote: text }).id, { until: day(1) });
  q.run("UPDATE memories SET created_at = 1000 WHERE id = ?", note.id);
  const quote = "Finalement " + text;
  say(bot, quote + " jusqu'au " + day(10));
  result = [{ text, quote, until: day(10) }];
  await consolidate(bot);
  assert.deepEqual(memories.usable(bot.id).map((m) => m.until), [day(10)]);
  assert.equal(undo(bot), "done");
  assert.equal(memories.owned(owner.id, note.id)?.until, day(1));
  assert.equal(memories.owned(owner.id, note.id)?.confidence, "once");
});

test("a past deadline cannot block renewal and an invalid date cannot create a permanent note", async () => {
  const bot = make();
  const text = "Utiliser le modèle de devis bleu";
  changeNote(owner, memories.add(bot.id, text).id, { until: day(-1) });
  assert.equal((await tool.run({ text, until: "2030-02-31" }, ctx(bot))).isError, true);
  assert.equal(memories.usable(bot.id).length, 0);
  assert.equal(memoryKeep.derivativeFilter(bot.id)(text), "");
  say(bot, `Retiens que ${text} jusqu'au ${day(8)}`);
  assert.equal((await tool.run({ text, until: day(8) }, ctx(bot))).isError, undefined);
  assert.deepEqual(memories.usable(bot.id).map((m) => m.until), [day(8)]);
  assert.equal(memoryKeep.derivativeFilter(bot.id)(text), text);
});

test("a pinned or ungrounded correction cannot silently replace an owner's decision", async () => {
  for (const pinned of [true, false]) {
    const bot = make();
    const text = "Les devis incluent le transport";
    const note = changeNote(owner, memories.add(bot.id, text).id, { pinned });
    const correction = "Les devis n’incluent pas le transport";
    say(bot, pinned ? "Retiens que " + correction : "Quel jour sommes-nous ?");
    const r = await tool.run({ text: correction }, ctx(bot));
    assert.equal(r.isError, true);
    assert.equal(memories.list(bot.id).length, 1);
    assert.equal(memories.owned(owner.id, note.id)?.text, text);
    assert.equal(memories.owned(owner.id, note.id)?.status, pinned ? "contested" : "active");
  }
});

test("an explicit memory_save cannot override the owner's skip mark", async () => {
  const bot = make();
  const text = "Consulter le carnet du client Azur";
  const message = say(bot, "Retiens que " + text);
  memoryKeep.skip(bot.id, bot.generation, message.seq, true);
  assert.equal((await tool.run({ text }, ctx(bot))).isError, true);
  assert.deepEqual(memories.list(bot.id), []);
  assert.equal(memoryKeep.derivativeFilter(bot.id)("Retiens que " + text), "");
  memoryKeep.skip(bot.id, bot.generation, message.seq, false);
  assert.equal(memoryKeep.derivativeFilter(bot.id)(text), text);
});

test("negated instructions cannot authorize saving or forgetting in either direction", async () => {
  const { explicitRemember, explicitForget } = await import("../src/agent/sensitive.js");
  const bot = make();
  const text = "Utiliser le modèle de devis bleu";
  for (const prefix of ["Ne retiens pas", "Ne mémorise surtout pas", "Don't remember", "Do not memorize", "不要记住"]) {
    say(bot, prefix + " " + text);
    assert.equal(explicitRemember(bot), false);
    assert.equal((await tool.run({ text }, ctx(bot))).isError, true);
  }
  result = [{ text, quote: text }];
  await consolidate(bot);
  assert.deepEqual(memories.list(bot.id), []);
  const note = memories.add(bot.id, text);
  const forget = builtinTools({}).find((t) => t.spec.name === "memory_forget")!;
  for (const prefix of ["N’oublie pas", "Ne supprime pas", "Don't forget", "Do not erase", "不要忘记"]) {
    say(bot, prefix + " " + text);
    assert.equal(explicitForget(bot), false);
    assert.equal((await forget.run({ query: text }, ctx(bot))).isError, true);
    assert.equal(memories.owned(owner.id, note.id)?.status, "active");
  }
  say(bot, "Retiens que je ne livre pas le samedi");
  assert.equal(explicitRemember(bot), true);
  assert.equal(explicitRemember(bot, 0, true), false);
  say(bot, "Retiens pour l’équipe que je ne livre pas le samedi");
  assert.equal(explicitRemember(bot, 0, true), true);
  say(bot, "N’oublie pas la dernière version");
  assert.equal(explicitRemember(bot), true);
});

test("a rejected edit cannot change the date or pin, and a previous quote cannot confirm a replacement", () => {
  const bot = make();
  const original = memories.add(bot.id, "Modèle de devis bleu", "learned", { quote: "je préfère le bleu" });
  assert.throws(() => changeNote(owner, original.id, { text: "", pinned: true, until: day(7) }));
  assert.deepEqual(memories.owned(owner.id, original.id), original);
  const edited = changeNote(owner, original.id, { text: "Modèle de devis rouge" });
  assert.equal(edited.quote, "");
});

test("a withdrawn note disappears from resumption, compaction, lessons and proposed rules, scoped to its bot", () => {
  const bot = make(), sibling = make(), foreign = make(other);
  const secret = "Les confirmations partent au bureau Azur";
  const quote = "Use the Azur office for confirmations";
  const safe = "Préparer les photos du catalogue";
  const note = memories.add(bot.id, secret, "learned", { quote });
  const next = { ...bot, generation: bot.generation + 1 };
  for (const b of [bot, sibling, foreign]) {
    summaries.add(b.id, b.generation, 10, 4, `## Still open or promised\n- Attention, ${secret}.\n- ${quote}.\n- ${safe}.`, true);
    for (const kind of ["summary of the earlier conversation", "checkpoint: earlier work"])
      history.append(b.id, b.generation, { role: "user", content: [{ type: "text", text: `[Automatic ${kind}]\n${secret}\n${safe}` }] });
  }
  for (const id of ["g1", "g2"]) recordLesson({ id, botId: bot.id, userId: owner.id, status: "blocked",
    objective: "Envoyer les confirmations", summary: "Next steps: " + secret, reason: "Dossier de confirmation incomplet", evidence: "" });
  assert.match(resumeBlock(next), /Azur/);
  assert.match(lessonBlock(bot, "confirmations"), /Azur/);
  assert.ok(weekReview(owner.id).proposals.some((p) => p.botId === bot.id));
  assert.equal(trashNote(other.id, note.id), false);
  assert.equal(trashNote(owner.id, note.id), true);
  assert.doesNotMatch(resumeBlock(next), /Azur/);
  assert.match(resumeBlock(next), /catalogue/);
  assert.equal(lessonBlock(bot, "confirmations"), "");
  assert.equal(workLessons.list(owner.id).some((l) => l.botId === bot.id), false);
  assert.equal(weekReview(owner.id).proposals.some((p) => p.botId === bot.id), false);
  for (const msg of history.load(bot.id, bot.generation)) {
    assert.doesNotMatch(JSON.stringify(msg), /Azur/);
    assert.match(JSON.stringify(msg), /catalogue/);
  }
  for (const b of [sibling, foreign]) {
    assert.match(resumeBlock({ ...b, generation: b.generation + 1 }), /Azur/);
    assert.match(JSON.stringify(history.load(b.id, b.generation)), /Azur/);
  }
  assert.equal(restoreNote(owner.id, note.id).id, note.id);
  assert.match(resumeBlock(next), /Azur/);
});

test("the 501st withdrawal never evicts the first, even after trash cleanup", async () => {
  const bot = make();
  const text = "Appeler le fournisseur Corail";
  const id = memories.add(bot.id, text).id;
  trashNote(owner.id, id);
  q.run("UPDATE memory_trash SET deleted_at = 0 WHERE id = ?", id);
  for (let i = 0; i < 500; i++) memoryKeep.bury(bot.id, `Article numéro ${i} validé`);
  memoryKeep.bury(bot.id, text);
  const { purgeTrash } = await import("../src/agent/memorybook.js");
  purgeTrash();
  assert.equal(memoryKeep.count(bot.id), 501);
  assert.ok(memoryKeep.buried(bot.id, text));
  assert.equal(memoryKeep.derivativeFilter(bot.id)("Rappel prévu : " + text), "");
  say(bot, "Retiens mon nouveau nom de projet.");
  assert.equal((await tool.run({ text }, ctx(bot))).isError, true);
  assert.ok(memoryKeep.buried(bot.id, text));
  say(bot, "Retiens que " + text);
  assert.equal((await tool.run({ text }, ctx(bot))).isError, undefined);
  assert.equal(memoryKeep.buried(bot.id, text), false);
});

test("an obsolete memory card cannot revive a deleted memory, even with owner authentication", async () => {
  const headers = { "content-type": "application/json" };
  const sign = await api.request("/auth/signup", { method: "POST", headers,
    body: JSON.stringify({ email: "decision@example.com", locale: "fr", password: "password-123" }) });
  assert.equal(sign.status, 200);
  const cookie = sign.headers.get("set-cookie")!.split(";")[0];
  const user = users.byEmail("decision@example.com")!;
  const bot = make(user);
  const text = "Utiliser les tarifs avec TVA";
  const note = changeNote(user, memories.add(bot.id, text).id, { pinned: true, until: day(2) });
  say(bot, "Retiens que Utiliser les tarifs sans TVA jusqu'au " + day(12));
  await tool.run({ text: "Utiliser les tarifs sans TVA", until: day(12) }, { ...ctx(bot), user });
  const proposal = rows.list(bot.id, bot.generation, 20).find((r) => r.body.kind === "card" && r.body.card.type === "memory");
  assert.ok(proposal?.body.kind === "card" && proposal.body.card.type === "memory");
  assert.equal(proposal.body.card.oldUntil, day(2));
  assert.equal(proposal.body.card.until, day(12));
  trashNote(user.id, note.id);
  const res = await api.request(`/bots/${bot.id}/cards/${proposal.seq}/memory`, { method: "POST",
    headers: { ...headers, cookie }, body: JSON.stringify({ choice: "new" }) });
  assert.equal(res.status, 409);
  assert.deepEqual(memories.usable(bot.id), []);
  restoreNote(user.id, note.id);
  const accepted = await api.request(`/bots/${bot.id}/cards/${proposal.seq}/memory`, { method: "POST",
    headers: { ...headers, cookie }, body: JSON.stringify({ choice: "new" }) });
  assert.equal(accepted.status, 200);
  const [fresh] = memories.usable(bot.id);
  assert.equal(fresh.text, "Utiliser les tarifs sans TVA");
  assert.equal(fresh.until, day(12));
  assert.equal(fresh.confidence, "confirmed");
  assert.equal(fresh.pinned, true);
});

test("ranking objects can be reused after a correction without reviving stale terms", async () => {
  const { rankNotes } = await import("../src/agent/recall.js");
  const pool = [memories.add(make().id, "Préparer le dossier Atlas")];
  assert.equal(rankNotes(pool, "Atlas").length, 1);
  pool[0].text = "Préparer le dossier Azur";
  assert.equal(rankNotes(pool, "Atlas").length, 0);
  assert.equal(rankNotes(pool, "Azur").length, 1);
});

test("a withdrawal during an opt-in semantic query invalidates its pending result", async () => {
  const { memoryPrefs } = await import("../src/agent/memoryprefs.js");
  const { searchNotesSmart } = await import("../src/agent/semantic.js");
  const bot = make();
  const note = memories.add(bot.id, "Le prototype Corail contient les échantillons");
  let embeds = 0;
  registerProvider({
    id: "fakevectors", label: "Local test", available: () => true, models: [], baseUrl: "https://api.openai.com/v1",
    async embed(_model: string, input: string[]) {
      if (++embeds === 2) trashNote(owner.id, note.id);
      return { vectors: input.map(() => [1, 0]), inputTokens: 1 };
    },
    async runTurn() { throw new Error("no chat"); },
  } as any);
  memoryPrefs.setSemantic(owner.id, true);
  try {
    const found = await searchNotesSmart(bot, "prototype");
    assert.equal(embeds, 2);
    assert.deepEqual(found.ids, []);
    assert.doesNotMatch(found.content, /Corail/);
  } finally { memoryPrefs.setSemantic(owner.id, false); }
});

test("an earlier unprocessed message cannot resurrect a fact replaced by the owner", async()=>{
 const bot=make(), old="Le fournisseur choisi pour les sachets est Atlas", current="Le fournisseur choisi pour les sachets est Orion";
 assert.equal(similar(old,current),false);
 const row=say(bot,old);q.run("UPDATE rows SET created_at = ? WHERE bot_id = ? AND generation = ? AND seq = ?",Date.now()-10000,bot.id,bot.generation,row.seq);
 const note=memories.add(bot.id,old,"learned",{quote:old});
 changeNote(owner,note.id,{text:current});
 result=[{text:old,quote:old}];const learned=await consolidate(bot);
 assert.deepEqual(learned.added,[]);assert.deepEqual(memories.usable(bot.id).map(m=>[m.id,m.text]),[[note.id,current]]);
 const sibling=make();say(sibling,old);await consolidate(sibling);assert.deepEqual(memories.usable(sibling.id).map(m=>m.text),[old]);
 const stranger=make(other);say(stranger,old);await consolidate(stranger);assert.deepEqual(memories.usable(stranger.id).map(m=>m.text),[old]);
});

test("an archived fact is not silently recreated by an old message or an ungrounded tool call, but can be renewed",async()=>{
 const bot=make(), old="Le catalogue du client Azur se trouve dans le dossier Bleu";
 const row=say(bot,old);q.run("UPDATE rows SET created_at = ? WHERE bot_id = ? AND generation = ? AND seq = ?",Date.now()-10000,bot.id,bot.generation,row.seq);
 const note=memories.add(bot.id,old,"learned",{quote:old});changeNote(owner,note.id,{status:"archived"});
 result=[{text:old,quote:old}];assert.deepEqual((await consolidate(bot)).added,[]);assert.equal(memories.usable(bot.id).length,0);
 say(bot,"Quelle heure est-il ?");assert.equal((await tool.run({text:old},ctx(bot))).isError,true);assert.equal(memories.usable(bot.id).length,0);
 await new Promise(resolve=>setTimeout(resolve,5));say(bot,"Retiens que "+old);
 assert.equal((await tool.run({text:old},ctx(bot))).isError,undefined);assert.deepEqual(memories.usable(bot.id).map(m=>m.text),[old]);
 assert.equal(memories.owned(owner.id,note.id)?.status,"archived");
});

test("an ungrounded memory tool call cannot undo an owner edit across threads",async()=>{
 const bot=make(),old="Le contact du client Azur est Martin",next="Le contact du client Azur est Sophie";
 const note=memories.add(bot.id,old);changeNote(owner,note.id,{text:next});
 const parent=say(bot,"Dossier Azur");rows.append(bot,{kind:"message",role:"user",text:"Prépare le résumé du dossier."},parent.seq);
 assert.equal((await tool.run({text:old},{...ctx(bot),thread:parent.seq})).isError,true);
 assert.deepEqual(memories.usable(bot.id).map(m=>m.text),[next]);
});


test("owner correction during an in-flight learning request wins over its stale response",async()=>{
 const bot=make(),old="Le fournisseur choisi pour les cartons est Atlas",current="Le fournisseur choisi pour les cartons est Orion";
 const row=say(bot,old);q.run("UPDATE rows SET created_at = ? WHERE bot_id = ? AND generation = ? AND seq = ?",Date.now()-10000,bot.id,bot.generation,row.seq);
 const note=memories.add(bot.id,old,"learned",{quote:old});
 result=[{text:old,quote:old}];beforeMemoryReply=()=>{changeNote(owner,note.id,{text:current});};
 try{assert.deepEqual((await consolidate(bot)).added,[]);assert.deepEqual(memories.usable(bot.id).map(m=>[m.id,m.text]),[[note.id,current]]);}
 finally{beforeMemoryReply=null;}
});
