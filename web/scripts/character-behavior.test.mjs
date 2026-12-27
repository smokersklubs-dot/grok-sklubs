import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveCharacterState } from "../src/lib/characterState.ts";
import { reducedMotion, subscribeReducedMotion } from "../src/lib/pointer.ts";

test("a pending user action remains visible throughout a celebration", () => {
  assert.equal(resolveCharacterState("waiting", false, true), "waiting");
  assert.equal(resolveCharacterState("waiting", true, true), "waiting");
  assert.equal(resolveCharacterState("waiting", true, false), "waiting");
  // If the action is answered while the celebration is still active, it can resume.
  assert.equal(resolveCharacterState("idle", false, true), "euphoric");
  assert.equal(resolveCharacterState("idle", false, false), "idle");
});

test("reply joy does not conceal ongoing work or speech", () => {
  for (const state of ["working", "thinking", "speaking"]) {
    assert.equal(resolveCharacterState(state, true, false), state);
  }
  for (const state of ["idle", "sleeping", "listening"]) {
    assert.equal(resolveCharacterState(state, true, false), "happy");
    assert.equal(resolveCharacterState(state, false, false), state);
  }
});

test("changing the system preference notifies mounted characters and cleans up the shared listener", (t) => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  const listeners = new Set();
  const media = {
    matches: false,
    addEventListener: (event, listener) => {
      assert.equal(event, "change");
      listeners.add(listener);
    },
    removeEventListener: (event, listener) => {
      assert.equal(event, "change");
      listeners.delete(listener);
    },
  };
  Object.defineProperty(globalThis, "window", { configurable: true, value: {
    matchMedia: (query) => {
      assert.equal(query, "(prefers-reduced-motion: reduce)");
      return media;
    },
  } });
  const cleanup = [];
  t.after(() => {
    cleanup.forEach((stop) => stop());
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete globalThis.window;
  });
  const seenA = [], seenB = [];
  const stopA = subscribeReducedMotion(() => seenA.push(reducedMotion()));
  const stopB = subscribeReducedMotion(() => seenB.push(reducedMotion()));
  cleanup.push(stopA, stopB);
  assert.equal(reducedMotion(), false);
  assert.equal(listeners.size, 1);
  const change = (value) => {
    media.matches = value;
    [...listeners].forEach((notify) => notify());
  };
  change(true);
  change(false);
  assert.deepEqual(seenA, [true, false]);
  assert.deepEqual(seenB, [true, false]);
  stopA();
  change(true);
  assert.deepEqual(seenA, [true, false]);
  assert.deepEqual(seenB, [true, false, true]);
  stopB();
  assert.equal(listeners.size, 0);
  assert.equal(reducedMotion(), true);
  // Remounting reads the current preference and installs one fresh listener.
  const stopAgain = subscribeReducedMotion(() => {});
  cleanup.push(stopAgain);
  assert.equal(listeners.size, 1);
  assert.equal(reducedMotion(), true);
});

test("the preference is safe to read during server rendering", () => {
  assert.equal(reducedMotion(), false);
  assert.doesNotThrow(() => subscribeReducedMotion(() => {})());
});

test("individual activity follows configured intensity, and still means no unsolicited play", async () => {
  const { companionPlayProfile } = await import("../../server/src/clientshared/companionPlayProfile.ts");
  const calm = companionPlayProfile(0.1, false);
  const lively = companionPlayProfile(1, false);
  assert.ok(calm.minDelay > lively.minDelay);
  assert.equal(companionPlayProfile(0, false).autonomous, false);
  assert.equal(companionPlayProfile(1, true).autonomous, false);
  assert.deepEqual(companionPlayProfile(NaN, false), companionPlayProfile(0.6, false));
  assert.deepEqual(companionPlayProfile(2, false), lively);
});
