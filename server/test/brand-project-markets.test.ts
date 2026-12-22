import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import type { BotRecord } from "../src/store.js";
import type { ToolContext } from "../src/agent/tools.js";

// UAI-02 C/F/G. Entirely fictitious accounts, two brands and two conflicting tariff markets.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "bot-business-scope-"));
process.env.SESSION_SECRET = "business-scope-test-secret-no-provider";
process.env.NO_SCHEDULER = "1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "demo:demo";
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots, users, sections, rows } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { brandCss } = await import("../src/brandkit.js");
const { buildSystemPrompt } = await import("../src/agent/prompt.js");
const { factTools, flagClaimsInReply } = await import("../src/agent/facttools.js");
const { placeTools, searchDocs, addDoc } = await import("../src/agent/memoryplaces.js");
const { journalNoteForNewPage } = await import("../src/designjournal.js");

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookie = res.headers.get("set-cookie");
  if (cookie) jars[who] = cookie.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any };
}
for (const who of ["a", "b"]) {
  const signup = await call(who, "POST", "/auth/signup", { email: `scope-${who}@example.com`, password: "example-secret-123", locale: "fr" });
  assert.equal(signup.status, 200);
}
const owner = users.byEmail("scope-a@example.com")!;
const one = sections.create(owner.id, "Atelier 1").id;
const two = sections.create(owner.id, "Atelier 2").id;
function createBot(sectionId: string | null, parentId?: string) {
  const bot = bots.create(owner.id, { name: "Rédaction", autonomy: "balanced", parentId, hidden: !!parentId });
  bots.patch(bot.id, { sectionId });
  return bots.byId(bot.id)!;
}
const a = createBot(one), b = createBot(two), outside = createBot(null);
const context = (bot: BotRecord) => ({ bot, user: owner, thread: 0, depth: 0, origin: "user", signal: AbortSignal.timeout(5000) } as ToolContext);
const prompt = (bot: BotRecord) => buildSystemPrompt(bot, owner, { browser: false, shell: false, connectorNames: [] });
const scope = (id: string) => "?sectionId=" + encodeURIComponent(id);
const kit = (name: string, accent: string) => ({ name, logo: name + ".svg", colors: { accent, primary: "#222222", text: "#000000", background: "#ffffff" } });

