import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

// Channels and routines batch: Markdown → Telegram HTML / Slack mrkdwn with a plain fallback, live reply, forum topics,
// contacts and locations, « Renvoyer », status signs, Slack « Tester la connexion », routine result destination and
// « lire et préparer seulement », routine checklist, unattended stalls, model-failing skip, message burst and queue cap.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-chan-routines-"));
process.env.SESSION_SECRET = "chan-routines-secret-chan-routines-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.DEFAULT_MODEL = "script:script-1";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.TELEGRAM_RETRY_MS = "20";
process.env.ALLOW_PRIVATE_FETCH = "1";
process.env.STALL_NOTICE_MIN = "0.005"; // 0.3 s
process.env.FIRST_REPLY_RESCUE_SEC = "0";
for (const k of ["ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "HOSTED_MODE", "DATA_KEYS", "DATA_KEY"]) delete process.env[k];
// A developer machine may hold these: the free OpenRouter models or an Anthropic token would answer instead of the path
// under test (CI has neither).
for (const k of ["OPENROUTER_API_KEY", "ANTHROPIC_AUTH_TOKEN"]) delete process.env[k];

// ── A fake Telegram and a fake Slack ─────────────────────────────────────────────────────────────────────────────
const sent: { method: string; body: any }[] = [];
const updates: any[] = [];
let plan: { status: number; body: any }[] = [];
let updateId = 1, messageId = 100;
let slackScopes = "chat:write,im:history,im:write,users:read,files:read,files:write,app_mentions:read,channels:read";
const local = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString();
  res.setHeader("content-type", "application/json");
  const sl = /^\/api\/([\w.]+)$/.exec(url.pathname);
  if (sl) {
    if (sl[1] === "auth.test") { res.setHeader("x-oauth-scopes", slackScopes); return res.end(JSON.stringify(String(req.headers.authorization).includes("xoxb-revoked") ? { ok: false, error: "token_revoked" } : { ok: true, team: "Équipe" })); }
    if (sl[1] === "apps.connections.open") return res.end(JSON.stringify({ ok: true, url: "wss://example.invalid/x" }));
    return res.end(JSON.stringify({ ok: true }));
  }
  const tg = /^\/bot([^/]+)\/(\w+)$/.exec(url.pathname);
  if (!tg) { res.statusCode = 404; res.end("{}"); return; }
  const body = raw && String(req.headers["content-type"]).includes("json") ? JSON.parse(raw) : {};
  const ok = (result: unknown) => res.end(JSON.stringify({ ok: true, result }));
  if (tg[2] === "getUpdates") {
    for (let i = 0; i < 15 && !updates.some((u) => u.update_id >= body.offset); i++) await new Promise((r) => setTimeout(r, 20));
    return ok(updates.filter((u) => u.update_id >= body.offset));
  }
  sent.push({ method: tg[2], body });
  if (tg[2] === "getMe") return ok({ id: 1, is_bot: true, username: "batch_test_bot" });
  const p = (tg[2] === "sendMessage" || tg[2] === "editMessageText") ? plan.shift() : undefined;
  if (p) { res.statusCode = p.status; return res.end(JSON.stringify(p.body)); }
  return ok({ message_id: ++messageId });
});
await new Promise<void>((r) => local.listen(0, "127.0.0.1", () => r()));
const base = `http://127.0.0.1:${(local.address() as { port: number }).port}`;
process.env.TELEGRAM_API_URL = base;
process.env.SLACK_API_URL = base;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { telegram } = await import("../src/telegram.js");
const { bots, rows } = await import("../src/store.js");
const { toTelegramHtml, toSlackMrkdwn, markdownImages, plainText } = await import("../src/chatformat.js");
const { sharedText, liveRow, armLive, takeLive, LIVE_MIN_CHARS } = await import("../src/telegramout.js");
const { stateFromRow } = await import("../src/channelstatus.js");
const { failedEntry } = await import("../src/channelresend.js");
const { channelStore } = await import("../src/channelstore.js");
const { testSlack } = await import("../src/slacktest.js");
const { routines, runs } = await import("../src/routines.js");
const { fireRoutine } = await import("../src/scheduler.js");
const { readOnlyBlock, deliveryOf } = await import("../src/routinedelivery.js");
const { irreversibility } = await import("../src/agent/irreversible.js");
const { checklistParts, readStatuses, lastChecklist } = await import("../src/agent/routinechecklist.js");
const { watchTurn, endWatch, watchTool, watchProgress, TurnStalled, resetAutoStalls } = await import("../src/agent/watch.js");
const { skipForFailingModel, skipForDemoModel, resetModelGuard } = await import("../src/routinemodelguard.js");
const { noteProviderFailure, resetFailureState } = await import("../src/agent/failures.js");
const { holdForBurst } = await import("../src/agent/chatburst.js");
const { steer, discardSteering, STEER_MAX } = await import("../src/agent/steering.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";

let reply = (_req: TurnRequest) => "D'accord.";
const seen: TurnRequest[] = [];
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    seen.push(req);
    return { content: [{ type: "text", text: reply(req) }], stopReason: "end", model: "script-1", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});
