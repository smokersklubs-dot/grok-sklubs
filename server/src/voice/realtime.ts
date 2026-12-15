import { WebSocket } from "ws"; import { languageName } from "../clientshared/locales.js";
import { unseal } from "../auth.js";
import { q } from "../db.js";
import { hostedMode } from "../hosted.js";
import { now } from "../store.js";
import { recordServiceCost } from "../usage.js";
import { wavOf } from "./vad.js";
import { RealtimeFence } from "./realtime-fence.js";
import { ownOpenAiKey, setRealtimeProbe } from "./providers.js";

/**
 * L167 — a real-time voice model for calls, as an OPTION (off by default; Settings → Voice). When it is on, and the account
 * already has an OpenAI key, a call talks to OpenAI's Realtime API instead of the speech-to-text → bot → text-to-speech
 * chain: it answers in a fraction of a second. Anything that needs the bot (its tools, files, memory, approvals, the web…)
 * is delegated to the bot through one function, `ask_bot`: the request is posted in the bot's chat as a voice message, the
 * bot works on it as usual (approvals and the floor unchanged: cards are answered on the screen), and its answer is read
 * out by the voice model. The voice model itself has no other tool and never acts.
 *
 * Keys: the account's OWN OpenAI key only — the one it saved for its OpenAI speech services (providers.ts ownOpenAiKey), or
 * the key of a provider it added for api.openai.com (Settings → Models). The server's OPENAI_API_KEY is used only outside
 * hosted mode (then the operator is the owner). The key stays on the server: the browser keeps streaming its microphone to
 * this server (voice/session.ts), which relays to OpenAI.
 *
 * Documented interfaces only (OpenAI, read 23/11/2026):
 *  - WebSocket `wss://api.openai.com/v1/realtime?model=<model>`, header `Authorization: Bearer <key>`
 *    https://developers.openai.com/api/docs/guides/realtime-websocket
 *  - `session.update` with `session.type: "realtime"`, `instructions`, `audio.input.format {type:"audio/pcm", rate:24000}`,
 *    `audio.input.turn_detection {type:"semantic_vad"}`, `audio.output.format {type:"audio/pcm", rate: 24000}`,
 *    `audio.output.voice`, `tools` ({type:"function", name, description, parameters}) and `tool_choice: "auto"`;
 *    client events `input_audio_buffer.append {audio: base64}`, `response.cancel`, `conversation.item.create` with an item
 *    `{type:"function_call_output", call_id, output}` then `response.create`; server events `response.output_audio.delta
 *    {delta}`, `response.output_audio_transcript.delta {delta}` / `.done {transcript}`, `input_audio_buffer.speech_started`, `response.done`
 *    (its output holds the `function_call` items: name, call_id, arguments)
 *    https://developers.openai.com/api/docs/guides/realtime-conversations
 *  - input transcription `session.audio.input.transcription {model}` and the event
 *    `conversation.item.input_audio_transcription.completed {transcript}`
 *    https://developers.openai.com/api/docs/guides/realtime-transcription
 *  - prices per 1M tokens (Realtime & Audio, Standard) https://developers.openai.com/api/docs/pricing
 */

export const REALTIME_MODELS = ["gpt-realtime-2.1-mini", "gpt-realtime-2.1", "gpt-realtime-mini", "gpt-realtime", "grok-voice-latest", "grok-voice-3.0"] as const;
export type RealtimeModel = (typeof REALTIME_MODELS)[number];
/** Voices of the Realtime API's output (the same list as OpenAI's text-to-speech; providers.ts). */
export const REALTIME_VOICES = ["marin", "cedar", "alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse"] as const;
/**
 * xAI Grok Voice (internal engine, docs.x.ai/developers/model-capabilities/audio/voice-agent, read 2026-12-15):
 * same WebSocket shape as OpenAI's Realtime (session.update, input_audio_buffer.append, response.output_audio.delta,
 * response.function_call_arguments.done) with its own session fields (voice at session level, server_vad) and
 * per-minute pricing instead of per-token. Voice ids from the xAI TTS roster (eve is the default there too).
 */
