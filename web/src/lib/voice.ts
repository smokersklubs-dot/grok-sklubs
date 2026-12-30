/**
 * Server-mediated voice calls (wave 6). The microphone goes to the server as 16 kHz PCM over a WebSocket (captured by
 * public/voice-worklet.js); the server detects speech, transcribes it, posts it to the bot and sends the reply back as
 * audio, sentence by sentence. Barge-in: as soon as the user speaks over the bot, its voice is ducked here at once, and
 * stopped for good when the server confirms (`barge_in`) — the server also cancels the bot's generation.
 * Protocol: server/src/voice/session.ts and docs/API.md.
 */
import { t, type Key } from "../i18n";
import { useStore, type CallLine, type CallState } from "../store";
import { micLevel, voiceAudioStarted, voiceStopped } from "./voiceLevel";
import { createAudioLevelSource } from "./audioLevel";
import { createReplyGate, type ReplyGate } from "./replyGate";
import { createOrderedAudioQueue, type OrderedAudioQueue } from "./orderedAudio";
import { voiceMark } from "./voiceDiagnostics";
import { parseVisemeTrack, visemeAt, type Viseme, type VisemeTrack } from "../../../server/src/clientshared/companionVisemes";
import { micConstraints, setPreferredMic, watchMic } from "./micchoice"; // L154 choice of microphone, reconnection

/** The call's own notices (server voice/callwatch.ts, voice/session.ts): a translated key, never raw server text. */
export const CALL_NOTICES = ["call.silenceWarn", "call.sttFailed", "call.sttOverlap", "call.ttsFailed"] as const;
type CallNotice = (typeof CALL_NOTICES)[number];

interface Conn {
  botId: string;
  ws: WebSocket;
  ctx: AudioContext;
  stream: MediaStream;
  node: AudioWorkletNode;
  gain: GainNode;
  outputMeter: AnalyserNode;
  outputLevel: () => number;
  sources: Map<number, { src: AudioBufferSourceNode; at: number; text: string; ticket: number }>;
  captionTimer?: ReturnType<typeof setTimeout>;
  visemes: Map<number, { at: number; track: VisemeTrack }>;
  /** Stale replies (sent before an interruption was confirmed, or cut while decoding) are never played. */
  gate: ReplyGate;
  audioQueue: OrderedAudioQueue<{ id: number; data: ArrayBuffer; ticket: number; text: string; visemes: unknown }>;
  /** The next audio header waiting for its binary WAV. */
  expect: { id: number; text: string; visemes: unknown } | null;
  playAt: number;
  loudFrames: number;
  quietFrames: number;
  ducked: boolean;
  closed: boolean;
  /** L154: the microphone's source node, the first filter it feeds, and the watch on its track. */
  source?: MediaStreamAudioSourceNode;
  input?: AudioNode;
  unwatch?: () => void;
  /** The end of the bot's speech, held a moment so a short gap between two chunks is not shown as « Écoute ». */
  idleTimer?: ReturnType<typeof setTimeout>;
  /** Removes the listeners that wake a suspended audio context (iPhone) on a touch or when the page shows again. */
  unwake?: () => void;
}
const MIC_BASE: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };

let conn: Conn | null = null;
// Hang-up must also cover the permission prompt, AudioContext resume and worklet load.
type Opening = { stream?: MediaStream; ctx?: AudioContext };
let opening: Opening | null = null;
function cancelOpening(): void {
  const pending = opening;
  opening = null;
  pending?.stream?.getTracks().forEach(track => track.stop());
  if (pending?.ctx && pending.ctx.state !== "closed") void pending.ctx.close().catch(() => undefined);
}
let lineId = 100_000;
/**
 * An AudioContext made and resumed INSIDE the click that starts the call. Phones (iOS Safari, Chrome on Android) keep a
 * context created later — after the network round-trips — suspended: the bot's voice would stay silent and, on iOS,
 * the microphone would send nothing. startServerCall takes it over; dropPrimedAudio releases it when the call goes
 * through the browser's own speech instead.
 */
