import assert from "node:assert/strict";
import { test } from "node:test";
import { automaticEffort, difficultyOf } from "../src/agent/requestdifficulty.js";
import { replyTokensForContext } from "../src/llm/outputlimits.js";
import { qwenReplyBudget } from "../src/qwen-models.js";

test("Auto selects effort without a provider call or model switch", () => {
  assert.equal(automaticEffort("Bonjour"), "low");
  assert.equal(automaticEffort("Peux-tu me donner quelques idées de noms pour mon nouveau projet ? Je voudrais un nom simple."), "medium");
  assert.equal(automaticEffort("Analyse et optimise cette architecture logicielle en détail, avec tests et preuves de validation."), "high");
  assert.equal(automaticEffort("Voici les documents", 3), "xhigh");
  assert.equal(automaticEffort("x".repeat(6001)), "xhigh");
  assert.equal(difficultyOf("请分析这个架构的性能并优化数据库查询，提供具体建议和测试计划。"), "hard");
});
test("output limits respect the operator ceiling and estimated available context", () => {
  assert.equal(replyTokensForContext("xhigh", 8192, 7000, {}), 936);
  assert.equal(replyTokensForContext("medium", 128000, 500, { MODEL_MAX_REPLY_TOKENS: "2048" }), 2048);
  assert.equal(replyTokensForContext("high", 8192, 9000, {}), 1);
  assert.equal(replyTokensForContext("low", 128000, 1000, {}), 8192);
});
test("private engine reserves prompt room even at minimum configured context", () => {
  assert.equal(qwenReplyBudget("qwen4-35b-a3b", 1024, 32768, 32768), 256);
  assert.equal(qwenReplyBudget("kimi-k3-9b", 262144, 32768, 49152), 32768);
  assert.equal(qwenReplyBudget("deepseek-9b", 1024, 64, 8192), 64);
});
