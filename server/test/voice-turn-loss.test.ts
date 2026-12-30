import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-voice-turn-loss-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { VoiceSession, rememberAcks } = await import("../src/voice/session.js");
const { wavOf } = await import("../src/voice/vad.js");
// Synthetic PCM, not a zero-filled header: actual speech delivery requires a playable WAV.
const fakeSpeechWav = () => wavOf(new Int16Array(4800).fill(100), 24000);
const { callPhrases } = await import("../src/voice/callflow.js");
const { stopCommand } = await import("../src/agent/stopcommand.js");
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const WEB = join(import.meta.dirname, "../../web/src");

/** A classic call whose every message to the browser is kept (`sent`), with STT answered by hand. */
function call(opts: { owner?: boolean; tts?: (text: string) => Promise<Buffer>; busy?: () => boolean; minSpeechMs?: number; partials?: boolean } = {}) {
  const owner = opts.owner ?? true;
  const sent: Record<string, unknown>[] = [], calls: string[] = [], stops: string[] = [];
  const finish: ((text: string) => void)[] = [], fail: ((err: Error) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string") sent.push(JSON.parse(data)); },
    stt: () => new Promise<string>((resolve, reject) => { finish.push(resolve); fail.push(reject); }),
    tts: opts.tts ?? (async () => fakeSpeechWav()),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: opts.busy ?? (() => true),
    onUserTranscript: (text) => { if (!stopCommand(text)) return false; stops.push("spoken"); return true; },
    partials: !!opts.partials, onPartial: () => {}, steerOnSpeech: owner, bargeIn: { enabled: owner, minSpeechMs: opts.minSpeechMs ?? 250 }, phrases: callPhrases("fr"),
  });
  const talk = () => session.onAudio(new Int16Array(8000).fill(4000)); // 500 ms of speech
  const pause = () => session.onAudio(new Int16Array(16000)); // 1 s of silence: the segment ends
  const speak = () => { talk(); pause(); };
  const types = () => sent.map(m => m.type);
  return { session, sent, calls, stops, finish, fail, talk, pause, speak, types };
}

test("call problems reach the screen as translated notices, never as raw English errors", async () => {
  const x = call({ owner: false, tts: async () => { throw new Error("Kokoro answered 500"); } });
  try {
    x.speak(); x.fail[0](new Error("The operation was aborted due to timeout")); await settle();
    x.session.botText(1, "Bonjour. ", false); await x.session.idle(); await settle();
    const notices = x.sent.filter(m => m.type === "notice").map(m => m.key);
    assert.deepEqual(notices, ["call.sttFailed", "call.ttsFailed"]);
    assert.ok(!x.types().includes("error"));
  } finally { x.session.close(); }
  // Every key the session sends is shown by the web call and translated in every language.
  const keys = [...readFileSync(join(import.meta.dirname, "../src/voice/session.ts"), "utf8").matchAll(/notice\("(call\.\w+)"/g)].map(m => m[1]);
  assert.deepEqual([...new Set(keys)].sort(), ["call.sttFailed", "call.sttOverlap", "call.ttsFailed"]);
  const voice = readFileSync(join(WEB, "lib/voice.ts"), "utf8");
  for (const key of keys) {
    assert.ok(voice.includes(`"${key}"`), key);
    for (const f of readdirSync(join(WEB, "i18n")).filter(f => /^[a-z]{2}\.ts$/.test(f))) {
      assert.match(readFileSync(join(WEB, "i18n", f), "utf8"), new RegExp(`"${key.replace(".", "\\.")}":`), `${key} in ${f}`);
    }
  }
});

test("classic owner: a slow overlap deadline drops only the unchecked group, without a barge-in or cutting the sentence in progress", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const x = call();
  try {
    x.speak(); x.speak(); x.talk(); // two segments wait for STT, a third sentence is being spoken
    t.mock.timers.tick(12_001);
    assert.ok(!x.types().includes("barge_in"), "the user did not talk over the bot");
    assert.deepEqual(x.sent.filter(m => m.type === "notice").map(m => m.key), ["call.sttOverlap"]);
    assert.equal(x.session.vad.isSpeaking, true, "the microphone keeps the sentence in progress");
    x.finish[0]("Stop"); x.finish[1]("Ouvre le premier"); await settle();
    assert.deepEqual(x.stops, []);
    assert.deepEqual(x.calls, []);
    x.pause(); x.finish[2]("Ouvre le dossier"); await settle();
    assert.deepEqual(x.calls, ["Ouvre le dossier"]);
  } finally { x.session.close(); }
});

test("classic owner: the overlap deadline covers one decode at a time, not the sum of whisper's queue", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const x = call();
  try {
    x.speak(); x.speak();
    t.mock.timers.tick(10_000); x.finish[0]("Cherche le devis"); await settle();
    t.mock.timers.tick(10_000); x.finish[1]("de Martin"); await settle();
    assert.deepEqual(x.calls, ["Cherche le devis de Martin"]);
    assert.ok(!x.types().includes("notice"));
  } finally { x.session.close(); }
});

test("classic owner: a cough before the request neither cuts it off nor shows a barge-in", async () => {
  const x = call();
  try {
    x.speak(); x.talk(); // a cough, then the request starts before Whisper answers
    x.finish[0](""); await settle();
    assert.equal(x.session.vad.isSpeaking, true);
    assert.ok(!x.types().includes("barge_in"));
    assert.ok(!x.types().includes("notice"), "nothing was lost");
    x.pause(); x.finish[1]("Ouvre le projet Martin"); await settle();
    assert.deepEqual(x.calls, ["Ouvre le projet Martin"]);
  } finally { x.session.close(); }
});