let primed: AudioContext | null = null;
export function primeCallAudio(): void {
  dropPrimedAudio();
  // iPhone (Safari 16.4+): otherwise page audio follows the silent switch and the bot's reply can stay mute.
  // "play-and-record": microphone and speaker together, like a phone call. Elsewhere the object is missing: no change.
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== "play-and-record") session.type = "play-and-record";
  } catch { /* not supported */ }
  if (typeof AudioContext === "undefined") return;
  try { primed = new AudioContext(); void primed.resume().catch(() => undefined); } catch { primed = null; }
}
/** Output boost for the bot's voice: about +8 dB, then a limiter just under full scale. */
export const VOICE_BOOST = 2.5;
export function loudStage(ctx: BaseAudioContext): { input: GainNode; output: DynamicsCompressorNode } {
  const input = ctx.createGain();
  input.gain.value = VOICE_BOOST;
  const output = ctx.createDynamicsCompressor();
  output.threshold.value = -6;
  output.knee.value = 4;
  output.ratio.value = 20;
  output.attack.value = 0.002;
  output.release.value = 0.2;
  input.connect(output);
  return { input, output };
}
export function dropPrimedAudio(): void {
  const p = primed;
  primed = null;
  if (p && p.state !== "closed") void p.close().catch(() => undefined);
}

const getCall = (): CallState | null => useStore.getState().call;
function patch(p: Partial<CallState>): void {
  useStore.setState((s) => (s.call ? { call: { ...s.call, ...p } } : {}));
}
function setLines(fn: (lines: CallLine[]) => CallLine[]): void {
  useStore.setState((s) => (s.call ? { call: { ...s.call, lines: fn(s.call.lines) } } : {}));
}

export const serverCallActive = () => !!conn && !conn.closed;

/** Read the exact current shape only when its decoded WAV is playing on the actual audio context clock. */
export function currentCallViseme(botId: string): Viseme | null {
  const c = conn;
  if (!c || c.closed || c.botId !== botId || c.ctx.state !== "running") return null;
  for (const { at, track } of c.visemes.values()) {
    const ms = (c.ctx.currentTime - at) * 1000;
    if (ms >= 0 && ms < track.durationMs) return visemeAt(track, ms);
  }
  return null;
}

function stopAll(c: Conn): void {
  c.audioQueue.clear();
  clearTimeout(c.captionTimer);
  for (const { src } of c.sources.values()) {
    try { src.stop(); } catch { /* already ended */ }
  }
  c.sources.clear();
  c.visemes.clear();
  c.gate.stopped();
  c.playAt = 0;
  c.gain.gain.setValueAtTime(1, c.ctx.currentTime);
  c.ducked = false;
  clearTimeout(c.idleTimer);
  voiceMark("playback-stopped");
  if (conn === c) { voiceStopped(); patch({ speaking: false }); }
}

/**
 * Opens a call through the server. Resolves false when it cannot (the caller falls back to the browser's speech).
 * `onEarlyFail`: the connection closed before the call was ready (the server's voice stopped answering in between);
 * returns true when the caller took over (the browser's own speech), else the call bar shows the error.
 */