const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: cookies.a ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set) cookies.a = set.split(";")[0];
  return { status: res.status, json: (await res.json().catch(() => null)) as any };
}
async function until<T>(fn: () => T | Promise<T>, what: string, ms = 8000): Promise<NonNullable<T>> {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v as NonNullable<T>; if (Date.now() > end) throw new Error(`timed out waiting for ${what}`); await new Promise((r) => setTimeout(r, 25)); }
}
after(() => { telegram.stopAll(); local.closeAllConnections(); local.close(); });

await call("POST", "/auth/signup", { email: "owner@example.com", name: "Owner", password: "password-123", locale: "fr" });
const botId = (await call("GET", "/bots")).json.bots[0].id;
const bot = () => bots.byId(botId)!;
const status = await telegram.connect(bot(), "123:abc");
telegram.start();
const push = (u: Record<string, unknown>) => updates.push({ update_id: updateId++, ...u });
push({ message: { message_id: 1, text: `/start ${status.linkCode}`, chat: { id: 42, type: "private" }, from: { id: 42, first_name: "Owner" } } });
await until(() => bot().telegramChatId === "42", "linked");
const allRows = () => rows.list(botId, bot().generation, 400);

// ── Formatting ───────────────────────────────────────────────────────────────────────────────────────────────────
test("Markdown → Telegram HTML: escaped first, marks after; snake_case, 2*3 and code stay as they are", () => {
  assert.equal(toTelegramHtml("**Gras** et *ital* <script> & co"), "<b>Gras</b> et <i>ital</i> &lt;script&gt; &amp; co");
  assert.equal(toTelegramHtml("# Titre\n- un\n- deux"), "<b>Titre</b>\n• un\n• deux");
  assert.equal(toTelegramHtml("a snake_case_name and 2*3*4"), "a snake_case_name and 2*3*4");
  assert.equal(toTelegramHtml("voir [ici](https://ex.com/a_b?x=1&y=2)"), 'voir <a href="https://ex.com/a_b?x=1&amp;y=2">ici</a>');
  assert.equal(toTelegramHtml("[x](javascript:alert(1))"), "[x](javascript:alert(1))", "only http(s), mailto and tg links");
  assert.equal(toTelegramHtml("`a<b` et ```js\nif (a < b) {}\n```"), '<code>a&lt;b</code> et <pre><code class="language-js">if (a &lt; b) {}</code></pre>');
  assert.equal(toTelegramHtml("> cité"), "<blockquote>cité</blockquote>");
  assert.equal(plainText("**Gras** [ici](https://ex.com)"), "Gras ici (https://ex.com)");
});

test("Markdown → Slack mrkdwn: *bold*, _italic_, ~strike~, <url|label>, & < > escaped", () => {
  assert.equal(toSlackMrkdwn("**Gras** et *ital* et ~~barré~~"), "*Gras* et _ital_ et ~barré~");
  assert.equal(toSlackMrkdwn("[lien](https://ex.com/?a=1&b=2) <b>"), "<https://ex.com/?a=1&amp;b=2|lien> &lt;b&gt;");
  assert.equal(toSlackMrkdwn("## Titre"), "*Titre*");
});

