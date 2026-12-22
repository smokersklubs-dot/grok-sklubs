import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Faits validés » + contrôle des allégations (facts.ts, claimcheck.ts, agent/facttools.ts, factsroutes.ts). Everything
// is offline: the extractor and the matcher are code, the optional model pass gets a fake `ask`. Fictional data only.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-facts-"));
process.env.SESSION_SECRET = "facts-secret-facts-secret-facts-01";
process.env.NO_SCHEDULER = "1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "demo:demo";
delete process.env.HOSTED_MODE;

const { api } = await import("../src/routes.js");
const { builtinTools } = await import("../src/agent/tools.js");
const { afterTool } = await import("../src/agent/loop.js");
const { bots, users, rows } = await import("../src/store.js");
const { extractClaims, checkClaims, looksMarketing, htmlText, anchorsOf, deepClaims, kindsOf } = await import("../src/claimcheck.js");
const { facts, factsBlock, factSettings, checkForUser, FactError } = await import("../src/facts.js");
const { flagClaimsAfterTool, flagClaimsInReply, contentOf } = await import("../src/agent/facttools.js");
const { saveBrandKit } = await import("../src/brandkit.js");
const { runCodeChecks } = await import("../src/chantierchecks.js");
const { saveFile } = await import("../src/computer.js");

let cookie = "";
async function call(method: string, url: string, body?: unknown, jar?: { cookie: string }) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jar ? jar.cookie : cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) { if (jar) jar.cookie = set.split(";")[0]; else cookie = set.split(";")[0]; }
  let json: any = null; const text = await res.text(); try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}
const other = { cookie: "" };
let userId = "";
let otherId = "";

// A fictional roaster: « Café Lumen ».
const POST = `✨ Découvrez notre café certifié bio, torréfié à Lyon. N°1 des ventes en France !
Plus de 10 000 clients satisfaits et une note de 4,8/5. Garantie 2 ans, satisfait ou remboursé.
Ils nous font confiance : Maison Albert, Brûlerie Dupont. Fabriqué en France depuis 1998.
Emballage 100 % recyclable. Ce produit est certifié ISO 9001. Livré en 48 h. #cafe`;

test("setup", async () => {
  assert.equal((await call("POST", "/auth/signup", { email: "facts@example.com", password: "password-1", locale: "fr" })).status, 200);
  userId = users.byEmail("facts@example.com")!.id;
  assert.equal((await call("POST", "/auth/signup", { email: "facts-other@example.com", password: "password-1", locale: "fr" }, other)).status, 200);
  otherId = users.byEmail("facts-other@example.com")!.id;
});

// ── The extractor and the matcher (pure code) ──
test("the extractor finds each kind of commercial claim, as the clause around it", () => {
  const found = extractClaims(POST);
  const by = (k: string) => found.filter((c) => c.kinds.includes(k as never)).map((c) => c.text);
  assert.deepEqual(by("certification"), ["✨ Découvrez notre café certifié bio", "Ce produit est certifié ISO 9001."]);
  assert.deepEqual(by("superlative"), ["N°1 des ventes en France !"]);
  assert.deepEqual(by("figure"), ["Plus de 10 000 clients satisfaits", "une note de 4,8/5.", "Emballage 100 % recyclable."]);
  assert.deepEqual(by("guarantee"), ["Garantie 2 ans", "satisfait ou remboursé."]);
  assert.deepEqual(by("reference"), ["Ils nous font confiance : Maison Albert, Brûlerie Dupont."]);
  assert.deepEqual(by("origin"), ["Fabriqué en France depuis 1998."]);
  assert.deepEqual(by("history"), ["Fabriqué en France depuis 1998."]);
  assert.deepEqual(by("environment"), ["Emballage 100 % recyclable."]);
  assert.ok(!found.some((c) => c.text.includes("48 h")), "a delivery time is not a claim of these kinds");
  // « ce » and « ab » in lower case are words, not labels; in capitals they are.
  assert.deepEqual(kindsOf("ce produit est bon"), []);
  assert.deepEqual(kindsOf("Marquage CE sur chaque lampe"), ["certification"]);
  // English and the other languages of the app.
  assert.deepEqual(extractClaims("The best coffee in town, trusted by Acme Corp. 30-day money-back guarantee.").map((c) => c.kinds), [["superlative"], ["reference"], ["guarantee"]]);
  assert.deepEqual(kindsOf("Der beste Kaffee, zertifiziert"), ["certification", "superlative"]);
});