export const XAI_VOICES = ["eve", "ara", "rex", "sal", "leo", "una", "mila", "ava", "emma", "andrew"] as const;
/** $ per minute of session (xAI Grok Voice list price, speech-to-speech). */
export const XAI_MINUTE_USD = 0.08;
export const isXaiModel = (m: string) => m.startsWith("grok-voice");
/** $ per 1M tokens: text in, text cached, text out, audio in, audio cached, audio out. (xAI bills per minute: realtimeCost returns 0 there, the caller charges by duration.) */
const PRICES: Record<RealtimeModel, [number, number, number, number, number, number]> = {
  "gpt-realtime-2.1-mini": [0.6, 0.06, 2.4, 10, 0.3, 20],
  "gpt-realtime-2.1": [4, 0.4, 24, 32, 0.4, 64],
  "gpt-realtime-mini": [0.6, 0.06, 2.4, 10, 0.3, 20],
  "gpt-realtime": [4, 0.4, 16, 32, 0.4, 64],
  "grok-voice-latest": [0, 0, 0, 0, 0, 0],
  "grok-voice-3.0": [0, 0, 0, 0, 0, 0],
};
export const REALTIME_URL = () => process.env.OPENAI_REALTIME_URL || "wss://api.openai.com/v1/realtime";
export const XAI_REALTIME_URL = () => process.env.XAI_REALTIME_URL || "wss://api.x.ai/v1/realtime";
export const RATE_IN = 16000;
export const RATE_OUT = 24000;

export interface RealtimeSettings { enabled: boolean; model: RealtimeModel; voice: string }
export interface RealtimeStatus extends RealtimeSettings { available: boolean; reason: "" | "off" | "no key" }

q.run("CREATE TABLE IF NOT EXISTS voice_realtime (user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, enabled INTEGER NOT NULL DEFAULT 0, model TEXT NOT NULL, voice TEXT NOT NULL, updated_at INTEGER NOT NULL)");

/** A voice name the model accepts: its own roster, or (xAI custom voices) any short slug. */
export const validVoiceFor = (model: string, voice: string) =>
  isXaiModel(model) ? (XAI_VOICES as readonly string[]).includes(voice) || /^[a-z][a-z0-9-]{1,63}$/.test(voice) : (REALTIME_VOICES as readonly string[]).includes(voice);
export const defaultVoiceFor = (model: string) => (isXaiModel(model) ? XAI_VOICES[0] : REALTIME_VOICES[0]);

export const realtimeSettings = {
  get(userId: string): RealtimeSettings {
    const r = q.get<{ enabled: number; model: string; voice: string }>("SELECT enabled, model, voice FROM voice_realtime WHERE user_id = ?", userId);
    return {
      enabled: !!r?.enabled,
      model: (REALTIME_MODELS as readonly string[]).includes(r?.model ?? "") ? r!.model as RealtimeModel : REALTIME_MODELS[0],
      voice: validVoiceFor((REALTIME_MODELS as readonly string[]).includes(r?.model ?? "") ? r!.model as RealtimeModel : REALTIME_MODELS[0], r?.voice ?? "") ? r!.voice : defaultVoiceFor((REALTIME_MODELS as readonly string[]).includes(r?.model ?? "") ? r!.model as RealtimeModel : REALTIME_MODELS[0]),
    };
  },
  /** Unknown values keep the current ones. */
  set(userId: string, f: Record<string, unknown>): RealtimeSettings {
    const cur = realtimeSettings.get(userId);
    const next: RealtimeSettings = {
      enabled: typeof f.enabled === "boolean" ? f.enabled : cur.enabled,
      model: (REALTIME_MODELS as readonly string[]).includes(f.model as string) ? f.model as RealtimeModel : cur.model,
      voice: validVoiceFor((REALTIME_MODELS as readonly string[]).includes(f.model as string) ? f.model as RealtimeModel : cur.model, f.voice as string) ? f.voice as string : validVoiceFor(cur.model, cur.voice) ? cur.voice : defaultVoiceFor(cur.model),
    };
    q.run("INSERT INTO voice_realtime (user_id, enabled, model, voice, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET enabled = excluded.enabled, model = excluded.model, voice = excluded.voice, updated_at = excluded.updated_at",
      userId, next.enabled ? 1 : 0, next.model, next.voice, now());
    return next;
  },
};

const userProviderKey = (userId: string, host: string): string | null => {
  for (const r of q.all<{ base_url: string; key_enc: string | null }>("SELECT base_url, key_enc FROM user_providers WHERE user_id = ? AND key_enc IS NOT NULL", userId)) {
    let h = "";
    try { h = new URL(r.base_url).hostname; } catch { /* not an address */ }
    if (h === host && r.key_enc) { try { const k = unseal(r.key_enc); if (k) return k; } catch { /* unreadable */ } }
  }
  return null;
};

