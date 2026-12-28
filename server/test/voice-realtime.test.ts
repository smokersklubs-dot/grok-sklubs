import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { WebSocket, WebSocketServer } from "ws";

// L167 — the real-time voice model as an option (voice/realtime.ts, voice/realtimecall.ts): off by default, only the
// account's own key, the documented Realtime events, tool work delegated to the bot, approvals left to the screen.
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), "sklubot-realtime-"));
process.env.SESSION_SECRET = "test-secret-test-secret-test-secret";
process.env.NO_SCHEDULER = "1";
process.env.COMPUTER = "browser";
process.env.SKLUBOT_VOICE_LOCAL = "0";
process.env.VOICE_STT_PROVIDER = "openai";
process.env.VOICE_TTS_PROVIDER = "openai";
delete process.env.OPENAI_API_KEY;
delete process.env.HOSTED_MODE;

// ── A fake OpenAI Realtime endpoint: records what it gets, answers like the documented server events ──
const seen: { auth: string; url: string; events: any[] }[] = [];
const fake = new WebSocketServer({ port: 0, host: "127.0.0.1" });
fake.on("connection", (ws, req) => {
  const conn = { auth: String(req.headers.authorization ?? ""), url: String(req.url), events: [] as any[] };
  seen.push(conn);
  ws.on("message", (raw) => {
    const e = JSON.parse(String(raw));
    conn.events.push(e);
    // After the first audio: the user said something that needs the bot → a function call.
    if (e.type === "input_audio_buffer.append" && conn.events.filter((x) => x.type === "input_audio_buffer.append").length === 1) {
      ws.send(JSON.stringify({ type: "input_audio_buffer.speech_started", item_id: "input1" }));
      ws.send(JSON.stringify({ type: "input_audio_buffer.speech_stopped", item_id: "input1" }));
      ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.completed", item_id: "input1", transcript: "Quel temps fait-il à Paris ?" }));
      ws.send(JSON.stringify({ type: "response.created", response: { id: "request" } }));
      ws.send(JSON.stringify({ type: "response.done", response: { id: "request", status: "completed", output: [{ type: "function_call", name: "ask_bot", call_id: "call_1", arguments: JSON.stringify({ request: "Quel temps fait-il à Paris ?" }) }], usage: { input_token_details: { audio_tokens: 1000, text_tokens: 200 }, output_token_details: { audio_tokens: 500, text_tokens: 20 } } } }));
    }
    if (e.type === "response.create") {
      const pcm = Buffer.alloc(24000); // 0.5 s of 24 kHz audio
      ws.send(JSON.stringify({ type: "response.created", response: { id: "speech" } }));
      ws.send(JSON.stringify({ type: "response.output_audio_transcript.delta", response_id: "speech", delta: "Il fait beau." }));
      ws.send(JSON.stringify({ type: "response.output_audio.delta", response_id: "speech", delta: pcm.toString("base64") }));
      ws.send(JSON.stringify({ type: "response.output_audio.done", response_id: "speech" }));
      ws.send(JSON.stringify({ type: "response.output_audio_transcript.done", response_id: "speech", transcript: "Il fait beau." }));
      ws.send(JSON.stringify({ type: "response.done", response: { id: "speech", status: "completed", output: [] } }));
    }
  });
});
await new Promise<void>((r) => fake.on("listening", () => r()));
process.env.OPENAI_REALTIME_URL = `ws://127.0.0.1:${(fake.address() as { port: number }).port}/v1/realtime`;

const { registerProvider } = await import("../src/llm/index.js");
const { api } = await import("../src/routes.js");
const { initComputer } = await import("../src/computer.js");
const { voiceUpgrade } = await import("../src/voice/session.js");
const { RealtimeBridge, Upsampler, realtimeCost, realtimeKey } = await import("../src/voice/realtime.js");
const { bots, rows: rowStore, users } = await import("../src/store.js");
const { q } = await import("../src/db.js");
const { createSession, hashPassword, SESSION_COOKIE } = await import("../src/auth.js");
import type { TurnRequest, TurnResult } from "../src/llm/types.js";
import type { Bot, Row } from "../src/shared.js";
await initComputer();

