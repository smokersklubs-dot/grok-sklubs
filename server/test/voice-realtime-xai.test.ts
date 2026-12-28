import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

// Internal realtime engine on xAI Grok Voice (voice/realtime.ts): same bridge as OpenAI Realtime, xAI-shaped
// session (voice + server_vad at session level), audio delta alias, function calls reported at
// arguments.done and again in response.done (delegated once), operator key from the server env, and the
// internal auto-enable for the server owner's account. Fake upstream only — no network, no real key.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-realtime-xai-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.SKLUBOT_VOICE_LOCAL = "0";
for (const k of ["OPENAI_API_KEY", "XAI_API_KEY", "SKLUBOT_REALTIME_INTERNAL", "HOSTED_MODE"]) delete process.env[k];

const { RealtimeBridge, isXaiModel, realtimeKeyFor, realtimeStatus } = await import("../src/voice/realtime.js");
const { users } = await import("../src/store.js");
const { hashPassword } = await import("../src/auth.js");

class FakeUpstream {
  sent: any[] = [];
  private handlers = new Map<string, ((data: any) => void)[]>();
  send(data: string) { this.sent.push(JSON.parse(data)); }
  close() { /* recorded by tests if needed */ }
  on(event: string, fn: (data: any) => void) { this.handlers.set(event, [...(this.handlers.get(event) ?? []), fn]); return this; }
  emitMessage(obj: unknown) { for (const fn of this.handlers.get("message") ?? []) fn(Buffer.from(JSON.stringify(obj))); }
}

const makeBridge = (voice = "marin") => {
  const up = new FakeUpstream();
  const toBrowser: any[] = [];
  const calls: string[] = [];
  const bridge = new RealtimeBridge({
    upstream: up as any,
    send: (d) => toBrowser.push(d),
    delegate: async (req: string) => { calls.push(req); return "Il fait beau."; },
    model: "grok-voice-latest", voice, botName: "Nova", locale: "fr",
  });
  return { up, bridge, toBrowser, calls };
};

test("xAI session shape: eve fallback for an OpenAI voice name, server_vad, ask_bot tool, 24 kHz PCM", () => {
  const { up, bridge } = makeBridge("marin");
  assert.equal(bridge.provider, "xai");
  assert.equal(isXaiModel("grok-voice-latest"), true);
  bridge.start();
  const upd = up.sent.find((e) => e.type === "session.update");
  assert.ok(upd, "session.update sent");
  assert.equal(upd.session.type, undefined, "no OpenAI session.type");
  assert.equal(upd.session.voice, "eve");
  assert.deepEqual(upd.session.turn_detection, { type: "server_vad" });
  assert.equal(upd.session.audio.input.format.rate, 24000);
  assert.equal(upd.session.audio.output.format.rate, 24000);
  assert.equal(upd.session.audio.input.transcription.language_hint, "fr");
  assert.equal(upd.session.tools[0].name, "ask_bot");
});

test("xAI events: response.audio.delta plays, function call delegated once across both reports", async () => {
  const { up, bridge, toBrowser, calls } = makeBridge("eve");
  bridge.start();
  up.emitMessage({ type: "response.created", response: { id: "resp_1" } });
  const pcm = Buffer.alloc(48000); // 1 s of 24 kHz audio
  up.emitMessage({ type: "response.audio.delta", delta: pcm.toString("base64") });
  up.emitMessage({ type: "response.output_audio_transcript.delta", delta: "Bonjour." });
  up.emitMessage({ type: "response.function_call_arguments.done", call_id: "call_9", name: "ask_bot", arguments: JSON.stringify({ request: "Quel temps fait-il ?" }) });
  await new Promise((r) => setTimeout(r, 30));
  up.emitMessage({ type: "response.done", response: { output: [{ type: "function_call", name: "ask_bot", call_id: "call_9", arguments: JSON.stringify({ request: "Quel temps fait-il ?" }) }] } });
  await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(calls, ["Quel temps fait-il ?"], "delegated exactly once");
  const outputs = up.sent.filter((e) => e.type === "conversation.item.create" && e.item?.type === "function_call_output");
  assert.equal(outputs.length, 1);
  assert.ok(toBrowser.some((d) => typeof d === "string" && d.includes('"type":"audio"')), "audio reached the browser");
});

test("internal engine: operator XAI key enables Grok Voice for the server owner only", () => {
  const owner = users.create("owner@local.test", "Owner", hashPassword("mot-de-passe-test"), "fr");
  const other = users.create("other@local.test", "Other", hashPassword("mot-de-passe-test"), "fr");
  assert.equal(realtimeStatus(owner.id).available, false, "off before the operator switches it on");
  process.env.XAI_API_KEY = "xai-fake-operator-key";
  process.env.SKLUBOT_REALTIME_INTERNAL = "1";
  try {
    const key = realtimeKeyFor("grok-voice-latest", owner.id);
    assert.equal(key?.key, "xai-fake-operator-key");
    assert.equal(key?.payer, "");
    const st = realtimeStatus(owner.id);
    assert.equal(st.available, true);
    assert.equal(st.model, "grok-voice-latest");
    assert.equal(st.voice, "eve");
    assert.equal(realtimeStatus(other.id).available, false, "other accounts stay on the classic chain");
    assert.equal(realtimeStatus(other.id).reason, "off");
  } finally {
    delete process.env.XAI_API_KEY;
    delete process.env.SKLUBOT_REALTIME_INTERNAL;
  }
  assert.equal(realtimeStatus(owner.id).available, false, "off again once the env is cleared");
});

test("xAI: staged tools wait for success, resolve as a batch, and can resume after a cancelled turn drains", async () => {
  const { up, bridge, calls } = makeBridge();
  bridge.start();
  const action = (id: string) => up.emitMessage({ type: "response.function_call_arguments.done", call_id: id, name: "ask_bot", arguments: JSON.stringify({ request: id }) });
  up.emitMessage({ type: "response.created", response: { id: "old" } });
  action("old");
  assert.deepEqual(calls, []);
  bridge.stopTurn();
  up.emitMessage({ type: "response.done", response: { status: "cancelled" } });
  up.emitMessage({ type: "input_audio_buffer.speech_started", item_id: "new" });
  up.emitMessage({ type: "input_audio_buffer.speech_stopped", item_id: "new" });
  up.emitMessage({ type: "conversation.item.input_audio_transcription.completed", item_id: "new", transcript: "Nouvelle demande" });
  up.emitMessage({ type: "response.created", response: { id: "new" } });
  action("first"); action("second"); action("first");
  up.emitMessage({ type: "response.done", response: { status: "completed", output: [] } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(calls, ["first", "second"]);
  assert.equal(up.sent.filter(e => e.item?.type === "function_call_output").length, 2);
  assert.equal(up.sent.filter(e => e.type === "response.create").length, 1);
  bridge.close();
});
