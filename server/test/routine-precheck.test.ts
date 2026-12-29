import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Routines économes (routineprecheck.ts): a pre-check before a scheduled routine wakes the model. « Seulement s'il y a
// du nouveau » (no code) and a script on the bot's own computer (convention: last line `sklubot: rien` → skipped).
// A skipped run is recorded « Sautée : rien à faire — … », with no model call, and counts the tokens a run usually spends.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-precheck-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
delete process.env.MAX_BOTS;

const { api } = await import("../src/routes.js");
const { bots } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { routines, runs } = await import("../src/routines.js");
const { dueRoutine } = await import("../src/scheduler.js");
const { precheckGate, precheckOf, readScript, setPrecheckShell, setScriptAvailable, usualTokens } = await import("../src/routineprecheck.js");

after(() => { setPrecheckShell(null); setScriptAvailable(null); });

const jars: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: jars[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) jars[who] = set.split(";")[0];
  return { status: res.status, json: await res.json().catch(() => null) };
}
const noFingerprint = async () => null;

/** A finished run of the routine from `at` to `at + 60 s`, during which the bot used `tokens` tokens. */
function pastRun(routineId: string, botId: string, userId: string, at: number, tokens: number) {
  const id = runs.start(routineId);
  q.run("UPDATE routine_runs SET at = ?, status = 'done' WHERE id = ?", at, id);
  q.run("INSERT OR REPLACE INTO routine_run_ends (run_id, ended_at) VALUES (?, ?)", id, at + 60_000);
  q.run("INSERT INTO usage (user_id, bot_id, at, model, input_tokens, output_tokens, cached_tokens, cost_usd) VALUES (?, ?, ?, 'test', ?, ?, 0, 0)", userId, botId, at + 1_000, Math.round(tokens * 0.8), tokens - Math.round(tokens * 0.8));
}

test("the script convention: the last non-empty line `sklubot: rien` skips; anything else, an error or a time-out runs", () => {
  assert.equal(readScript({ code: 0, output: "Rien de neuf dans le dossier\nsklubot: rien\n\n", timedOut: false }).skip, true);
  assert.equal(readScript({ code: 0, output: "SKLUBOT : Skip", timedOut: false }).skip, true, "case and spaces do not matter");
  const go = readScript({ code: 0, output: "3 nouveaux fichiers\nsklubot: go", timedOut: false });
  assert.equal(go.skip, false);
  assert.match(go.output!, /3 nouveaux fichiers/, "the output goes to the run");
  assert.equal(readScript({ code: 0, output: "sklubot: rien\nmais encore une ligne", timedOut: false }).skip, false, "only the last line counts");
  assert.equal(readScript({ code: 2, output: "sklubot: rien", timedOut: false }).skip, false, "a failing script never skips");
  assert.equal(readScript({ code: null, output: "sklubot: rien", timedOut: true }).skip, false, "a time-out never skips");
  assert.match(readScript({ code: 1, output: "", timedOut: false }, "fr").why, /code 1 : le passage a lieu/);
});

let botId = "", userId = "", routineId = "";

