import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Plan apprentissage, direction et travail (20/12): the ten workstreams, checked offline with fictitious data.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-appr10-"));
process.env.SESSION_SECRET = "appr10-secret-appr10-secret-appr10-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
for (const k of ["HOSTED_MODE", "DATA_KEYS", "DATA_KEY", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots, users, skills } = await import("../src/store.js");
const { missionTools } = await import("../src/agent/missiontools.js");
const { saveFile } = await import("../src/computer.js");
const { lessonBlock } = await import("../src/agent/workrecall.js");
const { saveRefusal, skillReadOutput } = await import("../src/agent/skilltools.js");
const { MAX_BOT_SKILLS, skillMeta, REVISE_AFTER_FAILURES } = await import("../src/skillhealth.js");
const { botTools, removedLines } = await import("../src/agent/tools-team.js");
const { routines, runs } = await import("../src/routines.js");
const { lastFailureLesson } = await import("../src/scheduler.js");
const h = await import("../eval/history.js");

const jars: Record<string, string> = {};
async function call(who: string, method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
await call("a", "POST", "/auth/signup", { email: "appr-a@example.com", name: "Léa", password: "password-123", locale: "fr" });
await call("b", "POST", "/auth/signup", { email: "appr-b@example.com", name: "Bob", password: "password-123", locale: "fr" });
const A = users.byEmail("appr-a@example.com")!;
const botA = bots.byId((await call("a", "POST", "/bots", { name: "Devis" })).json.bot.id)!;
const ctx = { bot: botA, user: A, depth: 0, signal: AbortSignal.timeout(5000), thread: 0, origin: "user" } as any;
const tool = (n: string) => missionTools.find((t) => t.spec.name === n)!;

test("1 · measure: each run is kept with its commit; two runs compare probe by probe, fixed and broken named", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "appr10-results-"));
  const off = (passed: number, fails: string[]) => ({ total: 4, passed, rate: passed / 4, byArea: {}, byProbe: { recall: { total: 4, passed } }, byLang: {}, failures: fails.map((id) => ({ id, probe: "recall", expect: 1, got: 0 })), ms: 1 });
  const a = { at: "2026-12-20T10:00:00.000Z", commit: "aaa111", offline: off(2, ["X1", "X2"]), live: { measured: false, total: 3 } };
  const b = { at: "2026-12-20T11:00:00.000Z", commit: "bbb222", offline: off(3, ["X2", "X3"].slice(0, 1)), live: { measured: true, total: 3, passed: 2, stable: 1, repeat: 3 } };
  const fa = h.saveRun(dir, a as any), fb = h.saveRun(dir, b as any);
  assert.notEqual(fa, fb);
  const hist = h.readHistory(dir);
  assert.deepEqual(hist.map((l) => l.commit), ["aaa111", "bbb222"]);
  assert.match(h.historyText(hist), /non mesuré/);
  assert.match(h.historyText(hist), /stable 1\/3 sur 3 essais/);
  const c = h.compareRuns(a as any, b as any);
  assert.deepEqual(c.fixed, ["X1"]);
  assert.deepEqual(c.broken, []);
  assert.equal(c.probes[0].delta, 1);
});

test("10 · Grok Bot sheet: verdicts side by side; a blank verdict stays « non noté », never a pass", () => {
  const sheet = 'id,area,lang,prompt,suite (then),grok_reply,grok_pass (1/0),grok_latency_s,notes\nC1,cognitive,fr,"Bonjour, ""test""",,"ok",1,,\nC2,cognitive,fr,x,,,0,,\nC3,memory,fr,y,,,,,\n';
  const run = { live: { measured: true, total: 3, results: [{ id: "C1", ok: true }, { id: "C2", ok: true }, { id: "C3", ok: false }] } };
  const r = h.grokReport(sheet, run as any);
  assert.equal(r.scored, 2);
  assert.equal(r.unscored, 1);
  assert.deepEqual(r.areas.find((x) => x.area === "cognitive"), { area: "cognitive", sklubot: "2/2", grok: "1/2" });
  assert.equal(r.rows.find((x) => x.id === "C3")!.grok, "non noté");
  assert.match(h.grokMarkdown(r, "2026-12-20T00:00:00Z", "abc"), /Aucun raisonnement interne/);
});

