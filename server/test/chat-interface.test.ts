import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Chat and interface batch (sweep reports Hermes, OpenClaw, CopilotKit/OpenBot, OpenMausBot, Timon, DS-Bot, Agent Zero):
// source icons through the server (favicon.ts), To / Cc on an e-mail approval card re-checked by the floor
// (agent/draftrecipients.ts), 👍 on a proposal = « oui, vas-y » never an approval (agent/thumbsgo.ts), one conversation
// deleted / archived / shared read-only (convshare.ts) and a second conversation of the same bot beside the first
// (POST /bots/:id/parallel), several memory notes at once and « Demander au journal » (memorybulk.ts, journalask.ts),
// the chat line for a new note (memorylearnedline.ts), the Doctor's safe « Corriger » (doctorfix.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-chatui-"));
process.env.SESSION_SECRET = "chatui-secret-chatui-secret-chatui-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.OPEN_SIGNUP = "1";
process.env.EMAIL_VERIFICATION = "0";
process.env.DEFAULT_MODEL = "script:script-1";
for (const k of ["MAX_BOTS", "HOSTED_MODE", "ALLOWED_EMAILS", "SETUP_CODE", "SKLUBOT_SETUP_CODE", "ALLOW_PRIVATE_FETCH", "BOT_PARALLEL_TASKS"]) delete process.env[k];

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { q } = await import("../src/db.js");
const { approvals, bots, memories, paused, rows, laneKey } = await import("../src/store.js");
const { actionHash } = await import("../src/agent/executions.js");
const { applyDraftEdit, draftField } = await import("../src/agent/draftedit.js");
const { applyRecipients, newRecipients, parseRecipients, recipientsOf } = await import("../src/agent/draftrecipients.js");
const { endsWithProposal, thumbsGoBlock } = await import("../src/agent/thumbsgo.js");
const { favicon, faviconHost, sniffIcon, clearFaviconCache, FAVICON_BYTES } = await import("../src/favicon.js");
const { createShare, sharedConversation, sharedPage } = await import("../src/convshare.js");
const { noteLearnedLine } = await import("../src/agent/memorylearnedline.js");
const { askJournal } = await import("../src/journalask.js");
const { applyFix, undoFix, SAFE_FIXES, isSafeFix } = await import("../src/doctorfix.js");
const { laneCap } = await import("../src/agent/lanes.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Row } from "../src/shared.js";

const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const seen: string[] = [];
const textOf = (blocks: Block[]) => blocks.map((b) => (b.type === "text" ? b.text : "")).join("\n");
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const said = textOf(req.messages[req.messages.length - 1].content);
    seen.push(said);
    const say = (text: string): TurnResult => { req.onText?.(text); return { content: [{ type: "text", text }] as Block[], stopReason: "end", model: "script-1", usage }; };
    if (/reacted 👍 to your last message/.test(said)) return say("C'est parti, je l'envoie.");
    if (/PROPOSE/.test(said)) return say("Voici le devis.\n\nVeux-tu que je l'envoie à Camille ?");
    if (/SLOW/.test(said)) { await sleep(400); return say("lent fini"); }
    return say(`reply to: ${said.slice(-60)}`);
  },
});

const cookies: Record<string, string> = {};
async function call(method: string, url: string, body?: unknown, who: "a" | "b" | "none" = "a") {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: who === "none" ? "" : cookies[who] ?? "" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const set = res.headers.get("set-cookie");
  if (set && who !== "none") cookies[who] = set.split(";")[0];
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* text */ }
  return { status: res.status, json, text, headers: res.headers };
}
async function until<T>(probe: () => Promise<T | undefined | false | null> | T | undefined | false | null, label: string, tries = 400): Promise<T> {
  for (let i = 0; i < tries; i++) { const v = await probe(); if (v) return v; await sleep(25); }
  throw new Error(`timed out waiting for ${label}`);
}
const idle = (id: string) => until(async () => !(await call("GET", "/bots")).json.live[id]?.running, "idle");
const allRows = (id: string): Row[] => { const b = bots.byId(id)!; return q.all<any>("SELECT * FROM rows WHERE bot_id = ? AND generation = ? ORDER BY seq", id, b.generation).map((r) => ({ ...r, thread: r.thread || undefined, body: JSON.parse(r.body) })); };
const say = async (id: string, text: string) => { const n = seen.length; await call("POST", `/bots/${id}/messages`, { text }); await until(() => seen.length > n, `turn for ${text}`); await idle(id); };

