// The capability availability contract (server/src/clientshared/capabilities.ts): six states, a concrete reason and the
// resolving action; an answer that could not be loaded is never « available »; every reason has its words.
//
//   npm test -w web
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CAPABILITY_STATES, appCapability, computerCapability, devicesCapability, imagesCapability, modelsCapability, needsAttention, offline, pushCapability, sortCapabilities,
  telephonyCapability, toolCapability, videoCapability, voiceCapability,
} from "../../server/src/clientshared/capabilities.ts";

const ok = (value) => ({ ok: true, value });
const failed = { ok: false };

test("six states, in the dossier's words", () => {
  assert.deepEqual([...CAPABILITY_STATES], ["available", "needs_setup", "not_allowed", "temporarily_unavailable", "not_delivered", "not_supported"]);
});

test("models: a real model is available; none or only the demo is to set up; a failed answer is temporarily unavailable", () => {
  assert.equal(modelsCapability(ok([{ ref: "openai:gpt" }])).state, "available");
  assert.deepEqual(modelsCapability(ok([])), { id: "models", state: "needs_setup", reason: "noModel", action: { kind: "settings", section: "models" } });
  assert.equal(modelsCapability(ok([{ ref: "demo:echo" }])).reason, "modelsDemoOnly");
  assert.deepEqual(modelsCapability(failed), { id: "models", state: "temporarily_unavailable", reason: "loadFailed", action: { kind: "retry" } });
  assert.equal(modelsCapability(null).state, "temporarily_unavailable", "not loaded yet is not « available »");
});

test("computers: none on this server is a server limit; asleep is still available", () => {
  assert.equal(computerCapability({ kind: "none", desktops: [] }).state, "not_supported");
  assert.equal(computerCapability({ kind: "linux", desktops: [{ open: false }] }).reason, "computerAsleep");
  assert.deepEqual(computerCapability({ kind: "linux", desktops: [{ open: true }, { open: true }] }).params, { n: 2 });
  assert.equal(computerCapability(null).state, "temporarily_unavailable");
});

test("linked devices, voice, telephony", () => {
  assert.equal(devicesCapability(ok([])).state, "needs_setup");
  assert.equal(devicesCapability(ok([{ status: "offline" }])).state, "temporarily_unavailable");
  assert.equal(devicesCapability(ok([{ status: "online" }, { status: "paused" }])).state, "available");
  assert.equal(voiceCapability(ok({ mode: "server" }), false).reason, "voiceServer");
  assert.equal(voiceCapability(ok({ mode: "browser" }), true).reason, "voiceBrowser");
  assert.equal(voiceCapability(ok({ mode: "browser" }), false).state, "needs_setup");
  assert.equal(telephonyCapability({ forbidden: true }).state, "not_allowed");
  assert.equal(telephonyCapability(ok({ twilio: { connected: false }, numbers: [] })).reason, "telephonyNotConnected");
  assert.equal(telephonyCapability(ok({ twilio: { connected: true }, numbers: [] })).reason, "telephonyNoNumber");
  assert.equal(telephonyCapability(ok({ twilio: { connected: true }, numbers: [{}] })).state, "available");
  assert.equal(telephonyCapability(ok({ twilio: { connected: false }, numbers: [], whatsapp: { connected: true } })).state, "available");
});

test("push: the device's limits first, then the server's key, then this device's subscription", () => {
  assert.equal(pushCapability("unsupported", ok({ publicKey: "k" }), false).state, "not_supported");
  assert.equal(pushCapability("ios-home-screen", ok({ publicKey: "k" }), false).reason, "pushHomeScreen");
  assert.equal(pushCapability("denied", ok({ publicKey: "k" }), false).state, "not_allowed");
  assert.equal(pushCapability("ok", ok({ publicKey: "" }), false).reason, "pushNoKey");
  assert.equal(pushCapability("ok", failed, false).state, "temporarily_unavailable");
  assert.equal(pushCapability("ok", ok({ publicKey: "k" }), false).reason, "pushOff");
  assert.equal(pushCapability("ok", ok({ publicKey: "k" }), true).state, "available");
});

test("a connected tool and an app account carry their own name; a refused key is to fix, a failure is temporary", () => {
  assert.deepEqual(toolCapability({ id: "gh", name: "GitHub", status: "ready" }), { id: "tool:gh", state: "available", reason: "toolReady", action: { kind: "connectors" }, params: { name: "GitHub" } });
  assert.equal(toolCapability({ id: "x", name: "X", status: "needs_auth" }).state, "needs_setup");
  assert.equal(toolCapability({ id: "x", name: "X", status: "error", errorStatus: 401 }).reason, "toolKey");
  assert.equal(toolCapability({ id: "x", name: "X", status: "error", errorStatus: 500 }).state, "temporarily_unavailable");
  assert.equal(toolCapability({ id: "x", name: "X", status: "connecting" }).action, null);
  assert.equal(appCapability({ id: "a", name: "Gmail — moi", status: "needs_auth" }).reason, "appSignIn");
  assert.equal(imagesCapability(false).state, "needs_setup");
  assert.equal(videoCapability({ provider: null, higgsfield: true }).state, "available");
});

test("offline, the order of a list, what asks something of the person", () => {
  assert.deepEqual(offline("voice"), { id: "voice", state: "temporarily_unavailable", reason: "offline", action: null });
  const list = [imagesCapability(true), modelsCapability(ok([])), telephonyCapability({ forbidden: true }), modelsCapability(failed)];
  assert.deepEqual(sortCapabilities(list).map((c) => c.state), ["needs_setup", "temporarily_unavailable", "not_allowed", "available"]);
  assert.ok(needsAttention(modelsCapability(ok([]))));
  assert.ok(!needsAttention(imagesCapability(true)));
});

test("every state, name and reason has its words in English and French", () => {
  const en = readFileSync(new URL("../src/i18n/en.ts", import.meta.url), "utf8");
  const fr = readFileSync(new URL("../src/i18n/fr.ts", import.meta.url), "utf8");
  const src = readFileSync(new URL("../../server/src/clientshared/capabilities.ts", import.meta.url), "utf8");
  const reasons = [...src.match(/export type CapabilityReason =([\s\S]*?);/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.ok(reasons.length > 30);
  for (const key of [...CAPABILITY_STATES.map((s) => `cap.state.${s}`), ...reasons.map((r) => `cap.reason.${r}`), ...["models", "computer", "devices", "voice", "telephony", "push", "images", "video"].map((n) => `cap.name.${n}`)]) {
    assert.ok(en.includes(`"${key}":`), `en: ${key}`);
    assert.ok(fr.includes(`"${key}":`), `fr: ${key}`);
  }
});
