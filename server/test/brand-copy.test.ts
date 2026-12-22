import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

// The brand kit, facts and design journal of an account written before projects had their own: the owner is asked once
// which existing projects take them over. Fictitious accounts and brands only.
const dir = mkdtempSync(path.join(tmpdir(), "brand-copy-"));
process.env.DATA_DIR = dir;
Object.assign(process.env, { SESSION_SECRET: "brand-copy-test-secret-no-provider", NO_SCHEDULER: "1", OPEN_SIGNUP: "1", EMAIL_VERIFICATION: "0", DEFAULT_MODEL: "demo:demo", MAX_BOTS: "0" });
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];
const { api } = await import("../src/routes.js");
const { bots, users, sections } = await import("../src/store.js");
const { db } = await import("../src/db.js");
const { brandBlock } = await import("../src/brandkit.js");
const { facts } = await import("../src/facts.js");
const { designJournal } = await import("../src/designjournal.js");
process.once("exit", () => { db.close(); rmSync(dir, { recursive: true, force: true }); });

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookie = res.headers.get("set-cookie");
  if (cookie) jars[who] = cookie.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) as any };
}
async function account(who: string) {
  assert.equal((await call(who, "POST", "/auth/signup", { email: `copy-${who}@example.com`, password: "example-secret-123", locale: "fr" })).status, 200);
  return users.byEmail(`copy-${who}@example.com`)!;
}
const project = (userId: string, name: string) => {
  const id = sections.create(userId, name).id;
  bots.patch(bots.create(userId, { name: "Bot " + name }).id, { sectionId: id });
  return id;
};
const kit = (name: string) => ({ name, logo: "", fonts: { heading: "", body: "" }, tone: "Chaleureux", avoid: "", colors: { accent: "#0f9d6b", primary: "#222222", text: "#000000", background: "#ffffff" } });
const asked = async (who: string) => !!(await call(who, "GET", "/me")).json.user.brandCopy;

test("asked once after the update, the account's brand is copied only into the chosen, still empty projects", async () => {
  const owner = await account("a");
  assert.equal(await asked("a"), false, "nothing to take over");
  await call("a", "PUT", "/brand", kit("Lueur"));
  await call("a", "POST", "/facts", { text: "Garantie 3 ans", category: "guarantee", source: "Conditions" });
  facts.propose(owner.id, { id: bots.create(owner.id, { name: "Seul" }).id, name: "Seul" }, { text: "Fondée en 2011" });
  await call("a", "POST", "/design-journal", { decision: "Accent vert", topic: "colors" });
  assert.equal(await asked("a"), false, "no project yet");
  const chosen = project(owner.id, "Boutique"), other = project(owner.id, "Autre marque"), filled = project(owner.id, "Atoll");
  sections.create(owner.id, "Vide");
  await call("a", "PUT", `/brand?sectionId=${filled}`, kit("Atoll"));
  assert.equal(brandBlock(owner.id, chosen), null, "a project never reads another brand by itself");
  assert.equal(await asked("a"), true);
  const offer = (await call("a", "GET", "/brand/copy")).json;
  assert.deepEqual(offer, { kit: true, facts: 2, journal: 1, sections: [{ id: chosen, name: "Boutique" }, { id: other, name: "Autre marque" }] });

  const done = await call("a", "POST", "/brand/copy", { sectionIds: [chosen] });
  assert.equal(done.status, 200);
  assert.deepEqual([done.json.copied, done.json.full], [1, false]);
  assert.match(brandBlock(owner.id, chosen)!, /Lueur/);
  assert.deepEqual(facts.list(owner.id, chosen).map((f) => [f.text, f.status, f.source]), [["Fondée en 2011", "proposed", ""], ["Garantie 3 ans", "validated", "Conditions"]]);
  assert.deepEqual(designJournal.list(owner.id, chosen).map((d) => d.decision), ["Accent vert"]);
  assert.equal(brandBlock(owner.id, other), null, "a project that was not chosen stays empty");
  assert.match(brandBlock(owner.id, filled)!, /Atoll/);
  assert.equal(facts.list(owner.id).length, 2, "the account keeps its own");
  assert.equal(await asked("a"), false, "never asked again");
  assert.deepEqual((await call("a", "GET", "/brand/copy")).json.sections, [{ id: other, name: "Autre marque" }], "still possible from the settings");
  // A copy is independent: changing the account's brand later does not change the project.
  await call("a", "PUT", "/brand", kit("Lueur bis"));
  assert.doesNotMatch(brandBlock(owner.id, chosen)!, /bis/);
});

test("a filled project, another account's project or an unknown one is refused and nothing is written", async () => {
  const owner = users.byEmail("copy-a@example.com")!;
  const list = sections.list(owner.id);
  const filled = list.find((s) => s.name === "Atoll")!.id, other = list.find((s) => s.name === "Autre marque")!.id;
  await account("b");
  await call("b", "PUT", "/brand", kit("Ailleurs"));
  for (const [who, ids, status] of [["a", [other, filled], 409], ["b", [other], 404], ["a", [other, "nope"], 404], ["a", "x", 400]] as const)
    assert.equal((await call(who, "POST", "/brand/copy", { sectionIds: ids })).status, status, JSON.stringify(ids));
  assert.equal(brandBlock(owner.id, other), null);
  assert.match(brandBlock(owner.id, filled)!, /Atoll/);
});

test("answering no is remembered; what does not fit the account's limits is left out and said", async () => {
  const owner = await account("c");
  await call("c", "PUT", "/brand", kit("Lueur"));
  for (let i = 0; i < 40; i++) designJournal.add(owner.id, { topic: "other", decision: "Choix " + i }, { kind: "user" });
  const id = project(owner.id, "Boutique");
  assert.equal(await asked("c"), true);
  const no = await call("c", "POST", "/brand/copy", { sectionIds: [] });
  assert.deepEqual([no.status, no.json.copied], [200, 0]);
  assert.equal(await asked("c"), false);
  assert.equal(brandBlock(owner.id, id), null);
  const part = await call("c", "POST", "/brand/copy", { sectionIds: [id] });
  assert.deepEqual([part.json.copied, part.json.full], [1, true], "40 more decisions would pass the 60 of the account");
  assert.match(brandBlock(owner.id, id)!, /Lueur/);
  assert.equal(designJournal.list(owner.id, id).length, 0);
});