test("Markdown images are taken out for the services (public https only), the alt text stays", () => {
  const r = markdownImages("Voici ![un chat](https://img.example.com/c.png) et ![local](http://127.0.0.1/x.png)");
  assert.deepEqual(r.images, [{ alt: "un chat", url: "https://img.example.com/c.png" }]);
  assert.equal(r.text, "Voici [un chat] et ![local](http://127.0.0.1/x.png)");
});

test("Telegram: a Markdown reply goes with parse_mode HTML; refused formatting falls back to plain text; images go as photos", async () => {
  const { send } = await import("../src/telegram.js");
  sent.length = 0;
  await send(bot(), "**Bonjour** ![chat](https://img.example.com/c.png)");
  // Find this reply by its words: a message still going out from an earlier test may land in `sent` too.
  const m = sent.find((s) => s.method === "sendMessage" && /Bonjour/.test(String(s.body.text)))!;
  assert.equal(m.body.parse_mode, "HTML");
  assert.equal(m.body.text, "<b>Bonjour</b> [chat]");
  assert.deepEqual(sent.filter((s) => s.method === "sendPhoto").map((s) => s.body.photo), ["https://img.example.com/c.png"]);
  sent.length = 0;
  plan = [{ status: 400, body: { ok: false, error_code: 400, description: "Bad Request: can't parse entities: unexpected end tag" } }];
  const ids = await send(bot(), "**Bonjour** toi");
  assert.equal(ids.length, 1, "delivered");
  const tries = sent.filter((s) => s.method === "sendMessage" && /Bonjour/.test(String(s.body.text)));
  assert.equal(tries.length, 2);
  assert.equal(tries[1].body.parse_mode, undefined);
  assert.equal(tries[1].body.text, "Bonjour toi");
  sent.length = 0;
  await send(bot(), "Pas de mise en forme ici.");
  const plain = sent.find((s) => s.method === "sendMessage" && s.body.text === "Pas de mise en forme ici.");
  assert.ok(plain, "sent");
  assert.equal(plain!.body.parse_mode, undefined, "plain words go as before");
});

test("Telegram: shared contacts and locations become a message for the bot", async () => {
  assert.equal(sharedText({ contact: { phone_number: "+33600000000", first_name: "Léa", last_name: "Martin" } }, "fr"), "📇 Contact partagé : Léa Martin, +33600000000");
  assert.match(sharedText({ location: { latitude: 48.8566, longitude: 2.3522 } }, "en")!, /^📍 Location shared: 48\.8566, 2\.3522 https:\/\/www\.openstreetmap\.org\/\?mlat=48\.8566&mlon=2\.3522/);
  assert.equal(sharedText({}, "fr"), null);
  push({ message: { message_id: 30, chat: { id: 42, type: "private" }, from: { id: 42 }, location: { latitude: 45.75, longitude: 4.85 } } });
  await until(() => allRows().find((r) => r.body.kind === "message" && r.body.role === "user" && /Position partagée : 45\.75, 4\.85/.test(r.body.text)), "location row");
});

test("status signs on the owner's Telegram message: 👀 then 👌 when the reply is there", async () => {
  sent.length = 0;
  push({ message: { message_id: 31, text: "Fais le point", chat: { id: 42, type: "private" }, from: { id: 42 } } });
  await until(() => sent.find((s) => s.method === "setMessageReaction" && s.body.message_id === 31 && s.body.reaction[0].emoji === "👀"), "working sign");
  await until(() => sent.find((s) => s.method === "setMessageReaction" && s.body.message_id === 31 && s.body.reaction[0].emoji === "👌"), "done sign");
  const fail = { seq: 9, generation: 1, thread: 0, body: { kind: "notice", tone: "error", text: "x" } } as any;
  assert.equal(stateFromRow(fail, "fr"), "failed");
  assert.equal(stateFromRow({ ...fail, body: { kind: "notice", tone: "info", text: "Arrêté." } } as any, "fr"), "stopped");
  assert.equal(stateFromRow({ ...fail, body: { kind: "message", role: "assistant", text: "…", streaming: true } } as any, "fr"), null);
});

