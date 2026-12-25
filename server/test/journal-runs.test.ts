import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Ligne du temps » (journal.ts journalRuns): the journal read as stretches of work, per bot, cut by a silence.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-runs-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";

const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { journalRuns, RUN_GAP_MS } = await import("../src/journal.js");

const mk = (email: string) => { const u = users.create(email, email, hashPassword("password123"), "en"); return { id: u.id, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` }; };
const call = async (url: string, who: { cookie: string }, method = "GET", body?: unknown) => {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who.cookie, origin: "https://sklubot.example", host: "sklubot.example" }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
};
const lea = mk("lea@example.com"), other = mk("other@example.com");
const a = (await call("/bots", lea, "POST", { name: "Muse" })).json.bot as { id: string };
const b = (await call("/bots", lea, "POST", { name: "Dot" })).json.bot as { id: string };
const line = (user: string, bot: string, at: number, label: string, status: string, cost = 0) =>
  q.run("INSERT INTO action_journal (user_id, bot_id, at, tool, label, decision, quote, reason, status, cost_usd, origin) VALUES (?, ?, ?, 'web_fetch', ?, 'free', '', '', ?, ?, 'chat')", user, bot, at, label, status, cost);
const t0 = 1_800_000_000_000;
line(lea.id, a.id, t0, "Lit le cahier des charges", "done", 0.01);
line(lea.id, b.id, t0 + 30_000, "Autre bot", "done");
line(lea.id, a.id, t0 + 60_000, "Calcule le devis", "failed", 0.02);
line(lea.id, a.id, t0 + 120_000, "Recalcule le devis", "done");
line(lea.id, a.id, t0 + 120_000 + RUN_GAP_MS + 1, "Nouveau travail", "denied");
line(other.id, "x", t0, "Chez quelqu'un d'autre", "done");

test("lines of one bot form a stretch until a silence; each stretch reads first to last with its counts", () => {
  const runs = journalRuns(lea.id);
  assert.equal(runs.length, 3);
  assert.equal(runs[0]!.first, "Nouveau travail");
  assert.equal(runs[0]!.denied, 1);
  const work = runs.find((r) => r.botId === a.id && r.steps === 3)!;
  assert.deepEqual(work.entries.map((e) => e.label), ["Lit le cahier des charges", "Calcule le devis", "Recalcule le devis"]);
  assert.deepEqual([work.done, work.failed, work.first, work.last], [2, 1, "Lit le cahier des charges", "Recalcule le devis"]);
  assert.ok(Math.abs(work.costUsd - 0.03) < 1e-9);
  assert.ok(!runs.some((r) => r.entries.some((e) => e.label.includes("quelqu'un"))), "never another account's lines");
});

test("the route gives the same, filtered by bot, to the owner only", async () => {
  const r = await call(`/journal/runs?bot=${b.id}`, lea);
  assert.equal(r.status, 200);
  assert.ok(Array.isArray(r.json.runs));
  assert.equal((await call("/journal/runs", other)).json.runs.length, 1);
});