let bot: Bot; let userA = ""; let userB = "";
test("setup", async () => {
  userA = (await call("POST", "/auth/signup", { email: "owner@example.com", password: "password-123", locale: "fr" })).json.user.id;
  userB = (await call("POST", "/auth/signup", { email: "other@example.com", password: "password-123", locale: "en" }, "b")).json.user.id;
  bot = (await call("POST", "/bots", { name: "Léa" })).json.bot;
  assert.ok(bot?.id && userA && userB);
});

test("source icons: only a plain public host, only real pictures (never SVG), at most 64 KB, through our fetch", async () => {
  assert.equal(faviconHost("www.LeMonde.fr"), "lemonde.fr");
  for (const bad of ["localhost", "127.0.0.1", "exa mple.com", "example.com:8080", "http://x.org", "", "a".repeat(300) + ".com"]) assert.equal(faviconHost(bad), null, bad);
  assert.equal(sniffIcon(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])), "image/png");
  assert.equal(sniffIcon(new Uint8Array([0, 0, 1, 0, 1])), "image/x-icon");
  assert.equal(sniffIcon(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>x</script></svg>")), null, "SVG refused");
  assert.equal(sniffIcon(new TextEncoder().encode("<html>")), null);
  clearFaviconCache();
  const asked: string[] = [];
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const fake = (async (url: string) => { asked.push(String(url)); return new Response(String(url).includes("svg.example") ? "<svg/>" : String(url).includes("big.example") ? new Uint8Array(FAVICON_BYTES + 10) : png, { status: 200 }); }) as never;
  assert.equal((await favicon("ok.example", fake))?.type, "image/png");
  assert.deepEqual(asked, ["https://ok.example/favicon.ico"], "https only, the site's own /favicon.ico");
  await favicon("ok.example", fake);
  assert.equal(asked.length, 1, "kept: asked once");
  assert.equal(await favicon("svg.example", fake), null);
  assert.equal(await favicon("big.example", fake), null, "too big");
  assert.equal((await call("GET", "/favicon?host=127.0.0.1")).status, 400);
  assert.equal((await call("GET", "/favicon?host=example.com", undefined, "none")).status, 401, "signed-in only");
});

