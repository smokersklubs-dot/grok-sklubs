import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "ollobu-auto-route-"));
process.env.SESSION_SECRET = "auto-route-local-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.DEFAULT_MODEL = "demo";
for (const key of ["ANTHROPIC_API_KEY","ANTHROPIC_AUTH_TOKEN","XAI_API_KEY","OPENAI_API_KEY","OPENROUTER_API_KEY","MONSERVICE_API_KEY","HOSTED_MODE"]) delete process.env[key];

const { difficultyOf, modeModelFor, setMode, modeModels, taskModel } = await import("../src/agent/modelmodes.js");
const { registerProvider } = await import("../src/llm/index.js");
const { ownerPrices } = await import("../src/usage.js");
import type { BotRecord } from "../src/store.js";

// Continuation, confirmation, control, referential query, greeting in each supported locale.
const cases = [
  ["fr", "Fais-le !", "Oui, vas-y.", "Arrête.", "Et ça ?", "Salut, ça va ?"],
  ["en", "Go ahead.", "Yes.", "Stop!", "What about this?", "Hi, how are you?"],
  ["es", "¡Continúa!", "Sí.", "Detente.", "¿Y esto?", "Hola, ¿qué tal?"],
  ["de", "Mach weiter.", "Ja.", "Stopp!", "Und das?", "Hallo!"],
  ["it", "Continua.", "Sì.", "Annulla.", "E questo?", "Ciao!"],
  ["pt", "Vai em frente!", "Sim.", "Pare.", "E isso?", "Olá!"],
  ["zh", "继续！", "好的。", "停止。", "这个呢？", "你好！"],
  ["ja", "続けて。", "はい。", "止めて。", "これは？", "こんにちは！"],
  ["ar", "تابع!", "نعم.", "توقف.", "وماذا عن هذا؟", "مرحبًا!"],
  ["hi", "जारी रखो।", "हाँ।", "रुको।", "और यह?", "नमस्ते!"],
] as const;
for (const [locale, continuation, confirmation, control, reference, greeting] of cases) {
  test(`Auto ${locale}: keep primary for short follow-ups, still use cheap path for standalone greetings`, () => {
    for (const text of [continuation, confirmation, control, reference]) assert.equal(difficultyOf(text), "normal", text);
    assert.equal(difficultyOf(greeting), "easy");
    assert.equal(difficultyOf(continuation, 1), "hard", "an attachment still takes priority");
  });
}

test("unrelated easy queries and real hard/long requests retain the existing classifier policy", () => {
  assert.equal(difficultyOf("C'est quoi le code du wifi ?"), "easy");
  assert.equal(difficultyOf("What time is it?"), "easy");
  assert.equal(difficultyOf("Analyse ce contrat de distribution, compare-le à la version précédente et propose les modifications indispensables."), "hard");
  assert.equal(difficultyOf("continue ".repeat(100)), "hard");
});

test("actual Auto chooses configured primary, not cheaper or dearest fallback, and preserves named modes and task policy", () => {
  let calls = 0;
  const userId = "auto-route-owner";
  const bot = { id: "route-bot", userId, model: "fixture-route:route-primary" } as BotRecord;
  registerProvider({ id:"fixture-route", label:"Fixture", models:["route-cheap", "route-primary", "route-expensive"],
    available:()=>true, allowedFor:(owner)=>owner===userId,
    runTurn:async()=>{ calls++; throw Error("No provider request is needed for routing"); } });
  for (const [model, price] of [["route-cheap", 0], ["route-primary", 1], ["route-expensive", 10]] as const)
    ownerPrices.set(model, {input:price,output:price,cached:price}, "fixture");
  assert.equal(modeModels(bot).fast, "fixture-route:route-cheap");
  assert.equal(modeModels(bot).strongest, "fixture-route:route-expensive");
  setMode(bot.id, "auto");
  for (const [, follow, confirm, stop, ref, greeting] of cases) {
    for (const text of [follow, confirm, stop, ref]) assert.equal(modeModelFor(bot,{kind:"user",text}),bot.model);
    assert.equal(modeModelFor(bot,{kind:"user",text:greeting}),"fixture-route:route-cheap");
  }
  assert.equal(modeModelFor(bot,{kind:"system",text:"continue"}),bot.model);
  assert.equal(modeModelFor(bot,{kind:"user",text:"Analyze and compare the three supplier contracts and identify legal risks and differences."}),"fixture-route:route-expensive");
  setMode(bot.id,"fast"); assert.equal(modeModelFor(bot,{kind:"user",text:"continue"}),"fixture-route:route-cheap");
  setMode(bot.id,"free"); assert.equal(modeModelFor(bot,{kind:"user",text:"continue"}),"fixture-route:route-cheap");
  setMode(bot.id,"strongest"); assert.equal(modeModelFor(bot,{kind:"user",text:"continue"}),"fixture-route:route-expensive");
  setMode(bot.id,"balanced"); assert.equal(modeModelFor(bot,{kind:"user",text:"continue"}),bot.model);
  assert.equal(taskModel(bot,"light",bot.model),"fixture-route:route-cheap");
  assert.equal(taskModel(bot,"hard",bot.model),"fixture-route:route-expensive");
  assert.equal(calls,0);
});
