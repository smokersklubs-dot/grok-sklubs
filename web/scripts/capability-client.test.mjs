// Lot D — the typed client of the server's capability projection (src/lib/capabilityClient.ts) and the catalogue of
// options (server/src/clientshared/optionscatalog.ts written from docs/experience/OPTIONS-INTERFACE.csv): a failed read
// or a wrong shape is never shown as « disponible »; answers are kept briefly and dropped when the server says so;
// this device's limits are added on top; every reason and every option shown by name has its words.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACCOUNT_IDS, AGENT_IDS, CLIENT_CACHE_MS, createCapabilityClient, parseCapability, parseProjection, withExpected } from "../src/lib/capabilityClient.ts";
import { optionCapability, refinePush, refineVoice, pushServerCapability, dependencyState, countStates } from "../../server/src/clientshared/capabilities.ts";
import { OPTION_ROWS } from "../../server/src/clientshared/optionscatalog.ts";
import { catalogRows, render } from "../../scripts/options-catalog.mjs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const good = { scope: "account", botId: null, viewer: "owner", computedAt: 1, capabilities: [{ id: "models", state: "available", reason: "ready", action: null }], options: [], agents: [] };

test("a wrong shape is a failed read; a capability the contract does not know is temporarily unavailable, never available", () => {
  assert.equal(parseProjection(null, "account"), null);
  assert.equal(parseProjection({ ...good, scope: "agent" }, "account"), null, "the wrong scope");
  assert.equal(parseProjection({ ...good, capabilities: "yes" }, "account"), null);
  assert.equal(parseProjection("<html>", "account"), null, "an error page instead of JSON");
  assert.deepEqual(parseCapability({ id: "models", state: "maybe", reason: "ready", action: null }), { id: "models", state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } });
  assert.equal(parseCapability({ id: "models", state: "available", reason: 3, action: null }).state, "temporarily_unavailable");
  assert.equal(parseCapability({ id: "models", state: "available", reason: "ready", action: { kind: "rm -rf" } }).state, "temporarily_unavailable", "an unknown action");
  assert.equal(parseCapability({ state: "available" }), null, "no id: left out");
  assert.deepEqual(parseCapability({ id: "tool:x", state: "available", reason: "toolReady", action: { kind: "connectors" }, params: { name: "X", evil: { a: 1 } } }).params, { name: "X" }, "only plain params");
  const p = parseProjection({ ...good, capabilities: [...good.capabilities, { id: "push", state: "on", reason: "x", action: null }] }, "account");
  assert.equal(p.capabilities.find((c) => c.id === "push").state, "temporarily_unavailable");
});

test("what the screens expect is there: a failed read lists each as temporarily unavailable with « Réessayer »", () => {
  const failed = withExpected(null, ACCOUNT_IDS);
  assert.deepEqual(failed.map((c) => c.id), [...ACCOUNT_IDS]);
  assert.equal(failed.every((c) => c.state === "temporarily_unavailable" && c.action?.kind === "retry"), true);
  assert.equal(withExpected(null, AGENT_IDS).some((c) => c.state === "available"), false);
  const partial = withExpected(parseProjection(good, "account"), ACCOUNT_IDS);
  assert.equal(partial.find((c) => c.id === "models").state, "available");
  assert.equal(partial.find((c) => c.id === "telephony").state, "temporarily_unavailable", "missing from the answer: not available");
});

test("the client: one request for concurrent screens, kept briefly, dropped on invalidate; a failure is remembered as failed", async () => {
  let clock = 1000, calls = 0, fail = false;
  const client = createCapabilityClient(async (path) => { calls++; if (fail) throw new Error("502"); return path === "/capabilities" ? good : { ...good, scope: "agent", botId: "b1" }; }, () => clock);
  let told = 0;
  client.subscribe(() => told++);
  await Promise.all([client.account(), client.account()]);
  assert.equal(calls, 1, "shared request");
  assert.equal(client.read("/capabilities").value.capabilities[0].state, "available");
  await client.account();
  assert.equal(calls, 1, "kept");
  clock += CLIENT_CACHE_MS + 1;
  await client.account();
  assert.equal(calls, 2, "read again after the delay");
  client.invalidate();
  await client.account();
  assert.equal(calls, 3, "read again after the server's event");
  fail = true;
  await client.account(true);
  assert.deepEqual([client.read("/capabilities").value, client.read("/capabilities").failed], [null, true], "a failure never keeps an old « available »");
  fail = false;
  await client.agent("b1", true);
  assert.equal(client.read("/bots/b1/capabilities").value.botId, "b1");
  assert.ok(told >= 4);
});