export async function startServerCall(botId: string, lang: string, onEarlyFail?: () => boolean): Promise<boolean> {
  cancelOpening();
  const attempt: Opening = {};
  opening = attempt;
  let stream: MediaStream;
  try {
    // Echo cancellation keeps the bot's own voice out of the microphone (otherwise it would cut itself off).
    stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(MIC_BASE) });
  } catch {
    if (opening !== attempt) return true;
    opening = null;
    dropPrimedAudio();
    patch({ status: "error", error: t("call.micDenied") });
    return true;
  }
  if (opening !== attempt) {
    stream.getTracks().forEach(track => track.stop());
    return true;
  }
  attempt.stream = stream;
  let ctx: AudioContext;
  try {
    ctx = primed && primed.state !== "closed" ? primed : new AudioContext();
    primed = null;
    attempt.ctx = ctx;
    await ctx.resume().catch(() => undefined);
    // iPhone: a context made before the microphone opened can stay stopped once it is open. While the microphone
    // captures, Safari lets a new context play without a tap: replace it.
    if (ctx.state !== "running" && opening === attempt) {
      void ctx.close().catch(() => undefined);
      ctx = new AudioContext();
      attempt.ctx = ctx;
      await ctx.resume().catch(() => undefined);
    }
    // iPhone: opening the microphone or another sound interrupts the context ("interrupted"); start it again afterwards.
    ctx.onstatechange = () => { if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => undefined); };
    if (opening !== attempt) return true;
    await ctx.audioWorklet.addModule("/voice-worklet.js");
  } catch {
    if (opening !== attempt) return true;
    cancelOpening();
    return false;
  }
  if (opening !== attempt) return true;
  opening = null;
  let c: Conn;
  let socket: WebSocket | undefined;
  try {
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = socket = new WebSocket(`${proto}//${location.host}/api/voice/${encodeURIComponent(botId)}`);
    ws.binaryType = "arraybuffer";
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "sklubot-capture");
    const gain = ctx.createGain();
    // Louder voice: iPhone lowers page audio while the microphone is open (echo cancellation). A pre-gain lifts the
    // voice and a limiter (DynamicsCompressorNode, Web Audio API) keeps the peaks from clipping.
    const loud = loudStage(ctx);
    gain.connect(loud.input);
    loud.output.connect(ctx.destination);
    const outputMeter = ctx.createAnalyser();
    outputMeter.fftSize = 1024;
    // A parallel analysis branch preserves the playback path and measures what goes to the speaker (the mouth follows it).
    loud.output.connect(outputMeter);
    // Anti-aliasing before the worklet brings the microphone down to 16 kHz: two 7 kHz low-pass filters (24 dB/octave),
    // so the voice reaches speech-to-text clean instead of with folded-back hiss. BiquadFilterNode: Web Audio API.
    const lp1 = ctx.createBiquadFilter();
    const lp2 = ctx.createBiquadFilter();
    for (const f of [lp1, lp2]) { f.type = "lowpass"; f.frequency.value = 7000; f.Q.value = 0.707; }
    source.connect(lp1);
    lp1.connect(lp2);
    lp2.connect(node);
    // Some engines (WebKit) only run a node that leads to the speakers: the capture node gets a silent path there.
    const sink = ctx.createGain();
    sink.gain.value = 0;
    node.connect(sink);
    sink.connect(ctx.destination);
    c = { botId, ws, ctx, stream, node, gain, outputMeter, outputLevel: createAudioLevelSource(outputMeter), sources: new Map(), visemes: new Map(), gate: createReplyGate(),
      audioQueue: createOrderedAudioQueue(({ id, data, ticket, text, visemes }) => play(c, id, data, ticket, text, visemes), { onError: () => failAudio(c) }),
      expect: null, playAt: 0, loudFrames: 0, quietFrames: 0, ducked: false, closed: false, source, input: lp1 };
  } catch {
    // A worklet may fail even after addModule succeeds (notably mobile audio interruptions).
    // No call owns these resources yet; release them before allowing the browser fallback.
    try { socket?.close(); } catch { /* socket construction or close failed */ }
    stream.getTracks().forEach(track => track.stop());
    if (ctx.state !== "closed") void ctx.close().catch(() => undefined);
    return false;
  }
  const { ws, node } = c;
  conn = c;
  voiceMark("call-started");
  // iPhone: after a notification, Siri or the lock screen, Safari may refuse the resume() of onstatechange (no gesture)
  // and the context stays « suspended » or « interrupted »: the bot's voice is silent. A touch, or the page showing
  // again, resumes it.
  const wake = () => { if (!c.closed && c.ctx.state !== "running" && c.ctx.state !== "closed") void c.ctx.resume().catch(() => undefined); };
  const onVisible = () => { if (document.visibilityState === "visible") wake(); };
  const onClockChange = () => syncCaption(c);
  ctx.addEventListener?.("statechange", onClockChange);
  document.addEventListener("pointerdown", wake, true);
  document.addEventListener("touchend", wake, true);
  document.addEventListener("visibilitychange", onVisible);
  c.unwake = () => {
    ctx.removeEventListener?.("statechange", onClockChange);
    document.removeEventListener("pointerdown", wake, true);
    document.removeEventListener("touchend", wake, true);
    document.removeEventListener("visibilitychange", onVisible);
  };
  c.unwatch = watchMic(stream, () => void switchMic(c, "", true));
  patch({ pipeline: "server" });

  node.port.onmessage = (e: MessageEvent<{ pcm: ArrayBuffer; level: number }>) => {
    if (c.closed) return;
    const call = getCall();
    if (!call || call.botId !== c.botId || call.muted) return;
    if (ws.readyState === WebSocket.OPEN) ws.send(e.data.pcm);
    micLevel(e.data.level);
    // Instant duck: the user's voice over the bot's lowers it right away; the server decides whether it is a barge-in.
    const loud = e.data.level > 0.04;
    c.loudFrames = loud ? c.loudFrames + 1 : 0;
    c.quietFrames = loud ? 0 : c.quietFrames + 1;
    if (c.sources.size && c.loudFrames >= 4 && !c.ducked) { c.ducked = true; c.gain.gain.setTargetAtTime(0.15, ctx.currentTime, 0.02); }
    if (c.ducked && c.quietFrames >= 30) { c.ducked = false; c.gain.gain.setTargetAtTime(1, ctx.currentTime, 0.05); }
  };

  let ready = false;
  let capturePending = false;
  const showListening = () => patch({ status: "live", listening: !getCall()?.muted, startedAt: getCall()?.startedAt ?? Date.now() });
  ws.onopen = () => {
    if (c.closed || conn !== c) { ws.close(); return; }
    ws.send(JSON.stringify({ type: "hello", sampleRate: 16000, lang }));
    if (getCall()?.muted) serverMute(true);
  };
  ws.onmessage = (e) => {
    if (c.closed) return;
    if (typeof e.data !== "string") {
      const head = c.expect;
      c.expect = null;
      const ticket = head ? c.gate.ticket() : null;
      if (head && ticket !== null) {
        voiceMark("chunk-received", { audioId: head.id });
        if (!c.audioQueue.enqueue({ id: head.id, data: e.data as ArrayBuffer, ticket, text: head.text, visemes: head.visemes })) failAudio(c);
      }
      return;
    }
    const m = JSON.parse(e.data) as Record<string, any>;
    if (m.type === "ready" && !ready) {
      ready = true;
      capturePending = m.captureAck === true;
      patch({ providers: m.voice ? String(m.voice) : `${m.stt} · ${m.tts}` });
      if (!capturePending) showListening(); // older servers do not send a capture receipt
    } else if (m.type === "capture_ready" && capturePending) {
      capturePending = false;
      showListening();
    }
    else if (m.type === "vad") { voiceMark(m.speaking ? "vad-start-received" : "vad-end-received"); patch({ hearing: !!m.speaking }); }
    else if (m.type === "partial") setLines((lines) => [...lines.filter((l) => l.final), { id: ++lineId, role: "user", text: String(m.text), final: false }]);
    else if (m.type === "final") { voiceMark("transcript-final-received"); setLines((lines) => [...lines.filter((l) => l.final), { id: ++lineId, role: "user", text: String(m.text), final: true }]); }
    else if (m.type === "audio") {
      // The caption is shown when its sound starts (play), not now: the server may be up to 12 chunks ahead.
      c.expect = { id: Number(m.id), text: String(m.text ?? ""), visemes: m.visemes };
    } else if (m.type === "barge_in") {
      voiceMark("barge-in-confirmed");
      c.gate.confirmed();
      stopAll(c);
      // The bot's last reply is cut, even when the user's partial line already follows it.
      setLines((lines) => { const i = lines.findLastIndex((l) => l.final && l.role === "assistant"); return i < 0 ? lines : lines.map((l, j) => (j === i ? { ...l, cut: true } : l)); });
      patch({ bargedAt: Date.now() });
    } else if (m.type === "error") {
      // The server's message is a technical English text (server voice/session.ts): kept for diagnosis, not shown.
      console.warn("voice server error:", String(m.message));
      useStore.getState().showToast(t("call.serverError"));
    }
    else if (m.type === "notice" && CALL_NOTICES.includes(m.key as CallNotice)) useStore.getState().showToast(t(m.key as CallNotice)); // server voice/callwatch.ts, voice/session.ts
  };
  ws.onclose = (e) => {
    if (c.closed) return;
    teardown(c);
    if (e.code === 1000) return;
    if (!ready && onEarlyFail?.()) return;
    patch({ status: "error", error: t(closeReason(e.code, ready)), listening: false, speaking: false });
  };
  return true;
}

