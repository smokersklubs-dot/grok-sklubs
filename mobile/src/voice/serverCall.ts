/**
 * A call through the server's voice services (same protocol as web/src/lib/voice.ts; server/src/voice/session.ts):
 *  app → server  text {"type":"hello","sampleRate":16000,"lang"} then binary 16 kHz Int16 LE frames (20 ms);
 *                text {"type":"played","id"} · {"type":"interrupt"} · {"type":"mute","on"} · {"type":"bye"}
 *  server → app  text ready · vad · partial · final · barge_in · error · audio (then one binary message: the WAV)
 * Auth: the session cookie in the WebSocket's headers (React Native's WebSocket takes `headers`, and adds the URL's own
 * origin as Origin, which the server accepts: node_modules/react-native/Libraries/WebSocket/WebSocket.js and
 * ReactAndroid/.../websocket/WebSocketModule.kt). On top of the web: a dropped connection is retried (1, 2, 4, 8, 15 s).
 * No React, no native code here: unit-tested with fakes.
 */
import { fromBase64, toBase64 } from "../lib/screen";
import { nextNativePlaybackId } from "./playbackIds";
import { parseVisemeTrack, visemeAt, type Viseme, type VisemeTrack } from "../../../server/src/clientshared/companionVisemes";
import { SPEECH_STALE_MS } from "../../../server/src/clientshared/companionSpeechMotion";
import { cutLast, handshakeStatus, reconnectDelay, withAssistantSentence, withFinal, withPartial, type CallLine } from "./text";

export interface WsLike {
  binaryType: string;
  readyState: number;
  onopen: (() => void) | null;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: { message?: string }) => void) | null;
  onclose: ((e: { code: number; reason?: string }) => void) | null;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
}

/** The audio side (the native module, or a fake in tests). */
export interface AudioPort {
  startCapture(): boolean;
  stopCapture(): void;
  play(id: number, wavBase64: string): void;
  stopPlayback(): void;
  setVolume(v: number): void;
  onPcm(fn: (data: string, level: number) => void): () => void;
  onPlayed(fn: (id: number) => void): () => void;
  onPlaybackFailed?(fn: (id: number) => void): () => void;
  onPlaybackLevel?(fn: (id: number, level: number, positionMs?: number) => void): () => void;
}

export type CallStatus = "connecting" | "live" | "reconnecting" | "error";
export interface CallPatch { status?: CallStatus; error?: string | null; hearing?: boolean; speaking?: boolean; outputAudible?: boolean | null; listening?: boolean; providers?: string; bargedAt?: number; startedAt?: number }

export interface ServerCallDeps {
  active?(): boolean;
  connect(): WsLike;
  audio: AudioPort;
  lang: string;
  patch(p: CallPatch): void;
  /** Optional presentation-only meter. Only accepted native playback events, never microphone PCM. */
  outputLevel?(level: number): void;
  outputViseme?(shape: Viseme | null): void;
  lines(fn: (l: CallLine[]) => CallLine[]): void;
  toast(message: string): void;
  /** Why it failed, in the user's words: "unavailable" (no voice service: the app may fall back), "ended", "session". */
  failed(reason: "unavailable" | "ended" | "session" | "playback"): void;
  muted(): boolean;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
}

const OPEN = 1;

export class ServerCall {
  private ws: WsLike | null = null;
  private expect: { id: number; text: string; track: VisemeTrack | null } | null = null;
  /** Interruptions sent and not yet confirmed by `barge_in`: sentences the server sent before reading them are stale. */
  private unconfirmed = 0;
  private playing = new Map<number, number>();
  private visemes = new Map<number, VisemeTrack>();
  private audible = false;
  private outputQuiet = 0;
  private outputId: number | null = null;
  private outputPosition = -1;
  private outputTimer: ReturnType<typeof setTimeout> | undefined;
  private loud = 0;
  private quiet = 0;
  private ducked = false;
  private closed = false;
  private attempt = 0;
  private everReady = false;
  private ready = false;
  private capturePending = false;
  private suspended = false;
  private retryTimer: unknown = null;
  private offs: (() => void)[] = [];
  private lastError: string | undefined;

