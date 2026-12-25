import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import type { ToolUseBlock, TurnRequest, TurnResult } from "../src/llm/types.js";

// « Retiens que… » : la note est gardée et le reste du message reçoit sa réponse, quel que soit le canal. Le garde-fou
// contre les doubles envois ne retient pas un message dû : un autre fil, ou l'échéance suivante d'une routine.
const dir = mkdtempSync(join(tmpdir(), "sklubot-note-send-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-note-and-send", NO_SCHEDULER: "1",
  COMPUTER: "browser", HOSTED_MODE: "0", DEFAULT_MODEL: "notesend:local" });
for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];
globalThis.fetch = async () => { throw new Error("no network in this test"); };
const { registerProvider } = await import("../src/llm/index.js");
const { users, bots, rows, memories, history } = await import("../src/store.js");
const { enqueue, isBusy } = await import("../src/agent/loop.js");
const { compareReceipt } = await import("../src/agent/receipt.js");
const { sendKey } = await import("../src/agent/sendguard.js");
const { db } = await import("../src/db.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("note-send@example.test", "Test", "unused");
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
let calls = 0;
let answer: (n: number, req: TurnRequest) => TurnResult["content"] = () => [];
registerProvider({
  id: "notesend", label: "Local", models: ["local"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (!req.tools.length) return { model: "local", stopReason: "end", usage, content: [{ type: "text", text: "OK" }] };
    const content = answer(++calls, req);
    for (const b of content) if (b.type === "text") req.onText?.(b.text);
    return { model: "local", stopReason: content.some((b) => b.type === "tool_use") ? "tool_use" : "end", usage, content };
  },
});
const words = (text: string): TurnResult["content"] => [{ type: "text", text }];
const use = (name: string, input: Record<string, unknown>): ToolUseBlock => ({ type: "tool_use", id: name + "_1", name, input });
const spoken = (bot: { id: string; generation: number }) => rows.list(bot.id, bot.generation).flatMap((r) => (r.body.kind === "message" && r.body.role === "assistant" ? [r.body.text] : []));
/** Writes to a new bot (or to `bot`), waits for the end of its turn and gives back what it said last. */
async function write(text: string, reply: typeof answer, channel?: "telegram", bot = bots.create(owner.id, { name: "Note", model: "notesend:local" })) {
  calls = 0; answer = reply;
  const before = spoken(bot).length;
  enqueue(bot.id, { kind: "user", text, ...(channel ? { channel } : {}) });
  for (let i = 0; i < 500 && (isBusy(bot.id) || spoken(bot).length === before); i++) await new Promise((r) => setTimeout(r, 10));
  return { bot, reply: spoken(bot).at(-1), calls, notes: memories.usable(bot.id).map((m) => m.text), log: JSON.stringify(history.load(bot.id, bot.generation, 0)) };
}

test("a note followed by a second request: the model answers, whatever the language", async () => {
  for (const text of ["Retiens que je préfère le thé, dis-moi aussi la météo de Lyon",
    "Souviens-toi que mon train part à 18 h, trouve-moi un taxi", "Mémorise que je suis allergique au gluten, propose une recette de gâteau",
    "Remember that I like tea, tell me the weather in Lyon", "Recuerda que prefiero el té, dime el tiempo en Lyon",
    "Retiens que je préfère le thé"]) {
    const r = await write(text, () => words("Voilà pour les deux demandes."));
    assert.equal(r.reply, "Voilà pour les deux demandes.", text);
    assert.equal(r.calls, 1, text);
    assert.deepEqual(r.notes, [], "nothing is kept word for word without the model: " + text);
  }
});

test("a note between quotes is still kept word for word, without the model", async () => {
  const r = await write("Retiens « Mon chat s'appelle Moka »", () => words("jamais appelé"));
  assert.equal(r.reply, "Note saved.");
  assert.equal(r.calls, 0);
  assert.deepEqual(r.notes, ["Mon chat s'appelle Moka"]);
});

test("a note put in the bot's own words is kept, on the site and on Telegram", async () => {
  for (const channel of [undefined, "telegram"] as const) {
    const r = await write("Retiens que je préfère le thé", (n) => (n === 1 ? [use("memory_save", { text: "L'utilisateur préfère le thé." })] : words("C'est noté.")), channel);
    assert.deepEqual(r.notes, ["L'utilisateur préfère le thé."], channel ?? "site");
    assert.equal(r.reply, "C'est noté.");
  }
});

test("a quoted note put in other words is refused for what it is, so the bot can write the exact one", async () => {
  const r = await write("Retiens « Je préfère le thé »", (n) => (n === 1 ? [use("memory_save", { text: "Aime le thé." })]
    : n === 2 ? [{ ...use("memory_save", { text: "Je préfère le thé" }), id: "again" }] : words("C'est noté.")), "telegram");
  assert.doesNotMatch(r.log, /The user did not allow this/);
  assert.match(r.log, /exact private note/);
  assert.deepEqual(r.notes, ["Je préfère le thé"]);
});

test("a note proposed with another action is kept; with a reading whose result is not known yet, it waits", async () => {
  const both = await write("Retiens que je préfère le thé et ajoute la tâche acheter du thé", (n) => (n === 1
    ? [use("task_add", { title: "Acheter du thé" }), use("memory_save", { text: "L'utilisateur préfère le thé." })] : words("Les deux sont faits.")));
  assert.deepEqual(both.notes, ["L'utilisateur préfère le thé."]);
  const early = await write("Retiens ce que dit la mémoire sur le thé", (n) => (n === 1
    ? [use("memory_search", { query: "thé" }), use("memory_save", { text: "Le thé est vert." })] : words("Je regarde d'abord.")));
  assert.deepEqual(early.notes, []);
});

test("a note already known, said again without its full stop: no doubt is thrown on it", async () => {
  const first = await write("Retiens « Mon chat s'appelle Moka. »", () => words("jamais appelé"));
  assert.deepEqual(first.notes, ["Mon chat s'appelle Moka."]);
  const again = await write("Retiens « Mon chat s'appelle Moka »", () => words("Je le savais déjà."), undefined, first.bot);
  assert.equal(again.reply, "Je le savais déjà.");
  assert.doesNotMatch(JSON.stringify(rows.list(first.bot.id, first.bot.generation)), /confirmer l’enregistrement|confirm that this note/);
});

test("the same words in two Slack threads are two messages", () => {
  const post = (thread_ts?: string) => sendKey(use("slack_post", { channel: "C1", text: "C'est fait, merci !", ...(thread_ts ? { thread_ts } : {}) }))!.fp;
  assert.notEqual(post("1700000000.000100"), post("1700000000.000200"));
  assert.notEqual(post("1700000000.000100"), post());
  assert.equal(post("1700000000.000100"), post("1700000000.000100"));
});

test("a reminder set with any reminder tool is not called « said, not done »", () => {
  for (const name of ["create_reminder", "add_reminder", "reminder_create", "todoist__create_reminder"])
    assert.deepEqual(compareReceipt("J'ai programmé le rappel.", [{ name, ok: true }]).saidNotDone, [], name);
  assert.deepEqual(compareReceipt("J'ai programmé le rappel.", [{ name: "create_reminder", ok: false }]).saidNotDone, ["scheduled"]);
});
