import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Spec 09, V1-062 (audiencecheck.ts) and V1-063 (sharecheck.ts, agent/sharegate.ts): what must not reach a group chat or
// someone outside the team is found without any model call; a group message is held for the owner (safe version,
// original, edited text or nothing), an outside email gets a card with a « version expurgée ».
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-sharecheck-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;

const { api } = await import("../src/routes.js");
const { bots, memories, rows, users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
const { checkShare } = await import("../src/sharecheck.js");
const { registerGroupSink, groups } = await import("../src/channelgroups.js");
const { watchUser } = await import("../src/channelrelay.js");
const { guardGroupPost } = await import("../src/audiencecheck.js");
const { shareGate, swapAttachments, outsideRecipients } = await import("../src/agent/sharegate.js");
const { storeBytes, readLibraryFile } = await import("../src/computer.js");
import type { Row } from "../src/shared.js";

const KEY = "sk-proj-fake-for-tests-abcdefghijklmnop0123";
const IBAN = "FR76 3000 6000 0112 3456 7890 189";
const owner = users.create("lea@atelier-lea.fr", "Léa", hashPassword("mot-de-passe-test"), "fr");
const cookie = `${SESSION_COOKIE}=${createSession(owner.id).token}`;
const bot = bots.create(owner.id, { name: "Plume" });
const MEMORY = "Le code du portail de la maison de Léa est 4521 depuis mars";
memories.add(bot.id, MEMORY);

async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie, origin: "https://sklubot.example", host: "sklubot.example" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json };
}
async function until<T>(probe: () => T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 400; i++) { const v = probe(); if (v) return v; await new Promise((r) => setTimeout(r, 20)); }
  throw new Error(`timed out waiting for ${label}`);
}
const ctx = (over: Partial<Parameters<typeof checkShare>[1]> = {}) => ({ userId: owner.id, botId: bot.id, locale: "fr" as const, audience: "group" as const, known: [], privateTexts: [], ...over });

test("the check finds secrets, numbers, contact details, private memory and internal markers, and builds a safe copy", () => {
  const text = `Voici la clé ${KEY}. Mon IBAN : ${IBAN}. Écris à paul.martin@client.com ou appelle le 06 12 34 56 78.\n${MEMORY}.\nNote interne : ne pas diffuser.\nÀ demain !`;
  const r = checkShare(text, ctx());
  const kinds = r.findings.map((f) => f.kind).sort();
  assert.deepEqual(kinds, ["email", "iban", "internal", "memory", "phone", "secret"]);
  assert.ok(r.changed);
  for (const gone of [KEY, IBAN, "paul.martin@client.com", "06 12 34 56 78", "4521", "ne pas diffuser"]) assert.ok(!r.safe.includes(gone), `still in the safe copy: ${gone}`);
  assert.ok(r.safe.includes("[retiré]"));
  assert.ok(r.safe.includes("À demain !"), "the rest of the message stays");
  // The secret's sample is masked for the owner's card.
  assert.ok(!r.findings.find((f) => f.kind === "secret")!.example!.includes("abcdefghijklmnop"));
});

test("what the audience already said is not a finding, and an ordinary message passes untouched", () => {
  const known = ["Mon mail c'est camille@exemple.org, appelle-moi au 07 11 22 33 44"];
  const r = checkShare("C'est noté Camille : je t'écris à camille@exemple.org et je t'appelle au 07 11 22 33 44.", ctx({ known }));
  assert.deepEqual(r.findings, []);
  assert.equal(r.changed, false);
  const plain = checkShare("Le rendez-vous est jeudi à 14 h, salle B. Pensez au compte rendu du 2026-12-09.", ctx());
  assert.deepEqual(plain.findings, []);
});

test("groups only: words from a private conversation and internal costs are held; for an email the internal marker is only flagged", () => {
  const priv = "Je pense quitter l'entreprise en janvier mais personne ne doit le savoir pour l'instant";
  const r = checkShare(`Bonne question. Je pense quitter l'entreprise en janvier mais personne ne doit le savoir. Ce mois-ci on a dépensé 1 240 € de budget publicité.`, ctx({ privateTexts: [priv] }));
  assert.deepEqual(r.findings.map((f) => f.kind).sort(), ["cost", "private_chat"]);
  assert.ok(r.safe.startsWith("Bonne question."));
  const ext = checkShare("Document confidentiel. Le devis est joint.", ctx({ audience: "external" }));
  assert.deepEqual(ext.findings.map((f) => f.kind), ["internal"]);
  assert.equal(ext.changed, false, "a document marked internal is not made shareable by removing the word");
});

