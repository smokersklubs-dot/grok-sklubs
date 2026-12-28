import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Spec 09, V1-040 / V1-045 (memberprefs.ts): a shared bot keeps each person's own preferences, applies them only in that
// person's private conversation, never shows them to anyone else (the owner sees counts only), and forgets them when the
// person leaves the workspace.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-memberprefs-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.PUBLIC_URL = "https://sklubot.example";
delete process.env.OPEN_SIGNUP;
delete process.env.AUX_MODEL;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { users } = await import("../src/store.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
const { q } = await import("../src/db.js");
import type { Block, TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Row } from "../src/shared.js";

/** What each turn's opening message said, and which tools it was offered, keyed by the marker in the message. */
const seen = new Map<string, { said: string; tools: string[] }>();
const usage = { inputTokens: 1, outputTokens: 1, cachedTokens: 0 };
registerProvider({
  id: "script", label: "Scripted", models: ["script-1"], available: () => true,
  async runTurn(req: TurnRequest): Promise<TurnResult> {
    const last = req.messages[req.messages.length - 1];
    const result = last.content.find((b) => b.type === "tool_result") as { content: unknown } | undefined;
    if (result) return { content: [{ type: "text", text: `Tool said: ${JSON.stringify(result.content).slice(0, 300)}` }] as Block[], stopReason: "end", model: "script-1", usage };
    const said = last.content.filter((b) => b.type === "text").map((b) => (b as { text: string }).text).join("\n");
    const marker = /(MSG-\w+)/.exec(said)?.[1] ?? "?";
    seen.set(marker, { said, tools: req.tools.map((t) => t.name) });
    const save = /SAVEPREF:([^\n]+)/.exec(said);
    if (save) return { content: [{ type: "tool_use", id: `c_${marker}`, name: "member_pref_save", input: { text: save[1].trim() } }] as Block[], stopReason: "tool_use", model: "script-1", usage };
    const mem = /MEMSAVE:([^\n]+)/.exec(said);
    if (mem) return { content: [{ type: "tool_use", id: `c_${marker}`, name: "memory_save", input: { text: mem[1].trim() } }] as Block[], stopReason: "tool_use", model: "script-1", usage };
    const forget = /FORGETALL/.test(said);
    if (forget) return { content: [{ type: "tool_use", id: `c_${marker}`, name: "member_pref_forget", input: { all: true } }] as Block[], stopReason: "tool_use", model: "script-1", usage };
    return { content: [{ type: "text", text: `Reply to ${marker}` }] as Block[], stopReason: "end", model: "script-1", usage };
  },
});

let alice = "";
async function call(method: string, url: string, body?: unknown, as = alice) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie: as, origin: "https://sklubot.example", host: "sklubot.example" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, cookie: (res.headers.get("set-cookie") ?? "").split(";")[0] };
}
const person = (email: string, name: string) => { const u = users.create(email, name, hashPassword("mot-de-passe-test"), "fr"); return { id: u.id, cookie: `${SESSION_COOKIE}=${createSession(u.id).token}` }; };
async function until<T>(probe: () => Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 800; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}
const texts = (rows: Row[]) => rows.filter((r) => r.body.kind === "message").map((r) => (r.body as { text: string }).text).join(" | ");
let botId = "", wsId = "";
let bob = { id: "", cookie: "" }, carl = { id: "", cookie: "" }, dave = { id: "", cookie: "" };
const say = async (who: { cookie: string }, marker: string, extra = "") => {
  assert.equal((await call("POST", `/bots/${botId}/messages`, { text: `${marker} ${extra}`.trim() }, who.cookie)).status, 200);
  await until(async () => { const t = texts((await call("GET", `/bots/${botId}/rows`, undefined, who.cookie)).json.rows); const at = t.indexOf(marker); return at >= 0 && /Reply to|Tool said:/.test(t.slice(at + marker.length)); }, marker);
  return seen.get(marker)!;
};
const about = (who: { cookie: string }) => call("GET", `/bots/${botId}/about-me`, undefined, who.cookie);