test("To / Cc on an e-mail card: plain addresses only; a NEW recipient after outside content makes it a floor card again", async () => {
  assert.deepEqual(parseRecipients("Ana <ana@x.fr>, bob@y.org"), { list: ["Ana <ana@x.fr>", "bob@y.org"] });
  assert.ok("error" in parseRecipients("not an address"));
  assert.ok("error" in parseRecipients(Array.from({ length: 21 }, (_, i) => `p${i}@x.fr`).join(",")));
  assert.deepEqual(newRecipients({ to: "Ana <ana@x.fr>", cc: "" }, { to: ["ana@x.fr", "eve@evil.example"] }), ["eve@evil.example"]);
  const mail = { name: "gmail_main__mail_send", input: { to: "ana@x.fr", subject: "Devis", body: "Bonjour" } };
  assert.deepEqual(draftField(mail), { draft: { to: "ana@x.fr", cc: "", subject: "Devis", body: "Bonjour" } }, "the card offers To and Cc");
  assert.deepEqual(recipientsOf({ name: "slack_x__slack_post", input: { channel: "#a", text: "t" } }), {}, "only e-mails");
  assert.ok("error" in (applyRecipients({ name: "bot_email_send", input: { to: ["a@x.fr"] } }, { cc: "b@x.fr" }) as object), "bot_email_send has no Cc");
  const own = applyRecipients({ name: "bot_email_send", input: { to: ["a@x.fr"], subject: "s", body: "b" } }, { to: "a@x.fr, c@x.fr" });
  assert.ok(own && !("error" in own) && Array.isArray(own.input.to) && own.fresh[0] === "c@x.fr", "bot_email_send keeps a list");

  const rec = bots.byId(bot.id)!;
  const setUp = (id: string, tainted: boolean) => {
    const call0 = { type: "tool_use" as const, id: `c_${id}`, name: "gmail_main__mail_send", input: { to: "ana@x.fr", subject: "Devis", body: "Bonjour Ana" } };
    const card = rows.append(rec, { kind: "card", card: { type: "approval", approvalId: id, title: "Send?", detail: "", tool: "gmail", source: "Gmail", status: "pending", ...draftField(call0) } });
    approvals.create(rec.id, rec.userId, rec.generation, card.seq, "gmail", id, actionHash(call0.name, call0.input));
    paused.set(laneKey(bot.id, 0), { system: "", tools: [], modelRef: "script:script-1", pending: [call0], results: [], stepSeq: {}, generation: rec.generation, approvalId: id, depth: 0, endTurn: false, tainted });
    return { call0, card };
  };
  // After outside content (a tainted turn): eve was never named by the owner → the floor asks again.
  const t1 = setUp("apr_rcpt1", true);
  const why = applyDraftEdit(userA, "apr_rcpt1", { to: "ana@x.fr, eve@evil.example", subject: "Devis", body: "Bonjour Ana" });
  assert.match(String(why), /nouveau|new/i, "the owner must look again and approve again");
  const card1 = rows.get(bot.id, rec.generation, t1.card.seq)!.body;
  assert.ok(card1.kind === "card" && card1.card.type === "approval" && card1.card.once === true && /eve@evil\.example/.test(card1.card.why ?? ""), "now a floor card naming the new recipient");
  assert.ok(card1.kind === "card" && card1.card.type === "approval" && card1.card.draft?.to === "ana@x.fr, eve@evil.example");
  const state = paused.get<{ pending: { name: string; input: Record<string, unknown> }[] }>(laneKey(bot.id, 0))!;
  assert.equal(state.pending[0].input.to, "ana@x.fr, eve@evil.example");
  assert.equal(approvals.byId("apr_rcpt1")!.status, "pending", "nothing approved by the edit");
  assert.match(String(applyDraftEdit(userA, "apr_rcpt1", undefined, "allbots")), /cet envoi|one send/i, "edited recipients: « pour tous mes bots » refused");
  assert.match(String(applyDraftEdit(userA, "apr_rcpt1", undefined, "conversation")), /cet envoi|one send/i);
  assert.equal(applyDraftEdit(userA, "apr_rcpt1", undefined, "allow"), null, "allowed once, as the card now is");
  approvals.resolve("apr_rcpt1", "allowed");
  assert.equal(approvals.consume("apr_rcpt1", actionHash(t1.call0.name, { ...t1.call0.input })), false, "the old recipients are not approved");
  assert.equal(approvals.consume("apr_rcpt1", actionHash("gmail_main__mail_send", state.pending[0].input)), true, "exactly the edited send is");
  // Through the route: something that is not an address → 409, nothing changes.
  setUp("apr_rcpt2", false);
  assert.equal((await call("POST", "/approvals/apr_rcpt2", { decision: "allow", draft: { to: "eve at evil" } })).status, 409);
  // Untainted and the owner adds someone on the card: the floor has nothing against it (the same rule as the turn).
  assert.equal(applyDraftEdit(userA, "apr_rcpt2", { cc: "boss@x.fr" }), null);
  assert.equal(paused.get<{ pending: { input: Record<string, unknown> }[] }>(laneKey(bot.id, 0))!.pending[0].input.cc, "boss@x.fr");
  paused.clear(laneKey(bot.id, 0));
  approvals.resolve("apr_rcpt2", "denied");
  for (const r of allRows(bot.id)) if (r.body.kind === "card" && r.body.card.type === "approval" && r.body.card.status === "pending") rows.updateCard(rec, rec.generation, r.seq, (c) => ({ ...c, status: "denied" } as typeof c));
});