/** Adds a reply's sentence to the captions (continuation chunks carry no new caption). */
function caption(text: string): void {
  if (!text.trim()) return;
  setLines((lines) => {
    const finals = lines.filter((l) => l.final);
    const last = finals[finals.length - 1];
    // Sentences of the same reply join one caption line.
    if (last?.role === "assistant" && !last.cut) return [...finals.slice(0, -1), { ...last, text: `${last.text} ${text}` }];
    return [...finals, { id: ++lineId, role: "assistant", text, final: true }];
  });
}

// A timer is only a wake-up. The same playback clock as the visemes decides when
// the first outstanding source can be captioned. A suspended clock waits for resume.
function syncCaption(c: Conn): void {
  clearTimeout(c.captionTimer);
  if (c.closed || conn !== c || c.ctx.state !== "running") return;
  const first = c.sources.values().next().value;
  if (!first?.text || !c.gate.valid(first.ticket)) return;
  const remaining = first.at - c.ctx.currentTime;
  if (remaining > 0) {
    c.captionTimer = setTimeout(() => syncCaption(c), Math.max(4, Math.ceil(remaining * 1000)));
    return;
  }
  const text = first.text;
  first.text = "";
  caption(text);
}

/** Why the server ended the call, in words (close codes: server/src/voice/session.ts). */
export function closeReason(code: number, ready: boolean): Key {
  if (code === 1006 && ready) return "call.connectionLost"; // the network dropped during the call: not a setting to change
  const reasons: Record<number, Key> = { 4409: "call.serverUnavailable", 1006: "call.serverUnavailable", 4010: "call.silenceEnded",
    4011: "call.noAudio", 4429: "call.busy", 4029: "call.budgetReached", 4000: "call.tooLong", 4403: "call.accessRevoked" };
  return reasons[code] ?? "call.ended";
}

