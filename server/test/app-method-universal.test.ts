import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Locale } from "../src/shared.js";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ollobu-universal-methods-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "test-universal-method-retrieval";
process.env.DEFAULT_MODEL = "demo";
process.env.NO_SCHEDULER = "1";
const { appMethodBrief, rankMethods, readAppMethod, methodForTurn } = await import("../src/agent/appmethods.js");
const { textMethodBrief, briefs } = await import("../src/agent/methodbriefs.js");
const { libraryEntries } = await import("../src/skillslibrary.js");

// Fictional user intents spanning everyday/professional work. No real account data, provider calls or model output.
const cases: [Locale, string, string][] = [
  ["zh", "会议纪要", "compte-rendu-de-reunion"],
  ["zh", "请写会议纪要并整理决定", "compte-rendu-de-reunion"],
  ["ja", "会議メモをまとめてください", "compte-rendu-de-reunion"],
  ["zh", "给视频加字幕", "sous-titres"],
  ["ar", "أحتاج إعداد عرض سعر", "monter-un-devis"],
  ["ja", "会議メモ", "compte-rendu-de-reunion"],
  ["ar", "محضر الاجتماع", "compte-rendu-de-reunion"],
  ["hi", "मीटिंग नोट्स", "compte-rendu-de-reunion"],
  ["zh", "测试先行与调试", "tdd-et-debogage"],
  ["ja", "ブランドデザイン", "design-de-marque"],
  ["ar", "إعداد عرض سعر", "monter-un-devis"],
  ["hi", "सबटाइटल", "sous-titres"],
  ["es", "Accesibilidad medida", "accessibilite-mesuree"],
  ["de", "Untertitel", "sous-titres"],
  ["fr", "Relis mon diff avant de fusionner la PR", "relecture-de-code"],
  ["en", "A customer is overdue. Please remind them politely.", "relancer-une-facture"],
];
for (const [locale, request, method] of cases) test(`method selection ${locale}: ${method}`, () => {
  assert.equal(rankMethods(request)[0]?.entry.id, method);
  const brief = appMethodBrief(request, locale);
  assert.match(brief, new RegExp(`skill_read sklubot/${method}(?: |$)`));
  assert.ok(brief.length < 1100, "brief stays bounded for a small context window");
  assert.ok(textMethodBrief(brief).includes(briefs[method][locale === "fr" ? "fr" : "en"]));
});

test("all localized non-Latin titles can find/read the existing method, never a guessed arbitrary file", () => {
  let covered = 0;
  for (const entry of libraryEntries()) for (const locale of ["zh", "ja", "ar", "hi"] as const) {
    const title = entry.title[locale];
    if (!title) continue;
    const candidates = rankMethods(title, true);
    assert.ok(candidates.some(x => x.entry.id === entry.id && x.score >= 1000), `${locale}: ${entry.id}`);
    const other = libraryEntries().some(e => e.id !== entry.id && Object.values(e.title).includes(title));
    if (!other) assert.equal(readAppMethod(title, locale, {})?.summary, title, `${locale}: ${entry.id}`);
    covered++;
  }
  assert.ok(covered >= 300, `only ${covered} titles covered`);
  assert.equal(readAppMethod("../会议纪要", "zh", {}), null);
  assert.equal(readAppMethod("不是有效的方法", "zh", {}), null);
});

test("a request from a tainted routine cannot acquire a method or reuse private information", () => {
  const text = "测试先行与调试";
  assert.equal(methodForTurn({kind:"routine", name:"outside", text, tainted:true}, {id:"synthetic", locale:"zh"}), "");
  assert.equal(appMethodBrief("你好", "zh"), "");
  assert.equal(appMethodBrief("こんにちは", "ja"), "");
  assert.equal(appMethodBrief("مرحبا", "ar"), "");
  assert.equal(appMethodBrief("नमस्ते", "hi"), "");
});


test("real Ollobu turn assembly keeps the chosen procedure for a compact text-only model across users", async () => {
  const { bots, users, skills } = await import("../src/store.js");
  const { newTurn } = await import("../src/agent/loop.js");
  const { toGatewayMessages } = await import("../src/qwen-private.js");
  const owner1 = users.create("study@example.test", "Student", "unused", "zh");
  const owner2 = users.create("creator@example.test", "Creator", "unused", "ja");
  for (const [user, request, method] of [[owner1, "请写会议纪要并整理决定", "compte-rendu-de-reunion"], [owner2, "字幕", "sous-titres"]] as const) {
    const bot = bots.create(user.id, {name:"Fictional assistant", model:"demo"});
    const turn = await newTurn(bot, user, 0, new AbortController().signal, false, {kind:"user", text:request});
    assert.match(turn.methodBrief, new RegExp(`skill_read sklubot/${method}(?: |$)`));
    const messages = toGatewayMessages(turn.system, [{role:"user",content:[{type:"text",text:request}]}], false, 12000, turn.methodBrief);
    assert.ok(messages[0].content.includes(briefs[method].en), "actual compact model wire payload contains the short procedure");
    assert.doesNotMatch(messages[0].content, /skill_read sklubot\/|guide_read /);
    assert.equal(messages.at(-1)?.content, request);
    assert.equal(skills.list(bot.id).length, 0, "procedure retrieval never installs a per-user skill or modifies learning state");
  }
});