test("anchors: numbers written plainly, acronyms and proper names, never the brand's own name", () => {
  assert.deepEqual(anchorsOf("Plus de 10 000 clients et 4,8/5"), ["10000", "4.8", "5"]);
  assert.deepEqual(anchorsOf("Café Lumen est certifié ISO 9001 par Bureau Veritas", "Café Lumen").sort(), ["9001", "bureau", "iso", "veritas"]);
});

test("a claim is backed only by a fact that holds its anchors, about a compatible kind, with enough shared words", () => {
  const F = [
    { id: "f1", text: "Café certifié Agriculture Biologique (AB) par Ecocert", category: "certification" as const, source: "certificat n° 2025-118" },
    { id: "f2", text: "Plus de 10 000 clients depuis 2019", category: "figure" as const },
    { id: "f3", text: "Garantie 2 ans sur les moulins", category: "guarantee" as const },
    { id: "f4", text: "Note moyenne 4,8/5 sur 1 200 avis (2026)", category: "figure" as const },
    { id: "f5", text: "98 % des colis livrés en 48 h", category: "figure" as const },
    { id: "f6", text: "Élu meilleur café de Lyon 2025 par un jury local", category: "award" as const },
  ];
  const r = checkClaims(POST, F, "Café Lumen");
  const ok = r.filter((c) => c.supported).map((c) => [c.text, c.factId]);
  assert.deepEqual(ok, [["✨ Découvrez notre café certifié bio", "f1"], ["Plus de 10 000 clients satisfaits", "f2"], ["une note de 4,8/5.", "f4"], ["Garantie 2 ans", "f3"]]);
  assert.equal(r.filter((c) => !c.supported).length, 6);
  // Same number, other meaning: not backed.
  assert.equal(checkClaims("98 % de satisfaction client ! Découvrez notre offre.", F)[0].supported, false);
  // Another number: not backed.
  assert.equal(checkClaims("Garantie 5 ans sur nos moulins", F)[0].supported, false);
  // A superlative backed by an award (compatible kinds) with the same place.
  assert.deepEqual(checkClaims("Le meilleur café de Lyon", F).map((c) => c.factId), ["f6"]);
  assert.equal(checkClaims("Le meilleur café de Paris", F)[0].supported, false);
});

test("marketing or not: cues, hashtags, product-page words, the brand's name; HTML is read as its words", () => {
  assert.equal(looksMarketing(POST), true);
  assert.equal(looksMarketing("Le fichier fait 98 % de la taille d'origine."), false);
  assert.equal(looksMarketing("Voici la fiche produit du moulin."), true);
  assert.equal(looksMarketing("Lumen torréfie chaque semaine.", "Lumen"), true);
  // One emoji is not a cue: a research answer about someone else's repository (« 111 k ⭐ sur GitHub ») is not marketing.
  const research = "Le dépôt contient 3 565 fichiers (version 0.27.4) :\n- Quickstart avec Node 24 + pnpm 10.33\n- 111 k ⭐ sur GitHub, licence Apache-2.0\nQu'est-ce qui vous intéresse ensuite ?";
  assert.equal(looksMarketing(research), false);
  assert.equal(looksMarketing("Tâche terminée ✅"), false);
  // Several different ones still read as a social post.
  assert.equal(looksMarketing("Le moulin Lumen est arrivé 🔥 4,8/5 ⭐ sur 2 000 avis 🚀"), true);
  const html = `<html><head><style>.n1{color:red}</style><script>var best = "n°1";</script></head><body><h1>Café&nbsp;Lumen</h1><p>N&deg;1 en <b>France</b></p></body></html>`;
  const text = htmlText(html);
  assert.ok(!text.includes("color") && !text.includes("var best"));
  assert.deepEqual(extractClaims(html).map((c) => c.text), ["N°1 en France"]);
  assert.match(contentOf({ name: "accueil", html, files: { "style.css": ".x{}" } }), /N°1 en France/);
  assert.doesNotMatch(contentOf({ name: "accueil", html, files: { "style.css": ".hidden-n1{}" } }), /hidden/);
});