registerProvider({
  id: "talk", label: "Talk", models: ["t"], available: () => true,
  async runTurn(_req: TurnRequest): Promise<TurnResult> {
    return { content: [{ type: "text", text: "Il fait 18 degrés et beau à Paris." }], stopReason: "end", model: "t", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
  },
});

async function until<T>(probe: () => T | undefined | false | null | Promise<T | undefined | false | null>, label: string): Promise<T> {
  for (let i = 0; i < 400; i++) { const v = await probe(); if (v) return v; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error(`timed out waiting for ${label}`);
}

test("upsampling 16 → 24 kHz keeps the length ratio across chunks and the shape of the signal", () => {
  const up = new Upsampler();
  let total = 0;
  for (let k = 0; k < 10; k++) { const pcm = new Int16Array(320).map((_, i) => Math.round(Math.sin(((k * 320 + i) / 16000) * 2 * Math.PI * 200) * 10000)); total += up.push(pcm).length; }
  assert.ok(Math.abs(total - 4800) <= 2, `3200 samples at 16 kHz → about 4800 at 24 kHz (got ${total})`);
  const ramp = new Upsampler().push(Int16Array.from([0, 300, 600, 900]));
  assert.deepEqual([...ramp], [0, 200, 400, 600, 800]);
});

test("cost from the documented usage fields and the published prices", () => {
  const usd = realtimeCost("gpt-realtime-2.1-mini", { input_token_details: { audio_tokens: 1_000_000, text_tokens: 0 }, output_token_details: { audio_tokens: 1_000_000, text_tokens: 0 } });
  assert.equal(usd, 30);
  assert.equal(realtimeCost("gpt-realtime", {}), 0);
});

test("the bridge: barge-in cancels the response, captions ride with the audio, an unknown function is refused", async () => {
  const toUp: any[] = [];
  const toBrowser: (string | Buffer)[] = [];
  const handlers: Record<string, (d: any) => void> = {};
  const upstream = { send: (d: string) => toUp.push(JSON.parse(d)), close: () => {}, on: (ev: string, fn: (d: any) => void) => { handlers[ev] = fn; } };
  const b = new RealtimeBridge({ upstream: upstream as never, send: (d) => toBrowser.push(d), delegate: async () => "x", model: "gpt-realtime-mini", voice: "marin", botName: "Nova", locale: "fr" });
  b.start();
  const s = toUp[0];
  assert.equal(s.type, "session.update");
  assert.equal(s.session.type, "realtime");
  assert.deepEqual(s.session.audio.input.format, { type: "audio/pcm", rate: 24000 });
  assert.equal(s.session.audio.output.voice, "marin");
  assert.deepEqual(s.session.tools.map((t: any) => t.name), ["ask_bot"]);
  assert.match(s.session.instructions, /French/);
  const ev = (o: unknown) => handlers.message(JSON.stringify(o));
  ev({ type: "response.created" });
  ev({ type: "response.output_audio_transcript.delta", delta: "Bonjour" });
  ev({ type: "response.output_audio.delta", delta: Buffer.alloc(24000).toString("base64") });
  const audio = toBrowser.map((d) => (typeof d === "string" ? JSON.parse(d) : null)).find((m) => m?.type === "audio");
  assert.equal(audio.text, "Bonjour");
  assert.equal(audio.ms, 500);
  ev({ type: "input_audio_buffer.speech_started" });
  assert.ok(toUp.some((e) => e.type === "response.cancel"), "the user speaking cuts the model off");
  assert.ok(toBrowser.some((d) => typeof d === "string" && JSON.parse(d).type === "barge_in"));
  ev({ type: "input_audio_buffer.speech_stopped" });
  ev({ type: "conversation.item.input_audio_transcription.completed", transcript: "Nouvelle demande" });
  ev({ type: "response.created", response: { id: "after_barge" } });
  ev({ type: "response.done", response: { id: "after_barge", status: "completed", output: [{ type: "function_call", name: "rm_rf", call_id: "c9", arguments: "{}" }] } });
  await until(() => toUp.find((e) => e.type === "conversation.item.create" && e.item.call_id === "c9"), "refusal sent");
  assert.equal(b.delegations, 0, "only ask_bot reaches the bot");
});

test("after a barge-in, audio still arriving for the cut-off answer is dropped; the next answer plays", () => {
  const toBrowser: (string | Buffer)[] = [];
  const handlers: Record<string, (d: any) => void> = {};
  const upstream = { send: () => {}, close: () => {}, on: (ev: string, fn: (d: any) => void) => { handlers[ev] = fn; } };
  const b = new RealtimeBridge({ upstream: upstream as never, send: (d) => toBrowser.push(d), delegate: async () => "x", model: "gpt-realtime-mini", voice: "marin", botName: "Nova", locale: "fr" });
  b.start();
  const ev = (o: unknown) => handlers.message(JSON.stringify(o));
  const half = Buffer.alloc(24000).toString("base64");
  const audios = () => toBrowser.map((d) => (typeof d === "string" ? JSON.parse(d) : null)).filter((m) => m?.type === "audio");
  ev({ type: "response.created", response: { id: "resp_old" } });
  ev({ type: "response.output_audio.delta", response_id: "resp_old", delta: half });
  assert.equal(audios().length, 1);
  ev({ type: "input_audio_buffer.speech_started" });
  ev({ type: "response.output_audio_transcript.delta", response_id: "resp_old", delta: "phrase périmée" });
  ev({ type: "response.output_audio.delta", response_id: "resp_old", delta: half });
  ev({ type: "response.output_audio.done", response_id: "resp_old" });
  assert.equal(audios().length, 1, "the cut-off answer's late audio is not sent");
  ev({ type: "input_audio_buffer.speech_stopped" });
  ev({ type: "response.created", response: { id: "resp_new" } });
  ev({ type: "response.output_audio_transcript.delta", response_id: "resp_new", delta: "Oui ?" });
  ev({ type: "response.output_audio.delta", response_id: "resp_new", delta: half });
  assert.equal(audios().length, 2);
  assert.equal(audios()[1].text, "Oui ?", "no stale caption carried over");
});

// ── The real call over the real WebSocket ──
const http = createServer((_req, res) => { res.statusCode = 404; res.end(); });
http.on("upgrade", (req, socket, head) => { socket.on("error", () => {}); if (!voiceUpgrade(req, socket, head)) socket.destroy(); });
await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
const PORT = (http.address() as { port: number }).port;
after(() => { http.closeAllConnections(); http.close(); fake.close(); });

const u = users.create("rt@example.com", "Rita", hashPassword("mot-de-passe-test"), "fr");
const cookie = `${SESSION_COOKIE}=${createSession(u.id).token}`;
async function call(method: string, url: string, body?: unknown) {
  const res = await api.request(url, { method, headers: { "content-type": "application/json", cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
  return { status: res.status, json, text };
}

test("off by default; on without any key it is not available; the server's key is never used in hosted mode", async () => {
  const r = await call("GET", "/voice/realtime");
  assert.equal(r.json.realtime.enabled, false);
  assert.equal(r.json.realtime.reason, "off");
  assert.equal((await call("PUT", "/voice/realtime", { enabled: "yes" })).status, 400);
  const on = await call("PUT", "/voice/realtime", { enabled: true, model: "not-a-model", voice: "cedar" });
  assert.equal(on.json.realtime.enabled, true);
  assert.equal(on.json.realtime.model, "gpt-realtime-2.1-mini", "an unknown model keeps the default");
  assert.equal(on.json.realtime.voice, "cedar");
  assert.equal(on.json.realtime.available, false);
  assert.equal(on.json.realtime.reason, "no key");
  process.env.HOSTED_MODE = "1"; process.env.OPENAI_API_KEY = "sk-fake-operator";
  assert.equal(realtimeKey(u.id), null, "hosted mode: the operator's key never pays for this");
  delete process.env.HOSTED_MODE; delete process.env.OPENAI_API_KEY;
  // The account's own key, saved for its OpenAI speech services: available; the key is never sent back.
  const saved = await call("PUT", "/voice", { tts: { provider: "openai" }, ttsKey: "sk-fake-for-tests" });
  assert.ok(!saved.text.includes("sk-fake-for-tests"));
  const now = await call("GET", "/voice/realtime");
  assert.equal(now.json.realtime.available, true);
  assert.ok(!now.text.includes("sk-fake"));
});

test("a call over the real-time model: the key goes in the header, the request is delegated to the bot, its answer goes back, the call is recorded with its cost", async () => {
  const bot = (await call("POST", "/bots", { name: "Nova" })).json.bot as Bot;
  await call("PATCH", `/bots/${bot.id}`, { model: "talk:t" });
  assert.equal((await call("GET", `/bots/${bot.id}/voice`)).json.status.mode, "server");
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/voice/${bot.id}`, { headers: { cookie, origin: `http://127.0.0.1:${PORT}` } });
  const msgs: any[] = [];
  const audio: Buffer[] = [];
  ws.on("message", (d, bin) => { if (bin) audio.push(d as Buffer); else msgs.push(JSON.parse(String(d))); });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "hello", sampleRate: 16000, lang: "fr-FR" }));
  const ready = await until(() => msgs.find((m) => m.type === "ready"), "ready");
  assert.equal(ready.stt, "realtime");
  assert.equal(ready.voice, "gpt-realtime-2.1-mini · cedar");
  await until(() => seen.length, "upstream opened");
  assert.equal(seen[0].auth, "Bearer sk-fake-for-tests");
  assert.match(seen[0].url, /\?model=gpt-realtime-2\.1-mini$/);
  ws.send(Buffer.from(new Int16Array(320).buffer));
  await until(() => msgs.find((m) => m.type === "final" && m.text === "Quel temps fait-il à Paris ?"), "user transcript");
  // Delegated: the request is in the bot's chat as a voice message, and the bot's answer went back as the function's output.
  const out = await until(() => seen[0].events.find((e) => e.type === "conversation.item.create" && e.item?.type === "function_call_output"), "function output");
  assert.equal(out.item.call_id, "call_1");
  assert.equal(JSON.parse(out.item.output).answer, "Il fait 18 degrés et beau à Paris.");
  const rows = (await call("GET", `/bots/${bot.id}/rows`)).json.rows as Row[];
  assert.ok(rows.some((r) => r.body.kind === "message" && r.body.role === "user" && r.body.text === "Quel temps fait-il à Paris ?" && r.body.origin?.kind === "voice"));
  await until(() => msgs.find((m) => m.type === "audio" && m.text === "Il fait beau.") && audio.length, "spoken answer");
  assert.equal(audio[0].toString("ascii", 0, 4), "RIFF");
  assert.equal(audio[0].readUInt32LE(24), 24000, "a 24 kHz WAV");
  assert.ok(!msgs.some((m) => JSON.stringify(m).includes("sk-fake")), "the key never reaches the browser");
  ws.send(JSON.stringify({ type: "bye" }));
  const ended = await until(async () => ((await call("GET", `/bots/${bot.id}/rows`)).json.rows as Row[]).find((r) => r.body.kind === "event" && r.body.event === "call" && r.body.call?.phase === "ended"), "call recorded");
  const tr = (ended.body as { call: { transcript: { role: string; text: string }[] } }).call.transcript;
  assert.ok(tr.some((l) => l.role === "user" && l.text.includes("Paris")) && tr.some((l) => l.role === "assistant" && l.text === "Il fait beau."));
  const cost = q.get<{ c: number }>("SELECT SUM(cost_usd) AS c FROM usage WHERE user_id = ? AND model LIKE 'openai realtime%'", u.id)!.c;
  assert.ok(cost > 0, "the response's cost is in the account's usage");
});

test("a question card during a real-time call: the voice model gets it at once, and one that must be read is left to the screen", async () => {
  registerProvider({
    id: "asker", label: "Asker", models: ["t"], available: () => true,
    async runTurn(): Promise<TurnResult> {
      return { content: [{ type: "tool_use", id: "tu1", name: "ask_user", input: { question: "Pour quel jour ?", options: ["Lundi", "Mardi"] } }], stopReason: "tool_use", model: "t", usage: { inputTokens: 1, outputTokens: 1, cachedTokens: 0 } };
    },
  });
  const bot = (await call("POST", "/bots", { name: "Iris" })).json.bot as Bot;
  await call("PATCH", `/bots/${bot.id}`, { model: "asker:t" });
  const before = seen.length;
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/api/voice/${bot.id}`, { headers: { cookie, origin: `http://127.0.0.1:${PORT}` } });
  const msgs: any[] = [];
  ws.on("message", (d, bin) => { if (!bin) msgs.push(JSON.parse(String(d))); });
  await new Promise((r) => ws.on("open", r));
  ws.send(JSON.stringify({ type: "hello", sampleRate: 16000, lang: "fr-FR" }));
  await until(() => msgs.find((m) => m.type === "ready"), "ready");
  await until(() => seen.length > before, "upstream opened");
  const { events } = seen[before];
  ws.send(Buffer.from(new Int16Array(320).buffer));
  // The bot asks instead of answering: the delegated request ends with its question, it does not wait for the time limit.
  const out = await until(() => events.find((e) => e.item?.type === "function_call_output"), "the question handed to the voice model");
  assert.match(JSON.parse(out.item.output).answer, /Pour quel jour \?/);
  assert.match(JSON.parse(out.item.output).answer, /Lundi.*Mardi/);
  // No request waits any more: a card that must be read is only pointed at, once, without its words.
  const notes = () => events.filter((e) => /^\[Note from the app/.test(e.item?.content?.[0]?.text ?? "")).map((e) => e.item.content[0].text as string);
  await until(() => msgs.find((m) => m.type === "audio"), "the voice model spoke");
  const card = { type: "question" as const, question: "Effacer la liste ?", options: ["Oui", "Non"], status: "pending" as const, irreversible: true };
  const row = rowStore.append(bots.byId(bot.id)!, { kind: "card", card });
  await until(() => notes().length, "the note");
  assert.match(notes()[0], /question.*screen/);
  assert.doesNotMatch(notes()[0], /Effacer/);
  rowStore.rewrite(bots.byId(bot.id)!, row.generation, row.seq, { kind: "card", card });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(notes().length, 1, "said once");
  ws.send(JSON.stringify({ type: "bye" }));
});

test("realtime: completed arguments wait for success, then interrupted late responses cannot start tools", async () => {
  const events: any[] = [], delegated: string[] = [];
  const handlers: Record<string, (d: any) => void> = {};
  const upstream = { send: (d: string) => events.push(JSON.parse(d)), close: () => {}, on: (ev: string, fn: (d: any) => void) => { handlers[ev] = fn; } };
  let finish!: (value: string) => void;
  const bridge = new RealtimeBridge({ upstream: upstream as never, send: () => {}, delegate: (request) => { delegated.push(request); return new Promise((resolve) => { finish = resolve; }); }, model: "gpt-realtime-mini", voice: "marin", botName: "Nova", locale: "fr" });
  const ev = (o: unknown) => handlers.message(JSON.stringify(o));
  bridge.start();
  ev({ type: "response.created", response: { id: "r1" } });
  ev({ type: "response.function_call_arguments.done", response_id: "r1", call_id: "c1", name: "ask_bot", arguments: JSON.stringify({ request: "Observe the screen" }) });
  assert.deepEqual(delegated, [], "arguments.done alone also occurs on cancellation");
  ev({ type: "response.done", response: { id: "r1", status: "completed", output: [{ type: "function_call", call_id: "c1", name: "ask_bot", arguments: JSON.stringify({ request: "Observe the screen" }) }] } });
  assert.deepEqual(delegated, ["Observe the screen"]);
  ev({ type: "input_audio_buffer.speech_started" });
  ev({ type: "input_audio_buffer.speech_stopped" });
  ev({ type: "response.created", response: { id: "r2" } });
  ev({ type: "response.done", response: { id: "r1", status: "cancelled", output: [{ type: "function_call", call_id: "late", name: "ask_bot", arguments: JSON.stringify({ request: "repeat" }) }] } });
  finish("old private result");
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(delegated.length, 1);
  assert.ok(!events.some((e) => e.type === "response.create"), "late output did not trigger a response");
  assert.ok(!JSON.stringify(events).includes("old private result"));
  bridge.close();
});

function voiceTurn(requireUserSpeech = false, atDelegation?: () => void) {
  const handlers: Record<string, (d: any) => void> = {};
  const outgoing: any[] = [], client: any[] = [], delegated: string[] = [], transcribed: string[] = [];
  const previews: string[] = [];
  const upstream = { send: (d: string) => outgoing.push(JSON.parse(d)), close: () => {}, on: (ev: string, fn: (d: any) => void) => { handlers[ev] = fn; } };
  const b = new RealtimeBridge({
    upstream: upstream as never, send: (d) => { if (typeof d === "string") client.push(JSON.parse(d)); },
    delegate: async (request) => { atDelegation?.(); delegated.push(request); return "Answer"; },
    onUserTranscript: (text) => { transcribed.push(text); return text === "Stop"; },
    requireUserSpeech, onPartial: text => previews.push(text),
    model: "gpt-realtime-mini", voice: "marin", botName: "Nova", locale: "fr",
  });
  const ev = (type: string, data = {}) => handlers.message(JSON.stringify({ type, ...data }));
  const call = (id: string) => ({ type: "function_call", call_id: id, name: "ask_bot", arguments: JSON.stringify({ request: id }) });
  const start = (id: string) => ev("response.created", { response: { id } });
  const done = (id: string, status = "completed", item = call(id)) => ev("response.done", { response: { id, status, output: [item] } });
  return { b, outgoing, client, delegated, transcribed, previews, ev, start, done, call };
}

test("realtime: owner speech blocks the relay through routing, never the delegated request itself", async () => {
  const { trackOwnerSpeech, awaitingOwnerSpeech } = await import("../src/voice/control-stop.js");
  for (const order of ["early-final", "final-first", "proposal-first"]) {
    const pending = () => awaitingOwnerSpeech("owner", "bot");
    const duringDispatch: boolean[] = [];
    const { b, ev, start, done, delegated } = voiceTurn(true, () => duringDispatch.push(pending()));
    const untrack = trackOwnerSpeech("owner", "bot", () => b.speechPending);
    try {
      b.start();
      const item_id = "one", transcript = "Prends plutôt le deuxième dossier.";
      const final = () => ev("conversation.item.input_audio_transcription.completed", { item_id, transcript });
      ev("input_audio_buffer.speech_started", { item_id });
      if (order === "early-final") {
        final();
        ev("input_audio_buffer.speech_stopped", { item_id: "other" });
        start("unrelated"); done("unrelated");
        assert.deepEqual(delegated, [], "another utterance cannot end this speaker's turn");
      }
      assert.equal(pending(), true);
      assert.equal(awaitingOwnerSpeech("owner", "other"), false);
      assert.equal(awaitingOwnerSpeech("other", "bot"), false);
      ev("input_audio_buffer.speech_stopped", { item_id });
      if (order === "final-first") final();
      assert.equal(pending(), true);
      start("r");
      assert.equal(pending(), true);
      done("r");
      if (order === "proposal-first") {
        assert.equal(pending(), true);
        final();
      }
      assert.deepEqual(delegated, [transcript]);
      assert.deepEqual(duringDispatch, [false]);
      assert.equal(pending(), false);
    } finally { b.close(); untrack(); }
  }
});

test("realtime: active audio keeps a long reply alive until its own terminal event", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { b, ev, start, client } = voiceTurn(true);
  b.start();
  ev("input_audio_buffer.speech_started", { item_id: "one" });
  ev("input_audio_buffer.speech_stopped", { item_id: "one" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "one", transcript: "Explique-moi." });
  start("r");
  t.mock.timers.tick(10000);
  ev("response.output_audio.delta", { response_id: "r", delta: "AAAA" });
  t.mock.timers.tick(5000);
  assert.equal(b.speechPending, true);
  ev("response.done", { response: { id: "r", status: "completed", output: [] } });
  assert.equal(b.speechPending, false);
  assert.equal(client.some(m => m.type === "error"), false);
  b.close();
});

test("realtime: a reply without a tool, cancellation, Stop, mute and close release the speech gate", () => {
  for (const reason of ["completed", "cancelled", "stop", "mute", "close"]) {
    const { b, ev, start, done, delegated } = voiceTurn(true);
    b.start();
    ev("input_audio_buffer.speech_started", { item_id: "one" });
    ev("input_audio_buffer.speech_stopped", { item_id: "one" });
    ev("conversation.item.input_audio_transcription.completed", { item_id: "one", transcript: "Tu en es où ?" });
    start("r");
    assert.equal(b.speechPending, true);
    if (reason === "stop") b.stopTurn();
    else if (reason === "mute") { b.setMuted(true); b.setMuted(false); }
    else if (reason === "close") b.close();
    else ev("response.done", { response: { id: "r", status: reason, output: [] } });
    assert.equal(b.speechPending, false);
    done("r"); start("another"); done("another");
    assert.deepEqual(delegated, []);
    b.close();
  }
});

test("realtime: a missing transcript or provider response expires without replaying a stale proposal", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const missing of ["transcript", "response"]) {
    const { b, ev, start, done, delegated, client } = voiceTurn(true);
    b.start();
    const final = (item_id: string) => ev("conversation.item.input_audio_transcription.completed", { item_id, transcript: item_id });
    ev("input_audio_buffer.speech_started", { item_id: "old" });
    t.mock.timers.tick(15000);
    assert.equal(b.speechPending, true, "ordinary long speech must not time out");
    ev("input_audio_buffer.speech_stopped", { item_id: "old" });
    start("old");
    if (missing === "response") final("old"); else done("old");
    assert.equal(b.speechPending, true);
    t.mock.timers.tick(15000);
    assert.equal(b.speechPending, false);
    assert.equal(client.filter(m => m.type === "error").length, 1);
    final("old"); done("old");
    ev("input_audio_buffer.speech_started", { item_id: "fresh" });
    ev("input_audio_buffer.speech_stopped", { item_id: "fresh" });
    final("fresh"); start("fresh"); done("fresh");
    assert.deepEqual(delegated, ["fresh"]);
    t.mock.timers.tick(15000);
    assert.equal(client.filter(m => m.type === "error").length, 1);
    b.close();
  }
});

