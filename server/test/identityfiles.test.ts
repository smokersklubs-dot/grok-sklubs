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
  const r = await call("POST", "/auth/signup", { email, name: "Probe", password: "password-1", locale: "en" });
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
  const put = await call("PUT", `/bots/${botA}/identity-files/heartbeat`, { content: off }, cookieA);
  assert.equal(put.status, 200);
  assert.equal(put.json.changed, 1);
  assert.equal(routines.byId(r.id)!.enabled, false);

  const on = put.json.heartbeat.replace("- [ ]", "- [x]");
  await call("PUT", `/bots/${botA}/identity-files/heartbeat`, { content: on }, cookieA);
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