test("👍 on the bot's last message that proposes something relaunches it — as a system turn, never an approval", async () => {
  for (const yes of ["Veux-tu que je l'envoie ?", "Je peux préparer le devis, je lance ?", "Shall I book it?", "Do you want me to send it?", "On y va ?"]) assert.ok(endsWithProposal(`Voici.\n\n${yes}`), yes);
  for (const no of ["C'est fait.", "Quelle couleur préfères-tu ?", "Voici le résumé de la réunion.", "```\nShall I?\n```\nFini."]) assert.equal(endsWithProposal(no), false, no);
  await say(bot.id, "PROPOSE le devis");
  const reply = allRows(bot.id).filter((r) => r.body.kind === "message" && r.body.role === "assistant").pop()!;
  assert.equal(thumbsGoBlock(bots.byId(bot.id)!, reply, []), null);
  const n = seen.length;
  await call("POST", `/bots/${bot.id}/rows/${reply.seq}/reactions`, { emoji: "👍" });
  await until(() => seen.length > n, "the relaunched turn");
  await idle(bot.id);
  assert.match(seen[seen.length - 1], /This is not an approval/, "the bot is told it is no approval");
  const after = allRows(bot.id);
  assert.ok(after.some((r) => r.body.kind === "notice" && /👍/.test((r.body as { text: string }).text)), "a line says it goes ahead");
  assert.ok(!after.some((r) => r.seq > reply.seq && r.body.kind === "message" && r.body.role === "user"), "no words of the owner were invented: nothing can ground an action");
  // A 👍 elsewhere (the old proposal, now not the latest; a plain reply) is feedback only.
  const m = seen.length;
  await call("POST", `/bots/${bot.id}/rows/${reply.seq}/reactions`, { emoji: "👍" }); // takes it back
  await call("POST", `/bots/${bot.id}/rows/${reply.seq}/reactions`, { emoji: "👍" });
  await sleep(200);
  assert.equal(seen.length, m, "an older proposal: no relaunch");
  assert.equal(thumbsGoBlock(bots.byId(bot.id)!, reply, []), "not the latest message");
});

test("a second conversation of the same bot beside the first: its own lane, both running", async () => {
  assert.equal(laneCap(bot.id), 3, "3 tasks at once");
  const r = await call("POST", `/bots/${bot.id}/parallel`, { text: "SLOW prépare le bilan" });
  assert.equal(r.status, 200);
  assert.equal(r.json.thread, r.json.row.seq);
  assert.equal(r.json.lanes.cap, 3);
  const main = await call("POST", `/bots/${bot.id}/messages`, { text: "et en attendant, un mot" });
  assert.equal(main.status, 200);
  await until(() => allRows(bot.id).some((x) => x.thread === r.json.thread && x.body.kind === "message" && x.body.role === "assistant" && /lent fini/.test(x.body.text)), "the side conversation's answer, in its thread");
  await until(() => allRows(bot.id).some((x) => !x.thread && x.body.kind === "message" && x.body.role === "assistant" && /un mot/.test(x.body.text)), "the main chat's answer");
  await idle(bot.id);
  assert.equal((await call("POST", `/bots/${bot.id}/parallel`, { text: "x" }, "b")).status, 404, "another account");
  assert.equal((await call("POST", `/bots/${bot.id}/parallel`, { text: "  " })).status, 400);
});

