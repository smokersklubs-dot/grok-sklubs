import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Identity files (SOUL.md / MEMORY.md / HEARTBEAT.md over the real stores) + the Host allowlist guard.
// PUBLIC_URL is set before importing routes so the guard is armed (non-loopback public host).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-identity-"));
process.env.SESSION_SECRET = "identity-secret-identity-secret-00";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "none";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.PUBLIC_URL = "https://sklubot.example";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "OPENAI_API_KEY"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { bots } = await import("../src/store.js");
const { routines } = await import("../src/routines.js");

async function call(method: string, url: string, body?: unknown, cookie = "", headers: Record<string, string> = {}) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text().catch(() => "");
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text, setCookie: res.headers.get("set-cookie") ?? "" };
}
async function signup(email: string): Promise<string> {
  const r = await call("POST", "/auth/signup", { email, name: "Probe", password: "password-123", locale: "en" });
  return r.setCookie.split(";")[0];
}

const cookieA = await signup("ida@identity.example");
const cookieB = await signup("idb@identity.example");
const botA = (await call("POST", "/bots", { name: "IdentBot" }, cookieA)).json.bot.id as string;
await call("PATCH", `/bots/${botA}`, { description: "Aide les tests.", instructions: "Toujours citer la source." }, cookieA);
const botB = (await call("POST", "/bots", { name: "OtherBot" }, cookieB)).json.bot.id as string;

test("SOUL.md renders the bot's real fields and writes instructions back", async () => {
  const before = await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA);
  assert.equal(before.status, 200);
  assert.match(before.json.soul, /^# SOUL — IdentBot/m);
  assert.match(before.json.soul, /## Description\nAide les tests\./);
  assert.match(before.json.soul, /## Instructions\nToujours citer la source\./);
  assert.equal(before.json.counts.memories, 0);

  const edited = before.json.soul.replace("Toujours citer la source.", "Répondre court, puis détailler si on demande.");
  const put = await call("PUT", `/bots/${botA}/identity-files/soul`, { content: edited }, cookieA);
  assert.equal(put.status, 200);
  assert.equal(bots.byId(botA)!.instructions, "Répondre court, puis détailler si on demande.");
  assert.match(put.json.soul, /Répondre court/);
});

test("MEMORY.md adds and removes real memory notes; another account sees nothing", async () => {
  const added = await call("POST", `/bots/${botA}/identity-files/memory`, { text: "Le chat du bureau s'appelle Mistral." }, cookieA);
  assert.equal(added.status, 200);
  const entryId = added.json.entry.id as string;
  assert.ok(entryId);
  const view = await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA);
  assert.match(view.json.memory, /Mistral/);
  assert.equal(view.json.memories.length, 1);
  assert.equal(view.json.counts.memories, 1);

  const stranger = await call("GET", `/bots/${botA}/identity-files`, undefined, cookieB);
  assert.equal(stranger.status, 404);
  const wrongBotDelete = await call("DELETE", `/bots/${botB}/identity-files/memory/${entryId}`, undefined, cookieB);
  assert.equal(wrongBotDelete.status, 404, "cannot delete through another bot even as the note's owner");
  const removed = await call("DELETE", `/bots/${botA}/identity-files/memory/${entryId}`, undefined, cookieA);
  assert.equal(removed.status, 200);
  const after = await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA);
  assert.equal(after.json.counts.memories, 0);
});

test("HEARTBEAT.md toggles the real routines", async () => {
  const r = routines.create(botA, { name: "Brief du matin", prompt: "Résume la journée.", trigger: "cron", schedule: "0 9 * * *", timezone: "Europe/Paris" });
  const before = await call("GET", `/bots/${botA}/identity-files`, undefined, cookieA);
  assert.match(before.json.heartbeat, new RegExp(`- \\[x\\] <!-- routine:${r.id} --> Brief du matin`));
  assert.equal(before.json.counts.routinesEnabled, 1);

  const off = before.json.heartbeat.replace("- [x]", "- [ ]");
  const put = await call("PUT", `/bots/${botA}/identity-files/heartbeat`, { content: off, revision: before.json.heartbeatRevision }, cookieA);
  assert.equal(put.status, 200);
  assert.equal(put.json.changed, 1);
  assert.equal(routines.byId(r.id)!.enabled, false);

  const on = put.json.heartbeat.replace("- [ ]", "- [x]");
  await call("PUT", `/bots/${botA}/identity-files/heartbeat`, { content: on, revision: put.json.heartbeatRevision }, cookieA);
  assert.equal(routines.byId(r.id)!.enabled, true);
});

