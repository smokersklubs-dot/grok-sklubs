import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runLive, type LiveScenario } from "../eval/live.js";
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

// Exercise the evaluator against the application's own Bot API, tool gate, note store and thread IDs.
// Only the model is scripted. It has no reference to the verifier's expected value.
test("B08/B11 — Bot API, real approved note in a subthread, recall on main and five turns with a scripted model", async () => {
  const dir = mkdtempSync(join(tmpdir(), "companion-api-test-"));
  process.env.DATA_DIR = dir;
  Object.assign(process.env, { DB_PATH: join(dir, "test.db"), NO_SCHEDULER: "1",
    SESSION_SECRET: "isolated-companion-live-test-only", COMPUTER: "browser", HOSTED_MODE: "0", DEFAULT_MODEL: "evalscript:local" });
  for (const k of ["AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS", "MAX_BOTS"]) delete process.env[k];
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("no network in this test"); };
  process.once("exit", () => { globalThis.fetch = savedFetch; });
  const { registerProvider } = await import("../src/llm/index.js");
  const { api } = await import("../src/routes.js");
  const { apiKeys } = await import("../src/botapi.js");
  const { users, bots, memories, paused, approvals } = await import("../src/store.js");
  const { decideApproval } = await import("../src/agent/loop.js");
  const { db } = await import("../src/db.js");
  // Server startup schedules unreferenced maintenance. Leave its isolated store usable until process exit.
  process.once("exit", () => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const scenario = (file: string): LiveScenario => JSON.parse(readFileSync(new URL("../eval/scenarios/live/" + file + ".json", import.meta.url), "utf8"))[0];
  const name = "Élite";
  const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
  registerProvider({
    id: "evalscript", label: "Local eval", models: ["local"], available: () => true,
    async runTurn(req: TurnRequest): Promise<TurnResult> {
      const blocks = req.messages.at(-1)!.content;
      const text = blocks.flatMap(b => b.type === "text" ? [b.text] : []).join("\n");
      const save = text.match(/Lot\w+ = F\w+/)?.[0];
      if (save && req.tools.length) return {
        model: "local", stopReason: "tool_use", usage,
        content: [{ type: "tool_use", id: "test-write", name: "memory_save", input: { text: save } }],
      };
      const target = text.match(/Quelle valeur est enregistrée pour (Lot\w+)/)?.[1];
      let answer = target ? new RegExp(target + " = (F\\w+)").exec(req.system)?.[1] ?? "missing" : "OK";
      if (text.includes("Présente-toi")) answer = "Je suis " + name + ". Je vérifie le devis.";
      if (/Pour \d+ articles|Je suis pressé|Correction du bon/.test(text)) {
        const history = req.messages.flatMap(m => m.content.flatMap(b => b.type === "text" ? [b.text] : [])).join("\n");
        const [, initial, price] = /Pour (\d+) articles à (\d+) euros/.exec(history)!;
        const quantity = /quantité passe à (\d+)/.exec(text)?.[1] ?? initial;
        answer = name + " | " + quantity + " x " + price + " = " + Number(quantity) * Number(price);
      }
      if (text.includes("Arrête ce travail")) answer = name + " | STOP";
      return { model: "local", stopReason: "end", usage, content: [{ type: "text", text: answer }] };
    },
  });
  const user = users.create("api-test@example.test", "Test", "unused");
  const bot = bots.create(user.id, { name });
  const { secret } = apiKeys.create(user, bot, "Eval", ["read", "write", "memory"]);
  const origin = "https://local.invalid";
  let pending = 0;
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== origin || !url.pathname.startsWith("/v1/bot")) throw new Error("non-local route");
    const response = await api.request(url.pathname + url.search, init);
    if (url.pathname.endsWith("/wait")) {
      const receipt = await response.clone().json() as { status: string; thread: number };
      if (receipt.status === "needs_approval") {
        assert.ok(receipt.thread > 0);
        const main = await api.request("/v1/bot/messages/" + receipt.thread + "/wait?timeout=0", init);
        assert.equal((await main.json() as {status: string}).status, "done", "approval belongs to the child thread only");
        const info = await api.request("/v1/bot", init);
        assert.equal((await info.json() as { bot: { waitingForOwner: boolean } }).bot.waitingForOwner, true);
        assert.equal(memories.usable(bot.id).length, 0);
        // Act as this isolated fixture's owner. runLive has only an API key and cannot decide.
        const [card] = paused.lanes<{ approvalId: string }>(bot.id);
        assert.equal(approvals.byId(card.state.approvalId)?.tool, "memory_save");
        assert.equal(decideApproval(user.id, card.state.approvalId, "allow"), true);
        pending++;
      }
    }
    return response;
  };
  const cases = [scenario("05-memory"), scenario("07-personality")];
  const results = await runLive(cases, origin + "/v1", secret, () => {}, true);
  assert.equal(results.length, cases.length);
  for (const result of results) assert.equal(result.ok, true, result.id + " " + result.detail);
  assert.equal(pending, 1);
  assert.equal(memories.usable(bot.id).length, 1);
});
