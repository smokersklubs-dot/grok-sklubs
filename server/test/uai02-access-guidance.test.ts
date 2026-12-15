import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

// Dependency-free source regression checks. Actual prompt assembly is also exercised by bot-behaviour.test.ts.
// These tests do not simulate a live browser, an LLM's tool selection, or a connected device.
const read = (file: string) => readFileSync(new URL("../src/agent/" + file, import.meta.url), "utf8");
const guide = read("nodguidance.ts");
const prompt = read("prompt.ts");
const method = read("conversationrules.ts");

test("UAI-02: the shared native prompt receives the universal guidance", () => {
  assert.match(prompt, /import .*CONNECTOR_FIRST.*from "\.\/nodguidance\.js"/);
  assert.match(prompt, /CADENCE, CONNECTOR_FIRST/);
  assert.match(prompt, /out\.push\(METHOD_BLOCK, CLOSING_RULES\)/);
});

test("UAI-02: missing connector is not an immediate stop", () => {
  assert.match(guide, /When no suitable connector or operation exists, do not stop/);
  assert.match(guide, /browser\/Linux tools or authorized linked device/);
  assert.match(guide, /connector_request only if no already-authorized and suitable route/);
  assert.match(prompt, /No catalogue apps are connected yet\. Check the authorized execution surfaces/);
  assert.match(method, /check authorized account\/device access first; offer connector_request if no suitable route exists/);
});

test("UAI-02: explicit user device takes precedence over a generic browser rule", () => {
  assert.match(guide, /unless the user specifically asks for their device or local app/);
  assert.match(prompt, /Unless the user explicitly selects their own linked device or local app/);
  assert.match(prompt, /when they can perform the requested operation, unless the user explicitly selects/);
});

test("UAI-02: linked device is scoped, consented and released", () => {
  assert.match(guide, /my_computers to check the intended device is linked, online, unlocked and available to this bot/);
  assert.match(guide, /do not silently substitute another device/);
  assert.match(guide, /existing local consent and application restrictions/);
  assert.match(guide, /release control with my_release/);
});

test("UAI-02: private data cannot be routed to public services", () => {
  assert.match(guide, /For public research only, Agent Reach is read-only/);
  assert.match(guide, /never send private messages, customer data or credentials to public search or third-party research providers/);
  assert.match(guide, /never export passwords, cookies or authenticated sessions/);
  assert.match(method, /Never send private data to public search/);
});

test("UAI-02: denial, verification and an uncertain write are not fallback triggers", () => {
  assert.match(guide, /Never change route to evade a refusal, Stop, a denied permission, CAPTCHA, rate limit, security or platform restriction/);
  assert.match(guide, /These restrictions override any suggested fallback or retry/);
  assert.match(prompt, /not when access is denied or verification is required/);
  assert.match(method, /do not insist or evade verification through Relais/);
  assert.match(guide, /never repeat it through another surface/);
  assert.match(method, /Respect 429 and never retry an uncertain write/);
});

test("UAI-02: preserve proof, budget and continuity", () => {
  assert.match(guide, /Preserve existing approval, budget, action and account boundaries/);
  assert.match(guide, /If a necessary device is offline, wait or report the blocker/);
  assert.match(guide, /never claim an unverified result/);
  assert.match(guide, /Record the route, result, next step and any blocker in the existing mission\/task/);
});