async function play(c: Conn, id: number, data: ArrayBuffer, ticket: number, text = "", rawVisemes?: unknown): Promise<void> {
  if (c.closed || conn !== c || !c.gate.valid(ticket)) return;
  let buf: AudioBuffer;
  try {
    buf = await c.ctx.decodeAudioData(data);
  } catch {
    voiceMark("chunk-decode-error", { audioId: id });
    if (!c.closed && c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ type: "played", id }));
    return;
  }
  if (c.closed || conn !== c || !c.gate.valid(ticket)) return;
  const src = c.ctx.createBufferSource();
  src.buffer = buf;
  src.connect(c.gain);
  // A reply's first chunk starts 0.1 s ahead: a little margin so a slightly late next chunk follows without a gap.
  const at = Math.max(c.ctx.currentTime + 0.1, c.playAt);
  c.playAt = at + buf.duration;
  const source = { src, at, text, ticket };
  c.sources.set(id, source);
  const track = parseVisemeTrack(rawVisemes, buf.duration * 1000);
  if (track) c.visemes.set(id, { at, track });
  src.onended = () => {
    src.disconnect();
    c.sources.delete(id);
    c.visemes.delete(id);
    if (c.closed || conn !== c) return;
    voiceMark("chunk-ended", { audioId: id });
    if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ type: "played", id }));
    // A very short source may finish before the timer runs. An interrupted one lost its ticket.
    if (source.text && c.gate.valid(ticket)) caption(source.text);
    syncCaption(c);
    // Held 350 ms: the next chunk, a little late, keeps « Parle » and the Interrupt button instead of making them blink.
    if (!c.sources.size) {
      clearTimeout(c.idleTimer);
      c.idleTimer = setTimeout(() => { if (!c.closed && conn === c && !c.sources.size) { voiceStopped(); patch({ speaking: false }); } }, 350);
    }
  };
  clearTimeout(c.idleTimer);
  src.start(at);
  if (c.sources.size === 1) syncCaption(c);
  voiceMark("chunk-scheduled", { audioId: id, startsInMs: Math.max(0, at - c.ctx.currentTime) * 1000 });
  voiceAudioStarted(() => c.ctx.state === "running" ? c.outputLevel() : 0);
  patch({ speaking: true });
}