/** The key for one realtime model: the account's own key for that provider, or the server's operator key (outside hosted mode). Never sent anywhere but to that provider. */
export function realtimeKeyFor(model: string, userId: string): { key: string; payer: string } | null {
  if (isXaiModel(model)) {
    const own = userProviderKey(userId, "api.x.ai") ?? userProviderKey(userId, "us.api.x.ai");
    if (own) return { key: own, payer: hostedMode() ? "own" : "" };
    if (!hostedMode() && process.env.XAI_API_KEY) return { key: process.env.XAI_API_KEY, payer: "" };
    return null;
  }
  const own = ownOpenAiKey(userId);
  if (own) return { key: own, payer: hostedMode() ? "own" : "" };
  const fromProvider = userProviderKey(userId, "api.openai.com");
  if (fromProvider) return { key: fromProvider, payer: hostedMode() ? "own" : "" };
  if (!hostedMode() && process.env.OPENAI_API_KEY) return { key: process.env.OPENAI_API_KEY, payer: "" };
  return null;
}

/** The account's own OpenAI key (see the module comment), or null. Never sent anywhere but to OpenAI. */
export function realtimeKey(userId: string): { key: string; payer: string } | null {
  return realtimeKeyFor("gpt-realtime", userId);
}

/**
 * The internal realtime engine (operator-level, not a per-client tool): when SKLUBOT_REALTIME_INTERNAL=1 and the
 * server has its own XAI_API_KEY, calls of the server owner's bots run on Grok Voice with no per-account setup.
 * Other accounts keep the classic chain (or their own enabled realtime setting below).
 */
export const internalRealtime = (userId: string): boolean => {
  if (process.env.SKLUBOT_REALTIME_INTERNAL !== "1" || !process.env.XAI_API_KEY || hostedMode()) return false;
  const owner = q.get<{ id: string }>("SELECT id FROM users ORDER BY created_at ASC, rowid ASC LIMIT 1")?.id;
  return owner === userId;
};

export function realtimeStatus(userId: string): RealtimeStatus {
  const s = realtimeSettings.get(userId);
  if (!s.enabled) {
    if (internalRealtime(userId)) {
      const key = realtimeKeyFor("grok-voice-latest", userId);
      return { enabled: true, model: "grok-voice-latest", voice: (XAI_VOICES as readonly string[]).includes(s.voice) ? s.voice : "eve", available: !!key, reason: key ? "" : "no key" };
    }
    return { ...s, available: false, reason: "off" };
  }
  return realtimeKeyFor(s.model, userId) ? { ...s, available: true, reason: "" } : { ...s, available: false, reason: "no key" };
}

setRealtimeProbe((userId) => realtimeStatus(userId).available);

/** What a call costs, from `response.done`'s usage (tokens by kind). */
export function realtimeCost(model: RealtimeModel, usage: any): number {
  const p = PRICES[model];
  if (!p) return 0;
  const inD = usage?.input_token_details ?? {};
  const outD = usage?.output_token_details ?? {};
  const cached = inD.cached_tokens_details ?? {};
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
  const textIn = Math.max(0, n(inD.text_tokens) - n(cached.text_tokens)), audioIn = Math.max(0, n(inD.audio_tokens) - n(cached.audio_tokens));
  return (textIn * p[0] + n(cached.text_tokens) * p[1] + n(outD.text_tokens) * p[2] + audioIn * p[3] + n(cached.audio_tokens) * p[4] + n(outD.audio_tokens) * p[5]) / 1_000_000;
}

/** 16 kHz → 24 kHz (linear interpolation), keeping the position between chunks so the sound stays continuous. */
export class Upsampler {
  /** Position of the next output sample, in input samples of the current chunk (-1 = the last sample of the previous one). */
  private pos = 0;
  private last = 0;
  push(pcm: Int16Array): Int16Array {
    const step = RATE_IN / RATE_OUT;
    const n = pcm.length;
    const out: number[] = [];
    while (this.pos < n - 1) {
      const i = Math.floor(this.pos);
      const a = i < 0 ? this.last : pcm[i];
      const b = pcm[i + 1];
      out.push(Math.round(a + (b - a) * (this.pos - i)));
      this.pos += step;
    }
    this.pos -= n;
    if (n) this.last = pcm[n - 1];
    return Int16Array.from(out);
  }
}

