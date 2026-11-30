import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Item 5: a call hangs up after a long silence (warned first) and when its audio never connects (voice/callwatch.ts).
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-voice-callwatch-"));
process.env.SESSION_SECRET = "voice-callwatch-secret-voice-callwat";
process.env.NO_SCHEDULER = "1";

const { CallWatch, SILENCE_WARN_MS, SILENCE_HANGUP_MS, NO_AUDIO_MS } = await import("../src/voice/callwatch.js");

test("item 5: a call warns after a long silence, then hangs up; it hangs up when its audio never connects", () => {
  let t = 0;
  const events: string[] = [];
  const w = new CallWatch({ now: () => t, warn: () => events.push("warn"), hangUp: (why) => events.push(`hangup:${why}`) });
  t = NO_AUDIO_MS - 1; w.tick(); assert.deepEqual(events, []);
  t = NO_AUDIO_MS + 1; w.tick(); assert.deepEqual(events, ["hangup:no_audio"]);
  events.length = 0; t = 0;
  const v = new CallWatch({ now: () => t, warn: () => events.push("warn"), hangUp: (why) => events.push(`hangup:${why}`) });
  const loud = new Int16Array(320).fill(6000), quiet = new Int16Array(320);
  v.audio(quiet); v.audio(loud); // audio connected, the user spoke
  t = SILENCE_WARN_MS - 10; v.tick(); assert.deepEqual(events, []);
  v.botActive(); // the bot talking or working counts as activity
  t = SILENCE_WARN_MS * 2 - 20; v.tick(); assert.deepEqual(events, []);
  t = SILENCE_WARN_MS * 2; v.audio(quiet); v.tick(); assert.deepEqual(events, ["warn"], "silence (quiet audio) warns first");
  v.tick(); assert.deepEqual(events, ["warn"], "warned once");
  t += SILENCE_HANGUP_MS - SILENCE_WARN_MS - 5; v.tick(); assert.deepEqual(events, ["warn"]);
  t += 10; v.tick(); assert.deepEqual(events, ["warn", "hangup:silence"]);
  v.tick(); assert.equal(events.length, 2, "hangs up once");
  // Speaking after the warning cancels it.
  events.length = 0; t = 0;
  const x = new CallWatch({ now: () => t, warn: () => events.push("warn"), hangUp: (why) => events.push(`hangup:${why}`) });
  x.audio(loud); t = SILENCE_WARN_MS + 1; x.tick(); x.audio(loud); t += SILENCE_HANGUP_MS - SILENCE_WARN_MS + 1; x.tick();
  assert.deepEqual(events, ["warn"]);
});
