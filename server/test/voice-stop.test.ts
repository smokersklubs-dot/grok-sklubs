import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-voice-stop-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { VoiceSession } = await import("../src/voice/session.js");
const { callPhrases } = await import("../src/voice/callflow.js");

function classic(steerOnSpeech = false, onPartial?: (text: string) => void) {
  const calls: string[] = [], decisions: string[] = [], stops: string[] = [], transcripts: string[] = [];
  const finish: ((text: string) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string" && JSON.parse(data).type === "final") transcripts.push(JSON.parse(data).text); },
    stt: () => new Promise<string>(resolve => finish.push(resolve)), tts: async () => Buffer.alloc(44),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: () => true,
    onUserTranscript: (text) => { if (text !== "stop") return false; stops.push("spoken"); return true; },
    partials: !!onPartial, onPartial, steerOnSpeech, bargeIn: { enabled: steerOnSpeech, minSpeechMs: 100 }, phrases: callPhrases("fr"),
    decide: (id) => decisions.push(id),
  });
  const speak = () => { session.onAudio(new Int16Array(8000).fill(4000)); session.onAudio(new Int16Array(16000)); };
  return { session, calls, decisions, transcripts, stops, finish, speak };
}

test("classic call: correction steers the same owner lane instead of aborting it on a syllable", async () => {
  const { session, calls, stops, finish, speak } = classic(true);
  try {
    speak(); finish[0]("Cherche une image");
    await new Promise(resolve => setImmediate(resolve));
    speak();
    assert.equal(session.bargeIns, 1);
    assert.deepEqual(stops, []);
    assert.deepEqual(calls, ["Cherche une image"]);
    finish[1]("Prends plutôt celle de gauche");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["Cherche une image", "Prends plutôt celle de gauche"]);
    assert.deepEqual(stops, []);
    speak(); finish[2]("stop");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(stops, ["spoken"]);
    assert.equal(calls.length, 2);
  } finally { session.close(); }
});

test("classic call: preview before speech ends, no preview from a delayed partial after mute", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const preview: string[] = [];
  const { session, calls, stops, finish, decisions } = classic(true, text => preview.push(text));
  try {
    session.onAudio(new Int16Array(16000).fill(4000));
    t.mock.timers.tick(1000);
    finish[0]("Surligne");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(preview, ["Surligne"]);
    t.mock.timers.tick(1000);
    session.setMuted(true); finish[1]("Ancien texte");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(preview, ["Surligne"]);
    assert.deepEqual(calls, []);
    assert.deepEqual(stops, []);
    assert.deepEqual(decisions, []);
  } finally { session.close(); }
});

test("classic call: Stop discards pending transcription and microphone frames without interrupting an owner lane twice", async () => {
  const { session, calls, transcripts, stops, finish, speak } = classic();
  try {
    speak();
    session.onAudio(new Int16Array(8000).fill(3000));
    session.stopTurn();
    session.onAudio(new Int16Array(16000));
    assert.equal(finish.length, 1);
    finish[0]("stale");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, []);
    assert.deepEqual(transcripts, []);
    assert.deepEqual(stops, []);
    speak(); finish[1]("new request");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls, ["new request"]);
  } finally { session.close(); }
});

test("classic call: spoken Stop has priority over approvals and a late yes cannot approve a different card", async () => {
  const { session, calls, decisions, stops, finish, speak } = classic();
  try {
    session.approvalAsked("first", "Question", true);
    speak(); session.approvalAsked("second", "Another question", true); finish[0]("oui");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(decisions, []);
    speak(); finish[1]("stop");
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(stops, ["spoken"]);
    assert.equal(session.approval, null);
    assert.deepEqual(calls, []);
  } finally { session.close(); }
});