test("owner correction: partials preview only, then one confirmed instruction for all proposals", async () => {
  const { b, ev, start, call, outgoing, delegated, previews } = voiceTurn(true);
  b.start();
  ev("input_audio_buffer.speech_started", { item_id: "one" });
  ev("conversation.item.input_audio_transcription.delta", { item_id: "one", delta: "Non, prends" });
  ev("conversation.item.input_audio_transcription.delta", { item_id: "other", delta: "wrong" });
  assert.deepEqual(previews, ["Non, prends"]);
  assert.deepEqual(delegated, []);
  ev("input_audio_buffer.speech_stopped", { item_id: "one" });
  start("result");
  const response = { id: "result", status: "completed", output: [call("proposal-a"), call("proposal-b")] };
  ev("response.done", { response });
  assert.deepEqual(delegated, []);
  const final = { item_id: "one", transcript: "Non, prends plutôt celle de gauche." };
  ev("conversation.item.input_audio_transcription.completed", final);
  ev("conversation.item.input_audio_transcription.completed", final);
  ev("response.done", { response });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(delegated, [final.transcript]);
  assert.equal(outgoing.filter(e => e.item?.type === "function_call_output").length, 2);
  assert.equal(outgoing.filter(e => e.type === "response.create").length, 1);
  b.close();
});