test("2-3 · lessons: a proven mission leaves a lesson with its proof, « proposed »; rejected → never shown again; accepted → validated", async () => {
  const m = JSON.parse(String((await tool("mission_create").run({ title: "Devis mylar 2000 pièces", status: "running" }, ctx)).content).replace(/^Mission created.\n/, ""));
  const missing = await tool("mission_update").run({ missionId: m.id, status: "done", link: { kind: "file", ref: "devis/mylar.pdf" } }, ctx);
  assert.equal(missing.isError, true, "an absent file cannot prove the result");
  saveFile(botA.id, "devis/mylar.pdf", "Devis mylar 2000 pièces");
  const done = await tool("mission_update").run({ missionId: m.id, status: "done", link: { kind: "file", ref: "devis/mylar.pdf", label: "Devis envoyé" }, lesson: "Vérifier le prix au mètre avant de calculer le devis mylar." }, ctx);
  assert.equal(done.isError, undefined, String(done.content));
  const list = (await call("a", "GET", `/work-lessons?botId=${botA.id}`)).json.lessons;
  const l = list.find((x: any) => x.goalId === `mission:${m.id}`);
  assert.ok(l, "a lesson was recorded");
  assert.equal(l.status, "proposed");
  assert.equal(l.outcome, "success");
  assert.match(l.proof, /file: Devis envoyé/);
  const shown = lessonBlock(botA, "Peux-tu refaire un devis mylar ?");
  assert.match(shown, /Vérifier le prix au mètre/);
  assert.match(shown, /not validated by the owner yet/);
  // Another account cannot answer it; an unknown status is refused.
  assert.equal((await call("b", "PATCH", `/work-lessons/${l.id}`, { status: "accepted" })).status, 404);
  assert.equal((await call("a", "PATCH", `/work-lessons/${l.id}`, { status: "maybe" })).status, 400);
  assert.equal((await call("a", "PATCH", `/work-lessons/${l.id}`, { status: "accepted" })).json.lesson.status, "accepted");
  assert.match(lessonBlock(botA, "Peux-tu refaire un devis mylar ?"), /validated by the owner/);
  assert.equal((await call("a", "PATCH", `/work-lessons/${l.id}`, { status: "rejected" })).json.lesson.status, "rejected");
  assert.equal(lessonBlock(botA, "Peux-tu refaire un devis mylar ?"), "", "a rejected lesson is never shown to the bot");
  // A failed mission is a lesson too (its reason kept); a mission merely « running » is not.
  const m2 = JSON.parse(String((await tool("mission_create").run({ title: "Relance client fictif", status: "running" }, ctx)).content).replace(/^Mission created.\n/, ""));
  await tool("mission_update").run({ missionId: m2.id, status: "failed", progressNote: "Adresse e-mail invalide" }, ctx);
  const f = (await call("a", "GET", `/work-lessons?botId=${botA.id}`)).json.lessons.find((x: any) => x.goalId === `mission:${m2.id}`);
  assert.equal(f.outcome, "failure");
  assert.match(f.reason, /Adresse e-mail invalide/);
});

test("4 · methods: a bot keeps a small library — past the cap, a new skill is refused, an existing one can still improve", () => {
  const bot = bots.byId(botA.id)!;
  assert.equal(saveRefusal(undefined, "Nouvelle méthode", bot.id), null, "room left");
  for (let i = 0; i < MAX_BOT_SKILLS; i++) skills.create(bot.id, `Méthode ${i}`, "fictive", `Étape ${i}`);
  assert.match(String(saveRefusal(undefined, "Nouvelle méthode", bot.id)), /already have 20 skills/);
  assert.equal(saveRefusal(skills.list(bot.id)[0], "Étape 0 améliorée", bot.id), null);
});

