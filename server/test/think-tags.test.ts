import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-thinktags-"));

// Audit magpie, À faire n° 8 (line 62): open models (several OpenRouter ":free" ones) write their thinking inline as
// <think>…</think> at the start of the answer. It must never be shown raw as the reply: it goes to the reasoning view.
const { OpenAiCompatProvider } = await import("../src/llm/openai-compat.js");
const { splitThink } = await import("../src/llm/thinktags.js");
import type { TextBlock } from "../src/llm/types.js";

/** An OpenAI-compatible stream that sends `chunks` as content deltas, one event each. */
const stream = (chunks: string[]) => new Response(
  chunks.map((c) => `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: c } }] })}\n\n`).join("")
  + `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { status: 200 });

async function run(chunks: string[]) {
  const p = new OpenAiCompatProvider({ id: "open", label: "Open", baseUrl: "https://open.example", apiKeyEnv: "", apiKey: () => "sk-fake-for-tests", models: ["m:free"], fetch: async () => stream(chunks) });
  let shown = "", thought = "";
  const res = await p.runTurn({ model: "m:free", system: "s", tools: [], effort: "low", messages: [{ role: "user", content: [{ type: "text", text: "hi" }] }], onText: (d) => { shown += d; }, onReasoning: (d) => { thought += d; } });
  const text = res.content.filter((b): b is TextBlock => b.type === "text").map((b) => b.text).join("");
  return { shown, thought, text };
}

test("a <think> block at the start goes to the reasoning view, never to the reply (streamed and stored)", async () => {
  const r = await run(["<think>The user says hi. I should", " greet back.</think>\n\nHello!", " How can I help?"]);
  assert.equal(r.shown, "Hello! How can I help?");
  assert.equal(r.text, "Hello! How can I help?");
  assert.equal(r.thought, "The user says hi. I should greet back.");
});

test("tags split across chunks, <thinking> spelling, leading spaces", async () => {
  const r = await run(["  <thi", "nking>plan", " it</thin", "king>Done."]);
  assert.equal(r.shown, "Done.");
  assert.equal(r.text, "Done.");
  assert.equal(r.thought, "plan it");
});

test("a reply without tags is untouched; a tag later in the reply (a code sample) stays as written", async () => {
  const plain = await run(["Hello", " world"]);
  assert.equal(plain.shown, "Hello world");
  assert.equal(plain.text, "Hello world");
  assert.equal(plain.thought, "");
  const later = await run(["Use the `<think>` tag", " like <think>x</think>."]);
  assert.equal(later.text, "Use the `<think>` tag like <think>x</think>.");
  assert.equal(later.thought, "");
});

test("a block never closed (cut off) is all reasoning; an answer starting with '<' that is not a tag is kept", async () => {
  const cut = await run(["<think>long thoughts", " still thinking"]);
  assert.equal(cut.text, "");
  assert.equal(cut.shown, "");
  assert.equal(cut.thought, "long thoughts still thinking");
  const html = await run(["<b>bold</b> answer"]);
  assert.equal(html.text, "<b>bold</b> answer");
  assert.deepEqual(splitThink("<think>a</think>b"), { text: "b", reasoning: "a" });
});

test("a harmony/channel thought block at the start goes to reasoning, never to the reply (deepseek/qwen local templates)", async () => {
  const r = await run(["<|channel|>thought\nThe user wants X. I cannot check it.\nI should say so.<channel|>", "Je ne peux pas le vérifier."]);
  assert.equal(r.shown, "Je ne peux pas le vérifier.");
  assert.equal(r.text, "Je ne peux pas le vérifier.");
  assert.match(r.thought, /The user wants X/);
  const h = await run(["<|start|>assistant<|channel|>analysis<|message|>plan it<|end|>", "<|start|>assistant<|channel|>final<|message|>Bonjour !"]);
  assert.equal(h.text, "Bonjour !");
  assert.equal(h.thought, "plan it");
  const split = await run(["<|chan", "nel|>thou", "ghtsecret<chan", "nel|>Réponse."]);
  assert.equal(split.text, "Réponse.");
  assert.match(split.thought, /secret/);
  const cut = splitThink("<|channel|>thought jamais fermé");
  assert.equal(cut.text, "");
  assert.match(cut.reasoning, /jamais fermé/);
});