test("a person's private preference quoted word for word is found", () => {
  const r = checkShare("Pour info, Marc préfère qu'on ne l'appelle jamais avant dix heures.", ctx({ prefLines: ["préfère qu'on ne l'appelle jamais avant dix heures"] }));
  assert.deepEqual(r.findings.map((f) => f.kind), ["member_pref"]);
});

// ── V1-062: the group chat ────────────────────────────────────────────────────────────────────────────────────────
const posted: string[] = [];
registerGroupSink("telegram", () => ({ text: async (t: string) => { posted.push(t); } }));
const gid = "grp_test_1";
q.run("INSERT INTO channel_groups (id, bot_id, channel, chat_id, name, status, created_at, updated_at) VALUES (?, ?, 'telegram', '-1001', 'Projet', 'allowed', ?, ?)", gid, bot.id, Date.now(), Date.now());
const group = () => groups.byId(bot.id, gid)!;
const notices = () => rows.list(bot.id, bots.byId(bot.id)!.generation, 200, undefined, 0).filter((r: Row) => r.body.kind === "notice" && r.body.action?.kind === "audience");

test("a reply for a group that quotes the bot's private memory is held: the group is told, the owner chooses", async () => {
  watchUser(owner.id);
  const thread = groups.threadFor(bot, group());
  const fresh = bots.byId(bot.id)!;
  rows.append(fresh, { kind: "message", role: "user", text: "Quel est le code du portail ?", origin: { kind: "member", id: "telegram:group:-1001:7", name: "Camille (Projet, Telegram)" } }, thread);
  // A clean reply goes straight out.
  rows.append(fresh, { kind: "message", role: "assistant", text: "Je demande à Léa et je reviens vers vous." }, thread);
  await until(() => posted.includes("Je demande à Léa et je reviens vers vous."), "the clean reply");
  rows.append(fresh, { kind: "message", role: "assistant", text: `Bien sûr. ${MEMORY}.` }, thread);
  const notice = await until(() => notices()[0], "the held notice");
  assert.ok(posted.some((t) => t.startsWith("⏳")), "the group is told the answer is being checked");
  assert.ok(!posted.some((t) => t.includes("4521")), "nothing private reached the group");
  const action = (notice.body as any).action;
  assert.equal(action.status, "pending");
  assert.equal(action.place, "Projet (Telegram)");
  assert.deepEqual(action.findings.map((f: any) => f.kind), ["memory"]);
  assert.ok(action.original.includes("4521") && !action.safe.includes("4521"));
  assert.match((notice.body as any).text, /a retenu un message pour le groupe « Projet »/);

  const r = await call("POST", `/bots/${bot.id}/audience-holds/${action.holdId}`, { choice: "safe" });
  assert.equal(r.status, 200);
  assert.equal(r.json.status, "safe");
  assert.equal(posted[posted.length - 1], action.safe);
  assert.equal((notices()[0].body as any).action.status, "safe");
  // A second click does nothing (never posted twice).
  const again = await call("POST", `/bots/${bot.id}/audience-holds/${action.holdId}`, { choice: "original" });
  assert.equal(again.status, 409);
  assert.match(again.json.error, /déjà été posté/);
});