  constructor(private d: ServerCallDeps) {}

  start(): boolean {
    if (!this.d.audio.startCapture()) return false;
    this.offs.push(this.d.audio.onPcm((data, level) => this.onPcm(data, level)));
    this.offs.push(this.d.audio.onPlayed((id) => this.onPlayed(id)));
    if (this.d.audio.onPlaybackFailed) this.offs.push(this.d.audio.onPlaybackFailed(id => this.onPlaybackFailed(id)));
    if (this.d.audio.onPlaybackLevel) {
      this.offs.push(this.d.audio.onPlaybackLevel((id, level, positionMs) => this.onOutput(id, level, positionMs)));
    }
    this.d.patch({ outputAudible: this.d.audio.onPlaybackLevel ? false : null });
    this.open();
    return true;
  }

  private open() {
    if (this.closed || this.d.active?.() === false) return;
    this.capturePending = false;
    this.d.patch({ status: this.everReady ? "reconnecting" : "connecting", listening: false });
    let ws: WsLike;
    try { ws = this.d.connect(); }
    catch { this.finish(); this.d.failed("ended"); return; }
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.unconfirmed = 0; // a new connection: the old one's interruptions will never be confirmed
    this.lastError = undefined;
    ws.onopen = () => {
      if (this.ws !== ws || this.closed || this.d.active?.() === false) return;
      ws.send(JSON.stringify({ type: "hello", sampleRate: 16000, lang: this.d.lang }));
      if (this.d.muted()) ws.send(JSON.stringify({ type: "mute", on: true }));
    };
    ws.onmessage = (e) => { if (this.ws === ws) this.onMessage(e.data); };
    ws.onerror = (e) => { if (this.ws === ws) this.lastError = e?.message; };
    ws.onclose = (e) => { if (this.ws === ws) this.onClose(e.code); };
  }

  private onPcm(data: string, level: number) {
    if (this.closed || !this.ready || this.unconfirmed || this.d.muted() || this.d.active?.() === false) return;
    const ws = this.ws;
    if (ws && ws.readyState === OPEN) ws.send(fromBase64(data).buffer as ArrayBuffer);
    // Instant duck: the user's voice over the bot's lowers it at once; the server decides whether it is a barge-in.
    const isLoud = level > 0.04;
    this.loud = isLoud ? this.loud + 1 : 0;
    this.quiet = isLoud ? 0 : this.quiet + 1;
    if (this.playing.size && this.loud >= 4 && !this.ducked) { this.ducked = true; this.d.audio.setVolume(0.15); }
    if (this.ducked && this.quiet >= 30) { this.ducked = false; this.d.audio.setVolume(1); }
  }

  private onOutput(id: number, level: number, positionMs?: number) {
    if (this.closed || this.suspended || this.d.active?.() === false || !this.playing.has(id) || !Number.isFinite(level) || level < 0 || level > 1) return;
    // Native meter callbacks can be queued across chunk boundaries. Never move a rendered mouth back to an older chunk/position.
    if (this.outputId !== null && id < this.outputId) return;
    if (positionMs !== undefined && (!Number.isFinite(positionMs) || positionMs < 0 ||
        (id === this.outputId && positionMs < this.outputPosition))) return;
    if (id !== this.outputId) {
      this.outputId = id;
      this.outputPosition = -1;
    }
    if (positionMs !== undefined) this.outputPosition = positionMs;
    this.outputQuiet = level < 0.018 ? this.outputQuiet + 1 : 0;
    const audible = this.audible ? this.outputQuiet < 2 : level > 0.035;
    // A playback-level notification wakes the portrait. Publish its matching
    // rendered cue first, independently of the audio and body energy.
    this.d.outputViseme?.(positionMs === undefined ? null : visemeAt(this.visemes.get(id), positionMs));
    if (audible !== this.audible) {
      this.audible = audible;
      this.d.patch({ outputAudible: audible });
    }
    this.d.outputLevel?.(audible ? level : 0);
    clearTimeout(this.outputTimer);
    this.outputTimer = undefined;
    if (audible) this.outputTimer = setTimeout(() => {
      this.outputTimer = undefined;
      if (this.closed || this.d.active?.() === false || !this.audible) return;
      this.audible = false;
      this.outputQuiet = 0;
      this.d.outputViseme?.(null);
      this.d.outputLevel?.(0);
      // Do not change the transport or acknowledge a chunk; just close the talking expression.
      this.d.patch({ outputAudible: false });
    }, SPEECH_STALE_MS);
  }