export const ASK_BOT = "ask_bot";
const instructionsFor = (botName: string, locale: string) =>
  `You are the voice of ${botName}, the user's AI teammate, in a live phone-like call. Speak ${languageName(locale)}, in short spoken sentences (one to three), warm and plain; never read out code, links or lists. ` +
  `You cannot act, look anything up or remember anything yourself. For anything beyond small talk or a short general answer — doing something, the user's files, email, calendar, the web, memory, anything about their work — call ${ASK_BOT} with the user's request written out in full, after saying in a few words that you are asking. ` +
  `When ${ASK_BOT} answers, say the answer briefly; say that the full answer is written in the chat when it is long. If it says an approval waits, tell the user to answer it on the screen. Never invent results.`;

/** Something that behaves like the upstream WebSocket (the real one, or a fake in tests). */
export interface Upstream { send(data: string): void; close(): void; on(event: "message", fn: (data: Buffer | string) => void): void; on(event: "close" | "open", fn: () => void): void; on(event: "error", fn: (err: Error) => void): void }

export interface BridgeDeps {
  upstream: Upstream;
  /** To the browser: the same messages as the classic call (voice/session.ts protocol). */
  send(data: string | Buffer): void;
  /** Posts the request in the bot's chat and resolves with its answer (or a short "still working" sentence on timeout). */
  delegate(request: string): Promise<string>;
  /** The authenticated caller may consume an exact spoken Stop, outside model-generated arguments. */
  onUserTranscript?(text: string): boolean;
  model: RealtimeModel;
  voice: string;
  botName: string;
  locale: string;
  /** The cost of each response, written to the account's usage by the caller. */
  cost?(usd: number): void;
}

/**
 * One call over the Realtime API. Transport-free like VoiceSession: tests drive it with a fake upstream. Audio from the
 * model is sent to the browser in WAV pieces of about 0.5 s (the browser plays WAV one after the other, as for the classic
 * call); the user speaking cuts the model off (`barge_in`, `response.cancel`).
 */
export class RealtimeBridge {
  readonly transcript: { role: "user" | "assistant"; text: string }[] = [];
  private up = new Upsampler();
  private pending: Int16Array[] = [];
  private pendingSamples = 0;
  private audioId = 0;
  /** The words of the audio not yet sent (`response.output_audio_transcript.delta`): each WAV piece carries its caption. */
  private caption = "";
  private responding = false;
  private unplayed = new Set<number>();
  private currentResponse: string | null = null;
  private fence = new RealtimeFence();
  private resumeAfterResponse: { id: string | null; token: number } | null = null;
  private handledCalls = new Set<string>(); // function calls already delegated (xAI reports them before response.done too)
  readonly provider: "openai" | "xai";
  delegations = 0;
  closed = false;

  constructor(private d: BridgeDeps) {
    this.provider = isXaiModel(d.model) ? "xai" : "openai";
    d.upstream.on("message", (raw) => this.onUpstream(String(raw)));
    d.upstream.on("error", (err) => this.json({ type: "error", message: `realtime: ${err.message}` }));
  }

  private json(o: Record<string, unknown>) { if (!this.closed) this.d.send(JSON.stringify(o)); }
  private up_(o: Record<string, unknown>) { if (!this.closed) this.d.upstream.send(JSON.stringify(o)); }

  /** The session's settings, sent once the upstream socket is open. */
  start() {
    const tools = [{
      type: "function", name: ASK_BOT,
      description: "Ask the user's AI teammate (with its tools, files, memory and approvals) to do or find something. Returns its answer.",
      parameters: { type: "object", properties: { request: { type: "string", description: "The user's request, written out in full." } }, required: ["request"] },
    }];
    if (this.provider === "xai") {
      // xAI Grok Voice: voice and turn detection at session level, no session.type, built-in transcription.
      const voice = (XAI_VOICES as readonly string[]).includes(this.d.voice) || !(REALTIME_VOICES as readonly string[]).includes(this.d.voice) ? this.d.voice : "eve";
      const hint = /^[a-z]{2}(-[A-Za-z]{2,4})?$/.test(this.d.locale) ? this.d.locale : undefined;
      this.up_({
        type: "session.update",
        session: {
          instructions: instructionsFor(this.d.botName, this.d.locale),
          voice,
          turn_detection: { type: "server_vad" },
          audio: {
            input: { format: { type: "audio/pcm", rate: RATE_OUT }, ...(hint ? { transcription: { language_hint: hint } } : {}) },
            output: { format: { type: "audio/pcm", rate: RATE_OUT } },
          },
          tools,
          tool_choice: "auto",
        },
      });
      return;
    }
    const voice = (XAI_VOICES as readonly string[]).includes(this.d.voice) && !(REALTIME_VOICES as readonly string[]).includes(this.d.voice) ? REALTIME_VOICES[0] : this.d.voice;
    this.up_({
      type: "session.update",
      session: {
        type: "realtime",
        instructions: instructionsFor(this.d.botName, this.d.locale),
        audio: {
          input: { format: { type: "audio/pcm", rate: RATE_OUT }, turn_detection: { type: "semantic_vad" }, transcription: { model: "gpt-4o-mini-transcribe" } },
          output: { format: { type: "audio/pcm", rate: RATE_OUT }, voice },
        },
        tools,
        tool_choice: "auto",
      },
    });
  }