test("the owner may post the original anyway, an edited text, or nothing; a turned-off group cannot be posted to", async () => {
  const before = notices().length;
  assert.equal(await guardGroupPost(bot, group(), `Résultat : ${MEMORY}.`, async (t) => { posted.push(t); }, "routine"), "held");
  const h1 = (notices()[before].body as any).action;
  assert.equal((await call("POST", `/bots/${bot.id}/audience-holds/${h1.holdId}`, { choice: "edited", text: "  " })).status, 400);
  const edited = await call("POST", `/bots/${bot.id}/audience-holds/${h1.holdId}`, { choice: "edited", text: "Le code vous sera donné par Léa." });
  assert.equal(edited.json.status, "edited");
  assert.equal(posted[posted.length - 1], "Le code vous sera donné par Léa.");

  await guardGroupPost(bot, group(), `Encore : ${MEMORY}.`, async (t) => { posted.push(t); });
  const h2 = (notices()[before + 1].body as any).action;
  const n = posted.length;
  assert.equal((await call("POST", `/bots/${bot.id}/audience-holds/${h2.holdId}`, { choice: "drop" })).json.status, "dropped");
  assert.equal(posted.length, n, "nothing posted");

  await guardGroupPost(bot, group(), `Et encore : ${MEMORY}.`, async (t) => { posted.push(t); });
  const h3 = (notices()[before + 2].body as any).action;
  q.run("UPDATE channel_groups SET status = 'blocked' WHERE id = ?", gid);
  const off = await call("POST", `/bots/${bot.id}/audience-holds/${h3.holdId}`, { choice: "original" });
  assert.equal(off.status, 409);
  assert.match(off.json.error, /n'est plus activé/);
  q.run("UPDATE channel_groups SET status = 'allowed' WHERE id = ?", gid);
  const orig = await call("POST", `/bots/${bot.id}/audience-holds/${h3.holdId}`, { choice: "original" });
  assert.equal(orig.json.status, "original");
  assert.equal(posted[posted.length - 1], `Et encore : ${MEMORY}.`);
  assert.equal((await call("POST", `/bots/${bot.id}/audience-holds/nope`, { choice: "safe" })).status, 404);
  assert.equal((await call("POST", `/bots/${bot.id}/audience-holds/${h3.holdId}`, { choice: "maybe" })).status, 400);
});

// ── V1-063: an email to someone outside the team ─────────────────────────────────────────────────────────────────
const turn = (remote: Map<string, any> = new Map()) => ({ user: owner, bot, remote }) as any;

test("outside the team: not the owner, not the same company domain", () => {
  assert.deepEqual(outsideRecipients(owner.id, ["lea@atelier-lea.fr", "marc@atelier-lea.fr", "client@externe.com"]), ["client@externe.com"]);
});

test("an email with a bank account number to an outside address gets a card with a redacted version", () => {
  const input = { to: ["client@externe.com"], subject: "Devis", body: `Bonjour, voici le devis. Pour le virement : ${IBAN}. Le code du portail de la maison de Léa est 4521 depuis mars.` };
  const d = shareGate(turn(), { id: "c1", name: "bot_email_send", input }, { kind: "allow", grant: { by: "words", quote: "envoie le devis au client" } }) as any;
  assert.equal(d.kind, "ask");
  assert.equal(d.once, true);
  assert.deepEqual(d.redaction.findings.map((f: any) => f.kind).sort(), ["iban", "memory"]);
  assert.deepEqual(d.redaction.outside, ["client@externe.com"]);
  assert.ok(!d.redaction.redacted.body.includes("3000 6000") && d.redaction.redacted.body.startsWith("Bonjour, voici le devis."));
  assert.match(d.why, /version expurgée est prête/);
  // To the team only: nothing to check. A "Retry" the owner pressed: kept as it is.
  assert.equal(shareGate(turn(), { id: "c2", name: "bot_email_send", input: { ...input, to: ["marc@atelier-lea.fr"] } }, { kind: "allow" }).kind, "allow");
  assert.equal(shareGate(turn(), { id: "c3", name: "bot_email_send", input }, { kind: "allow", grant: { by: "retry" } }).kind, "allow");
  // The owner dictated the number themselves: only the memory line is left.
  const own = shareGate(turn(), { id: "c4", name: "bot_email_send", input }, { kind: "allow", grant: { by: "words", quote: `envoie mon IBAN ${IBAN} au client` } }) as any;
  assert.deepEqual(own.redaction.findings.map((f: any) => f.kind), ["memory"]);
  // Only a contact detail: no card of its own, but added to a card that asks anyway.
  const mild = { ...input, body: "Vous pouvez joindre Marc au 06 98 76 54 32." };
  assert.equal(shareGate(turn(), { id: "c5", name: "bot_email_send", input: mild }, { kind: "allow" }).kind, "allow");
  const ask = shareGate(turn(), { id: "c6", name: "bot_email_send", input: mild }, { kind: "ask", policyKey: "bot_email_send", title: "t", reason: "r", source: "s" }) as any;
  assert.deepEqual(ask.redaction.findings.map((f: any) => f.kind), ["phone"]);
});

test("a text attachment gets a redacted copy in the library; other files are listed for the owner; only offered copies may replace them", () => {
  const notes = storeBytes(bot.id, "docs", "notes.txt", Buffer.from(`Compte : ${IBAN}\nRendez-vous jeudi.\n`, "utf8")).path;
  const pdf = storeBytes(bot.id, "docs", "plan.pdf", Buffer.from([0x25, 0x50, 0x44, 0x46, 0, 1, 2])).path;
  const remote = new Map([["gmail__mail_send", { remoteName: "mail_send" }]]);
  const input = { to: "client@externe.com", subject: "Docs", body: "Ci-joint.", attachments: [notes, pdf] };
  const d = shareGate(turn(remote), { id: "m1", name: "gmail__mail_send", input }, { kind: "ask", policyKey: "gmail: mail_send", title: "t", reason: "r", source: "s" }) as any;
  assert.deepEqual(d.redaction.findings.map((f: any) => f.kind).sort(), ["iban", "unread_file"]);
  const copy = d.redaction.files[0];
  assert.equal(copy.from, notes);
  assert.ok(copy.to.startsWith("expurge/"));
  const text = readLibraryFile(bot.id, copy.to).toString("utf8");
  assert.ok(!text.includes("3000 6000") && text.includes("Rendez-vous jeudi."));
  assert.deepEqual(swapAttachments(input.attachments, "redacted", d.redaction), [copy.to, pdf]);
  assert.equal(swapAttachments(input.attachments, input.attachments, d.redaction), null);
  assert.match(String(swapAttachments(input.attachments, ["docs/autre.txt", pdf], d.redaction)), /Only the redacted copies/);
  // The same check again reuses the copy (no new file each time).
  const again = shareGate(turn(remote), { id: "m2", name: "gmail__mail_send", input }, { kind: "ask", policyKey: "k", title: "t", reason: "r", source: "s" }) as any;
  assert.equal(again.redaction.files[0].to, copy.to);
});

test("on the card, « Utiliser la version expurgée » becomes the approved action: redacted words and redacted copies", async () => {
  const { applyDraftEdit, draftField } = await import("../src/agent/draftedit.js");
  const { actionHash } = await import("../src/agent/executions.js");
  const { approvals, paused, laneKey } = await import("../src/store.js");
  const notes = storeBytes(bot.id, "docs", "contrat.md", Buffer.from(`# Contrat\nIBAN : ${IBAN}\n`, "utf8")).path;
  const call0 = { type: "tool_use" as const, id: "c_red", name: "gmail_main__mail_send", input: { to: "client@externe.com", subject: "Contrat", body: `Voici le contrat. IBAN : ${IBAN}.`, attachments: [notes] } };
  const remote = new Map([["gmail_main__mail_send", { remoteName: "mail_send" }]]);
  const verdict = shareGate(turn(remote), call0, { kind: "ask", policyKey: "gmail: mail_send", title: "t", reason: "r", source: "s" }) as any;
  const field = draftField(call0, verdict) as any;
  assert.ok(field.draft && field.redaction, "the card carries the draft and the offer");
  const rec = bots.byId(bot.id)!;
  const card = rows.append(rec, { kind: "card", card: { type: "approval", approvalId: "apr_red1", title: "Send?", detail: "", tool: "gmail", source: "Gmail", status: "pending", ...field } });
  approvals.create(rec.id, rec.userId, rec.generation, card.seq, "gmail", "apr_red1", actionHash(call0.name, call0.input));
  paused.set(laneKey(bot.id, 0), { system: "", tools: [], modelRef: "script:script-1", pending: [call0], results: [], stepSeq: {}, generation: rec.generation, approvalId: "apr_red1", depth: 0, endTurn: false });
  // Something else than the offered copy is refused, and nothing changes.
  assert.match(String(applyDraftEdit(rec.userId, "apr_red1", { attachments: ["docs/autre.md"] })), /copies expurgées/);
  assert.equal(applyDraftEdit(rec.userId, "apr_red1", { ...field.redaction.redacted, attachments: "redacted" }), null);
  const state = paused.get<{ pending: { input: Record<string, unknown> }[] }>(laneKey(bot.id, 0))!;
  assert.ok(!String(state.pending[0].input.body).includes("3000 6000"));
  assert.deepEqual(state.pending[0].input.attachments, [field.redaction.files[0].to]);
  assert.equal(approvals.byId("apr_red1")!.status, "pending");
  approvals.resolve("apr_red1", "allowed");
  assert.equal(approvals.consume("apr_red1", actionHash(call0.name, call0.input)), false, "the original is no longer the approved action");
  assert.equal(approvals.consume("apr_red1", actionHash(call0.name, state.pending[0].input)), true, "the redacted one is");
  paused.clear(laneKey(bot.id, 0));
});