test("this device over the server: push support and the browser's own speech", () => {
  const server = pushServerCapability({ publicKey: "k", devices: 2 });
  assert.equal(server.state, "available");
  assert.equal(refinePush(server, "unsupported", false).state, "not_supported");
  assert.equal(refinePush(server, "denied", false).state, "not_allowed");
  assert.equal(refinePush(server, "ok", false).reason, "pushOff", "another device is subscribed, not this one");
  assert.equal(refinePush(pushServerCapability({ publicKey: "", devices: 0 }), "ok", true).reason, "pushNoKey");
  assert.equal(refineVoice({ id: "voice", state: "needs_setup", reason: "voiceNone", action: null }, true).reason, "voiceBrowser");
  assert.equal(refineVoice({ id: "voice", state: "temporarily_unavailable", reason: "loadFailed", action: null }, true).state, "temporarily_unavailable", "a failed read stays failed");
});

test("the catalogue of options is written from the CSV (142 rows), and its rules", () => {
  assert.equal(read("../../server/src/clientshared/optionscatalog.ts"), render(catalogRows()), "run node scripts/options-catalog.mjs");
  assert.equal(OPTION_ROWS.length, 142);
  const counts = countStates(OPTION_ROWS.map((r) => optionCapability(r, [{ id: "models", state: "available", reason: "ready", action: null }], false)));
  assert.equal(counts.not_delivered, 17);
  assert.equal(counts.not_supported, 8);
  const row = (id) => OPTION_ROWS.find((r) => r.id === id);
  assert.equal(optionCapability(row("OPS01"), [], true).state, "available", "the server's owner");
  assert.equal(optionCapability(row("OPS01"), [], false).reason, "serverOwnerOnly");
  assert.equal(optionCapability(row("INT01"), [], true).state, "temporarily_unavailable", "its model not known: never available");
  assert.equal(dependencyState("mail", [{ id: "app:a", state: "available", reason: "appReady", action: null, params: { app: "outlook" } }]), "available");
  assert.equal(dependencyState("mail", []), "needs_setup");
});

test("every reason and every option shown by name has its words in the ten languages", () => {
  const src = read("../../server/src/clientshared/capabilities.ts");
  const reasons = [...src.slice(src.indexOf("export type CapabilityReason"), src.indexOf("export type CapabilityAction")).matchAll(/"([a-zA-Z]+)"/g)].map((m) => m[1]);
  const named = OPTION_ROWS.filter((r) => r.delivery !== "built").map((r) => `opt.${r.id}`);
  for (const lang of ["fr", "en", "es", "de", "it", "pt", "zh", "ja", "ar", "hi"]) {
    const dict = read(`../src/i18n/${lang}.ts`);
    for (const r of reasons) assert.match(dict, new RegExp(`"cap\\.reason\\.${r}": "`), `${lang} cap.reason.${r}`);
    for (const k of named) assert.match(dict, new RegExp(`"${k.replace(".", "\\.")}": "`), `${lang} ${k}`);
  }
});

test("account cache: changing account immediately hides old data and ignores in-flight replies", async () => {
  let owner = "owner-a";
  const pending = [];
  const client = createCapabilityClient((path, account) => new Promise(resolve => pending.push({ path, account, resolve })), () => 1000, () => owner);
  const a = client.account();
  assert.equal(pending[0].account, "owner-a");
  owner = "owner-b";
  assert.equal(client.read("/capabilities").value, null);
  const b = client.account();
  assert.equal(pending[1].account, "owner-b");
  pending[0].resolve({ ...good, agents: [{ botId: "private-a", capabilities: good.capabilities }] });
  await a;
  assert.equal(client.read("/capabilities").value, null);
  pending[1].resolve(good);
  await b;
  assert.deepEqual(client.read("/capabilities").value.agents, []);
  owner = null;
  assert.equal(client.read("/capabilities").value, null);
  await client.account();
  assert.equal(pending.length, 2, "signed-out client makes no request");
});

test("wrong agent identity cannot populate a capability slot", async () => {
  const client = createCapabilityClient(async () => ({ ...good, scope: "agent", botId: "other" }));
  await client.agent("expected");
  assert.equal(client.read("/bots/expected/capabilities").value, null);
  assert.equal(client.read("/bots/expected/capabilities").failed, true);
});