test("project instructions, CSS, claims and design choices never fall back to another brand", async () => {
  assert.equal((await call("a", "PUT", "/brand", kit("Unassigned", "#111111"))).status, 200);
  assert.equal((await call("a", "PUT", "/brand" + scope(one), kit("Lueur", "#123456"))).status, 200);
  assert.equal((await call("a", "POST", "/facts", { sectionId: one, text: "Garantie 3 ans sur les moulins", category: "guarantee" })).status, 200);
  assert.equal((await call("a", "POST", "/design-journal" + scope(one), { decision: "Accent #123456", topic: "colors" })).status, 200);
  assert.match(prompt(a), /Lueur\.svg/);
  assert.match(prompt(a), /Garantie 3 ans/);
  assert.match(prompt(createBot(null, a.id)), /Lueur\.svg/);
  assert.match(prompt(outside), /Unassigned\.svg/);
  assert.doesNotMatch(prompt(b), /Lueur\.svg|Unassigned\.svg|Garantie 3 ans/);
  assert.equal(brandCss(owner.id, two), null);
  assert.match(brandCss(owner.id, one)!, /--brand-accent:#123456/);
  assert.equal(journalNoteForNewPage(owner.id, "html", two), "");
  assert.match(journalNoteForNewPage(owner.id, "html", one), /Accent #123456/);
  const claims = factTools.find((t) => t.spec.name === "claims_check")!;
  const args = { text: "Garantie 3 ans sur les moulins", sectionId: one };
  assert.match(String((await claims.run(args, context(a))).content), /BACKED/);
  assert.match(String((await claims.run(args, context(b))).content), /NOT VALIDATED/);
  assert.equal((await call("a", "PUT", "/brand" + scope(two), kit("Atoll", "#ffeedd"))).status, 200);
  assert.equal((await call("a", "GET", "/design/systems/brand" + scope(two))).json.system.tokens.accent, "#ffeedd");
  assert.equal((await call("a", "GET", "/design/systems/brand" + scope(one))).json.system.tokens.accent, "#123456");
  assert.match(prompt(b), /Atoll\.svg/);
  assert.doesNotMatch(prompt(a), /Atoll\.svg/);
});

test("proof proposals stay with the author's project; stale cards cannot validate a new brand", async () => {
  const bot = createBot(one);
  const proposal = factTools.find((t) => t.spec.name === "fact_propose")!;
  await proposal.run({ text: "Torréfaction à Nantes depuis 2011", sectionId: two }, context(bot));
  const pending = (await call("a", "GET", "/facts" + scope(one))).json.facts.find((f: { status: string }) => f.status === "proposed");
  assert.ok(pending);
  assert.equal((await call("a", "POST", `/facts/${pending.id}/validate` + scope(two), {})).status, 404);
  assert.equal((await call("a", "DELETE", `/facts/${pending.id}`)).status, 404);
  assert.equal((await call("a", "POST", `/facts/${pending.id}/validate` + scope(one), {})).json.fact.status, "validated");
  assert.equal((await call("a", "GET", "/facts" + scope(two))).json.facts.length, 0);
  flagClaimsInReply({ bot, user: owner, lastText: "Découvrez notre café. Plus de 14 000 clients satisfaits." });
  assert.equal(rows.all(bot.id, bot.generation).filter((r) => r.body.kind === "card").length, 0, "no claims card any more");
  // A card posted before 22/12/2026 for the first project: it cannot validate for the new one.
  const row = rows.append(bot, { kind: "card", card: { type: "claims", sectionId: one, where: "cette réponse", total: 1, status: "pending", claims: [{ text: "Plus de 14 000 clients satisfaits.", kinds: ["figure"] }] } as any });
  bots.patch(bot.id, { sectionId: two });
  assert.equal((await proposal.run({ text: "Ancienne marque" }, context(bot))).isError, true);
  assert.throws(() => prompt(bot), /Project changed/);
  assert.equal((await call("a", "POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "validate", index: 0 })).status, 409);
  assert.equal((await call("a", "GET", "/facts" + scope(two))).json.facts.length, 0);
});

test("unauthorised and ambiguous scopes are refused, section deletion does not promote records", async () => {
  for (const route of ["/brand", "/facts", "/design-journal", "/design/systems"]) {
    assert.equal((await call("b", "GET", route + scope(one))).status, 404);
    assert.equal((await call("a", "GET", route + scope(one) + "&sectionId=" + two)).status, 400);
  }
  assert.equal((await call("b", "PUT", "/brand", { sectionId: one, ...kit("Ext", "#111111") })).status, 404);
  assert.equal((await call("a", "POST", "/facts" + scope(one), { text: "Fact", sectionId: two })).status, 400);
  const temp = sections.create(owner.id, "Archive").id;
  await call("a", "PUT", "/brand" + scope(temp), kit("Archive", "#123456"));
  await call("a", "POST", "/facts" + scope(temp), { text: "Archived sample" });
  sections.remove(owner.id, temp);
  assert.equal(q.get("SELECT 1 FROM project_facts WHERE section_id = ?", temp), undefined);
  assert.equal(q.get("SELECT 1 FROM project_brand WHERE section_id = ?", temp), undefined);
  assert.equal((await call("a", "GET", "/brand" + scope(temp))).status, 404);
  assert.equal((await call("a", "GET", "/brand")).json.brand.name, "Unassigned");
});

test("six lookalike tariffs: destination before top five, newer files, competing project, period and product", async () => {
  const project = { kind: "section" as const, id: one };
  const phrase = "Prix DDP pour 1000 sachets Mylar";
  addDoc(owner.id, project, "Applicable", phrase + " 400 €", { validUntil: "2098-12-31", appliesTo: "France, produit=Mylar" });
  for (let n = 0; n < 5; n++) addDoc(owner.id, project, "Tarif " + n, phrase + " 800 €", { validUntil: "2099-12-31", appliesTo: "Belgique" });
  addDoc(owner.id, project, "Futur", phrase, { validFrom: "2098-01-01", market: "FR" });
  addDoc(owner.id, project, "Dépassé", phrase, { validUntil: "2020-12-31", market: "FR" });
  addDoc(owner.id, project, "Hors produit", phrase, { market: "FR", appliesTo: "product=metal" });
  addDoc(owner.id, { kind: "section", id: two }, "Autre marque", phrase, { market: "FR" });
  const hits = searchDocs(a, phrase + " France");
  assert.deepEqual(hits.map((h) => h.doc), ["Applicable"]);
  assert.deepEqual([hits.expired, hits.notYetValid, hits.outsideScope], [1, 1, 6]);
  assert.equal(searchDocs(a, phrase, 5, "fr")[0].market, "FR");
  assert.equal(searchDocs(a, phrase + " 法国")[0].market, "FR");
  assert.equal(searchDocs(a, phrase + " Belgium").length, 5);
  assert.equal(searchDocs(a, phrase).clarify, true);
  assert.equal(searchDocs(a, phrase + " France", 5, "BE").length, 0);
  const search = placeTools.find((t) => t.spec.name === "docs_search")!;
  const out = await search.run({ query: phrase, market: "France" }, context(a));
  assert.match(String(out.content), /400 €/);
  assert.doesNotMatch(String(out.content), /800 €|Autre marque|Hors produit|Futur|Dépassé/);
  assert.match(String((await search.run({ query: phrase }, context(a))).content), /Ask which country/);
  assert.equal(searchDocs(b, phrase + " France")[0].doc, "Autre marque");
  assert.equal(searchDocs(outside, phrase + " France").length, 0);
});

test("document route validates real dates and scope, and persists both market and validity", async () => {
  const doc = { kind: "bot", id: a.id, name: "Essai", text: "Prix DDP", market: "fr", validFrom: "2027-01-01", validUntil: "2027-12-31" };
  for (const patch of [{ validUntil: "2027-02-29" }, { validFrom: "2028-01-01" }, { market: "ZZ" }, { appliesTo: "Belgique" }])
    assert.equal((await call("a", "POST", "/docbase", { ...doc, ...patch })).status, 400);
  assert.equal((await call("b", "POST", "/docbase", doc)).status, 404);
  assert.equal((await call("a", "POST", "/docbase", doc)).status, 200);
  const saved = (await call("a", "GET", "/docbase?kind=bot&id=" + a.id)).json.docs[0];
  assert.deepEqual([saved.market, saved.validFrom, saved.validUntil], ["FR", doc.validFrom, doc.validUntil]);
});

test("bot documents stay in their original project on move and remain removable by their owner", async () => {
  const bot = createBot(one);
  const ownDocs = { kind: "bot" as const, id: bot.id };
  const doc = addDoc(owner.id, ownDocs, "Lueur", "fabrication artisanale", { market: "FR" });
  const matches = (bot: BotRecord) => searchDocs(bot, "fabrication artisanale", 5, "FR").map((h) => h.doc);
  assert.deepEqual(matches(bot), ["Lueur"]);
  for (const sectionId of [two, null]) {
    bots.patch(bot.id, { sectionId });
    assert.deepEqual(matches(bots.byId(bot.id)!), []);
    assert.deepEqual(matches(bot), [], "in-flight request with obsolete project");
  }
  addDoc(owner.id, ownDocs, "Unassigned", "fabrication artisanale");
  assert.deepEqual(matches(bots.byId(bot.id)!), ["Unassigned"]);
  const list = (await call("a", "GET", "/docbase?kind=bot&id=" + bot.id)).json.docs;
  assert.equal(list.find((d: { id: string }) => d.id === doc.id).projectId, one);
  bots.patch(bot.id, { sectionId: one });
  assert.deepEqual(matches(bots.byId(bot.id)!), ["Lueur"]);
  bots.patch(bot.id, { sectionId: two });
  assert.equal((await call("a", "DELETE", "/docbase/" + doc.id)).status, 200);
  bots.patch(bot.id, { sectionId: one });
  assert.deepEqual(matches(bots.byId(bot.id)!), []);
});

test("« Utiliser ici »: the owner alone brings a moved bot's document into its project of today", async () => {
  const bot = createBot(one);
  const doc = addDoc(owner.id, { kind: "bot", id: bot.id }, "Sillage", "fabrication artisanale", { market: "FR" });
  const matches = () => searchDocs(bots.byId(bot.id)!, "fabrication artisanale", 5, "FR").map((h) => h.doc);
  for (const sectionId of [two, null]) {
    bots.patch(bot.id, { sectionId });
    assert.equal((await call("b", "POST", `/docbase/${doc.id}/here`)).status, 404, "never another account");
    assert.deepEqual(matches(), []);
    assert.equal((await call("a", "POST", `/docbase/${doc.id}/here`)).status, 200);
    assert.deepEqual(matches(), ["Sillage"]);
  }
  bots.patch(bot.id, { sectionId: one });
  assert.deepEqual(matches(), [], "it follows the owner's last choice, not the bot");
  const shared = addDoc(owner.id, { kind: "section", id: one }, "Commun", "fabrication artisanale");
  assert.equal((await call("a", "POST", `/docbase/${shared.id}/here`)).status, 404, "a project's own document stays the project's");
});

test("owner export keeps project provenance and excludes the other account", async () => {
  const local = (await call("a", "GET", "/export/data")).json.work;
  const remote = (await call("b", "GET", "/export/data")).json.work;
  for (const list of ["brandKits", "facts", "designJournal"]) {
    assert.ok(local[list].some((row: {section_id: string}) => row.section_id === one));
    assert.deepEqual(remote[list], []);
  }
});

test("an earlier remember request never authorises project sharing by other bots, routines or external content", async () => {
  const agent = createBot(one);
  const tool = placeTools.find((t) => t.spec.name === "project_memory_save")!;
  const text = "Utiliser du papier gaufré";
  rows.append(agent, { kind: "message", role: "user", text: "Retiens pour ce projet : " + text }, 0);
  for (const patch of [{ origin: "routine" }, { origin: "bot" }, { origin: "resume" }, { tainted: true }]) {
    const out = await tool.run({ text }, { ...context(agent), ...patch });
    assert.equal(out.isError, true);
  }
  bots.patch(agent.id, { sectionId: two });
  assert.equal((await tool.run({ text }, context(agent))).isError, true);
  assert.equal(q.get("SELECT 1 FROM team_notes WHERE scope_id = ? AND text = ?", one, text), undefined);
});

test("project notes require explicit project sharing in the user's own latest request", async () => {
  const agent = createBot(two);
  const tool = placeTools.find((t) => t.spec.name === "project_memory_save")!;
  const text = "Utiliser un papier crème";
  for (const prefix of ["Retiens que ", "Ne retiens pas pour ce projet : "]) {
    rows.append(agent, { kind: "message", role: "user", text: prefix + text }, 0);
    assert.equal((await tool.run({ text }, context(agent))).isError, true);
  }
  assert.equal(q.get("SELECT 1 FROM team_notes WHERE scope_id = ? AND text = ?", two, text), undefined);
  for (const [prefix, note] of [["Retiens pour ce projet : ", text], ["Remember for this project: ", "Use cream paper"]]) {
    rows.append(agent, { kind: "message", role: "user", text: prefix + note }, 0);
    assert.match(String((await tool.run({ text: note }, context(agent))).content), /Saved in the memory/);
  }
});

test("what a project holds is known before it is deleted: each kind of content, only the owner's, and an empty project holds nothing", async () => {
  const empty = { brand: false, facts: false, journal: false, instructions: false };
  const id = sections.create(owner.id, "À ranger").id, url = `/sections/${id}/contents`;
  assert.deepEqual((await call("a", "GET", url)).json, empty);
  assert.equal((await call("a", "PATCH", `/sections/${id}`, { instructions: "Toujours vouvoyer" })).status, 200);
  assert.deepEqual((await call("a", "GET", url)).json, { ...empty, instructions: true });
  assert.equal((await call("a", "PUT", "/brand" + scope(id), kit("Brume", "#654321"))).status, 200);
  assert.equal((await call("a", "POST", "/facts", { sectionId: id, text: "Livraison en 48 h", category: "other" })).status, 200);
  assert.equal((await call("a", "POST", "/design-journal" + scope(id), { decision: "Titres en Inter", topic: "fonts" })).status, 200);
  assert.deepEqual((await call("a", "GET", url)).json, { brand: true, facts: true, journal: true, instructions: true });
  assert.equal((await call("b", "GET", url)).status, 404, "someone else's project does not exist");
  assert.equal((await call("a", "DELETE", `/sections/${id}`)).status, 200);
  assert.equal((await call("a", "GET", url)).status, 404);
  for (const table of ["project_brand", "project_facts", "project_design_journal"]) assert.equal(q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE section_id = ?`, id)!.n, 0, "that content does go with the project");
});
