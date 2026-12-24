import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Corrections of the 7/12/2026 audit and of the routine investigation (R1–R3): tool search names, whole-disk searches,
// the routine report language, the stop reasons of a routine, API refusals in the caller's language, a full disk, the
// learning notice without a model, the gem hunt, the « Nouvelle routine » words and the verification e-mail's plural.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-audit-fixes-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
delete process.env.TOOL_SEARCH;
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "SMTP_HOST"]) delete process.env[k];
// A developer machine may hold these: the free OpenRouter models or an Anthropic token would answer instead of the path
// under test (CI has neither).
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[k];

const { api } = await import("../src/routes.js");
const { ComputerDiskFullError } = await import("../src/computerguard.js");
const { toolsForCall, namedInOpening, CORE_TOOLS } = await import("../src/llm/toolsearch.js");
const { wholeDiskScanRefusal } = await import("../src/agent/diskscan.js");
const { routineOpening, routineLanguage, ROUTINE_FRAME } = await import("../src/agent/routineframe.js");
const { triggerMessage } = await import("../src/agent/turn-request.js");
const { openRoutineThread, closeRoutineThread } = await import("../src/agent/routinethread.js");
const { stopReasonText, noteOwnReason } = await import("../src/agent/stopreason.js");
const { learnFailed, resetLearnFails, LEARN_FAIL_NOTICE } = await import("../src/agent/learnfail.js");
const { ownWordsOf } = await import("../src/clientshared/newworkwords.js");
const { workMessage } = await import("../src/newwork.js");
const { MAIL } = await import("../src/publicsignup.js");
const { bots, rows } = await import("../src/store.js");
import type { ChatMessage, ToolSpec } from "../src/llm/types.js";

// A route that throws the "disk full" error, added before the first request (the router is built on first use).
api.get("/test-only/disk-full", () => { throw new ComputerDiskFullError(1385, 3072); });

let cookie = "";
async function call(method: string, url: string, body?: unknown, lang = "") {
  const headers: Record<string, string> = { "content-type": "application/json", cookie };
  if (lang) headers["accept-language"] = lang;
  const res = await api.request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && set.startsWith("sid")) cookie = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}