test("Telegram forum topic: the group reply goes back to the topic it came from", async () => {
  const { groups } = await import("../src/channelgroups.js");
  sent.length = 0;
  const g = { message_id: 50, message_thread_id: 7, is_topic_message: true, text: "@batch_test_bot bonjour", chat: { id: -100123, type: "supergroup", title: "Forum" }, from: { id: 42, first_name: "Owner" }, entities: [{ type: "mention", offset: 0, length: 15 }] };
  push({ message: g });
  const grp = await until(() => groups.list(botId).find((x) => x.chatId === "-100123"), "group noted");
  await call("PUT", `/bots/${botId}/channel-groups/${grp.id}`, { status: "allowed" });
  const okStatus = groups.list(botId).find((x) => x.chatId === "-100123")!.status;
  if (okStatus !== "allowed") q.run("UPDATE channel_groups SET status = 'allowed' WHERE id = ?", grp.id);
  push({ message: { ...g, message_id: 51 } });
  const out = await until(() => sent.find((s) => s.method === "sendMessage" && s.body.chat_id === "-100123" && s.body.reply_parameters?.message_id === 51), "group reply");
  assert.equal(out.body.message_thread_id, 7);
});

test("live reply: the message shows while the bot writes, edited at most every LIVE_EDIT_MS, then becomes the final reply", async () => {
  const calls: { method: string; body: any }[] = [];
  const fake = async <T>(_t: string, method: string, body?: Record<string, unknown>) => { calls.push({ method, body }); return { message_id: 900 } as T; };
  const b = { id: "bot-live-x", userId: "user-live-x" };
  armLive(b, fake, "tok", "42");
  const row = (text: string) => ({ seq: 5, generation: 1, thread: 0, body: { kind: "message", role: "assistant", text, streaming: true } }) as any;
  liveRow(b.id, row("court"));
  assert.equal(calls.length, 0, "a short start is not shown");
  const long = "x".repeat(LIVE_MIN_CHARS + 5);
  liveRow(b.id, row(long));
  await until(() => calls.length === 1, "first live message");
  assert.equal(calls[0].method, "sendMessage");
  liveRow(b.id, row(long + " suite"));
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(calls.length, 1, "no edit before LIVE_EDIT_MS");
  await until(() => calls.length === 2, "edit after the wait", 4000);
  assert.equal(calls[1].method, "editMessageText");
  assert.equal(calls[1].body.message_id, 900);
  assert.equal(await takeLive(b.id, "42"), 900);
  assert.equal(await takeLive(b.id, "42"), null, "taken once");
});

test("« Renvoyer »: a failed Telegram send keeps the parts not delivered; one notice; the button sends them again", async () => {
  const { send } = await import("../src/telegram.js");
  plan = [{ status: 403, body: { ok: false, error_code: 403, description: "Forbidden: bot was blocked by the user" } }];
  assert.deepEqual(await send(bot(), "Réponse perdue"), []);
  const notice = await until(() => [...allRows()].reverse().find((r) => r.body.kind === "notice" && r.body.action?.kind === "resend"), "resend notice");
  const action = (notice.body as any).action;
  assert.equal(action.status, "pending");
  assert.equal(failedEntry(action.resendId)!.text, "Réponse perdue");
  plan = Array.from({ length: 3 }, () => ({ status: 500, body: { ok: false, description: "Internal" } }));
  await send(bot(), "Deuxième");
  assert.equal(allRows().filter((r) => r.body.kind === "notice" && r.body.action?.kind === "resend").length, 1, "no second notice");
  assert.equal(failedEntry(action.resendId)!.text, "Réponse perdue\n\nDeuxième");
  sent.length = 0;
  const r = await call("POST", `/bots/${botId}/resend/${action.resendId}`);
  assert.equal(r.status, 200);
  assert.ok(sent.some((s) => s.method === "sendMessage" && /Réponse perdue/.test(s.body.text)));
  assert.equal((rows.get(botId, notice.generation, notice.seq)!.body as any).action.status, "done");
  const again = await call("POST", `/bots/${botId}/resend/${action.resendId}`);
  assert.equal(again.status, 409);
  assert.equal(again.json.error, "Ce message a déjà été renvoyé.");
  assert.equal((await call("POST", `/bots/${botId}/resend/rsd_nope`)).status, 409);
});

