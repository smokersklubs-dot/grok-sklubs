import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-voice-latency-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";

const { VoiceSession } = await import("../src/voice/session.js");
const { TurnTimer, latencyLine, END_SILENCE_MS } = await import("../src/voice/latency.js");
const { takeCallSlot, activeCalls } = await import("../src/voice/callslots.js");
const { DEFAULT_VAD } = await import("../src/voice/vad.js");

// Renfort du mode vocal (21/12): latency of each step of a call turn, and the bound on simultaneous calls.
const SR = 16000;
function wav(ms: number): Buffer {
  const n = Math.round((SR * ms) / 1000);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + n * 2, 4); h.write("WAVE", 8); h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(n * 2, 40);
  return Buffer.concat([h, Buffer.alloc(n * 2)]);
}
const tone = (ms: number) => { const n = Math.round((SR * ms) / 1000); const a = new Int16Array(n); for (let i = 0; i < n; i++) a[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / SR) * 0.3 * 32767); return a; };
const noise = (ms: number) => new Int16Array(Math.round((SR * ms) / 1000));
const join = (...p: Int16Array[]) => { const out = new Int16Array(p.reduce((a, b) => a + b.length, 0)); let at = 0; for (const x of p) { out.set(x, at); at += x.length; } return out; };
async function until<T>(probe: () => T | undefined | false | null, label: string): Promise<T> {
  for (let i = 0; i < 400; i++) { const v = probe(); if (v) return v; await new Promise((r) => setTimeout(r, 10)); }
  throw new Error(`timed out waiting for ${label}`);
}

test("timer: each step is measured once from the end of speech; an acknowledgement is not the first audio", () => {
  let now = 1000;
  const got: any[] = [];
  const t = new TurnTimer((x) => got.push(x), () => now);
  t.speechEnded();
  now += 400; t.mark("stt");
  now += 100; t.mark("firstAudio"); // « un instant » before the answer: ignored
  now += 500; t.mark("firstText");
  now += 300; t.mark("firstAudio");
  now += 999; t.mark("firstAudio"); // already reported
  assert.deepEqual(got, [{ endSilenceMs: END_SILENCE_MS, stt: 400, firstText: 1000, firstAudio: 1300 }]);
  assert.match(latencyLine("call_abcdef123456", got[0]), /call=123456 stt=400ms firstText=1000ms firstAudio=1300ms endSilence=\d+ms felt=\d+ms/);
  t.speechEnded(); now += 200; t.mark("stt"); t.abandon();
  assert.equal(got.length, 2, "a turn cut short is reported with what it reached");
  assert.equal(got[1].firstAudio, null);
  t.speechEnded(); t.abandon();
  assert.equal(got.length, 2, "nothing recognised: nothing reported");
  assert.equal(DEFAULT_VAD.endMs, END_SILENCE_MS, "the end-of-turn silence is the configurable one");
});

test("a call turn reports its latency to the app and the transport, without any words", async () => {
  const events: any[] = [];
  const logged: any[] = [];
  const s = new VoiceSession({
    send: (d) => { if (typeof d === "string") { const m = JSON.parse(d); events.push(m); if (m.type === "audio") s.played(m.id); } },
    stt: async () => "Quel temps fait-il ?", tts: async () => wav(200),
    submit: () => setTimeout(() => s.botText(7, "Il fait beau. ", false), 20),
    interrupt: () => {}, botBusy: () => false, partials: false, bargeIn: { enabled: true, minSpeechMs: 200 },
    latency: (t) => logged.push(t),
  });
  s.onAudio(join(noise(200), tone(600), noise(END_SILENCE_MS + 200)));
  const ev = await until(() => events.find((e) => e.type === "latency"), "latency event");
  assert.equal(typeof ev.stt, "number");
  assert.equal(typeof ev.firstText, "number");
  assert.equal(typeof ev.firstAudio, "number");
  assert.ok(ev.stt <= ev.firstText && ev.firstText <= ev.firstAudio, JSON.stringify(ev));
  assert.equal(logged.length, 1);
  assert.doesNotMatch(JSON.stringify(ev), /temps|beau/, "no words in the measure");
  s.close();
});

test("simultaneous calls: bounded in all and per person; a place frees when a call ends", () => {
  const limits = { all: 3, user: 2 };
  const a1 = takeCallSlot("ua", limits), a2 = takeCallSlot("ua", limits);
  assert.ok(a1 && a2);
  assert.equal(takeCallSlot("ua", limits), null, "a third call of the same person waits");
  const b1 = takeCallSlot("ub", limits);
  assert.ok(b1);
  assert.equal(takeCallSlot("uc", limits), null, "the server is full");
  assert.equal(activeCalls(), 3);
  a1!(); a1!(); // released once only
  assert.equal(activeCalls(), 2);
  const c1 = takeCallSlot("uc", limits);
  assert.ok(c1, "the freed place is taken");
  a2!(); b1!(); c1!();
  assert.equal(activeCalls(), 0);
});
