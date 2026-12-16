import { test } from "node:test";
import assert from "node:assert/strict";
import { RealtimeFence } from "../src/voice/realtime-fence.js";
import { stopVoiceControl } from "../src/voice/control-stop.js";
import { freshLiveFrame, markLiveFrame } from "../src/relay-live-observation.js";

test("ordinary barge-in invalidates stale audio and old tool output, but allows a new utterance", () => {
  const f = new RealtimeFence();
  const token = f.token();
  f.beginSpeech(); f.cut("old");
  assert.equal(f.canDelegate("old"), false);
  assert.equal(f.canSpeak(token), false);
  f.endSpeech();
  assert.equal(f.canDelegate("new"), true);
  assert.equal(f.completed("old", "new", "completed"), false);
});
test("explicit Stop bars dispatch until the next utterance", () => {
  const f = new RealtimeFence();
  const token = f.token();
  f.stop("old");
  assert.equal(f.canDelegate("different"), false);
  assert.equal(f.canSpeak(token), false);
  f.beginSpeech(); f.endSpeech();
  assert.equal(f.canDelegate("new"), true);
  assert.equal(f.canDelegate("old"), false);
});
test("cancelled or incomplete response cannot dispatch a tool on completion", () => {
  const f = new RealtimeFence();
  assert.equal(f.completed("r", "r", "cancelled"), false);
  assert.equal(f.completed("r", "r", "incomplete"), false);
  assert.equal(f.completed("r", "r", "completed"), true);
  assert.equal(f.completed("old", "r", "completed"), false);
});
test("owner Stop selects only devices currently controlled by that bot, not other bots", () => {
  const stopped: string[] = [];
  let interruptions = 0;
  const r = stopVoiceControl({ actorId: "a", ownerId: "a", botId: "b", devices: () => [{ id: "own", session: { botId: "b" } }, { id: "other", session: { botId: "c" } }, { id: "idle", session: null }], interrupt: () => { interruptions++; return true; }, stopDevice: (id) => { stopped.push(id); return true; } });
  assert.deepEqual(stopped, ["own"]);
  assert.equal(interruptions, 1);
  assert.deepEqual(r, { accepted: true, interrupted: true, devices: 1 });
});
test("a workspace member cannot stop owner devices or interrupt their main chat", () => {
  const fail = () => { throw Error("not authorized"); };
  assert.deepEqual(stopVoiceControl({ actorId: "member", ownerId: "owner", botId: "b", devices: fail, interrupt: fail, stopDevice: fail }), { accepted: false, interrupted: false, devices: 0 });
});
const scope = () => ({ session: {}, view: {} });
const picture = () => ({ at: 1000, seq: 1, width: 640, height: 480, data: "fixture" });
test("fresh frame belongs to the exact view and control; no new cache", () => {
  const k = scope(), f = picture();
  assert.equal(freshLiveFrame(f, k, 1000), null, "unmarked screenshot");
  markLiveFrame(f, k);
  assert.equal(freshLiveFrame(f, k, 1200), f);
  assert.equal(freshLiveFrame(f, { session: {}, view: k.view }, 1200), null, "another control");
  assert.equal(freshLiveFrame(f, { session: k.session, view: {} }, 1200), null, "another view");
  assert.equal(freshLiveFrame(f, null, 1200), null, "stop/disconnect");
});
test("stale, future and still frames can never feed the live observation tool", () => {
  const k = scope(), f = picture();
  markLiveFrame(f, k);
  assert.equal(freshLiveFrame(f, k, 2001), null);
  assert.equal(freshLiveFrame(f, k, 999), null);
  const still = { ...f, seq: 0 }; markLiveFrame(still, k);
  assert.equal(freshLiveFrame(still, k, 1200), null);
});
test("an anonymous late completion cannot dispatch after a cut, even after the next utterance", () => {
  const f = new RealtimeFence();
  f.cut(null, true);
  f.beginSpeech(); f.endSpeech();
  assert.equal(f.completed(null, "new", "completed"), false);
  assert.equal(f.permitsUnidentifiedResponse(), false);
  assert.equal(f.completed("new", "new", "completed"), true);
});
test("owner Stop also dismisses that bot's unanswered control prompt without disturbing another bot", () => {
  const stopped: string[] = [];
  const asking = { botId: "b", kind: "session" };
  const result = stopVoiceControl({
    actorId: "a", ownerId: "a", botId: "b", interrupt: () => false,
    devices: () => [
      { id: "waiting", asking },
      { id: "other", asking: { ...asking, botId: "other" } },
      { id: "held", session: { botId: "other" }, asking },
      { id: "command", asking: { ...asking, kind: "command" } },
    ],
    stopDevice: id => { stopped.push(id); return true; },
  });
  assert.deepEqual(stopped, ["waiting"]);
  assert.equal(result.devices, 1);
});
