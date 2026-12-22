import test from "node:test";
import assert from "node:assert/strict";
import { ANIMATED_COMPANIONS, companionMood } from "../../server/src/clientshared/companionAnimation.ts";
import { companionAttention, companionAmbientReaction, companionPlayProfile } from "../../server/src/clientshared/companionPlayProfile.ts";
import { markCompanionTurn, completedCompanionReply } from "../../server/src/clientshared/companionTurn.ts";
import { turnOutcome, resolveCharacterState, characterMissionState } from "../src/lib/characterState.ts";

test("playful animations never cover speech, work, waiting, sleep or a fresh reply", () => {
  for (const state of ["speaking", "thinking", "working", "waiting", "sleeping", "happy", "euphoric"]) {
    assert.equal(companionAttention(state), "locked", state);
  }
  assert.equal(companionAttention("idle"), "play");
  assert.equal(companionAttention("listening"), "listen");
  assert.equal(companionMood("happy"), "wave");
  assert.equal(companionMood("speaking"), "talk");
  assert.equal(characterMissionState("happy", "waiting"), "waiting");
  assert.equal(resolveCharacterState("waiting", true, true), "waiting");
});

test("all 177 plush identities can react softly without repetition or borrowing another colour", () => {
  assert.equal(Object.keys(ANIMATED_COMPANIONS).length, 177);
  for (const [id, moods] of Object.entries(ANIMATED_COMPANIONS)) {
    let previous = null;
    for (let i = 0; i < 20; i++) {
      const result = companionAmbientReaction(moods, previous, () => (i % 7) / 7);
      assert.ok(result && moods.includes(result.mood), id);
      assert.notEqual(result.mood, previous, id);
      assert.ok(["look_left", "look_right", "wink", "curious", "wave", "peekaboo"].includes(result.mood));
      assert.ok(result.duration >= 1600 && result.duration <= 2400);
      previous = result.mood;
    }
  }
  assert.equal(companionAmbientReaction(["ninja_poof", "joy"]), null);
  assert.equal(companionAmbientReaction(["wink"], "wink").mood, "wink");
});

test("no ambient animation in still or nearly zero intensity; cadence is bounded", () => {
  assert.equal(companionPlayProfile(1, true).autonomous, false);
  assert.equal(companionPlayProfile(0, false).autonomous, false);
  const energy = companionPlayProfile(1, false);
  const calm = companionPlayProfile(0.1, false);
  assert.ok(energy.minDelay < calm.minDelay);
  assert.ok(energy.minDelay >= 18000);
  assert.ok(calm.minDelay + calm.jitter <= 82000);
});

const reply = (seq, extra = {}) => ({ seq, thread: 0, body: { kind: "message", role: "assistant", text: "Réponse réelle", ...extra } });
test("a fresh reply waves only after witnessed completion in the same lane and conversation", () => {
  const thread = { loaded: true, generation: 1, rows: [reply(5)] };
  const mark = markCompanionTurn(thread);
  assert.equal(completedCompanionReply(mark, thread, false), false);
  const completed = { ...thread, rows: [...thread.rows, reply(7)] };
  assert.equal(completedCompanionReply(mark, completed, false), true);
  assert.equal(completedCompanionReply(mark, completed, true), false);
  assert.equal(completedCompanionReply(mark, { ...completed, generation: 2 }, false), false);
  assert.equal(completedCompanionReply(null, completed, false), false);
  assert.equal(completedCompanionReply(markCompanionTurn({ ...thread, loaded: false }), completed, false), false);
  for (const body of [
    { ...reply(7).body, streaming: true },
    { ...reply(7).body, deleted: true },
    { kind: "notice", tone: "error" },
    { kind: "notice", tone: "warn" },
    { kind: "step" },
  ]) assert.equal(completedCompanionReply(mark, { ...thread, rows: [reply(5), { seq: 7, body }] }, false), false);
  assert.equal(completedCompanionReply(mark, { ...thread, rows: [reply(5), { ...reply(7), thread: 3 }] }, false), false);
  assert.equal(turnOutcome(completed.rows, 0, 5), "reply"); // web uses the same implementation
});
