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


test("focused portraits keep micro-expressions quiet, distinct and independent of operational state", () => {
  const delays = new Set();
  for (const [id, moods] of Object.entries(ANIMATED_COMPANIONS)) {
    const preferences = { id, compact: true, idle: "breathe" };
    const profile = companionPlayProfile(0.6, false, preferences);
    assert.ok(profile.autonomous);
    assert.ok(profile.minDelay >= 5000 && profile.minDelay + profile.jitter <= 20000);
    delays.add(profile.minDelay);
    assert.deepEqual(profile, companionPlayProfile(0.6, false, preferences));
    let previous = null;
    for (let i = 0; i < 12; i++) {
      const result = companionAmbientReaction(moods, previous, () => i / 12, preferences);
      assert.ok(result && moods.includes(result.mood), id);
      assert.ok(["look_left", "look_right", "wink", "curious"].includes(result.mood), id);
      assert.notEqual(result.mood, previous);
      assert.equal(result.duration, 1600);
      previous = result.mood;
    }
  }
  assert.ok(delays.size > 100, "stable individualized cadence");
});

test("personal motion preferences change cadence and expression without assigning capability", () => {
  const id = "coeur-menthe";
  const moods = ANIMATED_COMPANIONS[id];
  const calm = { id, idle: "float" };
  const bouncy = { id, idle: "bounce" };
  assert.ok(companionPlayProfile(0.6, false, calm).minDelay > companionPlayProfile(0.6, false, bouncy).minDelay);
  assert.equal(companionPlayProfile(0.6, false, { id, blink: false }).autonomous, false);
  assert.equal(companionAmbientReaction(moods, null, Math.random, { id, blink: false }), null);
  const a = Array.from({ length: 20 }, (_, i) => companionAmbientReaction(moods, null, () => i / 20, calm).mood);
  const b = Array.from({ length: 20 }, (_, i) => companionAmbientReaction(moods, null, () => i / 20, bouncy).mood);
  assert.ok(!a.includes("wave") && b.includes("wave"));
});


test("speech energy follows real silence and increasing loudness without excessive body deformation", async () => {
  const { companionSpeechEnergy, SPEECH_BODY_X, SPEECH_BODY_Y, SPEECH_ATTACK_MS, SPEECH_RELEASE_MS, SPEECH_STALE_MS } =
    await import("../../server/src/clientshared/companionSpeechMotion.ts");
  for (const invalid of [NaN, Infinity, -1, 0, 0.018]) assert.equal(companionSpeechEnergy(invalid), 0);
  assert.ok(companionSpeechEnergy(0.04) > 0);
  assert.ok(companionSpeechEnergy(0.1) > companionSpeechEnergy(0.04));
  assert.ok(companionSpeechEnergy(0.2) > companionSpeechEnergy(0.1));
  assert.equal(companionSpeechEnergy(1), 1);
  assert.ok(Math.abs(SPEECH_BODY_X) < 0.05 && SPEECH_BODY_Y < 0.06);
  assert.ok(SPEECH_ATTACK_MS < SPEECH_RELEASE_MS && SPEECH_STALE_MS > SPEECH_RELEASE_MS);
});

test("native visual meter isolates bot identity and call generation, including expired and late samples", async () => {
  const { PlaybackMotionChannel } = await import("../../mobile/src/voice/playbackMotion.ts");
  let time = 0;
  const channel = new PlaybackMotionChannel(() => time);
  const a = [], b = [];
  const offA = channel.subscribe("a", n => a.push(n), 220);
  const offB = channel.subscribe("b", n => b.push(n), 220);
  const first = channel.begin("a");
  first(0.2);
  first(NaN);
  first(-1);
  first(2);
  assert.deepEqual(a, [0, 0.2]);
  assert.deepEqual(b, [0]);
  time = 300;
  const late = [];
  const offLate = channel.subscribe("a", n => late.push(n), 220);
  assert.deepEqual(late, [0], "no stale pose on remount");
  offLate();
  const second = channel.begin("a");
  first(0.9);
  second(0.4);
  assert.deepEqual(a, [0, 0.2, 0, 0.4]);
  const third = channel.begin("b");
  second(0.8);
  third(0.3);
  assert.deepEqual(a, [0, 0.2, 0, 0.4, 0]);
  assert.deepEqual(b, [0, 0.3]);
  channel.clear();
  third(0.9);
  assert.deepEqual(b, [0, 0.3, 0]);
  offA(); offB();
  channel.begin("a")(0.9);
  assert.equal(a.at(-1), 0);
});


