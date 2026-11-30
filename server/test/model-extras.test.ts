import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Item 3 « deuxième avis » (another model of the account, side thread, short comparison, cost counted, no vault secret).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-model-extras-"));
process.env.SESSION_SECRET = "model-extras-secret-model-extras-sec";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
for (const k of ["XAI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "HOSTED_MODE", "AUX_MODEL", "DEFAULT_MODEL"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { users, bots, rows, vault } = await import("../src/store.js") as any;
const { q } = await import("../src/db.js");
const { seal } = await import("../src/auth.js");
const { secondOpinionTools, opinionModels } = await import("../src/agent/secondopinion.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { ToolContext } from "../src/agent/tools.js";

const seen: TurnRequest[] = [];
const scripted = (id: string, model: string, answer: string) => registerProvider({
  id, label: id, models: [model], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> { seen.push(req); return { content: [{ type: "text", text: answer }], stopReason: "end", model, usage: { inputTokens: 1000, outputTokens: 500, cachedTokens: 0 } }; },
});
scripted("alpha", "alpha-1", "ok");
scripted("beta", "beta-1", JSON.stringify({ answer: "Paris est la capitale de la France.", agreement: "partly", differences: "Je ne cite pas Lyon." }));

const alice = users.create("alice-opinion@example.test", "Alice", "x", "fr");
const bot = bots.create(alice.id, { name: "Ada" });
q.run("UPDATE bots SET model = ? WHERE id = ?", "alpha:alpha-1", bot.id);
const ctx = (): ToolContext => ({ bot: bots.byId(bot.id)!, user: users.byId(alice.id)!, depth: 0, signal: new AbortController().signal });

test("item 3: second opinion — only other models the account has, a side thread with a short comparison, cost counted", async () => {
  const models = opinionModels(bots.byId(bot.id)!);
  assert.ok(models.includes("beta:beta-1"));
  assert.ok(!models.includes("alpha:alpha-1"), "never the bot's own model");
  assert.ok(!models.some((m: string) => m.startsWith("demo:")));
  const tool = secondOpinionTools.find((t) => t.spec.name === "second_opinion")!;
  const refused = await tool.run({ question: "Capitale ?", my_answer: "Paris", model: "gamma:nope" }, ctx());
  assert.equal(refused.isError, true);
  assert.match(String(refused.content), /beta:beta-1/, "lists what it can use");
  const before = rows.all(bot.id, bots.byId(bot.id)!.generation).length;
  const r = await tool.run({ question: "Quelle est la capitale de la France ? Mon mot de passe est hunter2-très-secret", my_answer: "Paris, ou peut-être Lyon." }, ctx());
  assert.equal(r.isError, undefined, String(r.content));
  assert.match(String(r.content), /Paris est la capitale/);
  assert.match(String(r.content), /partly/);
  const added = rows.all(bot.id, bots.byId(bot.id)!.generation).slice(before);
  const head = added.find((x: any) => x.body.kind === "message" && !x.thread)!;
  assert.match(head.body.text, /beta-1/);
  const inThread = added.filter((x: any) => x.thread === head.seq);
  assert.ok(inThread.some((x: any) => /Paris est la capitale/.test(x.body.text)), "the answer is in the side thread");
  assert.ok(inThread.some((x: any) => /en partie/i.test(x.body.text)), "with a short comparison");
  const used = q.get<{ n: number; m: string }>("SELECT COUNT(*) AS n, MAX(model) AS m FROM usage WHERE bot_id = ?", bot.id)!;
  assert.equal(used.n, 1);
  assert.equal(used.m, "beta-1");
});

test("item 3: a vault secret never reaches the other model", async () => {
  vault.create(alice.id, { kind: "login", name: "Banque", site: "banque.example", username: "alice", passwordEnc: seal("Zx9-ultra-secret-42"), note: "" });
  const tool = secondOpinionTools.find((t) => t.spec.name === "second_opinion")!;
  await tool.run({ question: "Mon code banque est Zx9-ultra-secret-42, est-il solide ?", my_answer: "Oui" }, ctx());
  const sent = JSON.stringify(seen[seen.length - 1]);
  assert.ok(!sent.includes("Zx9-ultra-secret-42"), "masked before it leaves");
});