test("setup: Alice shares her bot (private conversations) with Bob and Carl (members) and Dave (admin)", async () => {
  alice = (await call("POST", "/auth/signup", { email: "alice@example.com", name: "Alice", password: "mot-de-passe-test" })).cookie;
  botId = (await call("GET", "/bots")).json.bots[0].id;
  await call("PATCH", `/bots/${botId}`, { model: "script:script-1", autonomy: "trusted" });
  bob = person("bob@example.com", "Bob"); carl = person("carl@example.com", "Carl"); dave = person("dave@example.com", "Dave");
  wsId = (await call("POST", "/workspaces", { name: "Studio" })).json.workspace.id;
  for (const [p, role] of [[bob, "member"], [carl, "member"], [dave, "admin"]] as const) {
    const inv = (await call("POST", `/workspaces/${wsId}/invites`, { email: users.byId(p.id)!.email, role })).json.invite;
    assert.equal((await call("POST", "/invites/accept", { token: new URL(inv.link).searchParams.get("invite") }, p.cookie)).status, 200);
  }
  assert.equal((await call("PUT", `/bots/${botId}/share`, { workspaceId: wsId, access: "all" })).status, 200);
  const a = await about(bob);
  assert.equal(a.status, 200, a.text);
  assert.deepEqual(a.json.prefs, []);
  assert.equal(a.json.max, 40); assert.equal(a.json.maxChars, 300); assert.equal(a.json.applies, true); assert.equal(a.json.canEdit, true);
  assert.equal(a.json.ownerName, "Alice");
  assert.equal((await about({ cookie: alice })).status, 400, "the owner has the bot's memory, not this page");
});

test("Bob's preferences reach the model only in Bob's own conversation; Carl and Alice never get them", async () => {
  const added = await call("POST", `/bots/${botId}/about-me/prefs`, { text: "  Réponses   courtes, BOBPREF-tutoiement  " }, bob.cookie);
  assert.equal(added.status, 200, added.text);
  assert.equal(added.json.prefs[0].text, "Réponses courtes, BOBPREF-tutoiement", "spaces folded");
  const b = await say(bob, "MSG-bob1");
  assert.ok(b.said.includes("BOBPREF-tutoiement") && b.said.includes("Bob's personal preferences"), b.said);
  assert.ok(b.said.includes("ONLY while you work for Bob"), "labelled as Bob's own");
  assert.ok(b.tools.includes("member_pref_save") && b.tools.includes("member_pref_forget"), "the tools are offered on a shared bot");
  const c = await say(carl, "MSG-carl1");
  assert.ok(!c.said.includes("BOBPREF"), c.said);
  assert.ok(c.said.includes("Carl has no personal preference"), c.said);
  await call("POST", `/bots/${botId}/messages`, { text: "MSG-alice1" });
  await until(async () => seen.get("MSG-alice1"), "alice turn");
  assert.ok(!seen.get("MSG-alice1")!.said.includes("BOBPREF") && !seen.get("MSG-alice1")!.said.includes("personal preference"), "never in the owner's turn");
});

test("the bot saves a preference for the person it talks to, only for them; secrets masked; memory_save refused there", async () => {
  await say(carl, "MSG-carl2", "SAVEPREF: CARLPREF comptes rendus le lundi, mot de passe: Hunter2-Secret99");
  await until(async () => (await about(carl)).json.prefs.length === 1, "carl's line saved");
  const carlPrefs = (await about(carl)).json.prefs;
  assert.equal(carlPrefs[0].source, "bot");
  assert.ok(carlPrefs[0].text.includes("CARLPREF") && !carlPrefs[0].text.includes("Hunter2-Secret99"), carlPrefs[0].text);
  assert.ok(!JSON.stringify((await about(bob)).json).includes("CARLPREF"), "Bob never sees Carl's lines");
  const next = await say(carl, "MSG-carl3");
  assert.ok(next.said.includes("CARLPREF") && !next.said.includes("BOBPREF"), next.said);
  // The owner's memory is not where a member's personal facts go (memory_save asks the owner after a member's message;
  // even approved, it refuses in a person's private conversation).
  const { builtinTools } = await import("../src/agent/tools.js");
  const { bots } = await import("../src/store.js");
  const thread = q.get<{ seq: number }>("SELECT seq FROM member_threads WHERE bot_id = ? AND user_id = ?", botId, bob.id)!.seq;
  const bot = bots.byId(botId)!, owner = users.byId(bot.userId)!;
  const memSave = builtinTools({ owner: owner.id }).find((t) => t.spec.name === "memory_save")!;
  const out = await memSave.run({ text: "Bob aime le vert" }, { bot, user: owner, depth: 0, signal: new AbortController().signal, origin: "member", thread });
  assert.equal(out.isError, true);
  assert.match(String(out.content), /member_pref_save/);
  assert.ok(!q.all<{ text: string }>("SELECT text FROM memories WHERE bot_id = ?", botId).some((r) => r.text.includes("Bob aime le vert")));
  // Outside a member's private conversation, the tool refuses (the owner's own chat).
  await call("POST", `/bots/${botId}/messages`, { text: "MSG-alice2 SAVEPREF: ALICEPREF" });
  await until(async () => texts((await call("GET", `/bots/${botId}/rows`)).json.rows).includes("Not available here"), "refused for the owner");
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM member_prefs WHERE text LIKE '%ALICEPREF%'")!.n, 0);
});