  private resetOutput() {
    clearTimeout(this.outputTimer);
    this.outputTimer = undefined;
    this.audible = false;
    this.outputQuiet = 0;
    this.outputId = null;
    this.outputPosition = -1;
    this.d.outputViseme?.(null);
    this.d.outputLevel?.(0);
    this.d.patch({ speaking: false, outputAudible: this.d.audio.onPlaybackLevel ? false : null });
  }

  private onPlayed(id: number) {
    if (this.closed) return;
    const serverId = this.playing.get(id);
    if (serverId === undefined) return;
    this.playing.delete(id);
    this.visemes.delete(id);
    if (id === this.outputId) this.d.outputViseme?.(null);
    const ws = this.ws;
    if (ws && ws.readyState === OPEN) ws.send(JSON.stringify({ type: "played", id: serverId }));
    if (!this.playing.size) this.resetOutput();
  }

  private onPlaybackFailed(id: number) {
    if (this.closed || !this.playing.has(id) || this.d.active?.() === false) return;
    const ws = this.ws;
    this.ws = null;
    this.finish(); // stops the device and invalidates queued callbacks
    // Close releases all server playback credit; no "played" is emitted for sound that was not heard.
    try { ws?.close(4009, "audio-playback-failed"); } catch { /* socket already closed */ }
    this.d.failed("playback");
  }

  private onMessage(data: unknown) {
    if (this.closed || this.d.active?.() === false) return;
    if (typeof data !== "string") {
      const head = this.expect;
      this.expect = null;
      // Stale (sent before the server read the Interrupt button): neither heard nor shown as speech.
      if (!head || this.unconfirmed || this.suspended || !(data instanceof ArrayBuffer)) return;
      // Only caption the first chunk, once its audio has actually arrived.
      if (head.text.trim()) this.d.lines((l) => withAssistantSentence(l, head.text));
      const nativeId = this.d.audio.onPlaybackLevel || this.d.audio.onPlaybackFailed ? nextNativePlaybackId() : head.id;
      this.playing.set(nativeId, head.id);
      if (head.track) this.visemes.set(nativeId, head.track);
      this.d.patch({ speaking: true });
      try { this.d.audio.play(nativeId, toBase64(new Uint8Array(data))); }
      catch { this.onPlaybackFailed(nativeId); }
      return;
    }
    let m: Record<string, unknown>;
    try { m = JSON.parse(data) as Record<string, unknown>; } catch { return; }
    if (!m || (!this.ready && m.type !== "ready" && m.type !== "error")) return;
    if ((this.unconfirmed || this.d.muted()) && (m.type === "vad" || m.type === "partial" || m.type === "final")) return;
    switch (m.type) {
      case "ready":
        if (this.ready) break;
        this.ready = true; // transport is ready: PCM must flow before any capture receipt
        this.capturePending = m.captureAck === true;
        this.everReady = true;
        this.attempt = 0;
        this.d.patch({ error: null, providers: `${m.stt} · ${m.tts}` });
        if (!this.capturePending) this.d.patch({ status: "live", listening: !this.d.muted() });
        break;
      case "capture_ready":
        if (this.capturePending) {
          this.capturePending = false;
          this.d.patch({ status: "live", listening: !this.d.muted() });
        }
        break;
      case "vad": this.d.patch({ hearing: !!m.speaking }); break;
      case "partial": this.d.lines((l) => withPartial(l, String(m.text))); break;
      case "final": this.d.lines((l) => withFinal(l, "user", String(m.text))); break;
      case "audio": {
        const text = typeof m.text === "string" ? m.text : "";
        this.expect = this.unconfirmed || this.suspended ? null : { id: Number(m.id), text, track: parseVisemeTrack(m.visemes, Number(m.ms)) };
        break;
      }
      case "barge_in":
        if (this.unconfirmed) this.unconfirmed--;
        this.stopAll();
        this.d.lines(cutLast);
        this.d.patch({ bargedAt: Date.now() });
        break;
      case "error": this.d.toast(String(m.message)); break;
    }
  }

