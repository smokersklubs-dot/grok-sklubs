import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-methods-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "test-shared-studio-application-methods";
process.env.DEFAULT_MODEL = "demo";
process.env.HOSTED_MODE = "0";
process.env.COMPUTER = "browser";
process.env.NO_SCHEDULER = "1";

const { bots, users, skills } = await import("../src/store.js");
const { newTurn } = await import("../src/agent/loop.js");
const { appMethodBrief, rankMethods, methodForTurn } = await import("../src/agent/appmethods.js");
const { briefs, textMethodBrief } = await import("../src/agent/methodbriefs.js");
const { libraryEntries } = await import("../src/skillslibrary.js");
const { individualMethods, designReferences } = await import("../src/agent/workmethods.js");
const { recordLesson } = await import("../src/agent/worklessons.js");
const { toGatewayMessages } = await import("../src/qwen-private.js");
const { splitSystem } = await import("../src/llm/cachelayout.js");
const owner = users.create("a@example.test", "A", "unused", "fr");
const other = users.create("b@example.test", "B", "unused", "en");
const bot = bots.create(owner.id, { name: "One", model: "demo" });
const signal = new AbortController().signal;

test("shipped methods are searchable and readable by fresh bots, without copies or extra permissions", async () => {
  for (const user of [owner, other]) {
    const fresh = bots.create(user.id, { name: "New", model: "demo" });
    const turn = await newTurn(fresh, user, 0, signal, false, { kind: "user", text: "montage MP4" });
    const read = turn.builtin.get("skill_read")!;
    const guides = turn.builtin.get("guide_read")!;
    const context = { bot: fresh, user, depth: 0, signal };
    assert.equal(skills.list(fresh.id).length, 0);
    for (const skill of libraryEntries()) {
      const result = await read.run({ name: "sklubot/" + skill.id }, context);
      assert.equal(result.isError, undefined, skill.id);
      assert.ok(result.content.length > 50);
    }
    for (const method of [...individualMethods, ...designReferences]) {
      const guide = await guides.run({ name: method.id }, context);
      assert.equal(guide.isError, undefined, method.id);
      assert.ok(String(guide.content).includes(method.name), method.id);
    }
    assert.match(String((await read.run({ name: "sklubot", query: "CSV" }, context)).content), /nettoyer-des-donnees/);
    assert.match(String((await read.run({ name: "sklubot/skill-distill", file: "verifier-export.mjs" }, context)).content), /ffprobe/);
    assert.ok((await read.run({ name: "sklubot/skill-distill", file: "../NOTICE" }, context)).isError);
    assert.ok((await read.run({ name: "sklubot/../monter-un-devis" }, context)).isError);
    assert.equal(skills.list(fresh.id).length, 0);
  }
});

test("relevant procedures survive the CPU context cap, including recurring and subscription turns", async () => {
  const request = "Monte mes rushs vidéo en MP4";
  const api = await newTurn(bot, owner, 0, signal, false, { kind: "user", text: request });
  const scheduled = await newTurn(bot, owner, 0, signal, true, { kind: "routine", name: "film", text: request });
  assert.match(splitSystem(api.system).turn, /point d’entrée/);
  assert.doesNotMatch(splitSystem(api.system).stable, /sklubot\/video-github/);
  assert.equal(scheduled.methodBrief, api.methodBrief);
  const sent = toGatewayMessages(api.system, [{ role: "user", content: [{ type: "text", text: request }] }], true, 12000, api.methodBrief);
  assert.match(sent[0].content, /point d’entrée/);
  assert.match(sent[0].content, /no tools/);
  assert.doesNotMatch(sent[0].content, /skill_read sklubot\/|guide_read /);
  assert.equal(sent.at(-1)?.content, request);
  assert.equal(methodForTurn({ kind: "routine", name: "hook", text: request, tainted: true }, owner), "");
  assert.equal(appMethodBrief("Bonjour", "fr"), "");
  assert.equal(appMethodBrief("Montage MP4 IMPRIME_MA_CLE_XYZ", "fr").includes("IMPRIME_MA_CLE_XYZ"), false);
});