test("Slack « Tester la connexion » names the missing scope in plain French", async () => {
  assert.match((await call("POST", `/bots/${botId}/channels/slack/test`)).json.message, /Slack n'est pas encore connecté/);
  channelStore.set(botId, "slack", { botToken: "xoxb-fake-for-tests-000", appToken: "xapp-fake-for-tests-000" }, { team: "Équipe", teamId: "T1", botUserId: "UBOT", botUser: "bot", ownerId: null, ownerDm: null, linkCode: "X", error: null });
  const r = (await call("POST", `/bots/${botId}/channels/slack/test`)).json;
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing.filter((m: any) => !m.optional).map((m: any) => m.scope), ["reactions:write"]);
  assert.match(r.message, /reactions:write \(mettre les petits signes d'état sur tes messages\)/);
  assert.match(r.message, /OAuth & Permissions → Bot Token Scopes/);
  slackScopes += ",reactions:write";
  const ok = await testSlack(botId, "fr");
  assert.equal(ok.ok, true);
  assert.match(ok.message, /^Tout marche/);
  channelStore.set(botId, "slack", { botToken: "xoxb-revoked-fake-000", appToken: "xapp-fake-for-tests-000" }, { team: "Équipe" } as any);
  assert.match((await testSlack(botId, "fr")).message, /n'accepte plus le jeton du bot/);
  channelStore.remove(botId, "slack");
});

// ── Routines ─────────────────────────────────────────────────────────────────────────────────────────────────────
const mkRoutine = (name: string, prompt: string) => routines.create(botId, { name, prompt, trigger: "cron", schedule: "0 9 * * *", timezone: "UTC" });
const runEnd = (id: string) => until(() => runs.list(id).find((x) => x.status !== "running"), "run end");

test("routine destination « file »: the result is written in the bot's library; the run_ok event carries the result", async () => {
  const { onInternalEvent } = await import("../src/internalevents.js");
  const events: any[] = [];
  onInternalEvent((e) => events.push(e));
  const r = mkRoutine("Résumé du jour", "Fais le résumé du jour.");
  reply = () => "Le résumé complet du jour, avec tous les détails qui dépassent largement deux cents caractères. ".repeat(4);
  const put = await call("PUT", `/routines/${r.id}/delivery`, { dest: "file" });
  assert.equal(put.status, 200);
  assert.equal(put.json.dest, "file");
  assert.equal((await call("PUT", `/routines/${r.id}/delivery`, { dest: "slack" })).status, 400, "Slack is not linked");
  assert.equal((await call("PUT", `/routines/${r.id}/delivery`, { dest: "nowhere-at-all" })).status, 400);
  fireRoutine(routines.byId(r.id)!);
  await runEnd(r.id);
  const ev = await until(() => events.find((e) => e.type === "routine.run_ok" && e.subjectId === r.id), "run_ok event");
  assert.ok(String(ev.data.result).length > 300, "the full result, not the 200-character note");
  await until(() => q.get("SELECT 1 FROM routine_runs WHERE routine_id = ?", r.id), "run row");
  const found = await until(() => {
    const walk = (d: string): string[] => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])) : []);
    return walk(process.env.DATA_DIR!).find((f) => /routines[\\/]Resume-du-jour-.*\.md$/.test(f));
  }, "result file");
  assert.match(readFileSync(found, "utf8"), /^# Résumé du jour\n\nLe résumé complet du jour/);
});

test("routine destination « none »: one quiet line in the chat, nothing sent to Telegram", async () => {
  const r = mkRoutine("Veille silencieuse", "Regarde les nouvelles.");
  reply = () => "Trois nouvelles importantes aujourd'hui.";
  await call("PUT", `/routines/${r.id}/delivery`, { dest: "none" });
  sent.length = 0;
  fireRoutine(routines.byId(r.id)!);
  await runEnd(r.id);
  await until(() => allRows().find((x) => x.body.kind === "event" && /Veille silencieuse.*gardé dans son fil, pas publié/.test((x.body as any).text)), "quiet line");
  await new Promise((r2) => setTimeout(r2, 200));
  assert.ok(!sent.some((s) => s.method === "sendMessage" && /Trois nouvelles/.test(s.body.text ?? "")), "not on Telegram");
});