test("an empty or unsuccessful answer before final STT cannot authorize a different proposal", () => {
  for (const status of ["completed", "cancelled", "incomplete", "failed"]) {
    const { b, ev, start, done, delegated } = voiceTurn(true);
    b.start();
    ev("input_audio_buffer.speech_started", { item_id: "one" });
    ev("input_audio_buffer.speech_stopped", { item_id: "one" });
    start("r");
    ev("response.done", { response: { id: "r", status, output: [] } });
    start("foreign"); done("foreign");
    ev("conversation.item.input_audio_transcription.completed", { item_id: "one", transcript: "Lis le titre." });
    start("replay"); done("replay");
    assert.deepEqual(delegated, []);
    b.close();
  }
});

test("a late Stop can still interrupt after the voice service cancels its proposed answer", () => {
  const { b, ev, start, done, transcribed, delegated, previews } = voiceTurn(true);
  b.start();
  ev("input_audio_buffer.speech_started", { item_id: "one" });
  ev("input_audio_buffer.speech_stopped", { item_id: "one" });
  start("r"); done("r", "cancelled");
  ev("conversation.item.input_audio_transcription.completed", { item_id: "one", transcript: "Stop" });
  ev("conversation.item.input_audio_transcription.delta", { item_id: "one", delta: "too late" });
  assert.deepEqual(transcribed, ["Stop"]);
  assert.deepEqual(previews, []);
  assert.deepEqual(delegated, []);
  b.close();
});