test("setup: a French account", async () => {
  const r = await call("POST", "/auth/signup", { email: "audit@example.com", password: "password-1", locale: "fr" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  if (!cookie) cookie = (await api.request("/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "audit@example.com", password: "password-1" }) })).headers.get("set-cookie")!.split(";")[0];
});

// ── R1: a deferred tool named exactly in the turn's opening message is sent in full ──────────────────────────────
test("R1: OpenAI-compatible tool search sends a tool named in the opening message, not the others", () => {
  const spec = (name: string): ToolSpec => ({ name, description: `${name} does things.`, inputSchema: { type: "object", properties: {} } });
  const tools = [...CORE_TOOLS].map(spec).concat(["my_computers", "my_computer_screen", "routine_list", "notes"].map(spec));
  assert.ok(tools.length >= 30);
  const msg = (text: string): ChatMessage[] => [{ role: "user", content: [{ type: "text", text }] }];
  const sent = (text: string) => toolsForCall(tools, msg(text)).map((t) => t.name);
  const a = sent("[Your routine \"PC\" is running now.]\nCheck my_computers and report what is on.");
  assert.ok(a.includes("my_computers"), "named exactly: sent in full");
  assert.ok(!a.includes("my_computer_screen"), "a longer name is not a match");
  assert.ok(!a.includes("routine_list"));
  assert.ok(!sent("check my computers").includes("my_computers"), "words, not the exact name: catalog only");
  assert.ok(!sent("xmy_computers").includes("my_computers"), "part of a longer word: no");
  assert.deepEqual([...namedInOpening(tools, msg("use notes please"))], [], "a name without an underscore is never matched");
  // Only the message that opened the turn counts, not tool results later in it.
  const later: ChatMessage[] = [...msg("hello"), { role: "assistant", content: [{ type: "tool_use", id: "1", name: "web_fetch", input: {} }] }, { role: "user", content: [{ type: "tool_result", toolUseId: "1", content: [{ type: "text", text: "my_computers" }] }] }];
  assert.ok(!toolsForCall(tools, later).some((t) => t.name === "my_computers"));
});

test("R1: the routine frame says a tool listed by name is loaded with tool_search, never searched for as a file", () => {
  assert.match(ROUTINE_FRAME, /listed only by name must be loaded with tool_search first; never search the computer's files for a tool/);
});

// ── R2: whole-disk searches are refused, narrowly ─────────────────────────────────────────────────────────────────
test("R2: find / grep -r / rg / du on / are refused with a helpful message; limited or other commands run", () => {
  for (const c of ["find / -name '*my_computers*'", "sudo find / -iname x 2>/dev/null", "grep -rn my_computers /", "grep -R foo / | head", "rg my_computers /", "du -sh /", "cd ~ && find / -type f"])
    assert.match(wholeDiskScanRefusal(c) ?? "", /tool_search[\s\S]*~\/files/, c);
  for (const c of ["find / -maxdepth 2 -name x", "find / -xdev -name x", "find ~/files -name x", "grep -n foo /etc/hosts", "grep foo /", "rg foo ~/files", "rg --max-depth 2 foo /", "du -x /", "du -sh ~/files", "ls /", "echo find /", "cat / 2>&1"])
    assert.equal(wholeDiskScanRefusal(c), null, c);
});

// ── R3: the routine's report language ─────────────────────────────────────────────────────────────────────────────
test("R3: a routine's opening ends with its report language: the conversation's, else the account's", async () => {
  assert.match(routineOpening("Veille", "French"), /Carry it out:\] Write your report in French\.$/);
  assert.match(triggerMessage({ kind: "routine", name: "Veille", text: "Check the news." }, "Spanish"), /Write your report in Spanish\.\nCheck the news\.$/);
  assert.doesNotMatch(triggerMessage({ kind: "routine", name: "Veille", text: "x" }), /Write your report/);
  const b = (await call("POST", "/bots", { name: "Langue" })).json.bot;
  const bot = bots.byId(b.id)!;
  assert.equal(routineLanguage(bot, "de"), "German", "no clear message yet: the account language");
  rows.append(bot, { kind: "message", role: "user", text: "Bonjour, peux-tu vérifier mes ventes de la semaine ?" });
  assert.equal(routineLanguage(bot, "en"), "French", "the user's latest clear message wins");
});

// ── Audit 14: the stop reason of a routine ────────────────────────────────────────────────────────────────────────
test("audit 14: a routine's stop reason is a sentence in the reader's language with a remedy; raw errors go to a technical line", async () => {
  for (const [raw, fr] of [["timed out", /dépassé son temps limite/], ["stalled", /n'avançait plus/], ["stopped", /a été arrêtée/], ["not started", /Réglages → Modèles/],
    ["No model provider is configured. Add ANTHROPIC_API_KEY (or XAI_API_KEY / OPENAI_API_KEY) to .env.", /aucun modèle d'IA n'est branché/], ["429 Too Many Requests: rate limit", /limite d'usage/],
    ["This account has no AI model it may use yet: connect a key or an account in Settings → Models.", /n'a pas encore d'IA .*service gratuit/],
    ["database or disk is full", /serveur n'a plus de place/], ["ENOSPC: no space left on device, write", /^le disque est plein/], ["no space left on device in the bot's computer", /disque de l'ordinateur du bot/],
    ["The t’hing exploded in an unknown way", /erreur inattendue/]] as const) {
    const r = stopReasonText("fr", raw);
    assert.match(r.text, fr, raw);
    assert.ok(!r.text.includes(raw), "never the raw English");
  }
  for (const [raw, whose] of [
    ["the bot's computer disk is full", /disque de l'ordinateur du bot/], ["not enough space on the bot's computer", /disque de l'ordinateur du bot/],
    ["could not create the computer: failed to copy files: /var/lib/docker/overlay2: no space left on device", /serveur n'a plus de place/],
    ["could not wake the computer: mkdir /data/workspaces/b1: permission denied", /^(?!.*disque)/s], ["the computer lost its namespace", /^(?!.*disque)/s],
  ] as const) assert.match(stopReasonText("fr", raw).text, whose, raw);
  assert.equal(stopReasonText("fr", "timed out").detail, "");
  assert.match(stopReasonText("es", "timed out").text, /tiempo límite/);
  assert.match(stopReasonText("en", "stalled").text, /stopped making progress/);
  noteOwnReason("Le site du fournisseur était fermé.");
  assert.deepEqual(stopReasonText("fr", "Le site du fournisseur était fermé."), { text: "Le site du fournisseur était fermé.", detail: "" }, "the bot's own words (routine_fail) as they are");

  const b = (await call("POST", "/bots", { name: "Routinier" })).json.bot;
  const bot = bots.byId(b.id)!;
  const trigger = openRoutineThread(bot.id, { kind: "routine", name: "surveillance-sklubs", text: "x" });
  const thread = (trigger as { thread?: number }).thread!;
  assert.ok(thread > 0);
  closeRoutineThread(bots.byId(bot.id), thread, { said: "", failed: "The model returned 503 Service Unavailable (overloaded)", waiting: false });
  const parent = rows.get(bot.id, bot.generation, thread)!;
  const text = (parent.body as { text: string }).text;
  assert.match(text, /^Routine « surveillance-sklubs » : arrêtée — le modèle d'IA était injoignable ou surchargé\. Relance-la dans quelques minutes\. Ouvre le fil/);
  assert.doesNotMatch(text, /Service Unavailable/);
  const inThread = rows.list(bot.id, bot.generation, 200, undefined, thread).map((r) => JSON.stringify(r.body)).join("\n");
  assert.match(inThread, /Détail technique : The model returned 503 Service Unavailable/, "the raw detail stays in the thread");
});

// ── Audit 16: the learning notice without a model ─────────────────────────────────────────────────────────────────
test("audit 16: learning failures go to the server log, in words, never the raw English nor a notice in the chat", async () => {
  resetLearnFails();
  const b = (await call("POST", "/bots", { name: "Apprenti" })).json.bot;
  const bot = bots.byId(b.id)!;
  const err = new Error("No model provider is configured. Add ANTHROPIC_API_KEY (or XAI_API_KEY / OPENAI_API_KEY) to .env.");
  for (let i = 1; i < LEARN_FAIL_NOTICE; i++) learnFailed(bot, err);
  const logged: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]) => { logged.push(a.join(" ")); };
  try { assert.equal(learnFailed(bot, err), true); } finally { console.warn = warn; }
  assert.equal(rows.list(bot.id, bot.generation, 50).filter((r) => r.body.kind === "notice").length, 0, "nothing in the chat (docs/intelligence/FIN03-CARTES-NON-DEMANDEES.md)");
  assert.match(logged.join("\n"), /no AI model is connected/);
  assert.doesNotMatch(logged.join("\n"), /ANTHROPIC_API_KEY|No model provider/);
});

// ── Audit 3 and 5: API refusals in the caller's language; a full disk said clearly ────────────────────────────────
test("audit 3: a refusal is sent in the caller's language (account, else browser); untranslated ones stay English", async () => {
  const saved = cookie; cookie = "";
  const fr = await call("POST", "/auth/login", { email: "audit@example.com", password: "wrong-password" }, "fr-FR,fr;q=0.9");
  assert.equal(fr.status, 401);
  assert.equal(fr.json.error, "E-mail ou mot de passe incorrect.");
  assert.equal((await call("POST", "/auth/login", { email: "nobody@example.com", password: "x" }, "de-DE")).json.error, "E-Mail oder Passwort falsch.");
  assert.equal((await call("POST", "/auth/login", { email: "nobody@example.com", password: "x" }, "ko-KR")).json.error, "Wrong email or password.");
  assert.equal((await call("POST", "/auth/login", { email: "nobody@example.com", password: "x" }, "ja-JP")).json.error, "メールアドレスかパスワードが違います。");
  const es = (await call("GET", "/bots", undefined, "es")).json.error;
  cookie = saved;
  assert.equal(es, "Inicia sesión.");
  // Signed in: the account's language (French), whatever the browser says.
  const missing = await call("GET", "/routines/nope/runs", undefined, "en-US");
  assert.ok(missing.status === 404, JSON.stringify(missing));
  assert.doesNotMatch(missing.json.error, /does not exist/);
});

test("audit 3: the remaining refusals (a bot without a name, an unknown poll) are translated too", async () => {
  // The account is French: every fail() wording has a French text now (errorsi18n.ts).
  assert.equal((await call("POST", "/bots", { name: "  " })).json.error, "Donne un nom au bot.");
  assert.equal((await call("POST", "/polls/nope/close")).json.error, "Ce sondage n'existe pas.");
});

test("audit 5/30: a computer that cannot start because the disk is full gets a clear message, not « Something went wrong »", async () => {
  const r = await call("GET", "/test-only/disk-full");
  assert.equal(r.status, 507);
  assert.equal(r.json.code, "disk_full");
  assert.match(r.json.error, /^Le disque du serveur est presque plein \(1385 Mo libres ; un ordinateur a besoin d'au moins 3072 Mo\)/);
  assert.match(r.json.error, /Libère de la place/);
});

// ── Audit 37/38: gem hunt ─────────────────────────────────────────────────────────────────────────────────────────
test("audit 37/38: the gem hunt's instruction is in the owner's language and the chat says what was created", async () => {
  const b = (await call("POST", "/bots", { name: "Chercheur" })).json.bot;
  const r = await call("POST", `/bots/${b.id}/gem-hunt`, { timezone: "Europe/Paris", time: "08:40" });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.created, true);
  assert.match(r.json.routine.prompt, /^Chasse aux pépites\. Passe en revue/);
  assert.match(r.json.routine.prompt, /memory_search "gem hunt"/);
  assert.match(r.json.routine.prompt, /stay_quiet/);
  const bot = bots.byId(b.id)!;
  const line = rows.list(bot.id, bot.generation, 50).map((x) => x.body).find((x) => x.kind === "event") as { text: string };
  assert.match(line.text, /^Chasse aux pépites activée : « Chasse aux pépites », .*Pour changer l'heure ou l'arrêter : réglages du bot → Routines\.$/);
  assert.equal((await call("POST", `/bots/${b.id}/gem-hunt`, {})).json.created, false, "found again in French: not created twice");
});

// ── Audit 13: the « Nouvelle routine » words ──────────────────────────────────────────────────────────────────────
test("audit 13: an old « Nouvelle routine » message shows the user's own words; any other text as it is", () => {
  const what = "Chaque lundi, fais le point sur mes ventes";
  assert.equal(ownWordsOf(workMessage("routine", { what, start: "time" })), what);
  assert.equal(ownWordsOf(workMessage("routine", { what, start: "event", does: "warn" })), what);
  assert.equal(ownWordsOf(workMessage("checkin", { what })), what);
  assert.equal(ownWordsOf("Bonjour [New routine"), "Bonjour [New routine");
});

// ── Audit 10: the verification e-mail's plural ────────────────────────────────────────────────────────────────────
test("audit 10: the verification e-mail says « dans l'heure » / « dans les 5 heures », never « heure(s) »", () => {
  assert.match(MAIL.fr("https://x", 5).text, /dans les 5 heures,/);
  assert.match(MAIL.fr("https://x", 1).text, /dans l'heure,/);
  assert.match(MAIL.en("https://x", 1).text, /within 1 hour,/);
  for (const l of ["fr", "en", "es", "de", "it", "pt"] as const) assert.doesNotMatch(MAIL[l]("https://x", 5).text, /\(s\)|\(n\)|\/e\b/, l);
});

test("audit 7 / P14: /me says who owns the server; a voice call says at once that the bot has no model to answer", async () => {
  const me = await call("GET", "/me");
  assert.equal(me.json.serverOwner, true, "the first account owns the server");
  const bot = bots.primary(me.json.user.id)!;
  const voice = await call("GET", `/bots/${bot.id}/voice`);
  assert.equal(voice.status, 200);
  assert.equal(voice.json.noModel, true, "no API key in the test: the demo stand-in cannot answer a call");
  const { noAnsweringModel } = await import("../src/modellabels.js");
  assert.equal(noAnsweringModel({ userId: me.json.user.id, model: "claude-code:opus" }), false, "a subscription counts as a model");
});

test("audit 72: Surveillance's texts write numbers with the reader's thousands separator", async () => {
  const { render } = await import("../src/sentinel/texts.js");
  const fr = render("disk_low", { v: "low", freeMb: 1385, totalMb: 258019, minMb: 2048 }, {}, "fr");
  assert.match(fr.explanation.replace(/\s/g, " "), /1 385 Mo .*258 019 Mo/);
  const en = render("disk_low", { v: "low", freeMb: 1385, totalMb: 258019, minMb: 2048 }, {}, "en");
  assert.match(en.explanation, /1,385 MB free out of 258,019 MB/);
});