  /** Runs one function call through the bot (once per call_id, whichever event reported it first). */
  private execCall(callId: string, name: string, argsStr: string, responseId?: string | null) {
    if (this.closed || !this.fence.canDelegate(responseId) || this.handledCalls.has(callId)) return;
    this.handledCalls.add(callId);
    let request = "";
    try { request = String(JSON.parse(argsStr || "{}").request ?? "").trim(); } catch { /* bad arguments */ }
    const token = this.fence.token();
    const answer = name === ASK_BOT && request ? this.runDelegation(request) : Promise.resolve("Unknown function: only ask_bot exists.");
    void answer.then((output) => {
      if (this.closed) return;
      const current = this.fence.canSpeak(token);
      // Complete the protocol item without reading an old result aloud or triggering a competing response.
      this.up_({ type: "conversation.item.create", item: { type: "function_call_output", call_id: callId, output: JSON.stringify({ answer: current ? output : "An earlier request ended or was interrupted. Check the chat; do not replay it." }) } });
      if (current) {
        if (this.responding) this.resumeAfterResponse = { id: this.currentResponse, token };
        else this.up_({ type: "response.create" });
      }
    });
  }

  /** Microphone audio from the browser (16 kHz PCM). */
  onAudio(pcm: Int16Array) {
    if (this.closed || !pcm.length) return;
    const up = this.up.push(pcm);
    this.up_({ type: "input_audio_buffer.append", audio: Buffer.from(up.buffer, up.byteOffset, up.byteLength).toString("base64") });
  }

  played(id: number) { this.unplayed.delete(id); }

  /** The Interrupt button, or the user speaking. */
  bargeIn() {
    this.pending = [];
    this.pendingSamples = 0;
    this.caption = "";
    this.unplayed.clear();
    this.json({ type: "barge_in" });
    // Audio of the cut-off answer may still be on its way: it carries that answer's response_id and is dropped
    // (server events response.output_audio.delta / _transcript.delta carry response_id:
    // https://platform.openai.com/docs/api-reference/realtime-server-events).
    this.fence.cut(this.currentResponse, this.responding);
    this.resumeAfterResponse = null;
    if (this.responding) { this.up_({ type: "response.cancel" }); this.responding = false; }
  }

  /** Explicit Stop: fence new tool dispatch and late output until the user speaks again. */
  stopTurn() { this.fence.stop(this.currentResponse); this.bargeIn(); }

