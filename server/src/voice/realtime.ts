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
  `When the caller corrects an ongoing task, call ${ASK_BOT} once with that correction so the same teammate can adjust at its next step. Do not retry the earlier instruction or assume that a previous effect can be undone. ` +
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
  /** Read-only preview in the already consented desktop view. Never a source of delegated actions. */
  onPartial?(text: string): void;
  /** Server calls consume one confirmed caller utterance per batch. App notices cannot grant permission. */
  requireUserSpeech?: boolean;
  model: RealtimeModel;
  voice: string;
  botName: string;
  delivery?: string; // curated tone only, never private instructions or memories
  locale: string;
  /** The cost of each response, written to the account's usage by the caller. */
  cost?(usd: number): void;
}

type FunctionRequest = { call_id: string; name: string; arguments: string };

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
  private readonly handledCalls = new Set<string>();
  private readonly billed = new Set<string>();
  private readonly staged = new Map<string, FunctionRequest>();
  private draining: { id: string | null } | null = null;
  private awaitingInput: { id: string | null; token: number; partial: string; terminal?: boolean; dispatch?: () => void } | null = null;
  private readonly transcripts = new Set<string>();
  // Earlier utterances can veto the latest proposal with Stop, never issue a command.
  // Retain only their item IDs and at most one current dispatch, scoped to this call.
  private readonly earlier = new Set<string>();
  private held?: () => void;
  private deadline?: ReturnType<typeof setTimeout>;
  private routingDeadline?: ReturnType<typeof setTimeout>;
  private confirmedInput: { id: string | null; words: string } | null = null;
  private muted = false;
  private started = false;
  private preOpen: Int16Array[] = [];
  private preOpenSamples = 0;
  readonly provider: "openai" | "xai";
  delegations = 0;
  closed = false;

  constructor(private d: BridgeDeps) {
    this.provider = isXaiModel(d.model) ? "xai" : "openai";
    d.upstream.on("message", (raw) => this.onUpstream(String(raw)));
    d.upstream.on("error", (err) => { this.json({ type: "error", message: `realtime: ${err.message}` }); this.close(); });
  }

  private json(o: Record<string, unknown>) { if (!this.closed) this.d.send(JSON.stringify(o)); }
  private up_(o: Record<string, unknown>) {
    if (this.closed || !this.started) return;
    try { this.d.upstream.send(JSON.stringify(o)); }
    catch { this.json({ type: "error", message: "realtime: voice connection unavailable" }); this.close(); }
  }

  /** The session's settings, sent once the upstream socket is open. */
  start() {
    if (this.closed || this.started) return;
    this.started = true;
    this.configure();
    const queued = this.preOpen;
    this.preOpen = []; this.preOpenSamples = 0;
    for (const pcm of queued) this.onAudio(pcm);
  }

  private configure() {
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
          instructions: [instructionsFor(this.d.botName, this.d.locale), this.d.delivery].filter(Boolean).join(" "),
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
        instructions: [instructionsFor(this.d.botName, this.d.locale), this.d.delivery].filter(Boolean).join(" "),
        audio: {
          input: { format: { type: "audio/pcm", rate: RATE_OUT }, turn_detection: { type: "semantic_vad" }, transcription: { model: "gpt-4o-mini-transcribe" } },
          output: { format: { type: "audio/pcm", rate: RATE_OUT }, voice },
        },
        tools,
        tool_choice: "auto",
      },
    });
  }

  /** Arguments.done can also precede a cancelled response. Only the matching successful terminal event can act. */
  private dispatch(calls: FunctionRequest[], token: number) {
    if (!calls.length || this.closed || !this.fence.canSpeak(token)) return;
    if (this.d.requireUserSpeech && !this.confirmedInput) return;
    if (this.earlier.size) {
      this.held ??= () => this.dispatch(calls, token);
      return;
    }
    const words = this.confirmedInput?.words ?? "";
    // Release before delegate() can synchronously post to the bot and request the relay.
    this.confirmedInput = null;
    const pending = calls.filter((c) => !this.handledCalls.has(c.call_id));
    if (!pending.length) return;
    for (const call of pending) this.handledCalls.add(call.call_id);
    // xAI can emit several function calls in one response. Return all outputs before a single response.create.
    // In a real call one utterance yields one chat entry. A model's paraphrase cannot replace the caller's
    // correction or authorize a different action. Distinct tool IDs for that same utterance share one answer.
    let submitted: Promise<string> | undefined;
    void Promise.all(pending.map(async (call) => {
      let request = "";
      try {
        const value = JSON.parse(call.arguments)?.request;
        if (typeof value === "string") request = value.trim();
      } catch { /* malformed arguments fail closed */ }
      let answer = "Invalid function or request. Only ask_bot with a nonempty string is available.";
      if (call.name === ASK_BOT && request && this.fence.canSpeak(token) && !this.closed) {
        answer = this.d.requireUserSpeech ? await (submitted ??= this.runDelegation(words)) : await this.runDelegation(request);
      }
      if (this.closed) return;
      const current = this.fence.canSpeak(token);
      this.up_({ type: "conversation.item.create", item: { type: "function_call_output", call_id: call.call_id, output: JSON.stringify({ answer: current ? answer : "An earlier request ended or was interrupted. Check the chat; do not replay it." }) } });
    })).then(() => {
      if (this.closed || !this.fence.canSpeak(token)) return;
      if (this.responding) this.resumeAfterResponse = { id: this.currentResponse, token };
      else this.up_({ type: "response.create" });
    });
  }

  /** Microphone audio from the browser (16 kHz PCM). */
  onAudio(pcm: Int16Array) {
    if (this.closed || this.muted || !pcm.length) return;
    // The local WebSocket may be ready before the upstream handshake. Keep at most one second, in memory.
    if (!this.started) {
      if (this.preOpenSamples + pcm.length <= RATE_IN) { this.preOpen.push(pcm.slice()); this.preOpenSamples += pcm.length; }
      return;
    }
    const up = this.up.push(pcm);
    this.up_({ type: "input_audio_buffer.append", audio: Buffer.from(up.buffer, up.byteOffset, up.byteLength).toString("base64") });
  }

  played(id: number) { this.unplayed.delete(id); }

  get speechPending() {
    // STT may finish before speech_stopped or response.done. The owner is still
    // steering until this turn is delegated, retired, or answered without tools.
    return !this.closed && !this.muted && (!!this.awaitingInput || this.earlier.size > 0 || !!this.confirmedInput);
  }

  private clearRoutingDeadline() {
    clearTimeout(this.routingDeadline);
    this.routingDeadline = undefined;
  }

  setMuted(on: boolean) {
    if (this.closed || this.muted === on) return;
    this.muted = on;
    if (on) this.stopTurn();
  }

  private clearOverlap() {
    this.earlier.clear();
    this.held = undefined;
    clearTimeout(this.deadline);
    this.deadline = undefined;
  }

  /** Do not turn a missing or ambiguous transcript into permission to act. */
  private invalidOverlap() {
    this.stopTurn();
    this.json({ type: "error", message: "realtime: overlapping speech could not be verified" });
  }

  /** The Interrupt button, or the user speaking. */
  bargeIn(newSpeech = false) {
    this.clearRoutingDeadline();
    if (!newSpeech) this.clearOverlap();
    this.held = undefined;
    this.pending = [];
    this.pendingSamples = 0;
    this.caption = "";
    this.unplayed.clear();
    this.json({ type: "barge_in" });
    // Audio of the cut-off answer may still be on its way: it carries that answer's response_id and is dropped
    // (server events response.output_audio.delta / _transcript.delta carry response_id:
    // https://platform.openai.com/docs/api-reference/realtime-server-events).
    if (this.responding) this.draining = { id: this.currentResponse };
    if (this.awaitingInput?.id) this.transcripts.add(this.awaitingInput.id);
    this.staged.clear(); this.awaitingInput = null; this.confirmedInput = null;
    this.preOpen = []; this.preOpenSamples = 0;
    this.fence.cut(this.currentResponse, this.responding);
    this.currentResponse = null;
    this.resumeAfterResponse = null;
    if (this.responding) { this.up_({ type: "response.cancel" }); this.responding = false; }
  }

  /** Explicit Stop: fence new tool dispatch and late output until the user speaks again. */
  stopTurn() {
    this.fence.stop(this.currentResponse, this.responding);
    this.bargeIn();
    this.json({ type: "vad", speaking: false });
    if (this.provider === "openai") this.up_({ type: "input_audio_buffer.clear" });
  }

  /** A notice the voice model should pass on (an approval card waiting on the screen). */
  tell(text: string) {
    if (!this.started || !this.fence.canDelegate() || this.speechPending) return; // the existing screen card remains authoritative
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
    if (this.closed || !this.started) return;
    let e: any;
    try { e = JSON.parse(raw); } catch { return; }
    if (typeof e?.type !== "string") return;
    const responseId = typeof e?.response_id === "string" ? e.response_id : typeof e?.response?.id === "string" ? e.response.id : null;
    if (typeof e.response_id === "string" && typeof e.response?.id === "string" && e.response_id !== e.response.id) return;
    const inputId = typeof e.item_id === "string" && e.item_id ? e.item_id : null;
    // Audio events already travelling from the provider cannot rearm a muted
    // call. Keep processing terminal response events for usage accounting.
    if (this.muted && (e.type.startsWith("input_audio_buffer.") || e.type.startsWith("conversation.item.input_audio_transcription."))) {
      if (inputId) this.transcripts.add(inputId);
      return;
    }
    if (e.type.startsWith("response.") && e.type !== "response.done" && e.type !== "response.created" &&
      (!this.responding || !this.fence.belongs(responseId, this.currentResponse) || (responseId === null && this.provider === "openai" && this.currentResponse !== null))) return;
    switch (e?.type) {
      case "input_audio_buffer.speech_started":
        if (inputId && (this.transcripts.has(inputId) || this.awaitingInput?.id === inputId)) break;
        if (this.d.requireUserSpeech && this.awaitingInput) {
          if (!this.awaitingInput.id || this.earlier.size >= 8) { this.invalidOverlap(); break; }
          this.earlier.add(this.awaitingInput.id);
          this.deadline ??= setTimeout(() => this.invalidOverlap(), 12_000);
        }
        this.fence.beginSpeech();
        this.json({ type: "vad", speaking: true });
        this.bargeIn(true);
        this.awaitingInput = { id: inputId, token: this.fence.token(), partial: "" };
        break;
      case "input_audio_buffer.speech_stopped": {
        if (inputId && this.earlier.has(inputId)) break;
        const currentId = this.awaitingInput?.id ?? this.confirmedInput?.id;
        if (inputId && currentId && inputId !== currentId) break;
        if (inputId && this.awaitingInput) this.awaitingInput.id = inputId;
        this.fence.endSpeech();
        this.json({ type: "vad", speaking: false });
        break;
      }
      case "response.created":
        if (!this.fence.canDelegate() || this.awaitingInput?.terminal || this.held) { this.fence.retire(responseId); break; }
        if (this.responding || !this.fence.allows(responseId)) break;
        this.responding = true;
        this.currentResponse = responseId;
        if (this.confirmedInput) this.clearRoutingDeadline();
        this.staged.clear();
        break;
      case "response.function_call_arguments.done":
        // xAI may deliver the call here only. OpenAI returns the authoritative item in response.done.
        if (this.provider === "xai" && typeof e.call_id === "string" && e.call_id && typeof e.name === "string" && typeof e.arguments === "string") {
          this.staged.set(e.call_id, { call_id: e.call_id, name: e.name, arguments: e.arguments });
        }
        break;
      case "response.output_audio.delta":
      case "response.audio.delta": {
        if (typeof e.delta !== "string") break;
        const b = Buffer.from(e.delta, "base64");
        // A spoken answer can last longer than the wait for a stalled provider.
        if (b.length && this.confirmedInput) this.clearRoutingDeadline();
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
      case "conversation.item.input_audio_transcription.delta":
      case "conversation.item.input_audio_transcription.updated": {
        // Only a live VAD utterance may update transient captions. Never post, approve or act on interim text.
        const waiting = this.awaitingInput;
        if (!waiting || waiting.token !== this.fence.token() || !this.fence.allows() || !inputId ||
            this.transcripts.has(inputId) || (waiting.id && waiting.id !== inputId)) break;
        const cumulative = e.type === "conversation.item.input_audio_transcription.updated";
        if (cumulative ? this.provider !== "xai" : this.provider !== "openai") break;
        const piece = cumulative ? e.transcript : e.delta;
        if (typeof piece !== "string" || !piece) break;
        waiting.id = inputId;
        waiting.partial = (cumulative ? piece : waiting.partial + piece).slice(-1024);
        this.json({ type: "partial", text: waiting.partial });
        this.d.onPartial?.(waiting.partial);
        break;
      }
      case "conversation.item.input_audio_transcription.failed":
        if (inputId && this.earlier.has(inputId)) { this.invalidOverlap(); break; }
        if (this.awaitingInput && (!this.awaitingInput.id || this.awaitingInput.id === inputId)) this.stopTurn();
        break;
      case "conversation.item.input_audio_transcription.completed": {
        if (inputId && this.earlier.delete(inputId)) {
          const text = typeof e.transcript === "string" ? e.transcript.trim() : "";
          if (!text) { this.invalidOverlap(); break; }
          if (this.d.onUserTranscript?.(text)) {
            this.json({ type: "final", text });
            this.transcript.push({ role: "user", text });
            this.stopTurn();
          } else if (!this.earlier.size) {
            const resume = this.held;
            this.clearOverlap();
            resume?.();
          }
          break;
        }
        if (!this.fence.allows() || (inputId && this.transcripts.has(inputId))) break;
        if (inputId) this.transcripts.add(inputId);
        const waiting = this.awaitingInput;
        if ((this.d.requireUserSpeech && !waiting) || (waiting?.id && waiting.id !== inputId)) break;
        const said = typeof e.transcript === "string" ? e.transcript.trim() : "";
        if (!said) { if (waiting) this.stopTurn(); break; }
        this.transcript.push({ role: "user", text: said });
        this.json({ type: "final", text: said });
        if (this.d.onUserTranscript?.(said)) { this.stopTurn(); break; }
        this.awaitingInput = null;
        if (!waiting?.terminal || waiting.dispatch) {
          this.confirmedInput = { id: inputId, words: said };
          this.clearRoutingDeadline();
          if (waiting && this.fence.canSpeak(waiting.token)) waiting.dispatch?.();
        }
        break;
      }
      case "response.done": {
        const r = e.response ?? {};
        if (r.usage && this.d.cost && (!responseId || !this.billed.has(responseId))) {
          if (responseId) this.billed.add(responseId);
          this.d.cost(realtimeCost(this.d.model, r.usage));
        }
        if (this.draining && (responseId === this.draining.id || (!responseId && !this.responding && this.provider === "xai"))) {
          this.draining = null;
          if (this.provider === "xai") this.fence.drained();
          break;
        }
        if (!this.responding || !this.fence.belongs(responseId, this.currentResponse)) break;
        if (this.provider === "openai" && responseId !== this.currentResponse) break;
        const id = this.currentResponse;
        const next = this.resumeAfterResponse;
        const valid = this.fence.completed(responseId, id, r.status) && this.fence.canDelegate(id) &&
          (this.provider === "xai" || (!!id && r.status === "completed"));
        this.fence.retire(id);
        this.responding = false; this.resumeAfterResponse = null; this.currentResponse = null;
        // Even a cancelled or empty response consumes this turn. A late transcript can still stop the
        // computer, but it cannot implicitly authorize a subsequent, unrelated response.
        if (this.awaitingInput) this.awaitingInput.terminal = true;
        if (!valid) {
          this.staged.clear(); this.pending = []; this.pendingSamples = 0; this.caption = ""; this.confirmedInput = null;
          break;
        }
        this.flush(); this.caption = "";
        for (const item of Array.isArray(r.output) ? r.output : []) {
          if (item?.type !== "function_call" || typeof item.call_id !== "string" || !item.call_id) continue;
          if ((item.status !== undefined && item.status !== "completed") || typeof item.name !== "string" || typeof item.arguments !== "string") {
            this.staged.delete(item.call_id);
            continue;
          }
          this.staged.set(item.call_id, item);
        }
        const calls = [...this.staged.values()];
        this.staged.clear();
        const token = this.fence.token();
        if (calls.length) {
          // A spoken Stop may be transcribed after the provider's proposed tool call. Wait for the caller's own words.
          if (this.awaitingInput) this.awaitingInput.dispatch = () => this.dispatch(calls, token);
          else this.dispatch(calls, token);
        } else {
          this.confirmedInput = null;
          if (next && next.id === id && this.fence.canSpeak(next.token)) this.up_({ type: "response.create" });
        }
        break;
      }
      case "error":
        if (this.responding && (!responseId || responseId === this.currentResponse) && e.error?.code !== "response_cancel_not_active") this.stopTurn();
        this.json({ type: "error", message: `realtime: ${String(e.error?.message ?? "error")}` });
        break;
    }
    // A missing transcript or response must not block other work indefinitely.
    // Start only once speech ends or STT is final. Invalidate the whole turn on expiry.
    if (!this.speechPending) this.clearRoutingDeadline();
    else if (this.d.requireUserSpeech && (this.confirmedInput || this.fence.canDelegate())) {
      this.routingDeadline ??= setTimeout(() => {
        this.stopTurn();
        this.json({ type: "error", message: "realtime: speech confirmation timed out" });
      }, 12_000);
    }
  }

  private async runDelegation(request: string): Promise<string> {
    this.delegations++;
    try { return await this.d.delegate(request); } catch { return "The teammate could not answer. Check the chat before any repeat."; }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    this.clearRoutingDeadline();
    this.clearOverlap();
    this.staged.clear(); this.preOpen = []; this.awaitingInput = null; this.pending = []; this.confirmedInput = null;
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