test("the optional model pass only adds claims that really are in the text (fake model, never a live one)", async () => {
  const text = "Notre crème est approuvée par les dermatologues. Découvrez-la.";
  const ask = async () => "- approuvée par les dermatologues\n- testée sur 500 personnes\nNONE";
  const extra = await deepClaims(text, ask);
  assert.deepEqual(extra.map((c) => c.text), []); // « approuvée par » is already found by the patterns
  const extra2 = await deepClaims("Notre crème apaise les peaux sensibles dès la première application. Découvrez-la.", async () => "apaise les peaux sensibles dès la première application\ninvented claim not in the text");
  assert.deepEqual(extra2.map((c) => c.text), ["apaise les peaux sensibles dès la première application"]);
});

// ── The base of facts ──
test("the owner's facts are validated at once; a bot only proposes; only validated facts back a claim", () => {
  const bot = bots.create(userId, { name: "Rédac", autonomy: "balanced" });
  const owner = facts.addByOwner(userId, { text: "Garantie 2 ans sur les moulins", category: "guarantee", source: "CGV article 7" });
  assert.equal(owner.status, "validated");
  assert.equal(owner.validatedBy, userId);
  assert.deepEqual(owner.proposedBy, { kind: "owner" });
  const { fact: p, created } = facts.propose(userId, bot, { text: "Café certifié bio par Ecocert", category: "certification", source: "certificat 2025-118" });
  assert.equal(created, true);
  assert.equal(p.status, "proposed");
  assert.equal(p.validatedAt, null);
  assert.deepEqual(p.proposedBy, { kind: "bot", botId: bot.id, botName: "Rédac" });
  assert.equal(facts.propose(userId, bot, { text: "café CERTIFIÉ bio par ecocert" }).created, false, "the same text is not proposed twice");
  assert.equal(checkForUser(userId, "Notre café certifié bio")[0].supported, false, "a proposal backs nothing");
  const v = facts.validate(userId, p.id);
  assert.equal(v.status, "validated");
  assert.equal(checkForUser(userId, "Notre café certifié bio")[0].supported, true);
  const r = facts.retract(userId, p.id);
  assert.equal(r.status, "retracted");
  assert.equal(checkForUser(userId, "Notre café certifié bio")[0].supported, false, "a retracted fact backs nothing");
  // Each account sees only its own facts.
  assert.equal(facts.list(otherId).length, 0);
  assert.throws(() => facts.validate(otherId, p.id), (e: unknown) => e instanceof FactError && e.status === 404);
  assert.throws(() => facts.addByOwner(userId, { text: "x" }), FactError);
  assert.throws(() => facts.addByOwner(userId, { text: "Un fait", category: "nope" }), FactError);
});