for (const owner of [true, false]) {
  test(`classic ${owner ? "owner" : "member"}: a pause mid-sentence keeps its first half, even while the second is still being said`, async () => {
    const x = call({ owner });
    try {
      x.speak(); x.talk(); // « Trouve-moi le devis… » (pause) « …de Martin pour mardi » still being spoken
      x.finish[0]("Trouve-moi le devis"); await settle();
      assert.deepEqual(x.calls, [], "the sentence is not finished");
      x.pause(); x.finish[1]("de Martin pour mardi"); await settle();
      assert.deepEqual(x.calls, ["Trouve-moi le devis de Martin pour mardi"]);
      assert.deepEqual(x.sent.filter(m => m.type === "final").map(m => m.text), ["Trouve-moi le devis de Martin pour mardi"]);
      // A second part that holds no words (a breath) releases the first one alone.
      x.speak(); x.talk(); x.finish[2]("Et le suivant"); await settle();
      assert.equal(x.calls.length, 1);
      x.pause(); x.finish[3]("[silence]"); await settle();
      assert.deepEqual(x.calls.at(-1), "Et le suivant");
    } finally { x.session.close(); }
  });
}

test("classic owner: a short noise while the bot prepares its answer is not a barge-in", async () => {
  const x = call();
  try {
    x.speak(); x.finish[0]("Cherche le devis"); await settle();
    assert.deepEqual(x.calls, ["Cherche le devis"]);
    x.session.onAudio(new Int16Array(2560).fill(4000)); x.pause(); // a 160 ms click or « hm »
    assert.ok(!x.types().includes("barge_in"));
    assert.equal(x.finish.length, 1, "no utterance was started");
    x.talk(); // a real sentence still cuts in
    assert.ok(x.types().includes("barge_in"));
  } finally { x.session.close(); }
});

test("fast whisper mode: previews stay short and rare, so the final is not stuck behind one", async t => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const before = process.env.SKLUBOT_FAST_VOICE_STT;
  process.env.SKLUBOT_FAST_VOICE_STT = "1";
  const x = call({ partials: true });
  try {
    x.session.onAudio(new Int16Array(24000).fill(4000)); // 1.5 s of speech
    t.mock.timers.tick(1000);
    assert.equal(x.finish.length, 0, "no preview after 1 s");
    t.mock.timers.tick(1000);
    assert.equal(x.finish.length, 1, "one preview of a short utterance after 2 s");
    x.finish[0]("Trouve-moi");
    await settle();
    x.session.onAudio(new Int16Array(24000).fill(4000)); // 3 s in all
    t.mock.timers.tick(2000);
    assert.equal(x.finish.length, 1, "no preview of a long utterance");
  } finally {
    x.session.close();
    if (before === undefined) delete process.env.SKLUBOT_FAST_VOICE_STT; else process.env.SKLUBOT_FAST_VOICE_STT = before;
  }
});

test("a long first sentence is read from its first clause; later sentences keep whole-sentence cuts", async () => {
  const said: string[] = [];
  const x = call({ owner: false, tts: async (text) => { said.push(text); return fakeSpeechWav(); } });
  try {
    // botText gets the whole row as it grows.
    x.session.botText(1, "Oui, je", true); await x.session.idle();
    assert.deepEqual(said, [], "a short opening waits for its sentence");
    x.session.botText(1, "Oui, je regarde le devis de Martin demandé hier, puis", true); await x.session.idle();
    assert.deepEqual(said, ["Oui, je regarde le devis de Martin demandé hier,"]);
    x.session.botText(1, "Oui, je regarde le devis de Martin demandé hier, puis les prix, un par un. Ensuite", true); await x.session.idle();
    assert.deepEqual(said.slice(1), ["puis les prix, un par un."]);
    x.session.botText(1, "Oui, je regarde le devis de Martin demandé hier, puis les prix, un par un. Ensuite je compare.", false);
    await x.session.idle();
    assert.deepEqual(said.slice(2), ["Ensuite je compare."]);
  } finally { x.session.close(); }
});

test("the acknowledgement of a whole-file voice is synthesized once per call, then replayed", async () => {
  const asked: string[] = [];
  let failNext = false;
  const tts = async (text: string) => { asked.push(text); if (failNext) { failNext = false; throw new Error("busy"); } return Buffer.from(text); };
  const phrases = callPhrases("fr");
  const voice = rememberAcks(tts, phrases);
  const ack = phrases.ack(0);
  assert.equal((await voice(ack)).toString(), ack);
  assert.equal((await voice(ack)).toString(), ack);
  await voice("Voici la réponse."); await voice("Voici la réponse.");
  assert.deepEqual(asked, [ack, "Voici la réponse.", "Voici la réponse."], "only the acknowledgement is remembered");
  failNext = true;
  await assert.rejects(voice(phrases.ack(1)));
  assert.equal((await voice(phrases.ack(1))).toString(), phrases.ack(1), "a failure is not remembered");
  const streamed = Object.assign(async () => fakeSpeechWav(), { stream: async function* () { yield fakeSpeechWav(); } });
  assert.equal(rememberAcks(streamed, phrases), streamed, "streaming voices are unchanged");
});

test("classic member: a failed earlier segment does not block every later sentence of the call", async () => {
  const x = call({ owner: false });
  try {
    x.speak(); x.talk(); x.fail[0](new Error("timeout")); x.pause(); await settle();
    x.finish[1]("Projet suivant"); await settle();
    assert.deepEqual(x.calls, ["Projet suivant"]);
    x.speak(); x.finish[2]("Et après ?"); await settle();
    assert.deepEqual(x.calls, ["Projet suivant", "Et après ?"]);
    assert.equal(x.session.speechPending, false);
  } finally { x.session.close(); }
});