test("realtime: no execution for incomplete, failed, cancelled, stale or unsolicited completions", () => {
  const { b, ev, start, done, delegated, call } = voiceTurn();
  b.start();
  for (const id of ["incomplete", "failed", "cancelled"]) {
    start(id);
    const { type: _type, ...args } = call(id);
    ev("response.function_call_arguments.done", { ...args, response_id: id });
    done(id, id);
    start(id); done(id); // a duplicated retired identifier cannot reopen the response
  }
  done("no-start");
  start("item-failed");
  ev("response.done", { response: { id: "item-failed", status: "completed", output: [{ ...call("bad"), status: "incomplete" }] } });
  assert.deepEqual(delegated, []);
  start("ok"); done("ok");
  assert.deepEqual(delegated, ["ok"]);
  b.close();
});

test("realtime: input deltas are temporary bounded captions for the current utterance, never a command", () => {
  const { b, client, transcribed, delegated, ev } = voiceTurn();
  b.start();
  const partial = (item_id: string, delta: string) => ev("conversation.item.input_audio_transcription.delta", { item_id, delta });
  ev("input_audio_buffer.speech_started", { item_id: "one" });
  partial("one", "St"); partial("one", "op"); partial("wrong", "no");
  assert.deepEqual(client.filter(e => e.type === "partial").map(e => e.text), ["St", "Stop"]);
  assert.deepEqual(transcribed, []);
  partial("one", "a".repeat(1500));
  assert.equal(client.at(-1)?.text.length, 1024);
  b.stopTurn();
  partial("one", "late");
  ev("input_audio_buffer.speech_started", { item_id: "two" });
  partial("one", "late"); partial("two", "New");
  ev("input_audio_buffer.speech_stopped", { item_id: "two" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "two", transcript: "New" });
  partial("two", "too late");
  assert.deepEqual(client.filter(e => e.type === "partial").map(e => e.text), ["St", "Stop", "a".repeat(1024), "New"]);
  assert.deepEqual(transcribed, ["New"]);
  assert.deepEqual(delegated, []);
  b.close();
});

