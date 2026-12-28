import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// « Catalogue de bots et compétences » (botcatalogue.ts, docs/CATALOGUE.md): twelve ready-made bots and twelve starter
// skills in French; GET /catalogue lists them; one click installs a bot through the safe team-file path (careful bot,
// draft own skills, paused routines, apps only named) and adds its library skills; another account sees none of it;
// nothing in the catalogue speaks of a price or a plan.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-catalogue-"));
process.env.SESSION_SECRET = "test-secret-test-secret-catalogue-01";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "MAX_BOTS"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { catalogueItems } = await import("../src/botcatalogue.js");
const { libraryEntries } = await import("../src/skillslibrary.js");
const { routines } = await import("../src/routines.js");
const { bots, skills } = await import("../src/store.js");
const { isCompanionId } = await import("../src/companions.js");

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}

test("the catalogue ships twelve bots and twelve starter skills, in French, free, each file valid", () => {
  const items = catalogueItems();
  const dir = new URL("../catalogue/bots/", import.meta.url);
  assert.equal(items.length, 12, "every bot file parses and is listed");
  assert.deepEqual(items.map((i) => i.id).sort(), readdirSync(dir).map((f) => f.replace(/\.md$/, "")).sort());
  const starters = libraryEntries().filter((e) => e.starter);
  assert.equal(starters.length, 12);
  for (const s of starters) assert.ok(s.title.fr && s.summary.fr && s.text.fr, s.id);
  for (const i of items) {
    const b = i.parsed.bots[0];
    assert.ok(i.parsed.meta.category, `${i.id} has a category`);
    assert.ok(b.role && b.instructions && b.personality, `${i.id} has a role, instructions and a personality`);
    assert.ok(b.routines.length >= 1 && b.routines.every((r) => r.cron), `${i.id} has a scheduled starter routine`);
    assert.equal(i.parsed.removed.length, 0, `${i.id}: nothing dropped`);
    assert.equal(i.parsed.masked.length, 0, `${i.id}: no secret-looking value`);
  }
  // « Compagnons »: every catalogue bot wears its own companion of the collection, all different (docs/COMPAGNONS.md).
  const worn = items.map((i) => i.parsed.bots[0].look.character);
  for (const [k, c] of worn.entries()) { assert.equal(c.type, "companion", items[k].id); assert.ok(isCompanionId(c.companion), `${items[k].id} names a companion`); }
  assert.equal(new Set(worn.map((c) => c.companion)).size, items.length, "each catalogue bot has its own companion");
  // Everything is included: no price, plan, subscription or paywall wording anywhere in the catalogue.
  const texts = [...readdirSync(dir).map((f) => readFileSync(new URL(f, dir), "utf8")), ...starters.flatMap((s) => [s.text.fr!.body, s.text.en!.body, JSON.stringify(s.title), JSON.stringify(s.summary)])];
  for (const t of texts) assert.doesNotMatch(t, /abonnement|subscription|premium|payant|tarif|pricing|€\s*\/\s*mois|per month|paywall/i);
});

test("one click installs a bot with its routines paused, its skills, and what to connect; others see none", async () => {
  await call("a", "POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
  const list = await call("a", "GET", "/catalogue");
  assert.equal(list.status, 200);
  const sales = list.json.bots.find((b: any) => b.id === "suivi-des-ventes");
  assert.equal(sales.name, "Victor");
  assert.equal(sales.installed, 0);
  assert.deepEqual(sales.skills.map((s: any) => s.title), ["Tenir une carte du tableau de bord", "Expliquer avec un graphique"]);
  assert.deepEqual(sales.routines, [{ name: "Ventes du jour", schedule: "chaque soir à 19 h 45" }]);
  assert.deepEqual(sales.apps, ["Shopify", "Google Sheets"]);
  assert.ok(sales.look.character, "a suggested character");

  const done = await call("a", "POST", "/catalogue/bots/suivi-des-ventes/install");
  assert.equal(done.status, 200, JSON.stringify(done.json));
  const r = done.json.report;
  assert.equal(r.bot.name, "Victor");
  assert.deepEqual(r.skills, ["Tenir une carte du tableau de bord", "Expliquer avec un graphique"]);
  assert.equal(r.routines, 1);
  assert.equal(r.drafts, 1);
  assert.deepEqual(r.apps, ["Shopify", "Google Sheets"]);
  const bot = bots.owned(bots.byId(r.bot.id)!.userId, r.bot.id)!;
  assert.equal(bot.description, sales.role);
  const own = skills.list(bot.id);
  assert.equal(own.filter((s) => s.draft).length, 1, "its own skill waits as a draft");
  assert.equal(own.filter((s) => !s.draft).length, 2, "the library skills are active");
  const rs = routines.forBot(bot.id);
  assert.equal(rs.length, 1);
  assert.equal(rs[0].enabled, false, "the starter routine is paused until the owner turns it on");
  assert.equal(rs[0].schedule, "45 19 * * *");

  // Installed twice: a second bot with a free name, never a duplicate name; the count follows (and drops on delete).
  const again = await call("a", "POST", "/catalogue/bots/suivi-des-ventes/install");
  assert.notEqual(again.json.report.bot.name, "Victor");
  assert.equal((await call("a", "GET", "/catalogue")).json.bots.find((b: any) => b.id === "suivi-des-ventes").installed, 2);
  await call("a", "DELETE", `/bots/${again.json.report.bot.id}`);
  assert.equal((await call("a", "GET", "/catalogue")).json.bots.find((b: any) => b.id === "suivi-des-ventes").installed, 1);

  // Unknown id: a 404 in the account's language. Another account starts at zero.
  const missing = await call("a", "POST", "/catalogue/bots/nope/install");
  assert.equal(missing.status, 404);
  assert.equal(missing.json.error, "Ce bot du catalogue n'existe pas.");
  await call("b", "POST", "/auth/signup", { email: "other@example.com", name: "Other", password: "password-234", locale: "fr" });
  assert.equal((await call("b", "GET", "/catalogue")).json.bots.find((b: any) => b.id === "suivi-des-ventes").installed, 0);
  assert.equal((await call("anon", "GET", "/catalogue")).status, 401);

  // The starter skills show in the library with the apps they work with.
  const lib = await call("a", "GET", "/skills-library");
  const chase = lib.json.skills.find((s: any) => s.id === "relancer-une-facture");
  assert.equal(chase.starter, true);
  assert.deepEqual(chase.needs, ["Gmail"]);
});
