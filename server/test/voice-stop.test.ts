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

function classic() {
  const calls: string[] = [], decisions: string[] = [], stops: string[] = [], transcripts: string[] = [];
  const finish: ((text: string) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string" && JSON.parse(data).type === "final") transcripts.push(JSON.parse(data).text); },
    stt: () => new Promise<string>(resolve => finish.push(resolve)), tts: async () => Buffer.alloc(44),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: () => true,
    onUserTranscript: (text) => { if (text !== "stop") return false; stops.push("spoken"); return true; },
    partials: false, bargeIn: { enabled: false, minSpeechMs: 100 }, phrases: callPhrases("fr"),
    decide: (id) => decisions.push(id),
  });
  const speak = () => { session.onAudio(new Int16Array(8000).fill(4000)); session.onAudio(new Int16Array(16000)); };
  return { session, calls, decisions, transcripts, stops, finish, speak };
}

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