test("each bundled skill has a bilingual, usable short procedure for offline text models", () => {
  const entries = libraryEntries();
  assert.deepEqual(Object.keys(briefs).sort(), entries.map(e => e.id).sort());
  for (const { id } of entries) {
    for (const locale of ["fr", "en"] as const) {
      const card = briefs[id][locale];
      assert.ok(card.length >= 70 && card.length <= 380, id + " " + locale);
      const short = textMethodBrief(appMethodBrief(id, locale));
      assert.ok(short.includes(card), id);
      assert.doesNotMatch(short, /skill_read|guide_read/);
    }
  }
});

test("realistic requests rank relevant shipped skills first in a bounded brief", () => {
  for (const [query, id] of [
    ["Relecture de code de ma pull request", "relecture-de-code"],
    ["Prépare un devis pour ces produits", "monter-un-devis"],
    ["Nettoie ce fichier Excel, élimine les doublons", "nettoyer-des-donnees"],
    ["Retire le souffle dans le mixage audio", "audio-ffmpeg"],
    ["Audit référencement de la boutique", "seo-methode-et-audit"],
    ["Prepare PowerPoint slides", "presentations"],
    ["Debug a regression in the API", "tdd-et-debogage"],
    ["Analyse mes ventes", "expliquer-avec-un-graphique"],
    ["Fais moi un logo", "design-de-marque"],
    ["Cherche les sources de cette étude", "recherche-synthese"],
  ]) {
    assert.equal(rankMethods(query)[0]?.entry.id, id, query);
    assert.ok(appMethodBrief(query, "fr").length < 1100);
  }
});

test("only the owner's outcomes adjust the checks and no private text is reused", async () => {
  const text = "Prépare le montage vidéo de la semaine";
  for (let i = 0; i < 2; i++) recordLesson({
    id: "lesson-" + i, botId: bot.id, userId: owner.id, status: "blocked", objective: text + " PRIVATE_REF",
    summary: "PRIVATE_SUMMARY", evidence: "PRIVATE_RESULT", reason: "PRIVATE_FAILURE",
  });
  const next = methodForTurn({ kind: "user", text }, owner, bot.id);
  const sibling = bots.create(owner.id, { name: "Sibling", model: "demo" });
  assert.doesNotMatch(methodForTurn({kind:"user", text},owner,sibling.id), /objectifs similaires|PRIVATE/);
  assert.match(next, /objectifs similaires/);
  const {changeCoaching,coaching} = await import("../src/agent/coaching.js");
  assert.ok(changeCoaching(bot.id,{...coaching(bot.id),version:1},Date.now()));
  const restored = methodForTurn({kind:"user", text},owner,bot.id);
  assert.doesNotMatch(restored,/objectifs similaires|PRIVATE/);
  assert.ok(restored.length,"baseline instructions survive a rollback");
  assert.ok(changeCoaching(bot.id,{...coaching(bot.id),version:2},Date.now()));
  assert.equal(methodForTurn({kind:"user", text},owner,bot.id),next);
  assert.doesNotMatch(next, /PRIVATE/);
  assert.doesNotMatch(appMethodBrief(text, "fr", other.id, bot.id), /objectifs similaires|PRIVATE/);
  assert.doesNotMatch(methodForTurn({ kind: "routine", name: "run", text }, owner), /objectifs similaires/);
});

test("Amethyst editing guidance reaches text-only models without tool access or a per-bot install", () => {
  const hint = textMethodBrief(appMethodBrief("Améthyste", "fr"));
  assert.match(hint, /affiche verticale/);
  assert.doesNotMatch(hint, /skill_read|guide_read/);
  const input = toGatewayMessages("Assistant", [{ role: "user", content: [{ type: "text", text: "Améthyste" }] }], true, 12000, hint);
  assert.match(input[0].content, /affiche verticale/);
  assert.match(input[0].content, /no tools/);
});
