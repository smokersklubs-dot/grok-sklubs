import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { test } from "node:test";

// Audit 16/12: a bot stayed silent for good — the model call limits had been set to "never" for every provider (so a
// silent provider never handed over to the backup model) to let the private Qwen models, slow on the server's processor,
// take their time. Now: 180 s / 180 s / 30 min by default for every API provider, none for the private Qwen models,
// which keep their own gateway limit.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-model-timeouts-"));
const server = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("defaults: 180 s to start, 180 s of silence, 30 min per call (when nothing is set)", () => {
  const env = { ...process.env };
  for (const k of ["MODEL_CONNECT_TIMEOUT_SEC", "MODEL_IDLE_TIMEOUT_SEC", "MODEL_CALL_TIMEOUT_MIN"]) delete env[k];
  const code = `const { config } = await import(${JSON.stringify(pathToFileURL(path.join(server, "src", "config.ts")).href)}); console.log(JSON.stringify([config.modelConnectTimeoutMs, config.modelIdleTimeoutMs, config.modelCallTimeoutMs]));`;
  const r = spawnSync(process.execPath, ["--no-warnings", "--import", "tsx", "--input-type=module", "-e", code], { cwd: server, env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout.trim().split("\n").pop()!), [180_000, 180_000, 1_800_000]);
});

test("a silent provider is cut (then the backup model takes over); the private Qwen models are not", async () => {
  process.env.MODEL_CONNECT_TIMEOUT_SEC = "0.2";
  process.env.MODEL_IDLE_TIMEOUT_SEC = "0.2";
  const { runTurnGuarded, OWN_TIMEOUT_PROVIDERS } = await import("../src/llm/timeouts.js");
  const { QWEN_PRIVATE_ID } = await import("../src/llm/index.js");
  assert.ok(OWN_TIMEOUT_PROVIDERS.has(QWEN_PRIVATE_ID), "the exemption names the real private Qwen provider");
  // Says nothing for 600 ms, then answers.
  const slow = (id: string) => ({ id, label: id, models: [], available: () => true, runTurn: () => new Promise<any>((resolve) => setTimeout(() => resolve({ text: "OK" }), 600)) });
  const req = { model: "m", messages: [] } as any;
  await assert.rejects(runTurnGuarded(slow("openai") as any, req), (e: any) => e?.code === "timeout" && e?.transient === true);
  const qwen = await runTurnGuarded(slow(QWEN_PRIVATE_ID) as any, req);
  assert.equal((qwen as any).text, "OK");
});