test("the instructions: nothing for an account without facts nor brand kit; the rule and the facts otherwise", () => {
  assert.equal(factsBlock(otherId), null);
  saveBrandKit(otherId, { name: "Lumen", colors: { primary: "#1f3a5f", accent: "#0f9d6b", background: "#f7f4f0", text: "#1b1b1b" } });
  assert.match(factsBlock(otherId)!, /no validated facts yet/);
  const block = factsBlock(userId)!;
  assert.match(block, /## Validated facts/);
  assert.match(block, /- Garantie 2 ans sur les moulins \(source: CGV article 7\)/);
  assert.doesNotMatch(block, /Ecocert/, "a retracted fact is not listed");
  factSettings.setCheckClaims(userId, false);
  assert.equal(factsBlock(userId), null, "switched off: nothing");
  factSettings.setCheckClaims(userId, true);
});

// ── In the bot's work ──
test("a content tool's marketing claims are flagged (note for the bot, card for the owner), never removed; plain content is not", () => {
  const bot = bots.create(userId, { name: "Pages pub", autonomy: "balanced" });
  const user = users.byId(userId)!;
  const tools = builtinTools();
  const turn: any = { bot, user, thread: 0, builtin: new Map(tools.map((t) => [t.spec.name, t])), remote: new Map(), hosts: new Set(), appUrls: new Set(), tainted: false };
  const html = `<html><body><h1>Café Lumen</h1><p>Découvrez notre café, n°1 en France. Garantie 2 ans sur les moulins.</p></body></html>`;
  const out = afterTool(turn, { type: "tool_use", id: "t1", name: "page_publish", input: { name: "accueil", title: "Accueil", html } }, { content: "Published at https://example.test/p/abc" });
  assert.equal(typeof out.content, "string");
  assert.match(out.content as string, /^Published at/, "the tool's own result is kept");
  assert.match(out.content as string, /\[Claims check\].*« Découvrez notre café » ?;? ?|\[Claims check\].*n°1 en France/s);
  assert.doesNotMatch(out.content as string, /Garantie 2 ans/, "a validated fact is not flagged");
  const cards = rows.all(bot.id, bot.generation).filter((r) => r.body.kind === "card" && r.body.card.type === "claims");
  assert.equal(cards.length, 1);
  const card = (cards[0].body as any).card;
  assert.equal(card.status, "pending");
  assert.deepEqual(card.claims.map((c: any) => c.text), ["n°1 en France."]);
  assert.match(card.where, /Accueil/);
  // The same claim again in this turn: not flagged twice.
  const again = flagClaimsAfterTool(turn, { type: "tool_use", id: "t2", name: "page_edit", input: { name: "accueil", edits: [{ find: "x", replace: "Découvrez notre café, n°1 en France." }] } }, { content: "Edited" });
  assert.equal(again.content, "Edited");
  // Not marketing, or not a content tool, or a failed call: untouched.
  assert.equal(flagClaimsAfterTool({ ...turn }, { type: "tool_use", id: "t3", name: "file_save", input: { filename: "notes/taille.md", content: "Le fichier fait 98 % de la taille d'origine." } }, { content: "Saved" }).content, "Saved");
  assert.equal(flagClaimsAfterTool({ ...turn }, { type: "tool_use", id: "t4", name: "web_fetch", input: { url: "https://example.test", content: "N°1 en France, découvrez notre offre" } }, { content: "Page" }).content, "Page");
  assert.equal(flagClaimsAfterTool({ ...turn }, { type: "tool_use", id: "t5", name: "page_publish", input: { html } }, { content: "Failed", isError: true }).content, "Failed");
  // A reply that is a post: flagged under the reply.
  flagClaimsInReply({ bot, user, thread: 0, lastText: "Voici ton post :\n\nNotre café est le leader du marché ! Plus de 50 000 clients. #cafe" });
  const all = rows.all(bot.id, bot.generation).filter((r) => r.body.kind === "card" && r.body.card.type === "claims");
  assert.equal(all.length, 2);
  assert.equal((all[1].body as any).card.where, "cette réponse");
  assert.deepEqual((all[1].body as any).card.claims.map((c: any) => c.kinds[0]), ["superlative", "figure"]);
  // Switched off: no card, no note.
  factSettings.setCheckClaims(userId, false);
  const off = flagClaimsAfterTool({ ...turn }, { type: "tool_use", id: "t6", name: "artifact_create", input: { title: "Promo", html: "<p>Découvrez notre offre : la meilleure du marché</p>" } }, { content: "Created" });
  assert.equal(off.content, "Created");
  factSettings.setCheckClaims(userId, true);
});

test("fact_propose proposes (with Validate / Ignore in the conversation), claims_check lists backed and unbacked claims", async () => {
  const bot = bots.create(userId, { name: "Studio", autonomy: "balanced" });
  const user = users.byId(userId)!;
  const tool = (name: string) => builtinTools().find((t) => t.spec.name === name)!;
  const ctx: any = { bot, user, depth: 0, signal: new AbortController().signal, thread: 0 };
  const out = await tool("fact_propose").run({ text: "Torréfié à Lyon depuis 2012", category: "history", source: "Kbis" }, ctx);
  assert.equal(out.isError, undefined);
  assert.match(String(out.content), /Validate and Ignore buttons/);
  const f = facts.list(userId).find((x) => x.text === "Torréfié à Lyon depuis 2012")!;
  assert.equal(f.status, "proposed");
  const notice = rows.all(bot.id, bot.generation).find((r) => r.body.kind === "notice")!;
  assert.deepEqual((notice.body as any).action, { kind: "proposal", target: "fact", id: f.id, sectionId: null, status: "pending" }, "answered in place, never a jump to Réglages");
  assert.match((notice.body as any).text, /Studio propose un fait à valider/);
  // Validated from the conversation (on other proposals: the first one stays pending for the route tests below).
  const proposeAndFind = async (text: string) => {
    await tool("fact_propose").run({ text, category: "award" }, ctx);
    return { row: rows.all(bot.id, bot.generation).filter((r) => r.body.kind === "notice").at(-1)!, fact: facts.list(userId).find((x) => x.text === text)! };
  };
  const a = await proposeAndFind("Prix du meilleur torréfacteur de Lyon 2024");
  assert.deepEqual((a.row.body as any).action, { kind: "proposal", target: "fact", id: a.fact.id, sectionId: null, status: "pending" });
  const url = `/bots/${bot.id}/rows/${a.row.seq}/proposal`;
  assert.equal((await call("POST", url, { choice: "accept" }, other)).status, 404, "not another account's bot");
  assert.equal((await call("POST", url, { choice: "maybe" })).status, 400);
  const ok = await call("POST", url, { choice: "accept" });
  assert.equal(ok.status, 200, JSON.stringify(ok.json));
  assert.equal(ok.json.row.action.status, "accepted");
  assert.equal(facts.byId(userId, a.fact.id)!.status, "validated");
  assert.equal((rows.all(bot.id, bot.generation).find((r) => r.seq === a.row.seq)!.body as any).action.status, "accepted", "kept after a reload");
  assert.equal((await call("POST", url, { choice: "decline" })).status, 409, "a validated fact is never deleted from the card");
  assert.equal(facts.byId(userId, a.fact.id)!.status, "validated");
  facts.remove(userId, a.fact.id);
  // Ignored from the conversation: the proposal is deleted, nothing waits in the list.
  const d = await proposeAndFind("Médaille d'or 2025");
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${d.row.seq}/proposal`, { choice: "decline" })).json.row.action.status, "declined");
  assert.equal(facts.byId(userId, d.fact.id), null);
  const check = await tool("claims_check").run({ text: "Garantie 2 ans sur les moulins. Le leader français du café." }, ctx);
  assert.match(String(check.content), /BACKED « Garantie 2 ans sur les moulins\. »/);
  assert.match(String(check.content), /NOT VALIDATED « Le leader français du café\. »/);
  assert.equal(check.summary, "1/2");
  const deep = await tool("claims_check").run({ text: "Notre offre", deep: true }, ctx);
  assert.match(String(deep.content), /No small model is available/, "no side model: patterns only, no model call");
});

// ── The owner's routes ──
test("routes: list, add, validate, retract, delete, switch, check — each account only its own", async () => {
  const list = await call("GET", "/facts");
  assert.equal(list.status, 200);
  assert.equal(list.json.checkClaims, true);
  const proposed = list.json.facts.find((x: any) => x.status === "proposed");
  assert.ok(proposed, "proposals come first");
  assert.equal(list.json.facts[0].status, "proposed");
  const added = await call("POST", "/facts", { text: "Plus de 10 000 clients depuis 2019", category: "figure", source: "CRM, janvier 2026" });
  assert.equal(added.status, 200);
  assert.equal(added.json.fact.status, "validated");
  assert.equal((await call("POST", "/facts", { text: "a" })).status, 400);
  assert.equal((await call("POST", `/facts/${proposed.id}/validate`, {}, other)).status, 404, "another account cannot validate it");
  const v = await call("POST", `/facts/${proposed.id}/validate`, { source: "Kbis 2012" });
  assert.equal(v.json.fact.status, "validated");
  assert.equal(v.json.fact.source, "Kbis 2012");
  const fix = await call("PUT", `/facts/${proposed.id}`, { text: "Torréfié à Lyon depuis 2012 (atelier de la Croix-Rousse)" });
  assert.equal(fix.json.fact.status, "validated");
  assert.equal((await call("POST", `/facts/${proposed.id}/retract`)).json.fact.status, "retracted");
  assert.equal((await call("DELETE", `/facts/${proposed.id}`)).status, 200);
  assert.equal((await call("DELETE", `/facts/${proposed.id}`)).status, 404);
  const chk = await call("POST", "/facts/check", { text: "Découvrez notre café : plus de 10 000 clients ! N°1 en France." });
  assert.equal(chk.json.marketing, true);
  assert.deepEqual(chk.json.claims.map((c: any) => c.supported), [true, false]);
  assert.equal((await call("PUT", "/facts-settings", { checkClaims: "no" })).status, 400);
  assert.equal((await call("PUT", "/facts-settings", { checkClaims: false })).json.checkClaims, false);
  assert.equal((await call("PUT", "/facts-settings", { checkClaims: true })).json.checkClaims, true);
  assert.equal((await call("GET", "/facts", undefined, other)).json.facts.length, 0);
});

test("the card: the owner validates a claim as a fact (with a source), or dismisses it", async () => {
  const bot = bots.create(userId, { name: "Carte", autonomy: "balanced" });
  flagClaimsInReply({ bot, user: users.byId(userId)!, thread: 0, lastText: "Voici ta légende Instagram : Nos tasses sont 100 % compostables. Élu café de l'année par Gourmet Mag. #cafe" });
  const row = rows.all(bot.id, bot.generation).find((r) => r.body.kind === "card")!;
  const card = (row.body as any).card;
  assert.equal(card.claims.length, 2);
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "validate", index: 0 }, other)).status, 404, "not another account's bot");
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "validate", index: 9 })).status, 400);
  const r = await call("POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "validate", index: 0, text: "Tasses 100 % compostables (norme EN 13432)", source: "fiche fournisseur" });
  assert.equal(r.status, 200);
  assert.equal(r.json.fact.status, "validated");
  assert.equal(r.json.fact.source, "fiche fournisseur");
  assert.equal(r.json.card.claims[0].validated, true);
  assert.equal(r.json.card.status, "pending");
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "dismiss" })).json.card.status, "dismissed");
  assert.equal((await call("POST", `/bots/${bot.id}/rows/${row.seq}/claims`, { action: "dismiss" })).status, 409);
  assert.equal(checkForUser(userId, "Nos tasses sont 100 % compostables")[0].supported, true);
});

test("a chantier check claims_supported passes only when the validated facts back every claim of the deliverable", () => {
  const bot = bots.create(userId, { name: "Chantier", autonomy: "balanced" });
  saveFile(bot.id, "chantiers/ch1/post/post.md", "Découvrez notre café. Plus de 10 000 clients depuis 2019.");
  saveFile(bot.id, "chantiers/ch1/post/autre.md", "Découvrez notre café, le n°1 mondial.");
  const c: any = { id: "ch1", userId };
  const task: any = { key: "post", botId: bot.id, contract: { checks: [] } };
  const plan: any = { tasks: [task] };
  const run = (p: string) => runCodeChecks(c, plan, task, "fr", [{ id: "c1", kind: "claims_supported", label: "allégations", path: p }])[0];
  const good = run("post.md");
  assert.equal(good.pass, true, good.actual);
  const bad = run("autre.md");
  assert.equal(bad.pass, false);
  assert.match(bad.actual, /1 allégation\(s\) sans fait validé : “le n°1 mondial\.”/);
  assert.equal(run("").pass, false, "the folder: one file has an unbacked claim");
});
