import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { PassThrough, Writable } from "node:stream";
import { after, test } from "node:test";
import { createLocalQualificationHost } from "../src/evaluation/local-host.js";

const directory = mkdtempSync(join(tmpdir(), "sklubot-local-claude-engine-"));
process.env.DATA_DIR = directory;
Object.assign(process.env, { DB_PATH: join(directory, "fixture.db"), NO_SCHEDULER: "1", COMPUTER: "browser",
  HOSTED_MODE: "0", SHELL_ENABLED: "0", SESSION_SECRET: "local-claude-engine-test-only" });
const { engineAsk, setEngineHost } = await import("../src/agent/engine.js");
const { users, bots } = await import("../src/store.js");
const { db } = await import("../src/db.js");
const owner = users.create("local-claude-engine@example.invalid", "Qualification", "unused", "en");
const worker = bots.create(owner.id, { name: "Fixture worker", model: "claude-code:fixture-model" });
const observed: Array<{ prompt: string; system: string; model: string }> = [];

const local = createLocalQualificationHost(directory, owner.id, {
  launch(command, args) {
    assert.equal(command, "claude");
    const child = new EventEmitter() as any;
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    let prompt = "";
    child.stdin = new Writable({
      write(chunk, _encoding, done) { prompt += chunk.toString(); done(); },
      final(done) {
        done(); queueMicrotask(() => {
          observed.push({ prompt, system: readFileSync(args[args.indexOf("--append-system-prompt-file") + 1], "utf8"), model: args[args.indexOf("--model") + 1] });
          child.stdout.write(JSON.stringify({ type: "system", subtype: "init", tools: [], mcp_servers: [], model: "fixture-model" }) + "\n");
          child.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: '{"final":"fixture response"}',
            usage: { input_tokens: 10, output_tokens: 4, cache_creation_input_tokens: 2, cache_read_input_tokens: 3 } }) + "\n");
          child.emit("close", 0);
        });
      },
    });
    child.kill = () => { queueMicrotask(() => child.emit("close", null)); return true; };
    return child;
  },
});
local.authorize(worker); setEngineHost(local.host);
after(async () => { await local.close(); setEngineHost(null); db.close(); rmSync(directory, { recursive: true, force: true }); });

test("the actual production Claude side-request and collector work with the local host and an explicitly simulated CLI", async () => {
  const response = await engineAsk(worker, "Independent system fixture", "Independent user fixture", true, { timeoutMs: 2000 });
  assert.equal(response, '{"final":"fixture response"}');
  assert.deepEqual(observed, [{ prompt: "Independent user fixture", system: "Independent system fixture", model: "fixture-model" }]);
  const trace = local.traces()[0];
  assert.equal(trace.terminal, "completed");
  assert.equal(trace.requestedModel, "claude-code:fixture-model");
  assert.deepEqual(trace.usage, { inputTokens: 15, cachedTokens: 3, outputTokens: 4 });
});
