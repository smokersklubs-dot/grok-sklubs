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
const { stopCommand } = await import("../src/agent/stopcommand.js");
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function classic(steerOnSpeech = false, onPartial?: (text: string) => void) {
  const calls: string[] = [], decisions: string[] = [], stops: string[] = [], transcripts: string[] = [];
  const finish: ((text: string) => void)[] = [];
  const fail: ((err: Error) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string" && JSON.parse(data).type === "final") transcripts.push(JSON.parse(data).text); },
    stt: () => new Promise<string>((resolve, reject) => { finish.push(resolve); fail.push(reject); }), tts: async () => Buffer.alloc(44),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: () => true,
    onUserTranscript: (text) => { if (!stopCommand(text)) return false; stops.push("spoken"); return true; },
    partials: !!onPartial, onPartial, steerOnSpeech, bargeIn: { enabled: steerOnSpeech, minSpeechMs: 100 }, phrases: callPhrases("fr"),
    decide: (id) => decisions.push(id),
  });
  const speak = () => { session.onAudio(new Int16Array(8000).fill(4000)); session.onAudio(new Int16Array(16000)); };
  return { session, calls, decisions, transcripts, stops, finish, fail, speak };
}

for (const newerFirst of [true, false]) {
  test(`classic owner: a delayed French Stop vetoes an overlapping request (newer STT first: ${newerFirst})`, async () => {
    const { session, calls, decisions, transcripts, stops, finish, speak } = classic(true);
    try {
      speak(); speak();
      const words = ["Arrête !", "Ouvre le deuxième projet"];
      for (const i of newerFirst ? [1, 0] : [0, 1]) {
        finish[i](words[i]); await settle();
        assert.deepEqual(calls, []);
      }
      assert.deepEqual(stops, ["spoken"]);
      assert.deepEqual(decisions, []);
      assert.deepEqual(transcripts, []);
      assert.deepEqual(session.transcript, []);
      speak(); finish[2]("Reprends la recherche"); await settle();
      assert.deepEqual(calls, ["Reprends la recherche"]);
    } finally { session.close(); }
  });
}

test("classic owner: current Stop bypasses pending transcription and cancels any older Stop", async () => {
  const { session, calls, decisions, stops, finish, speak } = classic(true);
  try {
    session.approvalAsked("card", "Question", true);
    speak(); speak(); speak();
    finish[2]("Arrête tout !"); await settle();
    assert.deepEqual(stops, ["spoken"]);
    finish[0]("stop"); finish[1]("oui"); await settle();
    assert.deepEqual(stops, ["spoken"]);
    assert.deepEqual(calls, []);
    assert.deepEqual(decisions, []);
  } finally { session.close(); }
});

test("classic owner: only the latest correction survives, and a held yes cannot approve a replacement card", async () => {
  const { session, calls, decisions, stops, finish, speak } = classic(true);
  try {
    speak(); speak(); finish[1]("Prends le deuxième"); await settle();
    assert.deepEqual(calls, []);
    speak(); finish[2]("Prends le troisième"); finish[0]("N’arrête pas"); await settle();
    assert.deepEqual(calls, ["Prends le troisième"]);
    session.approvalAsked("old", "Question", true);
    speak(); speak(); finish[4]("oui"); await settle();
    assert.deepEqual(decisions, []);
    session.approvalAsked("new", "Autre question", true);
    finish[3]("oui"); await settle();
    assert.deepEqual(decisions, []);
    assert.deepEqual(stops, []);
  } finally { session.close(); }
});

test("classic owner: mute, close, explicit Stop and STT failure discard held speech", async () => {
  for (const mode of ["mute", "close", "button", "failure"]) {
    const { session, calls, transcripts, stops, finish, fail, speak } = classic(true);
    try {
      speak(); speak(); finish[1]("Ouvre le premier"); await settle();
      if (mode === "mute") { session.setMuted(true); session.setMuted(false); }
      if (mode === "close") session.close();
      if (mode === "button") session.stopTurn();
      if (mode === "failure") fail[0](new Error("offline"));
      else finish[0]("Arrête !");
      await settle();
      assert.deepEqual(stops, []);
      assert.deepEqual(calls, []);
      assert.deepEqual(transcripts, []);
      if (!session.closed) {
        speak(); finish[2]("Demande suivante"); await settle();
        assert.deepEqual(calls, ["Demande suivante"]);
      }
    } finally { session.close(); }
  }
});

test("classic member: a superseded final cannot activate the owner's delayed Stop path", async () => {
  const { session, calls, stops, finish, speak } = classic(false);
  try {
    speak(); speak(); finish[1]("Projet suivant"); finish[0]("Stop"); await settle();
    assert.deepEqual(stops, []);
    assert.deepEqual(calls, ["Projet suivant"]);
  } finally { session.close(); }
});

test("classic owner: expired, ambiguous or excessive overlap cannot release a deferred action", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const mode of ["expiry", "silence", "flood"]) {
    const { session, calls, transcripts, stops, finish, speak } = classic(true);
    try {
      speak(); speak(); finish[1]("Ouvre le premier"); await settle();
      if (mode === "expiry") t.mock.timers.tick(15_000);
      if (mode === "silence") finish[0]("[silence]");
      if (mode === "flood") for (let i = 0; i < 9; i++) speak();
      await settle();
      for (const done of finish) done("Stop");
      await settle();
      assert.deepEqual(stops, []);
      assert.deepEqual(calls, []);
      assert.deepEqual(transcripts, []);
      speak(); finish.at(-1)!("Reprendre"); await settle();
      assert.deepEqual(calls, ["Reprendre"]);
    } finally { session.close(); }
  }
});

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

test("classic call: cancel speculative STT before the final and keep the decoder free for Stop", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const signals: (AbortSignal | undefined)[] = [], notices: string[] = [];
  const replies: ((value: string) => void)[] = [];
  const session = new VoiceSession({
    send: () => {}, stt: (_, signal) => new Promise(resolve => { signals.push(signal); replies.push(resolve); }),
    tts: async () => Buffer.alloc(44), submit: text => notices.push(text),
    onUserTranscript: text => { if (!stopCommand(text)) return false; notices.push("stopped"); return true; },
    partials: true, onPartial: text => notices.push(text), steerOnSpeech: true,
    bargeIn: { enabled: true, minSpeechMs: 100 }, interrupt: () => {}, botBusy: () => false,
  });
  try {
    session.onAudio(new Int16Array(16000).fill(4000));
    t.mock.timers.tick(1000);
    assert.equal(signals[0]?.aborted, false);
    session.onAudio(new Int16Array(16000));
    assert.equal(signals[0]?.aborted, true);
    assert.equal(signals.length, 2);
    replies[0]("stale"); await settle();
    session.onAudio(new Int16Array(16000).fill(4000));
    t.mock.timers.tick(1000);
    assert.equal(signals.length, 2);
    replies[1]("Arrête !"); await settle();
    assert.deepEqual(notices, ["stopped"]);
    session.onAudio(new Int16Array(16000).fill(4000));
    t.mock.timers.tick(1000);
    session.close();
    assert.equal(signals[2]?.aborted, true);
  } finally { session.close(); }
});