test("realtime: slow Stop transcript vetoes even a completed proposal, next confirmed utterance works", () => {
  const { b, ev, start, done, delegated } = voiceTurn();
  b.start();
  for (const id of ["stop", "failed", "ok"]) {
    ev("input_audio_buffer.speech_started", { item_id: id });
    ev("input_audio_buffer.speech_stopped", { item_id: id });
    start(id); done(id);
    assert.deepEqual(delegated, [], "waiting for final transcription");
    if (id === "failed") ev("conversation.item.input_audio_transcription.failed", { item_id: id });
    else ev("conversation.item.input_audio_transcription.completed", { item_id: id, transcript: id === "stop" ? "Stop" : "Proceed" });
  }
  assert.deepEqual(delegated, ["ok"]);
  b.close();
});

test("realtime: a delayed socket handshake cannot send audio before opening or after Stop", () => {
  const { b, outgoing } = voiceTurn();
  b.onAudio(new Int16Array(320)); b.stopTurn();
  b.onAudio(new Int16Array(320)); b.onAudio(new Int16Array(16000));
  assert.equal(outgoing.length, 0);
  b.start(); b.start();
  assert.deepEqual(outgoing.map(e => e.type), ["session.update", "input_audio_buffer.append"]);
  b.close();
});

test("realtime: a provider error cannot be followed by dispatch for that response", () => {
  const { b, ev, start, done, delegated } = voiceTurn();
  b.start(); start("old");
  ev("error", { response_id: "old", error: { code: "server_error" } });
  done("old");
  ev("input_audio_buffer.speech_started", { item_id: "new" });
  ev("input_audio_buffer.speech_stopped", { item_id: "new" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "new", transcript: "Proceed" });
  start("new"); done("new");
  assert.deepEqual(delegated, ["new"]);
  b.close();
});

