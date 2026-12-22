import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

// A reply cut off by a restart kept its « still writing » dots for ever: no copy, no delete, no report (Docker trial of
// 21 December 2026). At start-up nothing is being written: every such message is closed, with the words it has.
const dir = mkdtempSync(join(tmpdir(), "sklubot-cut-reply-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { DB_PATH: join(dir, "test.db"), SESSION_SECRET: "test-only-cut-reply", NO_SCHEDULER: "1", COMPUTER: "browser", HOSTED_MODE: "0" });
globalThis.fetch = async () => { throw new Error("no network in this test"); };
const { users, bots, rows } = await import("../src/store.js");
const { recoverInterruptedTurns } = await import("../src/agent/loop.js");
const { subscribe } = await import("../src/bus.js");
const { db } = await import("../src/db.js");
after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const owner = users.create("cut-reply@example.test", "Test", "unused");
const bot = bots.create(owner.id, { name: "Coupé", model: "none:local" });
const say = (text: string, streaming = true) => rows.append(bot, { kind: "message", role: "assistant", text, ...(streaming ? { streaming } : {}) });

test("after a restart, a reply that was being written is closed with its words, old ones too, and sent nowhere", () => {
  const old = say("Voici le début d'une"), whole = say('Le champ "streaming":true est lu par le client.', false), last = say("Deux pistes : la première");
  const rev = bots.byId(bot.id)!.rev;
  const sent: unknown[] = [];
  const stop = subscribe(owner.id, (e) => { if (e.type === "rows") sent.push(...e.rows.filter((r) => r.body.kind === "message")); });
  recoverInterruptedTurns();
  stop();
  for (const r of [old, last]) {
    const now = rows.get(bot.id, bot.generation, r.seq)!;
    assert.deepEqual(now.body, { kind: "message", role: "assistant", text: (r.body as { text: string }).text });
    assert.ok(now.rev > rev, "an open page gets the closed message");
  }
  assert.equal(rows.get(bot.id, bot.generation, whole.seq)!.rev, whole.rev, "a finished message is left alone");
  assert.deepEqual(sent, [], "half a reply is not announced as a finished one (webhooks, Telegram)");
});
