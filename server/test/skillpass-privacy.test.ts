import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { BotRecord, Origin, Row } from "../src/shared.js";
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Trigger } from "../src/agent/turn-request.js";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-skillpass-privacy-"));
process.env.SESSION_SECRET = "skillpass-private-test-secret-0000";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
for (const key of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[key];

const { registerProvider } = await import("../src/llm/index.js");
const { users, bots, rows, settings, skills } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { memoryKeep } = await import("../src/agent/memorykeep.js");
const { memoryPrefs } = await import("../src/agent/memoryprefs.js");
const { latestWork, maybeProposeSkill, proposeSkillFromWork, registerSkillPassRoutes, skillPassSwitch } = await import("../src/agent/skillpass.js");

const requests: TurnRequest[] = [];
let hold: Promise<void> | undefined;
registerProvider({
  id: "skillprivacy", label: "Local privacy fixture", models: ["privacy-fixture"], available: () => true,
  async runTurn(request: TurnRequest): Promise<TurnResult> {
    requests.push(request);
    if (hold) await hold;
    return { content: [{ type: "text", text: JSON.stringify({ worth: true, name: "Préparer une facture",
      when: "facture mensuelle", steps: "1. Lire la demande.\n2. Préparer le document.\n3. Vérifier le résultat." }) }],
      stopReason: "end", model: "privacy-fixture", usage: { inputTokens: 10, outputTokens: 10, cachedTokens: 0 } };
  },
});
const owner = users.create("skillprivacy-owner@example.test", "Propriétaire", "x", "fr");
const other = users.create("skillprivacy-other@example.test", "Autre", "x", "fr");
const api = new Hono();
api.use("*", async (c, next) => { c.set("user", c.req.header("x-test-other") ? other : owner); await next(); });
registerSkillPassRoutes(api);

let serial = 0;
const fresh = () => bots.create(owner.id, { name: "Bot " + (++serial), model: "skillprivacy:privacy-fixture" });
function message(bot: BotRecord, text = "Préparer le document public", thread = 0, origin?: Origin) {
  return rows.append(bot, { kind: "message", role: "user", text, ...(origin ? { origin } : {}) }, thread);
}
function steps(bot: BotRecord, count = 5, thread = 0, prefix = "document", secret = "") {
  for (let i = 0; i < count; i++) rows.append(bot, { kind: "step", callId: "call-" + i, tool: prefix + "_" + i,
    label: secret || "Action", status: "done", args: { text: secret }, summary: secret }, thread);
}
function work(bot: BotRecord, options: { text?: string; count?: number; thread?: number; origin?: Origin; secret?: string } = {}) {
  const row = message(bot, options.text, options.thread, options.origin);
  steps(bot, options.count ?? 5, options.thread ?? 0, "document", options.secret);
  return row;
}
const turn = (bot: BotRecord, thread = 0) => ({ toolsRun: 5, repeats: new Map([["document_0:{}", 1]]),
  tainted: false, generation: bot.generation, thread, origin: "user" });
const userTrigger = (row: Row): Trigger => {
  assert.equal(row.body.kind, "message");
  return { kind: "user", text: row.body.kind === "message" ? row.body.text : "", thread: row.thread };
};
async function learnNow(bot: BotRecord, asOther = false) {
  const response = await api.request("/bots/" + bot.id + "/skills/learn-now", {
    method: "POST", headers: asOther ? { "x-test-other": "1" } : {},
  });
  return { status: response.status, body: await response.json() as any };
}
const skillCards = (bot: BotRecord) => rows.all(bot.id, bot.generation)
  .filter(row => row.body.kind === "card" && row.body.card.type === "skill");
const prompt = () => JSON.stringify(requests.at(-1)?.messages);

test("by default no skill card appears after a turn, however big the work (only « Apprendre maintenant » runs the pass)", async () => {
  const bot = fresh(), row = work(bot);
  const before = requests.length;
  await maybeProposeSkill(bot, userTrigger(row), turn(bot));
  assert.equal(requests.length, before, "no side request to a model");
  assert.equal(skillCards(bot).length, 0, "no card the owner did not ask for (docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md)");
});

// The tests below switch the automatic pass on: its privacy rules stay checked for « Apprendre maintenant » and for a
// future decision to bring it back.
test("switch the automatic pass on for the privacy tests", () => { skillPassSwitch.automatic = true; });

test("account opt-out prevents automatic, direct and learn-now requests before calling a model", async () => {
  const bot = fresh(), row = work(bot), saved = latestWork(bot)!;
  const before = requests.length;
  settings.saveMemory(owner.id, { autoCapture: false });
  try {
    await maybeProposeSkill(bot, userTrigger(row), turn(bot));
    assert.deepEqual(await proposeSkillFromWork(bot, saved, { now: true }), { proposed: false, reason: "off" });
    assert.deepEqual(await learnNow(bot), { status: 200, body: { proposed: false, reason: "off" } });
    assert.equal(latestWork(bot), null);
    assert.equal(requests.length, before);
    assert.equal(q.get("SELECT 1 FROM skill_pass WHERE bot_id = ?", bot.id), undefined);
  } finally { settings.saveMemory(owner.id, { autoCapture: true }); }
});

test("bot noLearn is also enforced for an explicit learn-now request", async () => {
  const bot = fresh(), row = work(bot), saved = latestWork(bot)!;
  memoryPrefs.setNoLearn(bot.id, true);
  const before = requests.length;
  await maybeProposeSkill(bot, userTrigger(row), turn(bot));
  assert.equal((await proposeSkillFromWork(bot, saved, { now: true })).reason, "off");
  assert.equal((await learnNow(bot)).body.reason, "off");
  assert.equal(requests.length, before);
  assert.equal(skillCards(bot).length, 0);
});

test("a skipped source message is never sent, even through a previously captured summary", async () => {
  const bot = fresh(), row = work(bot, { text: "EXCLUDED_PRIVATE_REQUEST", secret: "EXCLUDED_DERIVED_ARGUMENT" });
  const saved = latestWork(bot)!;
  memoryKeep.skip(bot.id, bot.generation, row.seq, true);
  const before = requests.length;
  await maybeProposeSkill(bot, userTrigger(row), turn(bot));
  assert.equal((await proposeSkillFromWork(bot, saved, { now: true })).reason, "off");
  assert.equal(latestWork(bot), null);
  assert.equal((await learnNow(bot)).body.proposed, false);
  assert.equal(requests.length, before);
});

test("members, programs and other non-owner row origins cannot teach the owner's skills", async () => {
  const before = requests.length;
  for (const kind of ["member", "api", "webhook", "routine", "bot", "nudge", "email"] as const) {
    const bot = fresh(), row = work(bot, { text: "PRIVATE_" + kind, origin: { kind, id: "outside", name: "Outside" } });
    await maybeProposeSkill(bot, userTrigger(row), turn(bot)); // Even if a caller lost the trigger's member/API flag.
    assert.equal(latestWork(bot), null, kind);
    assert.equal((await learnNow(bot)).body.proposed, false, kind);
  }
  assert.equal(requests.length, before);
});

test("member/API/continuation triggers are refused independently of the turn taint flag", async () => {
  const bot = fresh(), row = work(bot), base = userTrigger(row);
  assert.equal(base.kind, "user");
  const before = requests.length;
  await maybeProposeSkill(bot, { ...base, kind: "user", text: "Préparer le document public",
    member: { id: other.id, name: "Autre", role: "member", workspace: "Équipe" } }, turn(bot));
  await maybeProposeSkill(bot, { ...base, kind: "user", text: "Préparer le document public",
    api: { keyId: "api-key", name: "Program" } }, turn(bot));
  await maybeProposeSkill(bot, { ...base, continuation: "restart" }, turn(bot));
  assert.equal(requests.length, before);
});

test("deleted, superseded and attachment/source-bearing requests fail closed", async () => {
  const before = requests.length;
  for (const patch of [{ deleted: true }, { editedTo: 99 }, { streaming: true },
    { sources: [{ url: "https://example.test/private" }] },
    { attachments: [{ name: "private.txt", path: "uploads/private.txt", type: "text/plain", size: 12 }] }]) {
    const bot = fresh(), row = work(bot), saved = latestWork(bot)!;
    rows.rewrite(bot, bot.generation, row.seq, { ...row.body, ...patch } as any);
    assert.equal((await proposeSkillFromWork(bot, saved, { now: true })).proposed, false);
    assert.equal((await learnNow(bot)).body.proposed, false);
  }
  assert.equal(requests.length, before);
});

test("eligible typed and voice work still propose pending cards, with no action arguments or results", async () => {
  for (const voice of [false, true]) {
    const bot = fresh();
    const row = work(bot, { secret: "DO_NOT_FORWARD_ARGUMENT_OR_RESULT",
      ...(voice ? { origin: { kind: "voice" as const, id: "", name: "Voice" } } : {}) });
    const before = requests.length;
    await maybeProposeSkill(bot, userTrigger(row), turn(bot));
    assert.equal(requests.length, before + 1);
    assert.match(prompt(), /Préparer le document public/);
    assert.match(prompt(), /document_0/);
    assert.doesNotMatch(prompt(), /DO_NOT_FORWARD_ARGUMENT_OR_RESULT/);
    const cards = skillCards(bot);
    assert.equal(cards.length, 1);
    assert.equal(cards[0].body.kind === "card" && cards[0].body.card.status, "pending");
    assert.equal(skills.list(bot.id).length, 0);
  }
});

test("learn-now accepts three persisted steps but does not combine successive short requests", async () => {
  const bot = fresh();
  work(bot, { text: "FIRST_SHORT_REQUEST", count: 2 });
  work(bot, { text: "SECOND_SHORT_REQUEST", count: 2 });
  const before = requests.length;
  assert.equal(latestWork(bot), null);
  assert.equal((await learnNow(bot)).body.proposed, false);
  assert.equal(requests.length, before);
  const allowed = fresh();
  work(allowed, { text: "OWNER_MANUAL_REQUEST", count: 3 });
  assert.equal((await learnNow(allowed)).body.proposed, true);
  assert.equal(requests.length, before + 1);
  assert.match(prompt(), /OWNER_MANUAL_REQUEST/);
});

test("earlier completed work has an exact boundary and never borrows later actions", async () => {
  const bot = fresh();
  work(bot, { text: "EARLIER_COMPLETE_REQUEST" });
  message(bot, "LATER_SHORT_REQUEST");
  steps(bot, 2, 0, "later_private_action", "LATER_ARGUMENT");
  const saved = latestWork(bot)!;
  assert.equal(saved.request, "EARLIER_COMPLETE_REQUEST");
  assert.equal(saved.toolsRun, 5);
  assert.ok(saved.calls.every(call => call.startsWith("document_")));
  assert.equal((await learnNow(bot)).body.proposed, true);
  assert.doesNotMatch(prompt(), /LATER_SHORT_REQUEST|later_private_action|LATER_ARGUMENT/);
});

test("an excluded latest request blocks fallback to older work and automatic learning of its steering", async () => {
  const bot = fresh(), first = work(bot, { text: "OWNER_INITIAL_REQUEST" });
  const excluded = work(bot, { text: "EXCLUDED_STEERING", secret: "EXCLUDED_DERIVED_CONTENT" });
  memoryKeep.skip(bot.id, bot.generation, excluded.seq, true);
  const before = requests.length;
  await maybeProposeSkill(bot, userTrigger(first), turn(bot));
  assert.equal(latestWork(bot), null);
  assert.equal((await learnNow(bot)).body.proposed, false);
  assert.equal(requests.length, before);
});

test("owner bursts retain every source and are refused when any source is excluded", async () => {
  for (const skip of [false, true]) {
    const bot = fresh();
    message(bot, "PREMIERE_DEMANDE");
    const second = message(bot, "DEUXIEME_DEMANDE");
    steps(bot);
    if (skip) memoryKeep.skip(bot.id, bot.generation, second.seq, true);
    const before = requests.length;
    await maybeProposeSkill(bot, { kind: "user", text: "PREMIERE_DEMANDE\n\nDEUXIEME_DEMANDE" }, turn(bot));
    assert.equal(requests.length, before + (skip ? 0 : 1));
  }
});

test("unrecorded, ambiguous and tampered summaries cannot cause a side model request", async () => {
  const bot = fresh(), row = work(bot);
  const saved = latestWork(bot)!;
  const before = requests.length;
  assert.equal((await proposeSkillFromWork(bot, { ...saved, request: "UNVERIFIED_TEXT" }, { now: true })).proposed, false);
  assert.equal((await proposeSkillFromWork(bot, { ...saved, source: undefined } as any, { now: true })).proposed, false);
  await maybeProposeSkill(bot, { kind: "user", text: "UNRECORDED_TEXT" }, turn(bot));
  work(bot); // Same text in two distinct persisted turns: no guessed source.
  await maybeProposeSkill(bot, userTrigger(row), turn(bot));
  assert.equal(requests.length, before);
});

test("generation, bot identity and authenticated owner are checked before model access", async () => {
  const bot = fresh(), row = work(bot), saved = latestWork(bot)!;
  const foreign = bots.create(other.id, { name: "Foreign", model: bot.model });
  const before = requests.length;
  assert.equal((await learnNow(bot, true)).status, 404);
  assert.equal((await learnNow(foreign)).status, 404);
  assert.equal((await proposeSkillFromWork({ ...bot, userId: other.id }, saved, { now: true })).proposed, false);
  assert.equal((await proposeSkillFromWork(fresh(), saved, { now: true })).proposed, false);
  q.run("UPDATE bots SET generation = generation + 1 WHERE id = ?", bot.id);
  await maybeProposeSkill(bot, userTrigger(row), turn(bot));
  assert.equal((await proposeSkillFromWork(bot, saved, { now: true })).proposed, false);
  assert.equal(requests.length, before);
});

test("automatic thread work stays scoped and refuses an excluded or member thread anchor", async () => {
  for (const excluded of [false, true, "member"] as const) {
    const bot = fresh();
    work(bot, { text: "MAIN_CHAT_PRIVATE_ARGUMENT", secret: "MAIN_CHAT_CONTENT" });
    const anchor = message(bot, "Thread public", 0, excluded === "member" ? { kind: "member", id: other.id, name: "Autre" } : undefined);
    if (excluded === true) memoryKeep.skip(bot.id, bot.generation, anchor.seq, true);
    const row = work(bot, { text: "OWNER_THREAD_REQUEST", thread: anchor.seq });
    const before = requests.length;
    await maybeProposeSkill(bot, userTrigger(row), turn(bot, anchor.seq));
    assert.equal(requests.length, before + (excluded ? 0 : 1));
    if (!excluded) assert.doesNotMatch(prompt(), /MAIN_CHAT_PRIVATE_ARGUMENT|MAIN_CHAT_CONTENT/);
  }
});

test("revoking learning or skipping a source while a model is in flight discards its proposal", async () => {
  for (const revoke of ["bot", "message"] as const) {
    const bot = fresh(), row = work(bot), saved = latestWork(bot)!;
    let release!: () => void;
    hold = new Promise<void>(resolve => { release = resolve; });
    const before = requests.length;
    const result = proposeSkillFromWork(bot, saved, { now: true });
    assert.equal(requests.length, before + 1);
    if (revoke === "bot") memoryPrefs.setNoLearn(bot.id, true);
    else memoryKeep.skip(bot.id, bot.generation, row.seq, true);
    release();
    try { assert.equal((await result).reason, "off"); } finally { hold = undefined; }
    assert.equal(skillCards(bot).length, 0);
  }
});

test("historical evidence excludes marked, noLearn, member and foreign conversations", async () => {
  const allowed = fresh(), marked = fresh(), disabled = fresh(), member = fresh();
  message(allowed, "facture mensuelle EVIDENCE_ALLOWED");
  const hidden = message(marked, "facture mensuelle EVIDENCE_MARKED");
  memoryKeep.skip(marked.id, marked.generation, hidden.seq, true);
  message(disabled, "facture mensuelle EVIDENCE_DISABLED");
  memoryPrefs.setNoLearn(disabled.id, true);
  message(member, "facture mensuelle EVIDENCE_MEMBER", 0, { kind: "member", id: other.id, name: "Autre" });
  message(bots.create(other.id, { name: "Foreign evidence" }), "facture mensuelle EVIDENCE_FOREIGN");
  const bot = fresh();
  work(bot);
  assert.equal((await learnNow(bot)).body.proposed, true);
  const body = skillCards(bot)[0].body;
  assert.equal(body.kind, "card");
  const evidence = JSON.stringify(body.kind === "card" && body.card.type === "skill" ? body.card.evidence : null);
  assert.match(evidence, /EVIDENCE_ALLOWED/);
  assert.doesNotMatch(evidence, /EVIDENCE_MARKED|EVIDENCE_DISABLED|EVIDENCE_MEMBER|EVIDENCE_FOREIGN/);
});