test("realtime: a delayed Stop from the preceding utterance blocks the next proposal in either order", () => {
  for (const stopFirst of [true, false]) {
    const { b, ev, start, done, delegated, client } = voiceTurn(true);
    b.start();
    for (const item_id of ["first", "next"]) {
      ev("input_audio_buffer.speech_started", { item_id });
      ev("input_audio_buffer.speech_stopped", { item_id });
      start(item_id); done(item_id);
    }
    const final = (item_id: string, transcript: string) => ev("conversation.item.input_audio_transcription.completed", { item_id, transcript });
    if (!stopFirst) final("next", "Do not post");
    assert.deepEqual(delegated, []);
    final("first", "Stop"); final("first", "Stop"); final("next", "Do not post");
    assert.equal(client.filter(m => m.type === "final" && m.text === "Stop").length, 1);
    assert.deepEqual(delegated, []);
    ev("input_audio_buffer.speech_started", { item_id: "fresh" });
    ev("input_audio_buffer.speech_stopped", { item_id: "fresh" });
    final("fresh", "Fresh request"); start("fresh"); done("fresh");
    assert.deepEqual(delegated, ["Fresh request"]);
    b.close();
  }
});

test("realtime: only the latest correction can pass after all earlier speech resolves", () => {
  const { b, ev, start, done, delegated, client } = voiceTurn(true);
  b.start();
  for (const item_id of ["one", "two", "three"]) {
    ev("input_audio_buffer.speech_started", { item_id });
    ev("input_audio_buffer.speech_stopped", { item_id });
  }
  ev("conversation.item.input_audio_transcription.completed", { item_id: "three", transcript: "Use the third" });
  start("result"); done("result");
  ev("conversation.item.input_audio_transcription.completed", { item_id: "unknown", transcript: "Stop" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "two", transcript: "Use the second" });
  assert.deepEqual(delegated, []);
  ev("conversation.item.input_audio_transcription.completed", { item_id: "one", transcript: "Use the first" });
  assert.deepEqual(delegated, ["Use the third"]);
  assert.deepEqual(client.filter(e => e.type === "final").map(e => e.text), ["Use the third"]);
  b.close();
});