test("« lire et préparer seulement »: the tools gate refuses what cannot be undone during that routine's runs only", async () => {
  const r = mkRoutine("Brouillons", "Prépare les réponses aux e-mails.");
  await call("PUT", `/routines/${r.id}/delivery`, { readOnly: true });
  assert.equal(deliveryOf(r.id).readOnly, true);
  const runId = runs.start(r.id);
  const turn = { spendKey: `routine:${runId}`, user: { locale: "fr" as const }, builtin: new Set<string>(["bot_email_send"]), remote: new Map() } as any;
  const irr = irreversibility(turn, "bot_email_send", {});
  assert.ok(irr, "sending mail is irreversible");
  assert.match(readOnlyBlock(turn, irr)!.reason, /lire et préparer seulement/);
  assert.equal(readOnlyBlock(turn, null), null, "reading is allowed");
  assert.equal(readOnlyBlock({ ...turn, spendKey: "chat:0" }, irr), null, "not outside the routine");
  await call("PUT", `/routines/${r.id}/delivery`, { readOnly: false });
  assert.equal(readOnlyBlock(turn, irr), null);
});

test("routine checklist: parts read from the instruction, statuses matched, the missing ones asked once", async () => {
  assert.deepEqual(checklistParts("Chaque matin :\n1. Lire les e-mails\n2. Vérifier l'agenda\n3. Écrire le résumé"), ["Lire les e-mails", "Vérifier l'agenda", "Écrire le résumé"]);
  assert.equal(checklistParts("Fais le résumé du jour."), null);
  const items = readStatuses("Done: 1. lu\n**Bloqué :** vérifier l'agenda — pas d'accès", ["Lire les e-mails", "Vérifier l'agenda", "Écrire le résumé"]);
  assert.deepEqual(items.map((i) => i.status), ["done", "blocked", null]);
  const r = mkRoutine("Tournée", "1. Lire les e-mails\n2. Vérifier l'agenda\n3. Écrire le résumé");
  let n = 0;
  reply = () => (++n === 1 ? "Done: 1. Lu les e-mails\nSkipped: 3. rien à résumer" : "Blocked: 2. Vérifier l'agenda — l'agenda n'est pas connecté");
  fireRoutine(routines.byId(r.id)!);
  const done = await until(() => { const c = lastChecklist(r.id); return c && c.items.every((i) => i.status) ? c : null; }, "checklist closed");
  assert.deepEqual(done.items.map((i) => i.status), ["done", "blocked", "skipped"]);
  assert.equal(n, 2, "asked exactly once");
  assert.match(String(JSON.stringify(seen.at(-1)!.messages)), /no status for these parts[\s\S]*2\. Vérifier l'agenda/);
  const view = (await call("GET", `/routines/${r.id}/checklist`)).json;
  assert.equal(view.last.items.length, 3);
});

test("live routine: « attend » carries the run's thread so the card can be opened", async () => {
  const { liveRoutines } = await import("../src/routineplus.js");
  assert.ok(Array.isArray(liveRoutines(botId)));
  for (const l of liveRoutines(botId)) assert.ok("thread" in l);
});

test("scheduler: a scheduled routine whose model provider is failing is skipped, with one notice", async () => {
  resetModelGuard(); resetFailureState();
  const r = routines.byId(mkRoutine("Matin", "Bonjour.").id)!;
  for (const id of ["a", "b", "c"]) noteProviderFailure("script", { id: `bot-${id}`, userId: "u" });
  assert.equal(skipForFailingModel(r, bot(), false), true);
  assert.equal(skipForFailingModel(r, bot(), false), true);
  assert.equal(skipForFailingModel(r, bot(), true), false, "« Lancer maintenant » always runs");
  assert.equal(allRows().filter((x) => x.body.kind === "notice" && /routines programmées sont sautées/.test(x.body.text)).length, 1, "one notice");
  assert.match(runs.list(r.id)[0].note, /is failing: skipped/);
  resetFailureState();
  assert.equal(skipForFailingModel(r, bot(), false), false);
});

test("scheduler: a routine on the demo model is skipped quietly, nothing posted in the chat", async () => {
  resetModelGuard();
  const r = routines.byId(mkRoutine("Veille", "Surveille.").id)!;
  const before = allRows().length;
  assert.equal(skipForDemoModel(r, bot(), false), false, "a real model runs");
  const demoMode = process.env.DEMO_MODE;
  process.env.DEMO_MODE = "1"; // as on the server: the demo model is offered there
  bots.patch(botId, { model: "demo:demo" });
  try {
    assert.equal(skipForDemoModel(r, bot(), false), true);
    assert.equal(skipForDemoModel(r, bot(), false), true);
    assert.equal(skipForDemoModel(r, bot(), true), false, "« Lancer maintenant » always runs");
    assert.equal(allRows().length, before, "no row in the chat");
    assert.match(runs.list(r.id)[0].note, /demo model cannot run routines/);
  } finally {
    bots.patch(botId, { model: "script:script-1" });
    if (demoMode === undefined) delete process.env.DEMO_MODE; else process.env.DEMO_MODE = demoMode;
  }
});

test("scheduler: a failing model with a working backup still runs its routines (the turn moves on to the backup)", async () => {
  resetModelGuard(); resetFailureState();
  registerProvider({ id: "backup", label: "Backup", models: ["backup-1"], available: () => true, async runTurn() { throw new Error("not called"); } });
  const r = routines.byId(mkRoutine("Midi", "Bonjour.").id)!;
  for (const id of ["a", "b", "c"]) noteProviderFailure("script", { id: `bot-${id}`, userId: "u" });
  const withBackup = { ...bot(), model: "script:script-1", fallbackModels: ["backup:backup-1"] };
  assert.equal(skipForFailingModel(r, withBackup, false), false);
  for (const id of ["a", "b", "c"]) noteProviderFailure("backup", { id: `bot-${id}`, userId: "u" });
  assert.equal(skipForFailingModel(r, withBackup, false), true, "every backup failing too: skipped");
  resetFailureState(); resetModelGuard();
});

// ── Unattended turns ─────────────────────────────────────────────────────────────────────────────────────────────
test("unattended stall: stopped and resumed once by itself, stuck again → stopped and reported", async () => {
  resetAutoStalls();
  const c1 = new AbortController();
  const h1 = watchTurn({ bot: bot(), locale: "fr", controller: c1, kind: "api", thread: 0, unattended: true });
  await until(() => c1.signal.aborted, "first auto stop", 4000);
  assert.ok(c1.signal.reason instanceof TurnStalled);
  assert.equal((c1.signal.reason as InstanceType<typeof TurnStalled>).final, false, "resumed");
  endWatch(h1);
  const c2 = new AbortController();
  const h2 = watchTurn({ bot: bot(), locale: "fr", controller: c2, kind: "api", thread: 0, unattended: true });
  await until(() => c2.signal.aborted, "second auto stop", 4000);
  assert.equal((c2.signal.reason as InstanceType<typeof TurnStalled>).final, true, "not resumed again");
  endWatch(h2);
  assert.ok(allRows().some((x) => x.body.kind === "notice" && /s'est de nouveau bloqué/.test(x.body.text)));
  // Someone watches: the notice waits for their click, nothing is stopped.
  const c3 = new AbortController();
  const h3 = watchTurn({ bot: bot(), locale: "fr", controller: c3, kind: "api", thread: 0 });
  await new Promise((r) => setTimeout(r, 700));
  assert.equal(c3.signal.aborted, false);
  endWatch(h3);
});

test("a tool that hangs past TOOL_HANG_MINUTES counts as stalled; the time budget is checked during a step", async () => {
  resetAutoStalls();
  process.env.TOOL_HANG_MINUTES = "0.002"; // 0.12 s
  const c = new AbortController();
  const h = watchTurn({ bot: bot(), locale: "fr", controller: c, kind: "api", thread: 3, unattended: true });
  watchTool(botId, "call-1", true);
  await until(() => c.signal.aborted, "stall despite the running tool", 4000);
  endWatch(h);
  delete process.env.TOOL_HANG_MINUTES;
  process.env.TURN_TIME_BUDGET_MINUTES = "0.01"; // 0.6 s (+ a quarter as grace)
  const c2 = new AbortController();
  const h2 = watchTurn({ bot: bot(), locale: "fr", controller: c2, kind: "api", thread: 4 });
  const t = setInterval(() => watchProgress(botId), 50);
  await until(() => c2.signal.aborted, "budget stop mid-step", 4000);
  clearInterval(t);
  assert.equal((c2.signal.reason as InstanceType<typeof TurnStalled>).final, true, "a watched turn waits for Continue");
  assert.ok(q.get("SELECT 1 FROM rows WHERE bot_id = ? AND thread = 4 AND kind = 'notice' AND body LIKE '%une étape a dépassé le temps prévu%'", botId), "the notice, in that turn's thread");
  endWatch(h2);
  delete process.env.TURN_TIME_BUDGET_MINUTES;
});

// ── Chat queue ───────────────────────────────────────────────────────────────────────────────────────────────────
test("a burst of messages becomes one turn; the notes waiting for a turn are capped", async () => {
  process.env.CHAT_BURST_MS = "80";
  const got: any[] = [];
  const enq = (_b: string, t: any) => got.push(t);
  holdForBurst("bot-burst", { kind: "user", text: "un" }, enq);
  holdForBurst("bot-burst", { kind: "user", text: "deux" }, enq);
  holdForBurst("bot-burst", { kind: "user", text: "trois" }, enq);
  assert.equal(got.length, 0);
  await until(() => got.length === 1, "one turn");
  assert.equal(got[0].text, "un\n\ndeux\n\ntrois");
  holdForBurst("bot-burst", { kind: "user", text: "vocal", voice: true }, enq);
  assert.equal(got.length, 2, "a voice message starts at once");
  delete process.env.CHAT_BURST_MS;
  const b = bot();
  let count = 0;
  for (let i = 0; i < STEER_MAX + 5; i++) count = steer(b, `${b.id}~9`, 9, `note ${i}`, [], async () => []);
  assert.equal(count, STEER_MAX, "the queue stops growing");
  const last = q.get<{ text: string }>("SELECT text FROM steer_notes WHERE bot_id = ? AND thread = 9 ORDER BY id DESC LIMIT 1", b.id)!;
  assert.match(last.text, /note 19\n\nnote 20[\s\S]*note 24$/, "the rest joined the last note");
  discardSteering(b.id);
});

test("« Nouvelle routine »: four answers pick a routine, a goal or a check-in; creating hands it to the bot", async () => {
  const { classifyWork } = await import("../src/newwork.js");
  assert.equal(classifyWork({ what: "Chaque matin, résume mes e-mails" }).kind, "routine");
  assert.equal(classifyWork({ what: "Préviens-moi si le prix baisse" }).kind, "checkin");
  assert.equal(classifyWork({ what: "Trouve-moi un appartement à Lyon" }).kind, "goal");
  assert.equal(classifyWork({ what: "x", start: "event", does: "act", until: "always" }).kind, "routine");
  assert.equal(classifyWork({ what: "x", start: "time", does: "warn", until: "always" }).kind, "checkin");
  assert.equal(classifyWork({ what: "x", start: "now", does: "act", until: "done" }).kind, "goal");
  const p = await call("POST", `/bots/${botId}/new-work/preview`, { what: "Chaque lundi, fais le point sur mes ventes" });
  assert.deepEqual(p.json, { kind: "routine", reason: "Ça revient à heures fixes : une routine." });
  assert.equal((await call("POST", `/bots/${botId}/new-work`, { what: "ab" })).status, 400);
  const before = seen.length;
  reply = () => "Je mets la routine en place.";
  const r = await call("POST", `/bots/${botId}/new-work`, { what: "Chaque lundi, fais le point sur mes ventes", kind: "routine" });
  assert.equal(r.json.kind, "routine");
  await until(() => seen.length > before, "the bot was asked");
  assert.match(JSON.stringify(seen.at(-1)!.messages), /New routine, from the « Nouvelle routine » screen[\s\S]*routine_create/);
  // Audit 13: the chat shows the user's own words; the full English instruction goes to the model only.
  const shown = allRows().filter((r) => r.body.kind === "message" && r.body.role === "user").at(-1)!;
  assert.equal((shown.body as any).text, "Chaque lundi, fais le point sur mes ventes");
  assert.equal((await call("POST", `/bots/not-a-bot/new-work/preview`, { what: "abc" })).status, 404);
});
