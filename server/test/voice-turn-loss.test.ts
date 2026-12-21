import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sklubot-voice-turn-loss-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";

const { VoiceSession } = await import("../src/voice/session.js");
const { callPhrases } = await import("../src/voice/callflow.js");
const { stopCommand } = await import("../src/agent/stopcommand.js");
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const WEB = join(import.meta.dirname, "../../web/src");

/** A classic call whose every message to the browser is kept (`sent`), with STT answered by hand. */
function call(opts: { owner?: boolean; tts?: (text: string) => Promise<Buffer>; busy?: () => boolean; minSpeechMs?: number } = {}) {
  const owner = opts.owner ?? true;
  const sent: Record<string, unknown>[] = [], calls: string[] = [], stops: string[] = [];
  const finish: ((text: string) => void)[] = [], fail: ((err: Error) => void)[] = [];
  const session = new VoiceSession({
    send: (data) => { if (typeof data === "string") sent.push(JSON.parse(data)); },
    stt: () => new Promise<string>((resolve, reject) => { finish.push(resolve); fail.push(reject); }),
    tts: opts.tts ?? (async () => Buffer.alloc(44)),
    submit: text => calls.push(text), interrupt: () => stops.push("interrupt"), botBusy: opts.busy ?? (() => true),
    onUserTranscript: (text) => { if (!stopCommand(text)) return false; stops.push("spoken"); return true; },
    partials: false, steerOnSpeech: owner, bargeIn: { enabled: owner, minSpeechMs: opts.minSpeechMs ?? 250 }, phrases: callPhrases("fr"),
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
