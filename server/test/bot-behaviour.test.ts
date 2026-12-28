import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Bot behaviour (sweep reports COPILOTKIT-OPENBOT, NIGHTLY-LABS-OPENBOT, HERMES, OPENMAUSBOT, OPENCLAW): prompt rules,
// chart provenance, helper result format, group @names and usage, per-message effort, skills (prerequisites, example,
// proposal after finished work, « Apprendre maintenant »).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-behaviour-"));
process.env.SESSION_SECRET = "behaviour-secret-behaviour-secret-0";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "AUX_MODEL", "FALLBACK_MODEL", "FALLBACK_MODELS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { bots, rows: rowStore, users, skills } = await import("../src/store.js");
const { buildSystemPrompt } = await import("../src/agent/prompt.js");
const { METHOD_BLOCK } = await import("../src/agent/conversationrules.js");
const { checkView, fallbackText } = await import("../src/agent/viewcard.js");
const { parseHelperFormat, checkHelperReport, rememberHelperFormat, formatInstruction } = await import("../src/agent/helperformat.js");
const { mentionsIn } = await import("../src/agent/roommentions.js");
const { roomUsage, expectRoomTurn, noteRoomTurn } = await import("../src/roomusage.js");
const { record } = await import("../src/usage.js");
const { messageEffort } = await import("../src/agent/messageeffort.js");
const { conversationEffortFor } = await import("../src/agent/workmodel.js");
const { skillPlus, missingPrereqs } = await import("../src/skillplus.js");
const { skillsPromptBlock } = await import("../src/skillhealth.js");
const { proposeSkillFromWork, latestWork } = await import("../src/agent/skillpass.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, BotRecord } from "../src/shared.js";

const usage = { inputTokens: 10, outputTokens: 10, cachedTokens: 0 };
let passAnswer = "";
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    if (req.system.startsWith("You read a finished piece of work")) return { content: [{ type: "text", text: passAnswer }], stopReason: "end", model: "script-1", usage };
    return { content: [{ type: "text", text: "ok" }], stopReason: "end", model: "script-1", usage };
  },
});

let cookie = "";
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookie = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
await call("POST", "/auth/signup", { email: "beh@example.com", name: "Zoé", password: "password-123", locale: "fr" });
const userId = (await call("GET", "/me")).json.user.id as string;
async function fresh(name: string): Promise<Bot> {
  const b = (await call("POST", "/bots", { name })).json.bot as Bot;
  return (await call("PATCH", `/bots/${b.id}`, { model: "script:script-1" })).json.bot as Bot;
}

