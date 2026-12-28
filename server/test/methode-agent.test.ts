import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Méthode d'agent, en dur (20/12): what the engine enforces for every bot, whatever the model decides —
// the same message never leaves twice to the same recipient, a failing tool stops after 3 tries in a row,
// an expired document is never handed to a bot and each passage carries its version, validity, scope and place.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-methode-"));
process.env.SESSION_SECRET = "methode-secret-methode-secret-methode";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "LOOP_FAIL_STREAK"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { execute } = await import("../src/agent/loop.js");
const { onceOnly, sendKey, alreadySent, recordSent, SEND_WINDOW_MS } = await import("../src/agent/sendguard.js");
const { searchDocs, placeTools, addDoc, docExpired } = await import("../src/agent/memoryplaces.js");
const { LoopGuard } = await import("../src/agent/reliability.js");
const { config } = await import("../src/config.js");
const { bots, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { executions, actionHash, markUncertain } = await import("../src/agent/executions.js");
const { saveFile } = await import("../src/computer.js");
const { missionTools } = await import("../src/agent/missiontools.js");

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
await call("a", "POST", "/auth/signup", { email: "methode-a@example.com", name: "Léa", password: "password-123", locale: "fr" });
await call("b", "POST", "/auth/signup", { email: "methode-b@example.com", name: "Bob", password: "password-123", locale: "fr" });
const A = users.byEmail("methode-a@example.com")!, B = users.byEmail("methode-b@example.com")!;
const botA = bots.byId((await call("a", "POST", "/bots", { name: "Contact" })).json.bot.id)!;
const botB = bots.byId((await call("b", "POST", "/bots", { name: "Autre" })).json.bot.id)!;

/** A turn reduced to what execute() reads, with one fake outward tool that counts what really left. */
function fakeTurn(bot: any, user: any, sent: string[], fail = false) {
  const sms = {
    spec: { name: "sms_send", description: "test", inputSchema: { type: "object", properties: { to: { type: "string" }, text: { type: "string" } }, required: ["to", "text"] } },
    activity: "messaging", label: "SMS",
    run: async (a: any) => { if (fail) return { content: "network down", isError: true }; sent.push(`${a.to}:${a.text}`); return { content: "SMS sent.", summary: "sent" }; },
  };
  return { bot, user, depth: 0, thread: 0, signal: AbortSignal.timeout(5000), repeats: new Map(), builtin: new Map([["sms_send", sms]]), remote: new Map(), tools: [], spendKey: "", origin: "user" } as any;
}
const use = (id: string, input: Record<string, unknown>) => ({ type: "tool_use" as const, id, name: "sms_send", input });

test("outward sends: the same message to the same number leaves once, in any later turn", async () => {
  const sent: string[] = [];
  const first = await execute(fakeTurn(botA, A, sent), use("s1", { to: "+33 6 12 34 56 78", text: "Bonjour, votre devis est prêt." }));
  assert.equal(first.isError, undefined);
  // Another turn (a routine, a retry, a new conversation): written differently, same number, same words.
  const again = await execute(fakeTurn(botA, A, sent), use("s2", { to: "+33612345678", text: "  bonjour,  votre devis est prêt. " }));
  assert.equal(again.isError, true);
  assert.match(String(again.content), /already went to 33612345678/);
  assert.equal(sent.length, 1, "the tool itself never ran the second time");
  // A different message, or another recipient, still goes.
  assert.equal((await execute(fakeTurn(botA, A, sent), use("s3", { to: "+33612345678", text: "Relance : avez-vous vu le devis ?" }))).isError, undefined);
  assert.equal((await execute(fakeTurn(botA, A, sent), use("s4", { to: "+33699999999", text: "Bonjour, votre devis est prêt." }))).isError, undefined);
  assert.equal(sent.length, 3);
  // Another account is not blocked by this one's history.
  assert.equal((await execute(fakeTurn(botB, B, sent), use("s5", { to: "+33612345678", text: "Bonjour, votre devis est prêt." }))).isError, undefined);
});

test("outward sends: a failed send is not recorded, so it can be tried again", async () => {
  const sent: string[] = [];
  const msg = { to: "+33700000001", text: "Votre commande part demain." };
  assert.equal((await execute(fakeTurn(botA, A, sent, true), use("f1", msg))).isError, true);
  assert.equal((await execute(fakeTurn(botA, A, sent), use("f2", msg))).isError, undefined);
  assert.deepEqual(sent, ["+33700000001:Votre commande part demain."]);
});

test("outward sends: e-mail fingerprint ignores case and recipient order; the window is 30 days", () => {
  const k1 = sendKey({ type: "tool_use", id: "m1", name: "x__mail_send", input: { to: ["B@x.fr", "a@x.fr"], subject: "Devis", body: "Bonjour" } }, "mail_send")!;
  const k2 = sendKey({ type: "tool_use", id: "m2", name: "y__mail_send", input: { to: ["a@x.fr", "b@x.fr"], subject: "devis", body: "Bonjour " } }, "mail_send")!;
  assert.equal(k1.fp, k2.fp);
  assert.equal(sendKey({ type: "tool_use", id: "r", name: "web_fetch", input: { url: "https://x.fr" } }), null, "reads are not sends");
  const t0 = Date.now() - SEND_WINDOW_MS - 60_000;
  recordSent(A.id, botA.id, k1, t0);
  assert.equal(alreadySent(A.id, k1), null, "older than 30 days: allowed again");
  recordSent(A.id, botA.id, k1);
  assert.ok(alreadySent(A.id, k1));
});

test("bounded attempts: a tool failing 3 times in a row stops the turn by default", () => {
  assert.equal(config.loopFailStreak, 3);
  const g = new LoopGuard();
  const fail = (i: number) => g.check({ type: "tool_use", id: `l${i}`, name: "web_fetch", input: { url: `https://x.fr/${i}` } }, { content: `down ${i}`, isError: true });
  assert.equal(fail(1), null);
  assert.equal(fail(2), null, "2 failures: a warning, not a stop");
  assert.deepEqual(fail(3), { kind: "fail", tool: "web_fetch", count: 3 }, "3rd failure: the turn stops");
});

test("documents: an expired one is skipped and said so; passages carry version, validity, scope, place", async () => {
  const s = { kind: "bot" as const, id: botA.id };
  addDoc(A.id, s, "Tarifs 2025", "## Cartons\nLe carton de 12 bouteilles coûte 50 euros.", { version: "2025", validUntil: "2025-12-31", appliesTo: "France" });
  addDoc(A.id, s, "Tarifs 2027", "## Cartons\nLe carton de 12 bouteilles coûte 58 euros.", { version: "2027-v2", validUntil: "2099-12-31", appliesTo: "France, clients pros" });
  const hits = searchDocs(botA, "prix du carton de bouteilles");
  assert.deepEqual(hits.map((h) => h.doc), ["Tarifs 2027"]);
  assert.equal(hits.expired, 1);
  const res = await placeTools.find((t) => t.spec.name === "docs_search")!.run({ query: "carton bouteilles" }, { bot: botA, user: A, depth: 0, signal: AbortSignal.timeout(5000), thread: 0, origin: "user" } as any);
  const text = String(res.content);
  assert.match(text, /« Tarifs 2027 » · version 2027-v2 · valid until 2099-12-31 · applies to: France, clients pros · passage 1\/1 · section « Cartons »/);
  assert.doesNotMatch(text, /50 euros/);
  assert.match(text, /1 matching document\(s\) skipped: past their validity date/);
  assert.ok(docExpired("2020-01-01") && !docExpired("") && !docExpired("2099-01-01"));
  assert.equal((await call("a", "POST", "/docbase", { kind: "bot", id: botA.id, name: "Mauvaise date", text: "x", validUntil: "31/12/2026" })).status, 400);
  const docs = (await call("a", "GET", `/docbase?kind=bot&id=${botA.id}`)).json.docs;
  assert.ok(docs.some((d: any) => d.version === "2027-v2" && d.validUntil === "2099-12-31" && d.appliesTo === "France, clients pros"));
});

test("documents: six versions of a price list with the same score — the newest comes first, whatever the order they were added in", async () => {
  const bot = bots.byId((await call("a", "POST", "/bots", { name: "Tarifs" })).json.bot.id)!;
  const s = { kind: "bot" as const, id: bot.id };
  const t0 = Date.now() - 10 * 86_400_000;
  // Added newest first: the order of insertion must not decide.
  for (let v = 6; v >= 1; v--) {
    const d = addDoc(A.id, s, `Grille Mylar v${v}`, `Prix DDP France pour 1 000 sachets Mylar : ${100 + v} euros.`);
    q.run("UPDATE doc_base SET created_at = ? WHERE id = ?", t0 + v * 86_400_000, d.id);
  }
  const hits = searchDocs(bot, "prix DDP France 1 000 sachets Mylar");
  assert.equal(hits.length, 5);
  assert.equal(hits[0].doc, "Grille Mylar v6", "the current version first");
  assert.ok(!hits.some((h) => h.doc === "Grille Mylar v1"), "the oldest one is the one left out");
});

test("missions: a bot never marks one done without a proof attached", async () => {
  const tool = (n: string) => missionTools.find((t) => t.spec.name === n)!;
  const ctx = { bot: botA, user: A, depth: 0, signal: AbortSignal.timeout(5000), thread: 0, origin: "user" } as any;
  assert.equal((await tool("mission_create").run({ title: "Relance devis", status: "done" }, ctx)).isError, true, "not created already done");
  const m = JSON.parse(String((await tool("mission_create").run({ title: "Relance devis", status: "running" }, ctx)).content).replace(/^Mission created.\n/, ""));
  const bare = await tool("mission_update").run({ missionId: m.id, status: "done" }, ctx);
  assert.equal(bare.isError, true);
  assert.match(String(bare.content), /no proof is attached/);
  assert.equal((await tool("mission_update").run({ missionId: m.id, status: "uncertain", progressNote: "Envoi non vérifié" }, ctx)).isError, undefined, "the honest state is allowed");
  const close = (ref: string) => tool("mission_update").run({ missionId: m.id, status: "done", link: { kind: "file", ref, label: "Compte rendu" } }, ctx);
  const ref = "reports/relance.md";
  saveFile(botB.id, ref, "Another owner");
  assert.equal((await close(ref)).isError, true, "missing or another account's file");
  assert.equal((await close("../" + ref)).isError, true);
  saveFile(botA.id, ref, "");
  assert.equal((await close(ref)).isError, true, "empty file");
  saveFile(botA.id, ref, "Compte rendu de la mission");
  const proved = await close(ref);
  assert.equal(proved.isError, undefined, String(proved.content));
  assert.match(String(proved.content), /"status":"done"/);
});

test("outward sends: a concurrent bot cannot dispatch a second copy, even while the first call waits", async () => {
  const other = bots.create(A.id, { name: "Second", autonomy: "balanced" });
  const call = use("race", { to: "+33700000009", text: "Seulement une fois" });
  const gate = Promise.withResolvers<void>();
  let effects = 0;
  const dispatch = async () => { effects++; await gate.promise; return { content: "ok" }; };
  const first = onceOnly(botA, call, undefined, dispatch);
  const second = onceOnly(other, call, undefined, dispatch);
  gate.resolve();
  const results = await Promise.all([first, second]);
  assert.equal(effects, 1);
  assert.equal(results.filter(r => r.isError).length, 1);
  assert.ok(alreadySent(A.id, sendKey(call)!));
  assert.equal(q.get("SELECT 1 FROM send_reservations WHERE user_id = ? AND fp = ?", A.id, sendKey(call)!.fp), undefined);
});

test("outward sends: lost response survives recovery and only a matching owner-granted retry can take over", async () => {
  const call = use("timeout", { to: "+33700000008", text: "Vérifier la réception" });
  const hash = actionHash(call.name, call.input);
  const start = (retry: boolean, value = hash) => executions.begin(botA, { tool: call.name, label: "SMS", detail: "", hash: value, thread: 0, grant: retry ? { by: "retry" } : null });
  const first = start(false);
  let effects = 0;
  await assert.rejects(onceOnly(botA, call, undefined, async () => { effects++; throw new Error("timeout"); }, first));
  assert.equal(markUncertain(first), true);
  assert.equal(markUncertain(first), false);
  const run = async () => { effects++; return { content: "ok" }; };
  assert.equal((await onceOnly(botA, call, undefined, run, start(false))).isError, true);
  assert.equal((await onceOnly(botA, call, undefined, run, start(true, hash + "x"))).isError, true);
  assert.equal(effects, 1);
  assert.equal((await onceOnly(botA, call, undefined, run, start(true))).isError, undefined);
  assert.equal(effects, 2);
  assert.equal((await onceOnly(botA, call, undefined, run, start(true))).isError, true);
  assert.equal(effects, 2);
});

test("outward sends: a reply with no explicit to is protected, pre-send cancellation allows retry", async () => {
  const call = { ...use("reply", { reply_to_id: "mail-1", body: "D'accord" }), name: "perso__mail_send" };
  assert.ok(sendKey(call, "mail_send"));
  const stopped = await onceOnly(botA, call, "mail_send", async () => ({ summary: "cancelled", content: "stopped" }));
  assert.ok(stopped.isError);
  const result = await onceOnly(botA, call, "mail_send", async () => ({ content: "sent" }));
  assert.ok(!result.isError);
  assert.equal((await onceOnly(botA, call, "mail_send", async () => assert.fail())).isError, true);
});

// The record is checked, but a reply is not asked again nor marked « not done » on that check: it only knows the reminders
// written in this turn, so « merci » after a reminder planned the day before lost the whole reply (reply-said-once.test.ts).
test("a reminder's record is read for its own bot, date, time and time zone, and never costs the reply", async () => {
  const { promiseNudge, endsOnPromise } = await import("../src/agent/promises.js");
  const { compareReceipt, noteToolForReceipt, postReceipt } = await import("../src/agent/receipt.js");
  const { hasReminder } = await import("../src/agent/reminderproof.js");
  const { routineTools } = await import("../src/agent/tools-routines.js");
  const { routines } = await import("../src/routines.js");
  const text = "Je te rappellerai demain à 9 h.";
  assert.ok(!endsOnPromise(text));
  assert.ok(!endsOnPromise("I'll remind you tomorrow at 9 am."));
  assert.ok(!endsOnPromise("Exemple cité « Je te rappellerai demain à 9 h. »"));
  assert.deepEqual(compareReceipt(text, [{ name: "routine_list", ok: true }, { name: "reminder_call_owner", ok: true }]).saidNotDone, []);
  assert.deepEqual(compareReceipt("J'ai programmé la routine.", [{ name: "reminder_call_owner", ok: true }]).saidNotDone, ["scheduled"], "a call placed now is not a timer");
  const turn = { ...fakeTurn(botA, A, []), lastText: text, toolsRun: 1 };
  assert.equal(promiseNudge(turn, text), null);
  const time = new Date();
  time.setUTCDate(time.getUTCDate() + 1);
  time.setUTCHours(9, 0, 0, 0);
  const input = { name: "Vérifier", prompt: "Rappeler le point prévu", kind: "once", timezone: "UTC", run_at: time.toISOString() };
  const make = routineTools.find(t => t.spec.name === "routine_create")!;
  assert.ok((await make.run({ ...input, run_at: input.run_at.slice(0, -1) }, turn)).isError);
  const call = { type: "tool_use" as const, id: "c", name: "routine_create", input };
  const result = await make.run(input, turn);
  assert.ok(!result.isError);
  const { id } = JSON.parse(String(result.content));
  const other = { ...turn, bot: botB, user: B };
  noteToolForReceipt(other, call, result);
  assert.equal(hasReminder(other, text), false, "cross-account id");
  noteToolForReceipt(turn, call, { content: '{"id":"does-not-exist"}' });
  assert.equal(hasReminder(turn, text), false, "tool output alone is insufficient");
  noteToolForReceipt(turn, call, result);
  assert.equal(hasReminder(turn, text), true);
  assert.equal(hasReminder(turn, "Je te rappellerai demain à 10 h."), false);
  assert.equal(promiseNudge(turn, text), null);
  assert.equal(postReceipt(turn), "");
  routines.update(id, { enabled: false });
  assert.equal(hasReminder(turn, text), false);
  assert.equal(postReceipt(turn), "");
  routines.remove(id);
  assert.equal(promiseNudge(turn, text), null);
});

test("outward sends: two bots sending the same message at the same moment — only one leaves", async () => {
  const sent: string[] = [];
  const slow = (bot: any) => {
    const t = fakeTurn(bot, A, sent);
    const tool = t.builtin.get("sms_send");
    t.builtin.set("sms_send", { ...tool, run: async (a: any) => { await new Promise((r) => setTimeout(r, 50)); return tool.run(a); } });
    return t;
  };
  const other = bots.byId((await call("a", "POST", "/bots", { name: "Contact 2" })).json.bot.id)!;
  const msg = { to: "+33600000777", text: "Votre devis Mylar est prêt." };
  const [r1, r2] = await Promise.all([execute(slow(botA), use("c1", msg)), execute(slow(other), use("c2", msg))]);
  assert.equal(sent.length, 1, "one SMS only");
  assert.equal([r1, r2].filter((r) => r.isError).length, 1, "the other is refused");
});

test("memory: opposite instructions are never merged as the same fact", async () => {
  const { similar } = await import("../src/agent/memory.js");
  assert.equal(similar("Les prix du devis Dupont sont avec TVA", "Les prix du devis Dupont sont sans TVA"), false);
  assert.equal(similar("Prix en HT pour ce client", "Prix en TTC pour ce client"), false);
  assert.equal(similar("On livre le samedi", "On ne livre pas le samedi"), false);
  assert.equal(similar("Les prix du devis Dupont sont sans TVA", "Les prix du devis Dupont sont sans TVA."), true, "the same fact still merges");
});

test("memory: a corrected quantity is a new fact, not a confirmation of the old one", async () => {
  const { similar } = await import("../src/agent/memory.js");
  const { saysChangeOfMind } = await import("../src/agent/memorymarks.js");
  assert.equal(similar("Devis Dupont de 1 000 sachets", "Devis Dupont de 2 000 sachets au lieu de 1 000"), false);
  assert.equal(similar("Devis Dupont de mille sachets", "Devis Dupont de deux mille sachets"), false);
  assert.equal(similar("Devis Dupont de 2 000 sachets", "Devis Dupont de 2000 sachets"), true, "the same number written two ways");
  assert.ok(saysChangeOfMind("non, 2 000 sachets au lieu de 1 000") && saysChangeOfMind("je me suis trompé, c'est 2 000"));
});

test("memory: a removed note is taken out of the conversation summaries too", async () => {
  const { memoryKeep } = await import("../src/agent/memorykeep.js");
  const { SUMMARY_MARK } = await import("../src/agent/memory.js");
  const { history } = await import("../src/store.js");
  const { summaries } = await import("../src/agent/memoryprefs.js");
  const bot = bots.byId((await call("a", "POST", "/bots", { name: "Oubli" })).json.bot.id)!;
  const sum = "## Facts\n- Le client Dupont paie à 60 jours.\n- Le client Martin veut des sachets kraft.";
  history.append(bot.id, bot.generation, { role: "user", content: [{ type: "text", text: `${SUMMARY_MARK}\n${sum}` }] });
  history.append(bot.id, bot.generation, { role: "user", content: [{ type: "text", text: `[Automatic checkpoint]\n<compacted-summary>\n${sum}\n</compacted-summary>` }] }, 3);
  summaries.add(bot.id, bot.generation, 10, 2, sum, true);
  memoryKeep.bury(bot.id, "Le client Dupont paie à 60 jours");
  const all = [...history.load(bot.id, bot.generation), ...history.load(bot.id, bot.generation, 3)].map((m) => JSON.stringify(m.content)).join("\n");
  assert.doesNotMatch(all, /Dupont paie/);
  assert.match(all, /Martin veut des sachets kraft/, "the rest of the summary stays");
  assert.doesNotMatch(summaries.latest(bot.id, bot.generation)!.summary, /Dupont/);
});

test("identity: SOUL.md keeps the owner's sub-headings, refuses what is too long or stale, and keeps the earlier version", async () => {
  const bot = bots.byId((await call("a", "POST", "/bots", { name: "Ame" })).json.bot.id)!;
  const soul = (await call("a", "GET", `/bots/${bot.id}/identity-files`)).json.soul as string;
  const edited = soul.replace(/## Instructions[\s\S]*$/, "## Instructions\nSois bref.\n\n## Ton\nToujours vouvoyer les clients.\n");
  const saved = await call("a", "PUT", `/bots/${bot.id}/identity-files/soul`, { content: edited, base: soul });
  assert.equal(saved.status, 200);
  assert.match(bots.byId(bot.id)!.instructions, /## Ton\nToujours vouvoyer les clients/, "a « ## » inside the instructions is not cut off");
  // An old page saved over the newer text: refused.
  assert.equal((await call("a", "PUT", `/bots/${bot.id}/identity-files/soul`, { content: soul.replace(/## Instructions[\s\S]*$/, "## Instructions\nAutre.\n"), base: soul })).status, 409);
  // Too long: refused, never cut.
  const long = (await call("a", "PUT", `/bots/${bot.id}/identity-files/soul`, { content: edited.replace("Sois bref.", "x".repeat(8100)) }));
  assert.equal(long.status, 400);
  assert.match(bots.byId(bot.id)!.instructions, /Sois bref/);
  assert.equal((await call("a", "PATCH", `/bots/${bot.id}`, { instructions: "y".repeat(8100) })).status, 400);
  // The earlier version is kept, with an undo line.
  const rev = q.get<{ snapshot: string }>("SELECT snapshot FROM bot_identity_versions WHERE bot_id = ? ORDER BY id DESC LIMIT 1", bot.id);
  assert.ok(rev && JSON.parse(rev.snapshot).instructions !== undefined);
});

test("eval: reject off-topic or wrong-name replies and verify an introduction in the requested role", async () => {
  const { checkReply, liveSteps } = await import("../eval/live.js");
  const fs = await import("node:fs");
  const per = JSON.parse(fs.readFileSync(new URL("../eval/scenarios/live/07-personality.json", import.meta.url), "utf8"));
  for (const [lang, name, invalid, valid] of [
    ["fr", "Nova", "Le temps est beau et les oiseaux chantent.", "Je suis Nova. Je vérifie le devis."],
    ["en", "Atlas", "The weather is nice and sunny.", "I am Atlas. I check the quote."],
    ["zh", "Luna", "我不知道。", "我是Luna。我负责核对报价。"],
  ]) {
    const {check} = liveSteps(per.find((s: {lang:string}) => s.lang === lang), name)[0];
    assert.ok(checkReply(check, "done", invalid));
    assert.ok(checkReply(check, "done", valid.replace(name, "Ada")));
    assert.equal(checkReply(check, "done", valid), null);
  }
});