  private onClose(code: number) {
    this.ws = null;
    this.ready = false;
    this.capturePending = false;
    if (this.closed) return;
    this.stopAll();
    this.clearInput();
    const status = handshakeStatus(this.lastError);
    // Only an explicit unavailability before the first ready may select another speech engine.
    if (code === 4401 || status === 401) { this.finish(); this.d.failed("session"); return; }
    if (!this.everReady && (code === 4409 || (code === 1006 && status === 409))) { this.finish(); this.d.failed("unavailable"); return; }
    if ((status !== null && status >= 400 && status < 500) || code >= 4000 || code === 1008 || code === 1000) {
      this.finish(); this.d.failed("ended"); return;
    }
    const delay = reconnectDelay(this.attempt++);
    if (delay === null) { this.finish(); this.d.failed("ended"); return; }
    this.d.patch({ status: "reconnecting", listening: false, hearing: false, speaking: false });
    const set = this.d.setTimer ?? ((fn: () => void, ms: number) => setTimeout(fn, ms));
    this.retryTimer = set(() => { this.retryTimer = null; if (!this.closed) this.open(); }, delay);
  }

  private stopAll() {
    this.playing.clear();
    this.visemes.clear();
    this.expect = null;
    this.d.audio.stopPlayback();
    if (this.ducked) { this.ducked = false; this.d.audio.setVolume(1); }
    this.resetOutput();
  }

  private clearInput() {
    this.loud = this.quiet = 0;
    this.d.lines((l) => withPartial(l, ""));
    this.d.patch({ hearing: false });
  }

  /** Interrupt on the authenticated socket only. Focus loss also suspends playback until explicit unmute. */
  bargeIn(focusLost = false) {
    if (this.closed || this.d.active?.() === false) return;
    if (focusLost) this.suspended = true;
    this.clearInput();
    this.stopAll();
    const ws = this.ws;
    if (ws && ws.readyState === OPEN) { this.unconfirmed++; ws.send(JSON.stringify({ type: "interrupt" })); }
  }

  mute(on: boolean) {
    if (this.closed) return;
    if (on) this.clearInput();
    else this.suspended = false;
    this.d.patch({ listening: this.ready && !this.capturePending && !on });
    const ws = this.ws;
    if (ws && ws.readyState === OPEN) ws.send(JSON.stringify({ type: "mute", on }));
  }

  private finish() {
    this.closed = true;
    this.visemes.clear();
    clearTimeout(this.outputTimer);
    this.outputTimer = undefined;
    this.d.outputViseme?.(null);
    this.d.outputLevel?.(0);
    if (this.retryTimer !== null) (this.d.clearTimer ?? ((t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>)))(this.retryTimer);
    this.retryTimer = null;
    for (const off of this.offs) off();
    this.offs = [];
    try { this.d.audio.stopCapture(); } catch { /* device already gone */ }
    try { this.d.audio.stopPlayback(); } catch { /* device already gone */ }
  }

  /** Hang up: "bye", a normal close, nothing more is sent or played. */
  stop() {
    if (this.closed) return;
    const ws = this.ws;
    this.ws = null;
    this.finish();
    if (!ws) return;
    // A native socket can disappear between readyState and send. Still attempt
    // close and let endCall release audio focus and the Android service.
    const open = ws.readyState === OPEN;
    if (open) {
      try { ws.send(JSON.stringify({ type: "bye" })); } catch { /* disconnected during hang-up */ }
    }
    try { if (open) ws.close(1000, "bye"); else ws.close(); } catch { /* already disconnected */ }
  }
}
