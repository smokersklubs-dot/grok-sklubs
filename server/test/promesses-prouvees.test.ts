import assert from "node:assert/strict";
import { closeSync, mkdtempSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Promesses prouvées (idea from anthropics/rattle's requires/ensures, no code taken): a mission lists what must be
// true at the end; the bot cannot mark it done until each promise has a proof that still holds. Fictitious data.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-promises-"));
process.env.SESSION_SECRET = "promises-secret-promises-secret-promises";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots, users } = await import("../src/store.js");
const { missionTools } = await import("../src/agent/missiontools.js");
const { saveFile, openLibraryFile } = await import("../src/computer.js");
const { missionBrief } = await import("../src/missionbrief.js");
const { missionRow } = await import("../src/missionroutes.js");

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
await call("a", "POST", "/auth/signup", { email: "prom-a@example.com", name: "Léa", password: "password-123", locale: "fr" });
await call("b", "POST", "/auth/signup", { email: "prom-b@example.com", name: "Bob", password: "password-123", locale: "fr" });
const A = users.byEmail("prom-a@example.com")!;
const botA = bots.byId((await call("a", "POST", "/bots", { name: "Devis" })).json.bot.id)!;
const ctx = { bot: botA, user: A, depth: 0, signal: AbortSignal.timeout(5000), thread: 0, origin: "user" } as any;
const tool = (n: string) => missionTools.find((t) => t.spec.name === n)!;
const created = (out: { content: unknown }) => JSON.parse(String(out.content).split("\n")[1]);

test("a bot's promises: done is refused until each promise has its own verified proof", async () => {
  const out = await tool("mission_create").run({ title: "Devis fictif 500 sachets", status: "running", promises: ["Le devis PDF existe", "Le tableau des prix existe", "Le devis PDF existe"] }, ctx);
  assert.match(String(out.content), /Promises to prove:[\s\S]*to prove\] #\d+ Le devis PDF existe/);
  const m = created(out);
  const detail = (await call("a", "GET", `/missions/${m.id}`)).json.mission;
  assert.equal(detail.promises.length, 2, "a duplicate promise is not added twice");
  const [p1, p2] = detail.promises;
  assert.equal(p1.author, "bot");

  saveFile(botA.id, "devis/fictif.pdf", "Devis fictif 500 sachets");
  const refused = await tool("mission_update").run({ missionId: m.id, status: "done", link: { kind: "file", ref: "devis/fictif.pdf" } }, ctx);
  assert.equal(refused.isError, true, "a general proof does not keep the promises");
  assert.match(String(refused.content), /2 promise\(s\) have no proof/);

  const absent = await tool("mission_update").run({ missionId: m.id, keep: { promiseId: p2.id, kind: "file", ref: "devis/absent.csv" } }, ctx);
  assert.equal(absent.isError, true, "a proof that does not exist keeps nothing");
  const kept = await tool("mission_update").run({ missionId: m.id, keep: { promiseId: p1.id, kind: "file", ref: "devis/fictif.pdf", label: "Devis PDF" } }, ctx);
  assert.equal(kept.isError, undefined, String(kept.content));
  assert.match(String(kept.content), /\[kept\] #\d+ Le devis PDF existe/);

  const still = await tool("mission_update").run({ missionId: m.id, status: "done" }, ctx);
  assert.equal(still.isError, true);
  assert.match(String(still.content), /1 promise\(s\)[\s\S]*Le tableau des prix existe/);

  saveFile(botA.id, "devis/prix.csv", "taille;prix\n10x15;0,12");
  const done = await tool("mission_update").run({ missionId: m.id, keep: { promiseId: p2.id, kind: "file", ref: "devis/prix.csv" }, status: "done" }, ctx);
  assert.equal(done.isError, undefined, String(done.content));
  assert.equal(missionRow(m.id)!.status, "done");
  const after = (await call("a", "GET", `/missions/${m.id}`)).json.mission;
  assert.ok(after.promises.every((p: any) => p.kept && p.proof), "every promise shows its proof to the owner");
  const removeKept = await call("a", "DELETE", `/missions/${m.id}/promises/${p1.id}`);
  assert.equal(removeKept.status, 409, "a kept promise stays with its proof");
});

test("a proof deleted after being attached no longer counts: re-checked at closure", async () => {
  const m = created(await tool("mission_create").run({ title: "Fiche produit fictive", status: "running", promises: ["La fiche existe"] }, ctx));
  const pid = (await call("a", "GET", `/missions/${m.id}`)).json.mission.promises[0].id;
  saveFile(botA.id, "fiches/a.txt", "Fiche fictive");
  assert.equal((await tool("mission_update").run({ missionId: m.id, keep: { promiseId: pid, kind: "file", ref: "fiches/a.txt" } }, ctx)).isError, undefined);
  const f = openLibraryFile(botA.id, "fiches/a.txt");
  closeSync(f.fd);
  unlinkSync(f.full);
  const brief = missionBrief(missionRow(m.id)!, A.id);
  const state = await tool("mission_update").run({ missionId: m.id }, ctx);
  for (const text of [brief, String(state.content)]) {
    assert.match(text, /previous proof unavailable/);
    assert.doesNotMatch(text, /\[kept\]|fiches\/a.txt/);
  }
  const shown = (await call("a", "GET", `/missions/${m.id}`)).json.mission.promises[0];
  assert.equal(shown.kept, false, "the owner sees it is no longer proven");
  const r = await tool("mission_update").run({ missionId: m.id, status: "done" }, ctx);
  assert.equal(r.isError, true);
  assert.match(String(r.content), /La fiche existe/);
  saveFile(botA.id, "fiches/b.txt", "Preuve actualisée");
  const keep = { promiseId: pid, kind: "file", ref: "fiches/b.txt" };
  assert.equal((await tool("mission_update").run({ missionId:m.id, keep, helpers:[], status:"done" },ctx)).isError,true);
  assert.equal((await tool("mission_update").run({ missionId:m.id, keep, status:"done" },ctx)).isError,undefined);
  assert.equal((await tool("mission_update").run({ missionId:m.id, keep },ctx)).isError,true);
});

test("owner's promises: written at creation or later, shown in the bot's brief, removable while not kept, private", async () => {
  const res = await call("a", "POST", "/missions", { title: "Catalogue fictif", botId: botA.id, promises: ["Le catalogue PDF existe"] });
  assert.equal(res.status, 201);
  const id = res.json.mission.id;
  assert.equal(res.json.mission.promises[0].author, "user");
  const add = await call("a", "POST", `/missions/${id}/promises`, { text: "Les prix sont dans le tableau" });
  assert.equal(add.status, 200);
  assert.equal(add.json.mission.promises.length, 2);
  assert.equal((await call("a", "POST", `/missions/${id}/promises`, { text: "  " })).status, 400);
  const brief = missionBrief(missionRow(id)!, A.id);
  assert.match(brief, /Promises to prove[\s\S]*Le catalogue PDF existe[\s\S]*Les prix sont dans le tableau/);
  assert.equal((await call("b", "POST", `/missions/${id}/promises`, { text: "intrus" })).status, 404, "another account cannot add a promise");
  assert.equal((await call("b", "DELETE", `/missions/${id}/promises/${add.json.mission.promises[1].id}`)).status, 404);
  const del = await call("a", "DELETE", `/missions/${id}/promises/${add.json.mission.promises[1].id}`);
  assert.equal(del.status, 200);
  assert.equal(del.json.mission.promises.length, 1);
  assert.equal((await call("a", "DELETE", `/missions/${id}/promises/999999`)).status, 404);
  for (let i = 0; i < 12; i++) await call("a", "POST", `/missions/${id}/promises`, { text: `Promesse ${i}` });
  assert.equal((await call("a", "GET", `/missions/${id}`)).json.mission.promises.length, 10, "at most 10 promises");
  assert.equal((await call("a", "POST", `/missions/${id}/promises`, { text: "Une de trop" })).status, 409);
});

test("a mission without promises behaves as before: one verified proof is enough", async () => {
  const m = created(await tool("mission_create").run({ title: "Sans promesse", status: "running" }, ctx));
  saveFile(botA.id, "divers/note.txt", "Note fictive");
  const r = await tool("mission_update").run({ missionId: m.id, status: "done", link: { kind: "file", ref: "divers/note.txt" } }, ctx);
  assert.equal(r.isError, undefined, String(r.content));
  assert.doesNotMatch(String(r.content), /Promises/);
});