  /** A notice the voice model should pass on (an approval card waiting on the screen). */
  tell(text: string) {
    if (!this.fence.canDelegate()) return; // the existing screen card remains authoritative
    this.up_({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: `[Note from the app, not the user] ${text}` }] } });
    if (this.responding) this.resumeAfterResponse = { id: this.currentResponse, token: this.fence.token() };
    else this.up_({ type: "response.create" });
  }

  private flush() {
    if (!this.pendingSamples) return;
    const pcm = new Int16Array(this.pendingSamples);
    let at = 0;
    for (const p of this.pending) { pcm.set(p, at); at += p.length; }
    this.pending = [];
    this.pendingSamples = 0;
    const wav = wavOf(pcm, RATE_OUT);
    const id = ++this.audioId;
    this.unplayed.add(id);
    const text = this.caption.trim();
    this.caption = "";
    this.json({ type: "audio", id, text, mime: "audio/wav", ms: Math.round((pcm.length / RATE_OUT) * 1000) });
    if (!this.closed) this.d.send(wav);
  }

  private onUpstream(raw: string) {
    if (this.closed) return;
    let e: any;
    try { e = JSON.parse(raw); } catch { return; }
    if (typeof e?.type !== "string") return;
    const responseId = typeof e?.response_id === "string" ? e.response_id : typeof e?.response?.id === "string" ? e.response.id : null;
    if (e.type.startsWith("response.") && e.type !== "response.done" && e.type !== "response.created" && (!this.fence.allows(responseId) || (!responseId && !this.fence.permitsUnidentifiedResponse()) || (responseId && this.currentResponse && responseId !== this.currentResponse))) return;
    switch (e?.type) {
      case "input_audio_buffer.speech_started":
        this.fence.beginSpeech();
        this.json({ type: "vad", speaking: true });
        this.bargeIn();
        break;
      case "input_audio_buffer.speech_stopped":
        this.fence.endSpeech();
        this.json({ type: "vad", speaking: false });
        break;
      case "response.created":
        if (responseId && !this.fence.allows(responseId) && this.currentResponse && responseId !== this.currentResponse) break;
        this.responding = true;
        this.currentResponse = responseId;
        if (!this.fence.allows(responseId)) this.bargeIn();
        break;
      case "response.function_call_arguments.done":
        // Both documented providers report completed arguments here; never dispatch a cancelled or ambiguous old OpenAI response.
        if (typeof e.call_id === "string" && (responseId ? responseId === this.currentResponse : this.provider === "xai" && this.responding)) this.execCall(e.call_id, String(e.name ?? ""), String(e.arguments ?? "{}"), responseId ?? this.currentResponse);
        break;
      case "response.output_audio.delta":
      case "response.audio.delta": {
        if (typeof e.delta !== "string") break;
        const b = Buffer.from(e.delta, "base64");
        const pcm = new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length - (b.length % 2)));
        this.pending.push(pcm);
        this.pendingSamples += pcm.length;
        if (this.pendingSamples >= RATE_OUT / 2) this.flush();
        break;
      }
      case "response.output_audio_transcript.delta":
        if (typeof e.delta === "string") this.caption += e.delta;
        break;
      case "response.output_audio.done":
        this.flush();
        break;
      case "response.output_audio_transcript.done":
        if (typeof e.transcript === "string" && e.transcript.trim()) this.transcript.push({ role: "assistant", text: e.transcript.trim() });
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (typeof e.transcript === "string" && e.transcript.trim()) { const said = e.transcript.trim(); this.transcript.push({ role: "user", text: said }); this.json({ type: "final", text: said }); if (this.d.onUserTranscript?.(said)) this.stopTurn(); }
        break;
      case "response.done": {
        const r = e.response ?? {};
        if (r.usage && this.d.cost) this.d.cost(realtimeCost(this.d.model, r.usage));
        if (!this.fence.belongs(responseId, this.currentResponse)) break;
        if (!this.fence.completed(responseId, this.currentResponse, r.status)) { this.pending = []; this.pendingSamples = 0; this.caption = ""; this.responding = false; this.resumeAfterResponse = null; this.currentResponse = null; break; }
        this.flush();
        this.caption = "";
        this.responding = false;
        for (const item of Array.isArray(r.output) ? r.output : []) {
          if (item?.type !== "function_call" || typeof item.call_id !== "string") continue;
          this.execCall(item.call_id, String(item.name ?? ""), String(item.arguments ?? "{}"), responseId ?? this.currentResponse);
        }
        const next = this.resumeAfterResponse; this.resumeAfterResponse = null;
        this.currentResponse = null;
        if (next && (next.id === responseId || !responseId) && this.fence.canSpeak(next.token)) this.up_({ type: "response.create" });
        break;
      }
      case "error":
        this.json({ type: "error", message: `realtime: ${String(e.error?.message ?? "error")}` });
        break;
    }
  }

  private runDelegation(request: string): Promise<string> {
    this.delegations++;
    return this.d.delegate(request).catch((err) => `The teammate could not answer: ${(err as Error).message}`);
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.d.upstream.close(); } catch { /* already closed */ }
  }
}

/** Opens the upstream WebSocket with the account's key (header only; never in the URL or a log). */
export function openUpstream(key: string, model: RealtimeModel): WebSocket {
  const base = isXaiModel(model) ? XAI_REALTIME_URL() : REALTIME_URL();
  return new WebSocket(`${base}?model=${encodeURIComponent(model)}`, { headers: { Authorization: `Bearer ${key}` }, maxPayload: 8 * 1024 * 1024 });
}

/** Writes a response's cost to the account's usage (label "openai realtime <model>" / "xai realtime <model>"). */
export const recordRealtimeCost = (userId: string, botId: string, model: RealtimeModel, usd: number, payer: string) => {
  if (usd > 0) recordServiceCost(userId, botId, `${isXaiModel(model) ? "xai" : "openai"} realtime ${model}`, usd, payer);
};
