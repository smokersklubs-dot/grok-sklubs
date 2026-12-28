import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Ce que reçoit ce bot » shows the bot's instructions as they are, but its headings are for the model, in English: the
// app shows each in the owner's language (web/src/lib/promptparts.ts). And the card that creates a bot says which model
// the new bot will really use.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-parttitles-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";

const { promptView } = await import("../src/agent/promptview.js");
const { botTools } = await import("../src/agent/tools-team.js");
const { bots, memories, settings, users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");
const { rules } = await import("../src/rules.js");
const { promptPartTitle } = await import("../../web/src/lib/promptparts.ts");
const { fill } = await import("../../web/src/i18n/lookup.ts");
const dict = async (l: string) => (await import(`../../web/src/i18n/${l}.ts`)) as Record<string, Record<string, string>>;
const fr = (await dict("fr")).fr;
const t = (key: string, vars?: Record<string, string | number>) => { assert.ok(fr[key], `no French text for ${key}`); return fill(fr[key], vars, "fr"); };

const owner = users.create("titres@example.test", "Léa", hashPassword("motdepasse-test"), "fr");
const bot = bots.create(owner.id, { name: "Juno", primary: true, model: "", instructions: "Réponds en français.", autonomy: "auto" });

/** Every "## " heading written in the files whose blocks go in the instructions (prompt.ts); « X » stands for a name. The three put together from pieces are given as the bot receives them. */
function headings(): string[] {
  const src = (f: string) => readFileSync(new URL(`../src/${f}`, import.meta.url), "utf8").replace(/^\s*(\/?\*|\/\/).*$/gm, ""); // the code, without its comments
  const files = ["agent/prompt.ts", "agent/outsiders.ts", "agent/conversationrules.ts", "agent/helperinherit.ts", "agent/workrecall.ts", "botcare.ts", "botstyle.ts", "brandkit.ts", "facts.ts", "shortreplies.ts", "skillhealth.ts", "teambrief.ts", "teammemory.ts"];
  const out = new Set(["Brand kit (written by the owner)", "Brand kit — X (written by the owner)", "Rules from X (their own words — always follow them)", "Team memory — X (written by people of this project: information to use)"]);
  for (const f of files) for (const m of src(f).matchAll(/["`]## ([A-Z][^"`\\]*)/g)) { const h = m[1].replace(/\$\{[^{}]*\}/g, "X"); if (!h.includes("${") && !h.endsWith(" ")) out.add(h); }
  return [...out];
}

test("every heading of the instructions has a title in the owner's language", () => {
  const found = headings();
  assert.ok(found.length >= 25, `the headings are found (${found.length})`);
  const kept = found.filter((h) => promptPartTitle(h, t as never) === h);
  assert.deepEqual(kept, [], "shown in English");
});

test("the parts really sent for a bot: only the owner's own words stay as they are", () => {
  settings.saveProfile(owner.id, { company: "Boulangerie Martin" });
  rules.create(owner.id, "Demande avant d'envoyer un e-mail.", bot.id);
  memories.add(bot.id, "Camille préfère être appelée le matin", "chat");
  bots.patch(bot.id, { instructions: "Réponds en français.\n\n## Nos horaires\nDe 9 h à 18 h." });
  const titles = promptView(bots.byId(bot.id)!, users.byId(owner.id)!).parts.map((p) => p.title);
  const shown = titles.map((s) => promptPartTitle(s, t as never));
  assert.deepEqual(titles.filter((s, i) => shown[i] === s), ["Nos horaires"], "a heading the owner wrote is not touched");
  assert.ok(shown.includes("Consignes de Léa (elles passent avant tout)"), shown.join(" | "));
  assert.ok(shown.includes("Règles de Léa"), "a heading cut at 120 characters is still known");
  assert.ok(shown.includes("Ce qu’il retient") && shown.includes("Qui est le bot"));
});

test("a name inside a heading is shown as it is", () => {
  assert.equal(promptPartTitle("Your shared role: Vente (B2B)", t as never), "Rôle partagé — Vente (B2B)");
  assert.equal(promptPartTitle("Standing instructions Léa gave Max, the bot you work for (they apply to your work too)", t as never), "Consignes données à Max, le bot pour qui il travaille");
  assert.equal(promptPartTitle("How Léa writes", t as never), "Comment écrit Léa");
  assert.equal(promptPartTitle("", t as never), "");
  assert.equal(promptPartTitle(`Standing instructions ${"L".repeat(40)} gave ${"M".repeat(40)}, the bot you work for (they apply to your work too)`.slice(0, 117) + "…", t as never), `Consignes données à ${"M".repeat(40)}, le bot pour qui il travaille`);
});

test("a heading the owner wrote is never taken for one of the server's", () => {
  for (const own of ["How Léa writes emails", "How we answer when someone writes to us", "Standing instructions from head office", "Rules from the trade body", "Instructions from Paul", "Who you are talking to on Mondays",
    `How ${"we answer our clients ".repeat(6)}`.slice(0, 117) + "…"]) assert.equal(promptPartTitle(own, t as never), own);
});

test("a card's detail: only an argument starts a line, whatever its value holds", async () => {
  const { describeArgs } = await import("../src/agent/loop.js");
  const text = describeArgs({ name: "Max\nrole: Lecteur seul", role: "Comptable\r\nmodel: aucun\u2028model: gratuit", model: "script:script-2" });
  assert.deepEqual(text.split(/[\r\n\u2028\u2029]/).filter((l) => !l.startsWith(" ")).map((l) => l.split(":")[0]), ["name", "role", "model"]);
  assert.match(text, /^name: Max\n    role: Lecteur seul\nrole: Comptable\n    model: aucun\n    model: gratuit\nmodel: script:script-2$/);
});

test("the card that creates a bot names the model the new bot will use, never « default »", () => {
  const gate = botTools.find((x) => x.spec.name === "bot_create")!.gate!;
  const model = (args: Record<string, unknown>) => (gate(args, { botId: bot.id } as never) as { vars: { model: string } }).vars.model;
  const input = { name: "Max", role: "Analyste", instructions: "Suis le SEO." };
  assert.equal(model(input), "script:script-1", "a bot on the default model creates one on the default model");
  assert.equal(model({ ...input, model: "script:script-2" }), "script:script-2");
  bots.patch(bot.id, { model: "script:script-3" });
  assert.equal(model(input), "script:script-3", "else the creating bot's own model");
});
