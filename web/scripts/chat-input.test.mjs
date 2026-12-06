// Chat box comfort (sweep reports Hermes / OpenClaw / Agent Zero): a draft kept on the device (lib/draftkeep.ts), the
// Enter / Ctrl+Enter setting (lib/enterkey.ts) and the built-in « / » commands (lib/slashbuiltins.ts).
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { clearDraft, draftKey, draftsToPrune, DRAFT_MAX_AGE, loadDraft, parseDraft, restoredUploads, saveDraft, serializeDraft } from "../src/lib/draftkeep.ts";
import { enterSends, parseEnterMode } from "../src/lib/enterkey.ts";
import { BUILTINS, lastReplySeq, localCommand, matchBuiltins } from "../src/lib/slashbuiltins.ts";
import { en } from "../src/i18n/en.ts";
import { fr } from "../src/i18n/fr.ts";

function memoryStorage() {
  const m = new Map();
  return { get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}
const file = { name: "devis.pdf", path: "uploads/abc/devis.pdf", mime: "application/pdf", size: 1200 };

test("draft: kept per bot and conversation, words and the files already sent; cleared when empty", () => {
  const s = memoryStorage();
  saveDraft("alice", "bot_a", 3, "Bonjour, peux-tu", [file], s);
  assert.deepEqual(loadDraft("alice", "bot_a", 3, s)?.text, "Bonjour, peux-tu");
  assert.deepEqual(loadDraft("alice", "bot_a", 3, s)?.files, [file]);
  assert.equal(loadDraft("alice", "bot_a", 4, s), null, "another conversation of the same bot has its own draft");
  assert.equal(loadDraft("alice", "bot_b", 3, s), null);
  saveDraft("alice", "bot_a", 3, "   ", [], s);
  assert.equal(s.getItem(draftKey("alice", "bot_a", 3)), null, "an emptied box removes the draft");
  saveDraft("alice", "bot_a", 3, "x", [], s); clearDraft("alice", "bot_a", 3, s);
  assert.equal(loadDraft("alice", "bot_a", 3, s), null, "sent: cleared");
});

test("drafts and their attachments are isolated on the same browser even when two accounts use the same bot", () => {
  const s = memoryStorage();
  s.setItem("sklubot.draft.bot_a:3", serializeDraft("Unscoped", [file]));
  assert.equal(loadDraft("bob", "bot_a", 3, s), null);
  saveDraft("alice", "bot_a", 3, "Alice's draft", [file], s);
  assert.equal(loadDraft("bob", "bot_a", 3, s), null);
  assert.equal(loadDraft(undefined, "bot_a", 3, s), null);
  saveDraft("bob", "bot_a", 3, "Bob's draft", [], s);
  assert.equal(loadDraft("bob", "bot_a", 3, s)?.text, "Bob's draft");
  clearDraft("bob", "bot_a", 3, s);
  assert.deepEqual(loadDraft("alice", "bot_a", 3, s)?.files, [file]);
});

test("draft: only uploads/ paths are kept, never a path that climbs out; broken or old values are dropped", () => {
  const v = JSON.parse(serializeDraft("t", [file, { name: "x", path: "../etc/passwd", mime: "", size: 1 }, { name: "y", path: "uploads/../../x", mime: "", size: 1 }]));
  assert.deepEqual(v.files, [file]);
  assert.equal(serializeDraft("", []), null);
  assert.equal(parseDraft("{not json"), null);
  assert.equal(parseDraft(JSON.stringify({ text: "vieux", files: [], at: Date.now() - DRAFT_MAX_AGE - 1 })), null, "older than 30 days");
  assert.equal(parseDraft(JSON.stringify({ text: "x".repeat(200_000), at: Date.now() })).text.length, 100_000);
});

test("draft: at most 30 kept, the oldest go first", () => {
  const now = Date.now();
  const entries = Array.from({ length: 33 }, (_, i) => ({ key: `k${i}`, at: now - i * 1000 }));
  assert.deepEqual(draftsToPrune(entries, now), ["k30", "k31", "k32"]);
  assert.deepEqual(draftsToPrune([{ key: "old", at: now - DRAFT_MAX_AGE - 5 }, { key: "new", at: now }], now), ["old"]);
});

test("draft: restored files come back as ready attachments, never twice, within the room left", () => {
  const back = restoredUploads([file, { ...file, path: "uploads/abc/b.png", name: "b.png" }], [{ attachment: file }], 5);
  assert.equal(back.length, 1);
  assert.equal(back[0].status, "ready");
  assert.equal(back[0].attachment.path, "uploads/abc/b.png");
  assert.equal(restoredUploads([file], [], 0).length, 0);
});

const key = (k, mods = {}) => ({ key: k, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, ...mods });
test("Enter: sends with a keyboard, a new line on a touch keyboard by default; the setting decides; Ctrl+Enter always sends", () => {
  assert.equal(enterSends(key("Enter"), "auto", false), true);
  assert.equal(enterSends(key("Enter"), "auto", true), false, "a phone's Enter makes a new line");
  assert.equal(enterSends(key("Enter", { shiftKey: true }), "auto", false), false);
  assert.equal(enterSends(key("Enter"), "enter", true), true, "« Entrée envoie » chosen: also on a phone");
  assert.equal(enterSends(key("Enter"), "ctrl", false), false, "« Ctrl+Entrée envoie »: Enter is a new line");
  for (const mode of ["auto", "enter", "ctrl"]) for (const touch of [true, false]) {
    assert.equal(enterSends(key("Enter", { ctrlKey: true }), mode, touch), true);
    assert.equal(enterSends(key("Enter", { metaKey: true }), mode, touch), true);
  }
  assert.equal(enterSends(key("a"), "enter", false), false);
  assert.equal(parseEnterMode("ctrl"), "ctrl");
  assert.equal(parseEnterMode("bogus"), "auto");
  assert.equal(parseEnterMode(null), "auto");
});

test("« / »: the built-in commands are listed, /modele and /reessayer among them, each with its words in both languages", () => {
  assert.equal(matchBuiltins("").length, BUILTINS.length);
  assert.deepEqual(matchBuiltins("mod").map((b) => b.name), ["modele"]);
  assert.deepEqual(matchBuiltins("rée").map((b) => b.name), ["reessayer"], "accents do not matter");
  assert.equal(matchBuiltins("comp")[0].name, "compact");
  assert.equal(matchBuiltins("obj")[0].name, "objectif");
  assert.deepEqual(matchBuiltins("zzz"), []);
  for (const b of BUILTINS) { assert.ok(fr[b.hint], `fr ${b.hint}`); assert.ok(en[b.hint], `en ${b.hint}`); }
  for (const k of ["slashb.title", "slashb.noReply", "draft.restored", "draft.discard", "enter.title", "enter.auto", "enter.auto.hint", "enter.enter", "enter.ctrl"]) { assert.ok(fr[k] && en[k], k); }
});

test("« / »: /modele and /reessayer run in the app; anything else goes out", () => {
  assert.equal(localCommand("/modele"), "model");
  assert.equal(localCommand(" /Modèle "), "model");
  assert.equal(localCommand("/réessayer"), "retry");
  assert.equal(localCommand("/retry"), "retry");
  assert.equal(localCommand("/modele gpt"), null);
  assert.equal(localCommand("/compact"), null);
  const rows = [
    { seq: 1, body: { kind: "message", role: "user" } },
    { seq: 2, body: { kind: "message", role: "assistant" } },
    { seq: 3, thread: 2, body: { kind: "message", role: "assistant" } },
    { seq: 4, body: { kind: "event" } },
  ];
  assert.equal(lastReplySeq(rows), 2, "the latest reply of the main chat, threads and events skipped");
  assert.equal(lastReplySeq([...rows, { seq: 5, body: { kind: "message", role: "user" } }]), null, "the owner spoke last: nothing to write again");
  assert.equal(lastReplySeq([{ seq: 1, body: { kind: "message", role: "assistant", streaming: true } }]), null);
});

test("source pills: one per web address the answer relies on — its sources and every link in its text", async () => {
  const { answerPills, linksIn, siteOf, faviconUrl, MAX_PILLS } = await import("../src/lib/sourcepills.ts");
  const text = "Selon [Le Monde](https://www.lemonde.fr/article-1) et <https://insee.fr/stats>, voir https://service-public.fr/particuliers. Pas ici : `https://code.example.com` ni\n```\nhttps://bloc.example.com\n```";
  assert.deepEqual(linksIn(text), ["https://www.lemonde.fr/article-1", "https://insee.fr/stats", "https://service-public.fr/particuliers"], "code is skipped, the final dot is not part of the address");
  const { pills, more } = answerPills([{ url: "https://insee.fr/stats", title: "Insee" }, { url: "javascript:alert(1)" }], text);
  assert.deepEqual(pills.map((p) => p.site), ["insee.fr", "lemonde.fr", "service-public.fr"], "sources first, the same page once, www. dropped, no javascript: pill");
  assert.equal(pills[0].title, "Insee");
  assert.equal(more, 0);
  const many = Array.from({ length: 11 }, (_, i) => `https://site${i}.example.org/`).join(" ");
  const r = answerPills([], many);
  assert.equal(r.pills.length, MAX_PILLS);
  assert.equal(r.more, 11 - MAX_PILLS);
  assert.equal(siteOf("ftp://x.org"), null);
  assert.equal(faviconUrl("lemonde.fr"), "/api/favicon?host=lemonde.fr", "the icon comes from our server, never from the site");
});