test("the owner sets it: none by default; a script is refused without a computer per bot; another account cannot see it", async () => {
  await call("POST", "/auth/signup", { email: "eco@example.com", password: "password-123", locale: "fr" });
  await call("POST", "/auth/signup", { email: "other@example.com", password: "password-234", locale: "fr" }, "b");
  botId = (await call("POST", "/bots", { name: "Iris" })).json.bot.id;
  userId = bots.byId(botId)!.userId;
  routineId = routines.create(botId, { name: "Point du matin", prompt: "Fais le point", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" }).id;
  const first = await call("GET", `/routines/${routineId}/precheck`);
  assert.equal(first.status, 200);
  assert.equal(first.json.kind, "none");
  assert.equal(first.json.scriptAvailable, false);
  const script = await call("PUT", `/routines/${routineId}/precheck`, { kind: "script", script: "echo 'sklubot: rien'" });
  assert.equal(script.status, 400);
  assert.match(script.json.error, /ordinateur par bot/);
  assert.equal((await call("PUT", `/routines/${routineId}/precheck`, { kind: "magic" })).status, 400);
  assert.equal((await call("GET", `/routines/${routineId}/precheck`, undefined, "b")).status, 404);
  assert.equal((await call("PUT", `/routines/${routineId}/precheck`, { kind: "new" }, "b")).status, 404);
  const set = await call("PUT", `/routines/${routineId}/precheck`, { kind: "new" });
  assert.equal(set.status, 200);
  assert.equal(set.json.kind, "new");
});

test("« seulement s'il y a du nouveau »: the first run happens; then nothing received → skipped with zero model calls, tokens saved counted; a new email → runs", async () => {
  const r = () => routines.byId(routineId)!;
  assert.deepEqual(await precheckGate(r(), noFingerprint), { run: true }, "no real run yet: the first one happens");
  const t0 = Date.now() - 3 * 3600_000;
  pastRun(routineId, botId, userId, t0 - 3600_000, 2000);
  pastRun(routineId, botId, userId, t0, 1000);
  assert.equal(usualTokens(r()), 1500, "the average of its last finished runs");
  const usageBefore = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage")!.n;
  assert.equal(await dueRoutine(r(), 1_000), "skipped");
  const skipped = runs.list(routineId)[0];
  assert.equal(skipped.status, "skipped");
  assert.equal(skipped.note, "Sautée : rien à faire — aucun nouveau message ni e-mail depuis le dernier passage");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM usage")!.n, usageBefore, "no model call");
  const view = (await call("GET", `/routines/${routineId}/precheck`)).json;
  assert.equal(view.skipped, 1);
  assert.equal(view.savedTokens, 1500);
  // A skipped run is not a real run: what "new" compares with stays the last real run.
  q.run("INSERT INTO inbound_mail (id, bot_id, from_addr, to_addr, subject, text, received_at) VALUES ('mail1', ?, 'client@exemple.fr', 'iris@exemple.fr', 'Commande', 'Bonjour', ?)", botId, Date.now());
  assert.deepEqual(await precheckGate(r(), noFingerprint), { run: true });
  assert.match(precheckOf(routineId).lastResult, /nouveaux messages ou e-mails depuis le dernier passage : 1/);
  // A spam does not count.
  q.run("UPDATE inbound_mail SET status = 'spam' WHERE id = 'mail1'");
  assert.deepEqual(await precheckGate(r(), noFingerprint), { run: false });
  assert.equal(precheckOf(routineId).skipped, 2);
});

test("« … du nouveau » for a routine that reads sources: compares what they show; « Essayer » records nothing", async () => {
  const id = routines.create(botId, { name: "Veille", prompt: "Regarde la page", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC", inputs: [{ kind: "url", url: "https://exemple.fr/prix" }] }).id;
  const r = () => routines.byId(id)!;
  assert.ok(r().rawInputs.length, "the routine reads a page");
  await call("PUT", `/routines/${id}/precheck`, { kind: "new" });
  let page = "v1";
  const fp = async () => page;
  pastRun(id, botId, userId, Date.now() - 3600_000, 500);
  assert.deepEqual(await precheckGate(r(), fp), { run: true }, "nothing seen yet: runs, and remembers what it saw");
  assert.deepEqual(await precheckGate(r(), fp), { run: false }, "same page: skipped");
  page = "v2";
  assert.deepEqual(await precheckGate(r(), fp), { run: true }, "the page changed: runs");
  assert.deepEqual(await precheckGate(r(), async () => null), { run: true }, "a source that cannot be read: runs");
  const n = runs.list(id).length;
  const tried = await call("POST", `/routines/${id}/precheck/try`);
  assert.equal(tried.status, 200);
  assert.equal(typeof tried.json.skip, "boolean");
  assert.equal(runs.list(id).length, n, "trying records no run");
});

test("a script on the bot's own computer: `sklubot: rien` skips; its output otherwise reaches the run; time limit clamped to 120 s", async () => {
  setScriptAvailable(() => true);
  const calls: { botId: string; command: string; timeout: number }[] = [];
  let answer = { code: 0 as number | null, output: "rien\nsklubot: rien", timedOut: false };
  setPrecheckShell(async (b, _u, command, timeout) => { calls.push({ botId: b, command, timeout }); return answer; });
  const id = routines.create(botId, { name: "Dossier", prompt: "Traite les nouveaux fichiers", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" }).id;
  const set = await call("PUT", `/routines/${id}/precheck`, { kind: "script", script: "ls ~/files/entrants | wc -l", timeoutSec: 999 });
  assert.equal(set.status, 200);
  assert.equal(set.json.timeoutSec, 120);
  assert.equal(set.json.scriptAvailable, true);
  assert.equal((await call("PUT", `/routines/${id}/precheck`, { kind: "script", script: "x".repeat(4001) })).status, 400);
  const r = () => routines.byId(id)!;
  assert.deepEqual(await precheckGate(r(), noFingerprint), { run: false });
  assert.deepEqual(calls[0], { botId, command: "ls ~/files/entrants | wc -l", timeout: 120 }, "run on this bot's computer only, with its time limit");
  assert.match(runs.list(id)[0].note, /^Sautée : rien à faire — le script a répondu « sklubot: rien »$/);
  answer = { code: 0, output: "2 fichiers : a.pdf, b.pdf\nsklubot: go", timedOut: false };
  const go = await precheckGate(r(), noFingerprint);
  assert.equal(go.run, true);
  assert.match((go as { output?: string }).output ?? "", /a\.pdf/);
  answer = { code: null, output: "", timedOut: true };
  assert.equal((await precheckGate(r(), noFingerprint)).run, true);
  setPrecheckShell(async () => { throw new Error("computer stopped"); });
  assert.equal((await precheckGate(r(), noFingerprint)).run, true, "a computer that does not answer: the run happens");
  // Without a computer per bot, a saved script never runs here: the run simply happens.
  setScriptAvailable(() => false);
  assert.equal((await precheckGate(r(), noFingerprint)).run, true);
  assert.match(precheckOf(id).lastResult, /ordinateur du bot/);
});

test("a time-based condition remains independent of unchanged messages and source fingerprints", async () => {
  const id = routines.create(botId, { name: "Suivi de délai", prompt: "Vérifie la réponse du fournisseur", trigger: "cron", schedule: "0 9 * * *", timezone: "UTC", inputs: [{ kind: "url", url: "https://example.invalid/prix" }] }).id;
  const r = () => routines.byId(id)!;
  await call("PUT", `/routines/${id}/precheck`, { kind: "new" });
  pastRun(id, botId, userId, Date.now() - 3 * 3600_000, 500);
  let reads = 0;
  const same = async () => { reads++; return "unchanged"; };
  assert.deepEqual(await precheckGate(r(), same), { run: true });
  assert.deepEqual(await precheckGate(r(), same), { run: false }, "ordinary monitor skips unchanged source");
  assert.equal(reads, 2);
  assert.equal((await call("PUT", `/routines/${id}/options`, { condition: "si supplier@example.com n'a pas répondu depuis 3 jours" })).status, 200);
  assert.equal((await call("GET", `/routines/${id}/state-check`)).json.met, true);
  assert.deepEqual(await precheckGate(r(), same), { run: true }, "time advances when sources do not change");
  assert.equal(reads, 2, "the input-only filter does not run");
  assert.equal((await call("GET", `/routines/${id}/state-check`, undefined, "b")).status, 404);
  // A fresh answer makes the time condition false. It is still evaluated independently of the precheck.
  q.run("INSERT INTO inbound_mail (id, bot_id, from_addr, to_addr, subject, text, received_at) VALUES ('timed-mail', ?, 'supplier@example.com', 'iris@exemple.fr', 'Commande', 'Bonjour', ?)", botId, Date.now());
  assert.equal((await call("GET", `/routines/${id}/state-check`)).json.met, false);
  assert.equal(await dueRoutine(r(), Date.now()), "skipped");
});