test("a member never reads, changes or deletes another member's line; the owner sees counts, not text", async () => {
  const carlId = (await about(carl)).json.prefs[0].id;
  const bobId = (await about(bob)).json.prefs[0].id;
  assert.equal((await call("PUT", `/bots/${botId}/about-me/prefs/${carlId}`, { text: "hacked" }, bob.cookie)).status, 404);
  assert.equal((await call("DELETE", `/bots/${botId}/about-me/prefs/${carlId}`, undefined, bob.cookie)).status, 404);
  assert.equal((await about(carl)).json.prefs.length, 1);
  const counts = await call("GET", `/bots/${botId}/member-prefs`);
  assert.equal(counts.status, 200);
  assert.deepEqual(counts.json.members.map((m: any) => [m.name, m.count]), [["Bob", 1], ["Carl", 1]]);
  assert.ok(!/BOBPREF|CARLPREF/.test(counts.text), "counts only");
  assert.equal((await call("GET", `/bots/${botId}/member-prefs`, undefined, dave.cookie)).status, 404, "an admin sees nothing of it");
  assert.equal((await call("GET", `/bots/${botId}/member-prefs`, undefined, bob.cookie)).status, 404);
  assert.equal((await call("DELETE", `/bots/${botId}/member-prefs/${carl.id}`, undefined, bob.cookie)).status, 404);
  // Edit, delete one, limits.
  const edited = await call("PUT", `/bots/${botId}/about-me/prefs/${bobId}`, { text: "BOBPREF-vouvoiement" }, bob.cookie);
  assert.equal(edited.json.prefs[0].text, "BOBPREF-vouvoiement");
  assert.equal((await call("POST", `/bots/${botId}/about-me/prefs`, { text: "x".repeat(301) }, bob.cookie)).status, 400);
  assert.equal((await call("POST", `/bots/${botId}/about-me/prefs`, { text: "   " }, bob.cookie)).status, 400);
  for (let i = 1; i < 40; i++) assert.equal((await call("POST", `/bots/${botId}/about-me/prefs`, { text: `ligne ${i}` }, bob.cookie)).status, 200);
  const full = await call("POST", `/bots/${botId}/about-me/prefs`, { text: "une de trop" }, bob.cookie);
  assert.equal(full.status, 409);
  assert.match(full.json.error, /40 préférences/, "in the person's language");
  assert.equal((await call("POST", `/bots/${botId}/about-me/prefs`, { text: "LIGNE 3" }, bob.cookie)).json.prefs.length, 40, "the same line again adds nothing");
  assert.equal((await call("DELETE", `/bots/${botId}/about-me/prefs/${bobId}`, undefined, bob.cookie)).json.prefs.length, 39);
  assert.equal((await call("DELETE", `/bots/${botId}/about-me/prefs`, undefined, bob.cookie)).json.prefs.length, 0);
  assert.equal((await about(carl)).json.prefs.length, 1, "Bob's « delete all » is his own only");
});

test("the bot forgets on the person's request; the owner can purge a person; leaving the workspace deletes the lines", async () => {
  await call("POST", `/bots/${botId}/about-me/prefs`, { text: "BOBPREF-again" }, bob.cookie);
  await say(bob, "MSG-bob3", "FORGETALL");
  await until(async () => (await about(bob)).json.prefs.length === 0, "forgotten by the bot");
  await call("POST", `/bots/${botId}/about-me/prefs`, { text: "BOBPREF-3" }, bob.cookie);
  const purged = await call("DELETE", `/bots/${botId}/member-prefs/${bob.id}`);
  assert.equal(purged.status, 200);
  assert.deepEqual(purged.json.members.map((m: any) => m.name), ["Carl"]);
  assert.equal((await call("DELETE", `/bots/${botId}/member-prefs/${bob.id}`)).status, 404);
  assert.equal((await call("DELETE", `/workspaces/${wsId}/members/${carl.id}`)).status, 200);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM member_prefs WHERE user_id = ?", carl.id)!.n, 0, "removed: Carl's lines are gone");
  assert.equal((await about(carl)).status, 404, "no access any more");
});

test("in « shared » mode nothing is applied: one conversation for everyone", async () => {
  await call("POST", `/bots/${botId}/about-me/prefs`, { text: "BOBPREF-shared" }, bob.cookie);
  assert.equal((await call("PUT", `/bots/${botId}/member-chats`, { mode: "shared" })).status, 200);
  assert.equal((await about(bob)).json.applies, false);
  const b = await say(bob, "MSG-bob4");
  assert.ok(!b.said.includes("BOBPREF"), b.said);
  assert.ok(!b.tools.includes("member_pref_save"), "not offered in shared mode");
  // Stopping the share forgets the lines kept through it.
  assert.equal((await call("DELETE", `/bots/${botId}/share`)).status, 200);
  assert.equal(q.get<{ n: number }>("SELECT COUNT(*) AS n FROM member_prefs WHERE bot_id = ?", botId)!.n, 0);
});
