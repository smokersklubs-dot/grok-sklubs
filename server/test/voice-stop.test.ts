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
const { wavOf } = await import("../src/voice/vad.js");
// A real, nonempty PCM WAV is required; the former zero-filled fake header is not playable.
const fakeSpeechWav = () => wavOf(new Int16Array(4800).fill(100), 24000);
const { callPhrases } = await import("../src/voice/callflow.js");
const { plainVoiceReply } = await import("../src/voice/control-stop.js");
const { stopCommand } = await import("../src/agent/stopcommand.js");
const settle = () => new Promise<void>(resolve => setImmediate(resolve));

function classic(steerOnSpeech = false, onPartial?: (text: string) => void, canInterruptReply?: () => boolean) {
  const calls: string[] = [], decisions: string[] = [], stops: string[] = [], transcripts: string[] = [];
  const finish: ((text: string) => void)[] = [];
  const fail: ((err: Error) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string" && JSON.parse(data).type === "final") transcripts.push(JSON.parse(data).text); },
    stt: () => new Promise<string>((resolve, reject) => { finish.push(resolve); fail.push(reject); }), tts: async () => fakeSpeechWav(),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: () => true,
    onUserTranscript: (text) => { if (!stopCommand(text)) return false; stops.push("spoken"); return true; },
    partials: !!onPartial, onPartial, steerOnSpeech, canInterruptReply, bargeIn: { enabled: steerOnSpeech, minSpeechMs: 100 }, phrases: callPhrases("fr"),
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

test("classic owner: segments cut by pauses reach the bot together, in order, and a held yes cannot approve a replacement card", async () => {
  const { session, calls, decisions, stops, finish, speak } = classic(true);
  try {
    speak(); speak(); finish[1]("Prends le deuxième"); await settle();
    assert.deepEqual(calls, []);
    speak(); finish[2]("Prends le troisième"); finish[0]("N’arrête pas"); await settle();
    // A pause is not a correction: every segment is kept, in the order spoken (the model reads « le 2e, le 3e » itself).
    assert.deepEqual(calls, ["N’arrête pas Prends le deuxième Prends le troisième"]);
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

test("classic member: an earlier segment joins the sentence but cannot activate the owner's delayed Stop path", async () => {
  const { session, calls, stops, finish, speak } = classic(false);
  try {
    speak(); speak(); finish[1]("Projet suivant"); finish[0]("Stop"); await settle();
    assert.deepEqual(stops, []);
    assert.deepEqual(calls, ["Stop Projet suivant"]);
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

test("classic call: barge-in cancels a plain streamed reply before final STT, preserving work and device control", async () => {
  const writing = { running: true, thread: 0, activity: { kind: "writing" }, steps: 0, queued: 0 };
  for (const change of [{ thread: 4 }, { steps: 1 }, { queued: 1 }, { driving: true }, { awaiting: {} },
    { running: false }, { activity: { kind: "computer" } }, { activity: null }]) {
    assert.equal(plainVoiceReply({ ...writing, ...change }, "b", []), false);
  }
  assert.equal(plainVoiceReply({ running: true }, "b", []), false);
  for (const mode of ["story", "session", "asking", "tool", "finished", "approval"]) {
    const devices = mode === "session" ? [{ session: { botId: "b" } }] : mode === "asking" ? [{ asking: { botId: "b" } }] : [];
    const live = mode === "tool" ? { ...writing, steps: 1 } : writing;
    const { session, calls, stops, finish, speak } = classic(true, undefined, () => plainVoiceReply(live, "b", devices));
    try {
      speak(); finish[0]("Commence"); await settle();
      session.botText(1, "Voici la première phrase. ", mode !== "finished");
      if (mode === "approval") session.approvalAsked("pending", "Vérifier", false);
      await session.idle();
      assert.equal(session.speaking, true);
      session.onAudio(new Int16Array(8000).fill(4000));
      assert.equal(session.speaking, false);
      assert.equal(session.speechPending, true);
      assert.equal(finish.length, 1, "no end of utterance yet");
      assert.deepEqual(stops, mode === "story" ? ["interrupt"] : [], mode);
      session.onAudio(new Int16Array(16000));
      finish[1]("Choisis la deuxième option"); await settle();
      assert.deepEqual(calls, ["Commence", "Choisis la deuxième option"]);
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

test("classic owner: a card appearing or changing mid-utterance cannot use an earlier yes or no", async () => {
  for (const replace of [false, true]) {
    const { session, calls, decisions, finish, stops } = classic(true);
    try {
      if (replace) session.approvalAsked("old", "Première question", true);
      session.onAudio(new Int16Array(8000).fill(4000));
      session.approvalAsked("next", "Nouvelle question", true);
      session.onAudio(new Int16Array(16000));
      finish[0](replace ? "non" : "oui"); await settle();
      assert.deepEqual(decisions, []);
      assert.deepEqual(stops, []);
      assert.deepEqual(calls, []);
      assert.equal(session.approval?.id, "next");
      session.tick(); await session.idle();
      assert.ok(session.transcript.at(-1)?.text.includes("Nouvelle question"));
      session.onAudio(new Int16Array(8000).fill(4000));
      session.onAudio(new Int16Array(16000));
      finish[1]("oui"); await settle();
      assert.deepEqual(decisions, ["next"]);
    } finally { session.close(); }
  }
});

test("classic owner: free speech steers work without talking over the mic or resuming superseded speech", async () => {
  const { session, calls, finish, stops, speak } = classic(true);
  try {
    speak(); finish[0]("Cherche mes projets"); await settle();
    session.botText(1, "Je regarde. ", true);
    await session.idle();
    assert.ok(session.speaking);
    session.onAudio(new Int16Array(8000).fill(4000));
    session.botText(2, "Ancienne réponse. ", true);
    await session.idle();
    assert.equal(session.speaking, false, "no new speech during microphone input");
    session.onAudio(new Int16Array(16000));
    session.botText(3, "Réponse périmée. ", true);
    await session.idle();
    assert.equal(session.speaking, false, "the current final may still be a Stop");
    finish[1]("N’arrête pas, continue avec le deuxième"); await settle();
    session.botText(2, "Ancienne réponse. Suite ancienne.", false);
    session.botText(3, "Réponse périmée. Suite périmée.", false);
    session.botText(4, "Deuxième projet sélectionné.", false);
    await session.idle();
    assert.deepEqual(stops, []);
    assert.deepEqual(calls, ["Cherche mes projets", "N’arrête pas, continue avec le deuxième"]);
    assert.deepEqual(session.transcript.filter(t => t.role === "assistant").map(t => t.text),
      ["Je regarde.", "Deuxième projet sélectionné."]);
  } finally { session.close(); }
});

test("classic owner: a negated or quoted Stop remains ordinary speech; an explicit Stop still works", async () => {
  const { session, calls, stops, finish, speak } = classic(true);
  const words = ["N’arrête pas.", "Ne t'arrête surtout pas.", "Ne dis pas « stop ».", "À quoi sert le bouton Stop ?"];
  try {
    for (const [i, text] of words.entries()) { speak(); finish[i](text); await settle(); }
    assert.deepEqual(calls, words);
    assert.deepEqual(stops, []);
    speak(); finish[words.length]("Arrête-toi !"); await settle();
    assert.deepEqual(stops, ["spoken"]);
    assert.deepEqual(calls, words);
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
    tts: async () => fakeSpeechWav(), submit: text => notices.push(text),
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

test("owner speech blocks new device input at onset and throughout transcription without queuing gestures", async () => {
  const { trackOwnerSpeech, awaitingOwnerSpeech } = await import("../src/voice/control-stop.js");
  const x = classic(true);
  const a = trackOwnerSpeech("owner", "bot", () => x.session.speechPending);
  const b = trackOwnerSpeech("owner", "bot", () => true);
  try {
    assert.equal(awaitingOwnerSpeech("member", "bot"), false);
    assert.equal(awaitingOwnerSpeech("owner", "other"), false);
    assert.ok(awaitingOwnerSpeech("owner", "bot"));
    b();
    assert.equal(awaitingOwnerSpeech("owner", "bot"), false);
    x.session.onAudio(new Int16Array(1600).fill(4000)); // 100 ms of speech
    assert.ok(awaitingOwnerSpeech("owner", "bot"));
    x.session.onAudio(new Int16Array(16000));
    assert.ok(awaitingOwnerSpeech("owner", "bot"));
    x.speak();
    x.finish[1]("Ouvre le premier projet"); await settle();
    assert.ok(awaitingOwnerSpeech("owner", "bot"));
    x.finish[0]("Arrête !"); await settle();
    assert.deepEqual(x.calls, []);
    assert.deepEqual(x.stops, ["spoken"]);
    assert.equal(awaitingOwnerSpeech("owner", "bot"), false);
    x.speak();
    assert.ok(awaitingOwnerSpeech("owner", "bot"));
    x.session.setMuted(true);
    assert.equal(awaitingOwnerSpeech("owner", "bot"), false);
  } finally { a(); b(); x.session.close(); }
  assert.equal(awaitingOwnerSpeech("owner", "bot"), false);
});