test("one conversation by hand: archive, share read-only (expiry, stop), delete an earlier one; the open one is kept", async () => {
  const first = bots.byId(bot.id)!.generation;
  await call("POST", `/bots/${bot.id}/reset`);
  await say(bot.id, "nouvelle conversation");
  const gen = bots.byId(bot.id)!.generation;
  assert.ok(gen > first);
  assert.equal((await call("POST", `/bots/${bot.id}/conversations/${gen}/archive`, {})).status, 409, "the open one cannot be archived");
  const arch = await call("POST", `/bots/${bot.id}/conversations/${first}/archive`, {});
  assert.equal(arch.status, 200);
  assert.ok(!(await call("GET", `/bots/${bot.id}/conversations`)).json.conversations.some((c: { generation: number }) => c.generation === first), "hidden from the list");
  assert.ok((await call("GET", `/bots/${bot.id}/conversations?archived=1`)).json.conversations.some((c: { generation: number; archived: boolean }) => c.generation === first && c.archived), "the « Archivées » filter shows it");
  await call("POST", `/bots/${bot.id}/conversations/${first}/archive`, { archived: false });
  assert.ok((await call("GET", `/bots/${bot.id}/conversations`)).json.conversations.some((c: { generation: number }) => c.generation === first), "unarchived");

  assert.equal((await call("POST", `/bots/${bot.id}/conversations/${first}/shares`, { days: 3 })).status, 400, "1, 7 or 30 days");
  assert.equal((await call("POST", `/bots/${bot.id}/conversations/${first}/shares`, { days: 7 }, "b")).status, 404, "another account");
  const sh = await call("POST", `/bots/${bot.id}/conversations/${first}/shares`, { days: 7 });
  assert.equal(sh.status, 200);
  const token = sh.json.share.url.split("/").pop();
  const page = await call("GET", `/conv-share/${token}`, undefined, "none");
  assert.equal(page.status, 200, "no sign-in needed");
  assert.match(page.text, /PROPOSE le devis/);
  assert.match(page.text, /Veux-tu que je l&#39;envoie/, "text escaped");
  assert.doesNotMatch(page.text, /<script/i);
  assert.match(page.headers.get("content-security-policy") ?? "", /default-src 'none'/);
  assert.match(page.headers.get("x-robots-tag") ?? "", /noindex/);
  assert.doesNotMatch(page.text, /Send\?/, "no cards");
  assert.equal((await call("DELETE", `/bots/${bot.id}/conversation-shares/${sh.json.share.id}`, undefined, "b")).status, 404, "only the owner stops it");
  assert.equal((await call("DELETE", `/bots/${bot.id}/conversation-shares/${sh.json.share.id}`)).status, 200);
  assert.equal((await call("GET", `/conv-share/${token}`, undefined, "none")).status, 404, "stopped");
  const old = createShare(bots.byId(bot.id)!, first, 1, Date.now() - 2 * 86_400_000);
  assert.equal(sharedConversation(old.url.split("/").pop()!), null, "ended after its day");
  assert.match(sharedPage(null, "fr"), /plus valable/);
  assert.equal((await call("GET", "/conv-share/not-a-real-conversation-share-token", undefined, "none")).status, 404);

  assert.equal((await call("DELETE", `/bots/${bot.id}/conversations/${gen}`)).status, 409, "the open conversation is never deleted here");
  assert.equal((await call("DELETE", `/bots/${bot.id}/conversations/${first}`, undefined, "b")).status, 404);
  const share2 = createShare(bots.byId(bot.id)!, first, 30);
  const del = await call("DELETE", `/bots/${bot.id}/conversations/${first}`);
  assert.equal(del.status, 200);
  assert.ok(del.json.deleted > 0);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND generation = ?", bot.id, first)!.n, 0, "its messages are gone");
  assert.equal(sharedConversation(share2.url.split("/").pop()!), null, "its links stop working");
  assert.ok(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM rows WHERE bot_id = ? AND generation = ?", bot.id, gen)!.n > 0, "the open one is untouched");
});

test("memory: several notes at once with undo; other accounts' notes never touched; a chat line for a new note", async () => {
  const rec = bots.byId(bot.id)!;
  const a1 = memories.add(bot.id, "Aime le thé vert", "chat"), a2 = memories.add(bot.id, "Travaille à Lyon", "chat"), a3 = memories.add(bot.id, "Chat nommé Pixel", "chat");
  const other = (await call("POST", "/bots", { name: "Autre" }, "b")).json.bot;
  const b1 = memories.add(other.id, "Note de B", "chat");
  const arch = await call("POST", "/memories/bulk", { action: "status", status: "archived", ids: [a1.id, a2.id, b1.id] });
  assert.equal(arch.status, 200);
  assert.deepEqual(arch.json.done.sort(), [a1.id, a2.id].sort());
  assert.equal(arch.json.missing, 1, "B's note is skipped");
  assert.equal(arch.json.before[a1.id], "active", "what « Annuler » needs");
  assert.equal(memories.owned(userA, a1.id)!.status, "archived");
  assert.equal(memories.owned(userB, b1.id)!.status, "active", "never touched");
  await call("POST", "/memories/bulk", { action: "status", status: "active", ids: [a1.id, a2.id] });
  assert.equal(memories.owned(userA, a2.id)!.status, "active", "undone");
  const del = await call("POST", "/memories/bulk", { action: "delete", ids: [a2.id, a3.id] });
  assert.equal(del.json.done.length, 2);
  assert.equal(memories.owned(userA, a3.id), null, "in the bin");
  const back = await call("POST", "/memories/bulk", { action: "restore", ids: [a2.id, a3.id] });
  assert.equal(back.json.done.length, 2);
  assert.equal(memories.owned(userA, a3.id)!.text, "Chat nommé Pixel", "the very same note back");
  assert.equal((await call("POST", "/memories/bulk", { action: "explode", ids: [a1.id] })).status, 400);
  assert.equal((await call("POST", "/memories/bulk", { action: "delete", ids: [] })).status, 400);
  const pv = await call("GET", `/bots/${bot.id}/prompt-view`);
  assert.ok(Number.isFinite(pv.json.memory.total) && Number.isFinite(pv.json.memory.shown), "the counter's numbers");
  const before = allRows(bot.id).length;
  noteLearnedLine(rec, []);
  assert.equal(allRows(bot.id).length, before, "nothing learned: no line");
  noteLearnedLine(rec, ["Préfère les réunions le matin"]);
  const line = allRows(bot.id).pop()!;
  assert.ok(line.body.kind === "notice" && /Nouvelle note retenue : « Préfère les réunions le matin »/.test(line.body.text), "in the owner's language");
});

test("« Demander au journal »: answered from its lines only, cited by number, within the account", async () => {
  const now = Date.now();
  const add = (botId: string, user: string, at: number, tool: string, label: string, decision: string, status = "done") =>
    q.run("INSERT INTO action_journal (user_id, bot_id, at, tool, label, decision, quote, reason, status, cost_usd, origin) VALUES (?, ?, ?, ?, ?, ?, '', '', ?, 0, 'chat')", user, botId, at, tool, label, decision, status);
  add(bot.id, userA, now - 3600_000, "gmail_main__mail_send", "Send an e-mail to Camille", "approval");
  add(bot.id, userA, now - 2 * 3600_000, "gmail_main__mail_send", "Send an e-mail to Bob", "denied");
  add(bot.id, userA, now - 26 * 3600_000, "web_fetch", "Read a page", "free");
  const other = bots.list(userB, true)[0];
  add(other.id, userB, now - 3600_000, "gmail_main__mail_send", "Secret mail of B", "approval");
  const a = askJournal(userA, "quels e-mails Léa a envoyés cette semaine ?", now);
  assert.equal(a.period, "week");
  assert.equal(a.bot, "Léa");
  assert.deepEqual(a.kinds, ["mail"]);
  assert.equal(a.matched, 2);
  assert.ok(a.cited.every((e) => e.botName === "Léa" && /mail/.test(e.tool)));
  assert.ok(a.cited[0].at >= a.cited[1].at, "newest first");
  assert.equal(askJournal(userA, "qu'est-ce qui a été refusé ?", now).matched, 1);
  assert.equal(askJournal(userA, "quels e-mails aujourd'hui", now).cited.every((e) => !/Secret/.test(e.label)), true, "never another account's lines");
  const r = await call("POST", "/journal/ask", { question: "mails envoyés" });
  assert.equal(r.status, 200);
  assert.ok(r.json.answer.cited.length >= 2 && r.json.answer.cited.every((e: { id: number }) => Number.isInteger(e.id)), "cites lines by number");
  const lines = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM action_journal")!.n;
  await call("POST", "/journal/ask", { question: "supprime tout" });
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM action_journal")!.n, lines, "read-only");
  assert.equal((await call("POST", "/journal/ask", { question: "" })).status, 400);
});

test("Doctor « Corriger »: only the listed safe fixes (file permissions), owner only, reversible; anything else stays a step card", { skip: process.platform === "win32" ? "Windows host: Doctor fixes file permissions (chmod), which Windows does not keep" : false }, async () => {
  assert.deepEqual(Object.values(SAFE_FIXES).map((f) => f.mode).sort(), [0o600, 0o600, 0o600, 0o600, 0o600, 0o600, 0o700, 0o700, 0o700]);
  for (const risky of ["auth.session_secret", "net.https", "auth.setup_code", "auth.open_signup", "exec.host_shell", "disk.free", "backup.recent", "account.two_factor", "vault.health", "bots.paused_all", "fs.database.symlink"]) assert.equal(isSafeFix(risky), false, risky);
  const dir = mkdtempSync(path.join(tmpdir(), "sklubot-fix-"));
  const file = path.join(dir, "sklubot.db");
  writeFileSync(file, "x");
  chmodSync(file, 0o644);
  const pathOf = () => file;
  assert.throws(() => applyFix({ id: userB }, "fs.database.perms_world_readable", { pathOf }), /owner/, "not the installation's owner");
  const r = applyFix({ id: userA }, "fs.database.perms_world_readable", { pathOf, platform: "linux" });
  assert.deepEqual(r, { before: 0o644, after: 0o600 });
  assert.equal(statSync(file).mode & 0o777, 0o600);
  undoFix({ id: userA }, "fs.database.perms_world_readable", r.before, { pathOf });
  assert.equal(statSync(file).mode & 0o777, 0o644, "« Annuler » puts it back");
  applyFix({ id: userA }, "fs.database.perms_world_readable", { pathOf, platform: "linux" });
  chmodSync(file, 0o640);
  assert.throws(() => undoFix({ id: userA }, "fs.database.perms_world_readable", 0o644, { pathOf }), /changed since/, "changed meanwhile: not undone");
  assert.throws(() => applyFix({ id: userA }, "auth.session_secret", { pathOf }), /step-by-step/);
  assert.throws(() => applyFix({ id: userA }, "fs.database.perms_world_readable", { pathOf, platform: "win32" }), /Windows/);
  const link = path.join(dir, "link.db");
  symlinkSync(file, link);
  assert.throws(() => applyFix({ id: userA }, "fs.database.perms_world_readable", { pathOf: () => link, platform: "linux" }), /link/);
  assert.deepEqual((await call("GET", "/doctor/fixes")).json.safe.sort(), Object.keys(SAFE_FIXES).sort());
  assert.equal((await call("POST", "/doctor/fix", { checkId: "net.https" })).status, 400);
  assert.equal((await call("POST", "/doctor/fix", { checkId: "fs.env.perms_writable" }, "b")).status, 403, "another account");
});