/** The Interrupt button: same as speaking over the bot. */
export function serverBargeIn(): void {
  const c = conn;
  if (!c || c.closed) return;
  voiceMark("barge-in-requested");
  stopAll(c);
  if (c.ws.readyState === WebSocket.OPEN) { c.gate.interrupted(); c.ws.send(JSON.stringify({ type: "interrupt" })); }
}

export function serverMute(on: boolean): void {
  const c = conn;
  if (!c || c.closed) return;
  // Muted while the bot was ducked under the user's voice: the worklet stops counting quiet frames, so lift it here.
  if (on && c.ducked) { c.ducked = false; c.loudFrames = 0; c.gain.gain.setTargetAtTime(1, c.ctx.currentTime, 0.05); }
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify({ type: "mute", on }));
}

/**
 * L154: takes another microphone during the call (`id` "" = the default one), without hanging up: the new source feeds
 * the same filters and worklet. `lost`: the old one stopped by itself (unplugged); the user is told either way.
 */
async function switchMic(c: Conn, id: string, lost = false): Promise<boolean> {
  if (c.closed || !c.input) return false;
  let next: MediaStream;
  try { next = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(MIC_BASE, id) }); } catch {
    if (c.closed || conn !== c) return false;
    // The user picked a busy or refused microphone: the current one still works, so the call goes on with it.
    if (!lost) { useStore.getState().showToast(t("call.micSwitchFailed")); return false; }
    // No microphone any more: end the call for real (socket, audio, playback), not just its screen.
    teardown(c);
    if (c.ws.readyState === WebSocket.OPEN) { c.ws.send(JSON.stringify({ type: "bye" })); c.ws.close(1000, "mic-lost"); }
    else if (c.ws.readyState === WebSocket.CONNECTING) c.ws.close();
    patch({ status: "error", error: t("call.micLost"), listening: false, speaking: false });
    return false;
  }
  if (c.closed) { next.getTracks().forEach((tr) => tr.stop()); return false; }
  c.unwatch?.();
  try { c.source?.disconnect(); } catch { /* */ }
  c.stream.getTracks().forEach((tr) => tr.stop());
  c.stream = next;
  c.source = c.ctx.createMediaStreamSource(next);
  c.source.connect(c.input);
  c.unwatch = watchMic(next, () => void switchMic(c, "", true));
  useStore.getState().showToast(t(lost ? "call.micReconnected" : "call.micChanged"));
  return true;
}

/** The microphone picker of the call bar: remembered for the next calls, and used now when a call runs. */
export async function changeCallMic(id: string): Promise<void> {
  setPreferredMic(id);
  const c = conn;
  if (c && !c.closed) await switchMic(c, id);
}

function teardown(c: Conn): void {
  c.unwatch?.();
  c.unwake?.();
  c.closed = true;
  voiceMark("call-closed");
  stopAll(c);
  c.node.port.onmessage = null;
  try { c.node.disconnect(); } catch { /* */ }
  c.gain.disconnect();
  c.outputMeter.disconnect();
  c.stream.getTracks().forEach((tr) => tr.stop());
  void c.ctx.close().catch(() => undefined);
  if (conn === c) conn = null;
}

function failAudio(c: Conn): void {
  if (c.closed) return;
  teardown(c);
  c.ws.close(4009, "audio-playback-failed");
  patch({ status: "error", error: t("call.serverUnavailable"), listening: false, speaking: false });
}

export function endServerCall(): void {
  cancelOpening();
  const c = conn;
  if (!c) return;
  if (c.ws.readyState === WebSocket.OPEN) { c.ws.send(JSON.stringify({ type: "bye" })); c.ws.close(1000, "bye"); }
  else if (c.ws.readyState === WebSocket.CONNECTING) c.ws.close();
  teardown(c);
}