test("native playback drops mouth cues across calls, even if an old publisher runs late", async () => {
  const { PlaybackMotionChannel } = await import("../../mobile/src/voice/playbackMotion.ts");
  let now = 0;
  const channel = new PlaybackMotionChannel(() => now);
  channel.begin("a");
  const previous = channel.visemes.begin("a");
  previous("closed");
  assert.equal(channel.visemes.read("a"), "closed");
  assert.equal(channel.visemes.read("b"), null);
  channel.begin("a");
  assert.equal(channel.visemes.read("a"), null);
  const current = channel.visemes.begin("a");
  current("round");
  previous("closed");
  assert.equal(channel.visemes.read("a"), "round");
  now += 300;
  assert.equal(channel.visemes.read("a"), null);
  current("wide");
  channel.clear();
  current("mid");
  assert.equal(channel.visemes.read("a"), null);
});

test("acoustically aligned mouth shapes use actual audio position, close on gaps and reject invalid tracks", async () => {
  const { rhubarbTrack, visemeAt, parseVisemeTrack, VISEMES, validateVisemeRig, VisemeChannel, isClosedViseme } =
    await import("../../server/src/clientshared/companionVisemes.ts");
  const track = rhubarbTrack({ mouthCues: [
    { start: 0, end: 0.1, value: "A" },
    { start: 0.1, end: 0.25, value: "D" },
    { start: 0.3, end: 0.5, value: "F" },
  ] }, 500);
  assert.ok(track);
  assert.deepEqual([0, 100, 250, 300, 500].map(ms => visemeAt(track, ms)), ["closed", "wide", "rest", "pucker", "rest"]);
  assert.equal(visemeAt(null, 120), null);
  assert.deepEqual(VISEMES.filter(isClosedViseme), ["rest", "closed"]);
  assert.equal(isClosedViseme(null), false, "no track leaves the measured output gate in charge");
  assert.equal(isClosedViseme(undefined), false);
  assert.equal(parseVisemeTrack(track, 900), null);
  assert.equal(rhubarbTrack({ mouthCues: [{ start: 0, end: 1, value: "Z" }] }, 1000), null);
  assert.equal(rhubarbTrack({ mouthCues: [{ start: 0, end: 0.5, value: "A" }, { start: 0.3, end: 0.6, value: "B" }] }, 600), null);
  for (const id of Object.keys(ANIMATED_COMPANIONS)) {
    const rig = Object.fromEntries(VISEMES.map(shape => [shape, `/companions/visemes/256/${id}-${shape}.webp`]));
    assert.ok(validateVisemeRig(id, rig));
    assert.equal(validateVisemeRig(id, { ...rig, wide: "/companions/visemes/256/other-color-wide.webp" }), null);
    assert.equal(validateVisemeRig(id, { rest: rig.rest }), null);
  }
  let now = 0;
  const channel = new VisemeChannel(() => now);
  const old = channel.begin("a");
  old("wide"); assert.equal(channel.read("a"), "wide"); assert.equal(channel.read("b"), null);
  now = 221; assert.equal(channel.read("a"), null);
  const fresh = channel.begin("a");
  old("teeth"); assert.equal(channel.read("a"), null);
  fresh("pucker"); assert.equal(channel.read("a"), "pucker");
  channel.clear(); fresh("wide"); assert.equal(channel.read("a"), null);
});