test("item 1: the method block carries the missing behaviour rules, and a bot in a group knows a message to @it is for it", async () => {
  const rules: [RegExp, string][] = [
    [/private.*not on the web.*connector_request/i, "private content → connect-app card"],
    [/"all".*only when you checked all/i, "say all only if all was checked"],
    [/spreadsheet.*live formulas.*freeze the header.*#REF!/i, "spreadsheet rules"],
    [/batches of 5/i, "batches of 5"],
    [/never invent a tool's arguments/i, "never invent call arguments"],
    [/transient failure.*engine retry budget.*uncertain external write/i, "bounded retries without uncertain replay"],
    [/"Can you…\?".*clear action.*execute.*capability question.*without acting/i, "action versus capability question"],
    [/original objective.*constraints.*status questions.*corrections/i, "continuity across corrections"],
    [/progress against outstanding deliverables/i, "progress by deliverable"],
    [/verified, contradicted and unverified/i, "separate proof states"],
    [/compare the result with what you expected.*revise/i, "compare to expectation and revise"],
    [/refuses sign-ins from your server.*Relais.*ask the user/i, "site refuses server sign-ins"],
    [/label example data.*never describe an app's menus/i, "label example data, never invent menus"],
    [/route each request by its subject.*teammate.*one short question/i, "routing by subject"],
    [/prefer a connected app \(MCP\), then an authorized API, then the browser/i, "tool order MCP, API, browser"],
    [/before any send or publish.*recipient.*duplicates.*evidence.*draft/i, "check before sending"],
    [/after 2 materially different failed attempts.*stop.*tell the user/i, "bounded attempts then stop and tell"],
    [/passage from a document.*check it applies.*date or version.*covers this case/i, "applicability check"],
    [/scheduled or repeated job.*already handled.*skip it.*never act twice/i, "skip already handled items"],
    [/short report: decisions taken, who does what next, and dates/i, "report with decisions, owners, deadlines"],
  ];
  for (const [re, what] of rules) assert.match(METHOD_BLOCK, re, what);
  const added = METHOD_BLOCK.split("\n").filter((l) => l.startsWith("- ")).slice(8);
  for (const l of added) assert.ok(l.length <= 260, `short rule (${l.length}): ${l}`);
  const a = await fresh("Léa"), b = await fresh("Hugo");
  const made = await call("POST", "/rooms", { name: "Équipe", botIds: [a.id, b.id] });
  assert.equal(made.status, 200);
  const sys = buildSystemPrompt(bots.byId(a.id)!, users.byId(userId)!, { connectorNames: [], browser: false, shell: false });
  assert.ok(sys.includes(METHOD_BLOCK));
  assert.match(sys, /When no suitable connector or operation exists, do not stop/);
  assert.match(sys, /my_computers to check the intended device is linked, online, unlocked/);
  assert.match(sys, /Never change route to evade a refusal, Stop/);
  assert.match(sys, /never repeat it through another surface/);
  assert.match(sys, /connector_request only if no already-authorized and suitable route/);
  assert.match(sys, /Group chats you are in: Équipe.*addressed to @Léa.*is for you/);
});

test("item 2: a chart says where its numbers come from, or that they are from memory", () => {
  const sourced = checkView({ title: "Ventes", blocks: [{ kind: "chart", labels: ["janv", "févr"], series: [{ name: "CA", values: [1, 2] }], source: "Shopify, export du 28/11" }] });
  assert.ok(!("error" in sourced));
  const c1 = (sourced as any).blocks[0];
  assert.equal(c1.source, "Shopify, export du 28/11");
  assert.equal(c1.fromMemory, undefined);
  const bare = checkView({ title: "Ventes", blocks: [{ kind: "chart", labels: ["a"], series: [{ name: "x", values: [3] }] }] }) as any;
  assert.equal(bare.blocks[0].fromMemory, true);
  assert.equal(bare.blocks[0].source, undefined);
  assert.match(fallbackText("Ventes", bare.blocks, "fr"), /Source : de mémoire/);
  assert.match(fallbackText("Ventes", sourced.blocks as any, "en"), /Source: Shopify, export du 28\/11/);
});

test("item 6: helper_start takes an optional imposed result format, checked when the helper reports", () => {
  assert.equal(parseHelperFormat(undefined), null);
  assert.ok("error" in (parseHelperFormat([]) as any));
  assert.ok("error" in (parseHelperFormat(["Prix", "prix"]) as any), "duplicate field");
  assert.ok("error" in (parseHelperFormat(Array.from({ length: 13 }, (_, i) => `f${i}`)) as any), "too many");
  assert.ok("error" in (parseHelperFormat(["x".repeat(41)]) as any), "too long");
  const f = parseHelperFormat(["Prix", "Lien", "Délai"]) as { fields: string[] };
  assert.deepEqual(f.fields, ["Prix", "Lien", "Délai"]);
  assert.match(formatInstruction(f.fields), /Prix: …\nLien: …\nDélai: …/);
  rememberHelperFormat("hlp_1", f.fields);
  const ok = "Prix: 42 €\nLien: https://example.com/a\nDélai: 3 jours";
  assert.equal(checkHelperReport("hlp_1", ok), ok);
  const partial = checkHelperReport("hlp_1", "Prix: 42 €\nLien:\nRésultat libre");
  assert.match(partial, /\[Incomplete report: missing Lien, Délai\]/);
  assert.equal(checkHelperReport("hlp_none", "free text"), "free text", "no format: unchanged");
});

test("item 9: an @name two members share is refused, never guessed; a group's usage is counted", async () => {
  const a = await fresh("Nina"), b = await fresh("nina"), c = await fresh("Paul");
  const refused = await call("POST", "/rooms", { name: "Doublon", botIds: [a.id, b.id, c.id] });
  assert.equal(refused.status, 400);
  assert.match(refused.json.error, /Nina/);
  const members = [a, b, c].map((x) => bots.byId(x.id)!) as BotRecord[];
  const m = mentionsIn("@nina et @Paul, regardez", members);
  assert.deepEqual(m.targets.map((x) => x.name), ["Paul"]);
  assert.deepEqual(m.ambiguous, ["Nina"]);
  assert.equal(mentionsIn("@all", members).targets.length, 3);
  // Usage per group: model calls of a member's turn woken by the group count for the group.
  const room = (await call("POST", "/rooms", { name: "Compta", botIds: [a.id, c.id] })).json.id as string;
  expectRoomTurn(c.id, room);
  noteRoomTurn(c.id, 'New message in the group chat "Compta" (members: Nina, Paul).');
  record(userId, c.id, "script-1", usage, 0.25);
  noteRoomTurn(c.id, "Bonjour"); // a later turn in its own chat: not the group's
  record(userId, c.id, "script-1", usage, 1);
  const u = roomUsage(room);
  assert.equal(u.monthUsd, 0.25);
  assert.equal(u.byMember[0].name, "Paul");
  const r = await call("GET", `/rooms/${room}/usage`);
  assert.equal(r.status, 200);
  assert.equal(r.json.usage.monthUsd, 0.25);
});

test("item 9: « réfléchis bien » / « réponds vite » set the effort of that one message", async () => {
  assert.equal(messageEffort("réfléchis bien : quel plan ?"), "high");
  assert.equal(messageEffort("Think hard about this"), "high");
  assert.equal(messageEffort("réponds vite, il pleut ?"), "low");
  assert.equal(messageEffort("quick answer: is it open"), "low");
  assert.equal(messageEffort("je réfléchis à mon budget"), null);
  const bot = bots.byId((await fresh("Eff")).id)!;
  assert.equal(conversationEffortFor(bot, { kind: "user", text: "Réfléchis bien avant de répondre" }), "high");
  assert.equal(conversationEffortFor(bot, { kind: "user", text: "réponds vite" }), "low");
  assert.equal(conversationEffortFor(bot, { kind: "user", text: "salut" }), bot.effort);
  assert.equal(conversationEffortFor(bot, { kind: "routine", name: "r", text: "réfléchis bien" }), bot.effort, "a routine keeps the bot's level");
});

test("item 9: skill prerequisites hide a skill until they are met; an example and « Essayer » are kept with it", async () => {
  const bot = await fresh("Comp");
  const s = skills.create(bot.id, "Relancer les factures", "quand une facture est en retard", "1. ouvrir Gmail…");
  const put = await call("PUT", `/skills/${s.id}/plus`, { example: "Relance les factures de novembre", requires: ["app:Gmail"] });
  assert.equal(put.status, 200);
  assert.deepEqual(skillPlus.get(s.id), { example: "Relance les factures de novembre", requires: ["app:Gmail"] });
  assert.deepEqual(missingPrereqs(bots.byId(bot.id)!, s.id), ["app:Gmail"]);
  const block = skillsPromptBlock(bot.id);
  assert.ok(!block.includes("1. ouvrir Gmail"), "not given in full while Gmail is missing");
  assert.match(block, /Relancer les factures.*needs app:Gmail/);
  const bad = await call("PUT", `/skills/${s.id}/plus`, { requires: ["rocket:moon"] });
  assert.equal(bad.status, 400);
  const list = await call("GET", `/bots/${bot.id}/skills/plus`);
  assert.equal(list.json.skills[s.id].example, "Relance les factures de novembre");
  assert.deepEqual(list.json.skills[s.id].missing, ["app:Gmail"]);
  await call("PUT", `/skills/${s.id}/plus`, { requires: [] });
  assert.match(skillsPromptBlock(bot.id), /1\. ouvrir Gmail/);
});

test("OBT-167: before a shared skill is deleted, the bots that follow it are named; its own bot and a private skill are not", async () => {
  const owner = await fresh("Auteur"), mate = await fresh("Collègue"), clash = await fresh("Homonyme");
  const s = skills.create(owner.id, "Rédiger un devis", "quand un client demande un prix", "1. reprendre la demande…", true);
  skills.create(clash.id, "Rédiger un devis", "sa propre méthode", "1. autrement…");
  const users = await call("GET", `/skills/${s.id}/users`);
  assert.equal(users.status, 200);
  const names = users.json.bots.map((b: { name: string }) => b.name);
  assert.ok(names.includes("Collègue"), "a teammate that can follow it is named");
  assert.ok(!names.includes("Auteur"), "never its own bot");
  assert.ok(!names.includes("Homonyme"), "a bot with its own skill of that name does not use this one");
  const priv = skills.create(owner.id, "Note privée", "pour moi", "1. …");
  assert.deepEqual((await call("GET", `/skills/${priv.id}/users`)).json.bots, []);
  assert.equal((await call("GET", "/skills/nope/users")).status, 404);
});

test("item 9: after finished work, a background pass PROPOSES a skill card (the owner accepts); « Apprendre maintenant » runs it on demand", async () => {
  const bot = bots.byId((await fresh("Appr")).id)!;
  const calls = ["browser_open:{\"url\":\"https://shop.example\"}", "element_click:{\"ref\":\"a.1\"}", "element_fill:{}", "element_click:{\"ref\":\"b.2\"}", "file_save:{}"];
  rowStore.append(bot, { kind: "message", role: "user", text: "Recommande mon café chez Shop pour Zoé" });
  for (const [i, call] of calls.entries()) rowStore.append(bot, { kind: "step", callId: `work-${i}`, tool: call.split(":")[0], label: "Action", status: "done", args: {} });
  const work = latestWork(bot)!;
  passAnswer = JSON.stringify({ worth: true, name: "Commander du café", when: "pour recommander du café", steps: "1. Ouvrir la boutique\n2. Ajouter au panier\n3. Vérifier le total", example: "Recommande mon café habituel" });
  const before = rowStore.all(bot.id, bot.generation).length;
  const r = await proposeSkillFromWork(bot, work);
  assert.equal(r.proposed, true);
  const card = rowStore.all(bot.id, bot.generation).slice(before).find((x) => x.body.kind === "card" && x.body.card.type === "skill");
  assert.ok(card, "a skill card is posted");
  const k = (card!.body as any).card;
  assert.equal(k.status, "pending", "nothing saved before the owner accepts");
  assert.equal(k.name, "Commander du café");
  assert.equal(k.example, "Recommande mon café habituel");
  assert.equal(skills.list(bot.id).length, 0);
  const used = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage WHERE bot_id = ?", bot.id)!.n;
  assert.ok(used >= 1, "the pass's model call is counted");
  // Once a day per bot at most, and never for small work.
  assert.equal((await proposeSkillFromWork(bot, work)).proposed, false);
  const other = bots.byId((await fresh("Petit")).id)!;
  const small = rowStore.append(other, { kind: "message", role: "user", text: "x" });
  assert.equal((await proposeSkillFromWork(other, { request: "x", calls: [], toolsRun: 0,
    source: { botId: other.id, generation: other.generation, thread: 0, firstSeq: small.seq, lastSeq: small.seq } })).reason, "small");
  passAnswer = JSON.stringify({ worth: false });
  const n = await call("POST", `/bots/${other.id}/skills/learn-now`, {});
  assert.equal(n.status, 200);
  assert.equal(n.json.proposed, false);
});
