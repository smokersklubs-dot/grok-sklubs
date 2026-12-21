import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Turn } from "../src/agent/loop.js";

const dir = mkdtempSync(join(tmpdir(), "streaming-row-flush-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-streaming-row", NO_SCHEDULER: "1", COMPUTER: "browser" });
await import("../src/routes.js"); // the app's own import order (circular modules)
const { bots, users, rows } = await import("../src/store.js");
const { StreamingRow } = await import("../src/agent/streaming-row.js");

const user = users.create("stream@example.test", "Test", "unused", "fr");
const bot = bots.create(user.id, { name: "Leo" });
const turn = () => ({ bot, user, generation: bot.generation, thread: 0, signal: new AbortController().signal } as Turn);
const last = () => (rows.all(bot.id, bot.generation).at(-1)?.body as { text?: string } | undefined)?.text;

test("a sentence written just before the model goes quiet (a tool call) is published without waiting for the next delta", t => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const stream = new StreamingRow(turn());
  stream.push("Je regarde");
  stream.push(" ça.");
  assert.equal(last(), "Je regarde", "rewrites stay throttled");
  t.mock.timers.tick(121);
  assert.equal(last(), "Je regarde ça.");
  stream.push(" Puis");
  stream.finish();
  t.mock.timers.tick(500); // nothing left pending after finish
  assert.equal(last(), "Je regarde ça. Puis");
});