test("realtime: failed, interrupted or expired overlapping speech never releases a held tool", t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const reason of ["failed", "interrupt", "timeout", "closed"]) {
    const { b, ev, start, done, delegated, transcribed } = voiceTurn(true);
    b.start();
    for (const item_id of ["early", "later"]) {
      ev("input_audio_buffer.speech_started", { item_id });
      ev("input_audio_buffer.speech_stopped", { item_id });
    }
    start("later"); done("later");
    ev("conversation.item.input_audio_transcription.completed", { item_id: "later", transcript: "Click here" });
    if (reason === "failed") ev("conversation.item.input_audio_transcription.failed", { item_id: "early" });
    if (reason === "interrupt") b.stopTurn();
    if (reason === "timeout") t.mock.timers.tick(15000);
    if (reason === "closed") b.close();
    ev("conversation.item.input_audio_transcription.completed", { item_id: "early", transcript: "Stop" });
    assert.deepEqual(delegated, []);
    assert.ok(!transcribed.includes("Stop"));
    b.close();
  }
});

test("realtime: mute retires queued speech and ignores upstream VAD until the microphone is back", () => {
  const { b, ev, start, done, delegated, client, outgoing, transcribed } = voiceTurn(true);
  b.start();
  ev("input_audio_buffer.speech_started", { item_id: "first" });
  ev("input_audio_buffer.speech_started", { item_id: "second" });
  b.setMuted(true);
  b.onAudio(new Int16Array(320).fill(4000));
  ev("input_audio_buffer.speech_started", { item_id: "muted" });
  ev("input_audio_buffer.speech_stopped", { item_id: "muted" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "muted", transcript: "Stop" });
  b.setMuted(false);
  for (const item_id of ["first", "second", "muted"]) {
    ev("input_audio_buffer.speech_started", { item_id });
    ev("conversation.item.input_audio_transcription.completed", { item_id, transcript: "Stop" });
  }
  assert.equal(outgoing.some(m => m.type === "input_audio_buffer.append"), false);
  assert.equal(client.filter(m => m.type === "vad").at(-1).speaking, false);
  assert.deepEqual(transcribed, []);
  ev("input_audio_buffer.speech_started", { item_id: "new" });
  ev("input_audio_buffer.speech_stopped", { item_id: "new" });
  ev("conversation.item.input_audio_transcription.completed", { item_id: "new", transcript: "Read" });
  start("new"); done("new");
  assert.deepEqual(delegated, ["Read"]);
  b.close();
});
