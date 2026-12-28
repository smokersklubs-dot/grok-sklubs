import assert from "node:assert/strict";
import { test } from "node:test";
import { demoToolWords } from "../src/llm/demo.js";

// Hard tests 2/3 (chantier C): the demo model echoed tool answers raw — routine/bot-to-bot JSON and
// English tool sentences in a French conversation.
test("demo: a routine creation reads as a French sentence, never raw JSON", () => {
  const words = demoToolWords('{"id":"rtn_abc","when":"Weekdays at 9:00 AM","mission":null,"projected_monthly_usd":0}', true);
  assert.equal(words, "J'ai programmé la routine : en semaine à 9:00.");
  assert.ok(!words.includes("{") && !words.includes("rtn_"));
});

test("demo: a bot-to-bot task reads as a sentence, never raw JSON", () => {
  const words = demoToolWords('{"id":"tsk_46083c08ec0e432aabcf"}', true);
  assert.match(words, /transmis la tâche/);
  assert.ok(!words.includes("tsk_"));
});

test("demo: English memory answers become French in a French conversation", () => {
  assert.equal(demoToolWords("Remembered.", true), "Je l'ai retenu.");
  assert.match(demoToolWords("Already remembered, nothing added. See Settings → Memory.", true), /Je le savais déjà/);
  assert.equal(demoToolWords("Remembered.", false), "Remembered.");
});