test("5 · revision on failure: after 2 failures since its last version, skill_read asks to rewrite it from those failures", () => {
  const s = skills.list(botA.id)[0];
  assert.ok(s, "a skill exists");
  skillMeta.failed(s.id, "Le site fournisseur a changé d'adresse");
  assert.doesNotMatch(String(skillReadOutput({ ...s, own: true, botName: "Devis" } as any, undefined).content), /failed \d+ times/);
  skillMeta.failed(s.id, "Prix affiché sans TVA");
  const out = String(skillReadOutput({ ...s, own: true, botName: "Devis" } as any, undefined).content);
  assert.match(out, new RegExp(`failed ${REVISE_AFTER_FAILURES} times`));
  assert.match(out, /Prix affiché sans TVA/);
  skillMeta.revised(s.id);
  assert.doesNotMatch(String(skillReadOutput({ ...s, own: true, botName: "Devis" } as any, undefined).content), /failed \d+ times/);
});

test("6 · self_update: removing any line of the instructions asks the owner first; adding does not", async () => {
  bots.patch(botA.id, { instructions: "Toujours vérifier la TVA.\nRépondre en français." });
  assert.deepEqual(removedLines("Toujours vérifier la TVA.\nRépondre en français.", "Répondre  en français.\nÊtre bref."), ["Toujours vérifier la TVA."]);
  const self = botTools.find((t) => t.spec.name === "self_update")!;
  const g = self.gate!({ instructions: "Répondre en français." }, { botId: botA.id, tainted: false } as any) as any;
  assert.equal(g.strict, true);
  assert.equal(g.vars.n, "1");
  assert.match(g.vars.lines, /TVA/);
  assert.equal(self.gate!({ instructions: "Toujours vérifier la TVA.\nRépondre en français.\nÊtre bref." }, { botId: botA.id, tainted: false } as any), null);
});

test("7 · versions: listed newest first and restorable by the owner; the restore is itself kept", async () => {
  const put = await call("a", "PATCH", `/bots/${botA.id}`, { instructions: "Version deux." });
  assert.equal(put.status, 200);
  const list = (await call("a", "GET", `/bots/${botA.id}/revisions`)).json.revisions;
  assert.ok(list.length >= 1);
  assert.deepEqual(list[0].fields, ["instructions"]);
  assert.equal((await call("b", "POST", `/bots/${botA.id}/revisions/${list[0].id}/restore`, {})).status, 404);
  const r = await call("a", "POST", `/bots/${botA.id}/revisions/${list[0].id}/restore`, {});
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(bots.byId(botA.id)!.instructions, "Toujours vérifier la TVA.\nRépondre en français.");
  const after = (await call("a", "GET", `/bots/${botA.id}/revisions`)).json.revisions;
  assert.equal(after.length, list.length + 1, "the text it replaced is kept in turn");
});

test("8 · routines: a scheduled run after a failed one is told why it failed", () => {
  const r = routines.create(botA.id, { name: "Veille prix", prompt: "Relève les prix publics.", trigger: "manual" } as any);
  assert.equal(lastFailureLesson(r.id), "");
  const id = runs.start(r.id);
  runs.finish(id, "error", "Page fournisseur inaccessible (403)");
  assert.match(lastFailureLesson(r.id), /failed: Page fournisseur inaccessible \(403\)/);
  const ok = runs.start(r.id);
  runs.finish(ok, "done", "");
  assert.equal(lastFailureLesson(r.id), "", "a later success clears it");
});

test("9 · « Intelligence et évolution »: one read of lessons, methods and versions, owner only", async () => {
  assert.equal((await call("b", "GET", `/bots/${botA.id}/evolution`)).status, 404);
  const v = (await call("a", "GET", `/bots/${botA.id}/evolution`)).json;
  assert.equal(v.maxSkills, MAX_BOT_SKILLS);
  assert.ok(Array.isArray(v.lessons) && v.lessons.length >= 2);
  assert.ok(v.revisions.length >= 1);
  assert.equal(typeof v.counts.success30, "number");
});
