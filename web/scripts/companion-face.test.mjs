import test from "node:test";
import assert from "node:assert/strict";
import { companionFacePlan, loopHealth, mouthWhilePlaying, typingIsRecent } from "../../server/src/clientshared/companionFace.ts";

test("typing is neutral, brief and cannot override waiting, work or speech", () => {
  assert.equal(typingIsRecent(100, 1299), true);
  assert.equal(typingIsRecent(100, 1300), false);
  assert.equal(typingIsRecent(100, 99), false);
  assert.equal(companionFacePlan("idle", true).eyes, "attentive");
  for (const state of ["working", "waiting", "speaking", "sleeping", "happy"]) {
    assert.notEqual(companionFacePlan(state, true).eyes, "attentive");
  }
});
test("talk follows output, not typing or thinking; silence is hysteretic", () => {
  assert.equal(companionFacePlan("speaking", true).mouth, "talk");
  assert.equal(companionFacePlan("thinking", false).mouth, "closed");
  assert.equal(companionFacePlan("waiting", true).mouth, "closed");
  assert.equal(mouthWhilePlaying(false, 0.06, 0), true);
  assert.equal(mouthWhilePlaying(true, 0, 100), true);
  assert.equal(mouthWhilePlaying(true, 0, 180), false);
  assert.equal(mouthWhilePlaying(false, Number.NaN, 0), false);
});
test("a missing eye loop cannot disable the mouth or the same loop in another size", () => {
  const h = loopHealth();
  h.failed("coeur-menthe", "look_down", 96, 50);
  assert.equal(h.mayLoad("coeur-menthe", "look_down", 96, 51), false);
  assert.equal(h.mayLoad("coeur-menthe", "look_down", 256, 51), true);
  assert.equal(h.mayLoad("coeur-menthe", "talk", 96, 51), true);
  assert.equal(h.mayLoad("boule-violet", "look_down", 96, 51), true);
  assert.equal(h.mayLoad("coeur-menthe", "look_down", 96, 300100), true);
});

test("each chat uses real input events and has a visible local face consumer", async () => {
  const { readFile } = await import("node:fs/promises");
  const w = await readFile(new URL("../src/components/ChatView.tsx", import.meta.url), "utf8");
  const c = await readFile(new URL("../src/components/Composer.tsx", import.meta.url), "utf8");
  const a = await readFile(new URL("../../mobile/src/screens/Chat.tsx", import.meta.url), "utf8");
  assert.match(w, /onTextInput=\{noteTyping\}/); assert.match(w, /onBlurCapture/);
  assert.match(c, /onChange=\{[^\n]*setDraft\(bot\.id, e\.target\.value\)[^\n]*onTextInput\?\.\(\)/);
  assert.match(w, /JSON\.stringify\(\[accountId, bot\.id, thread\?\.generation/);
  assert.match(w, /liveFace typing=\{typingScope === draftScope\}/);
  assert.match(a, /AppState\.addEventListener/); assert.match(a, /onTyping=\{setTyping\}/);
  assert.match(a, /liveFace typing=\{typing\}/);
});