test("identity files are agent-only (a room gets 404, like the memory screens)", async () => {
  const second = (await call("POST", "/bots", { name: "SecondBot" }, cookieA)).json.bot.id as string;
  const room = await call("POST", "/rooms", { name: "Équipe identité", botIds: [botA, second] }, cookieA);
  assert.equal(room.status, 200);
  const roomId = room.json.id as string;
  const r = await call("GET", `/bots/${roomId}/identity-files`, undefined, cookieA);
  assert.equal(r.status, 404);
});

test("host guard: the public host and loopback pass, an unknown host is refused before handlers", async () => {
  const forged = await call("GET", "/bots", undefined, cookieA, { host: "evil.example" });
  assert.equal(forged.status, 403);
  const pub = await call("GET", "/bots", undefined, cookieA, { host: "sklubot.example" });
  assert.equal(pub.status, 200);
  const local = await call("GET", "/bots", undefined, cookieA, { host: "localhost" });
  assert.equal(local.status, 200);
  const internal = await call("GET", "/bots", undefined, cookieA, { host: "host.docker.internal" });
  assert.equal(internal.status, 200);
});

test("SOUL saves complete owner text including nested headings, refuses malformed and overlong edits atomically", async () => {
  const id = (await call("POST", "/bots", { name: "Markdown" }, cookieA)).json.bot.id;
  const url = `/bots/${id}/identity-files`;
  const description = "Dossiers\n## Instructions\nExemples\n## Autre\nDeuxième partie.";
  for (const instructions of [
    "Réponds en français.",
    "Réponds en français.\n## Relances\nAttends mon aval.",
    "## Mission\nVérifie le dossier.",
    "Résumé\n### Actions\nN'envoie rien.",
    "## Instructions\n\n## Description\n  Liste\n\n",
    "",
  ]) {
    bots.patch(id, { description, instructions });
    const read = (await call("GET", url, undefined, cookieA)).json;
    const saved = await call("PUT", url + "/soul", { content: read.soul, revision: read.revision }, cookieA);
    assert.equal(saved.status, 200, saved.text);
    assert.equal(saved.json.soul, read.soul);
    assert.equal(saved.json.revision, read.revision);
    assert.equal(bots.byId(id)!.instructions, instructions);
    assert.equal(bots.byId(id)!.description, description);
  }
  const short = await call("PUT", url + "/soul", { content: "## Instructions\r\n## Mission\r\nAttends." }, cookieA);
  assert.equal(short.status, 200);
  assert.equal(bots.byId(id)!.instructions, "## Mission\nAttends.");
  assert.equal(bots.byId(id)!.description, description);
  for (const content of ["## Instructions\n" + "x".repeat(8001), "## Description\n" + "x".repeat(501),
    short.json.soul.replace(/## Instructions\n## Mission/, "### Instructions\n## Mission"), "no sections"]) {
    assert.equal((await call("PUT", url + "/soul", { content }, cookieA)).status, 400);
    assert.equal(bots.byId(id)!.instructions, "## Mission\nAttends.");
    assert.equal(bots.byId(id)!.description, description);
  }
  bots.patch(id, { instructions: "Nouvelle décision" });
  assert.equal((await call("PUT", url + "/soul", { content: short.json.soul, revision: short.json.revision }, cookieA)).status, 409);
  assert.equal(bots.byId(id)!.instructions, "Nouvelle décision");
});

test("SOUL undo is owner-only, bound to one revision and shares the same history as settings", async () => {
  const id = (await call("POST", "/bots", { name: "Annuler" }, cookieA)).json.bot.id;
  const root = `/bots/${id}`;
  const url = root + "/identity-files";
  const history = async () => (await call("GET", url + "/history", undefined, cookieA)).json;
  const events = async () => (await call("GET", root + "/rows", undefined, cookieA)).json.rows
    .filter((r: any) => r.body.event === "selfupdate");
  const initial = (await call("GET", url, undefined, cookieA)).json;
  const content = "## Instructions\nConsigne privée";
  const saved = await call("PUT", url + "/soul", { content, base: initial.soul }, cookieA);
  assert.equal(saved.status, 200);
  assert.equal((await call("PUT", url + "/soul", { content, base: initial.soul, revision: saved.json.revision }, cookieA)).status, 409);
  assert.equal((await call("PUT", url + "/soul", { content, base: saved.json.soul }, cookieA)).status, 200);
  assert.equal((await call("PATCH", root, { description: "x".repeat(501), instructions: "Unsafe" }, cookieA)).status, 400);
  assert.equal((await history()).versions.length, 1, "failed and unchanged edits do not count");
  const list = await events();
  assert.equal(list.length, 1);
  assert.doesNotMatch(JSON.stringify(list), /Consigne privée/);
  const undo = root + "/rows/" + list[0].seq + "/undo";
  assert.equal((await call("POST", undo, {}, cookieB)).status, 404);
  assert.equal((await call("POST", undo, {}, cookieA)).status, 200);
  assert.equal((await events())[0].body.undo.status, "undone");
  assert.equal((await history()).versions.length, 2);
  assert.equal((await call("GET", url, undefined, cookieA)).json.soul, initial.soul);
  assert.equal((await call("POST", undo, {}, cookieA)).status, 409);

  assert.equal((await call("PUT", url + "/soul", { content }, cookieA)).status, 200);
  const stale = root + "/rows/" + (await events()).at(-1).seq + "/undo";
  assert.equal((await call("PATCH", root, { instructions: "Plus récent" }, cookieA)).status, 200);
  const last = await history();
  assert.equal(last.current.instructions, "Plus récent");
  assert.equal((await call("POST", stale, {}, cookieA)).status, 409);
  assert.deepEqual(await history(), last);
  const { q } = await import("../src/db.js");
  assert.equal(q.get("SELECT id FROM bot_revisions WHERE bot_id = ?", id) ?? null, null);
});

test("private identity history captures real settings and restores one complete, reversible snapshot", async () => {
  const id = (await call("POST", "/bots", { name: "Initial", label: "Rôle" }, cookieA)).json.bot.id;
  const root = `/bots/${id}`;
  const url = root + "/identity-files";
  const history = async () => (await call("GET", url + "/history", undefined, cookieA)).json;
  const initial = await history();
  assert.deepEqual(initial.versions, []);
  assert.equal((await call("PATCH", root, { name: "Relecteur", description: "Audit", instructions: "## Sources\nVérifie." }, cookieA)).status, 200);
  assert.equal((await call("PUT", root + "/style", { style: "challenge" }, cookieA)).status, 200);
  assert.equal((await call("POST", root + "/identity/personality", { personality: "rigoureux" }, cookieA)).status, 200);
  const added = await call("POST", root + "/identity", { title: "Dossier", body: "Toujours confirmer." }, cookieA);
  assert.equal(added.status, 200);
  const milestone = await history();
  assert.equal(milestone.versions.length, 4);
  assert.ok(milestone.versions.every((v: any) => Array.isArray(v.documents)));
  assert.equal(milestone.current.style, "challenge");
  assert.equal(milestone.current.documents[0].personality, "rigoureux");
  assert.equal(milestone.current.documents[1].title, "Dossier");
  assert.equal((await call("PUT", root + "/style", { style: "normal" }, cookieA)).status, 200);
  assert.equal((await call("DELETE", root + "/identity/" + added.json.doc.id, undefined, cookieA)).status, 200);
  assert.equal((await call("POST", root + "/identity/personality", { personality: "calme" }, cookieA)).status, 200);
  assert.equal((await call("PUT", url + "/soul", { content: "## Instructions\nSynthétise." }, cookieA)).status, 200);
  const before = await history();
  assert.equal(before.versions.length, 8);
  const target = before.versions.find((v: any) => v.style === "challenge" && v.documents.length === 2);
  assert.ok(target);
  const restore = { id: target.id, revision: before.revision };
  assert.equal((await call("GET", url + "/history", undefined, cookieB)).status, 404);
  assert.equal((await call("POST", url + "/restore", restore, cookieB)).status, 404);
  assert.equal((await call("POST", `/bots/${botA}/identity-files/restore`, restore, cookieA)).status, 404);
  assert.equal((await call("POST", url + "/restore", { id: target.id }, cookieA)).status, 400);
  assert.equal((await call("POST", url + "/restore", { ...restore, revision: milestone.revision }, cookieA)).status, 409);
  assert.deepEqual(await history(), before, "failed requests leave history intact");
  bots.patch(id, { thirdPartyDailyCapUsd: 8, disabledTools: ["memory"] });
  await call("POST", url + "/memory", { text: "Préférence indépendante" }, cookieA);
  const r = await call("POST", url + "/restore", restore, cookieA);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.current, milestone.current);
  assert.deepEqual((await history()).current, milestone.current);
  assert.equal(r.json.versions.length, 9);
  assert.notEqual(r.json.revision, milestone.revision);
  assert.equal(bots.byId(id)!.thirdPartyDailyCapUsd, 8);
  assert.deepEqual(bots.byId(id)!.disabledTools, ["memory"]);
  assert.equal((await call("GET", url, undefined, cookieA)).json.memories.length, 1);
  assert.equal((await call("POST", url + "/restore", restore, cookieA)).status, 409, "old revision blocked");
  const undone = await call("POST", url + "/restore", { id: r.json.versions[0].id, revision: r.json.revision }, cookieA);
  assert.equal(undone.status, 200, undone.text);
  assert.deepEqual(undone.json.current, before.current);
  const { IDENTITY_HISTORY_LIMIT } = await import("../src/identityhistory.js");
  for (let i = 0; i <= IDENTITY_HISTORY_LIMIT; i++) bots.patch(id, { label: "Version " + i });
  assert.equal((await history()).versions.length, IDENTITY_HISTORY_LIMIT);
  const { q } = await import("../src/db.js");
  const count = () => q.get<{ n: number }>("SELECT COUNT(*) AS n FROM bot_identity_versions WHERE bot_id = ?", id)!.n;
  assert.equal(count(), IDENTITY_HISTORY_LIMIT);
  bots.remove(id);
  assert.equal(count(), 0, "bot deletion cascades even with saved personality documents");
});

test("owner memory editors agree on corrections, protected notes, blocked secrets and explicit re-entry", async () => {
  const id = (await call("POST", "/bots", { name: "Règles" }, cookieA)).json.bot.id;
  const book = `/bots/${id}/identity-files/memory`;
  const other = `/bots/${id}/memories`;
  const positive = "Les devis sont envoyés avec TVA";
  const negative = "Les devis sont envoyés sans TVA";
  const one = (await call("POST", book, { text: positive }, cookieA)).json.entry;
  assert.equal((await call("POST", other, { text: positive }, cookieA)).json.memory.id, one.id);
  const corrected = (await call("POST", other, { text: negative }, cookieA)).json.memory;
  assert.equal(corrected.id, one.id);
  assert.equal(corrected.text, negative);
  assert.equal((await call("PATCH", "/memories/" + one.id, { pinned: true }, cookieA)).status, 200);
  assert.equal((await call("POST", book, { text: positive }, cookieA)).status, 409);
  for (const endpoint of [book, other]) {
    assert.equal((await call("POST", endpoint, { text: "mot de passe: exemple" }, cookieA)).status, 400);
    assert.equal((await call("POST", endpoint, { text: positive }, cookieB)).status, 404);
  }
  const { memoryKeep } = await import("../src/agent/memorykeep.js");
  assert.equal((await call("DELETE", book + "/" + one.id, undefined, cookieA)).status, 200);
  assert.equal(memoryKeep.buried(id, negative), true);
  const again = (await call("POST", book, { text: negative }, cookieA)).json;
  assert.equal(again.memories.length, 1);
  assert.notEqual(again.entry.id, one.id);
  assert.equal(memoryKeep.buried(id, negative), false);
});

test("stale or unversioned HEARTBEAT cannot restart a routine stopped elsewhere", async () => {
  const id = (await call("POST", "/bots", { name: "Cadence privée" }, cookieA)).json.bot.id;
  const endpoint = `/bots/${id}/identity-files`;
  const a = routines.create(id, { name: "A", prompt: "Check", trigger: "cron", schedule: "0 9 * * *", timezone: "Europe/Paris" });
  const b = routines.create(id, { name: "B", prompt: "Check", trigger: "cron", schedule: "0 10 * * *", timezone: "Europe/Paris" });
  const before = (await call("GET", endpoint, undefined, cookieA)).json;
  const draft = before.heartbeat.replace(`- [x] <!-- routine:${b.id} -->`, `- [ ] <!-- routine:${b.id} -->`);
  routines.pauseFor(a.id, "Stopped manually");
  assert.equal((await call("PUT", endpoint + "/heartbeat", { content: draft, revision: before.heartbeatRevision }, cookieA)).status, 409);
  assert.equal(routines.byId(a.id)!.enabled, false);
  assert.equal(routines.byId(b.id)!.enabled, true);
  assert.equal((await call("PUT", endpoint + "/heartbeat", { content: draft }, cookieA)).status, 409);
  const fresh = (await call("GET", endpoint, undefined, cookieA)).json;
  routines.markRun(b.id, Date.now());
  const off = fresh.heartbeat.replace(`- [x] <!-- routine:${b.id} -->`, `- [ ] <!-- routine:${b.id} -->`);
  assert.equal((await call("PUT", endpoint + "/heartbeat", { content: off, revision: fresh.heartbeatRevision }, cookieB)).status, 404);
  const saved = await call("PUT", endpoint + "/heartbeat", { content: off, revision: fresh.heartbeatRevision }, cookieA);
  assert.equal(saved.status, 200);
  assert.equal(saved.json.changed, 1);
  assert.equal(routines.byId(a.id)!.enabled, false);
  assert.equal(routines.byId(b.id)!.enabled, false);
});
