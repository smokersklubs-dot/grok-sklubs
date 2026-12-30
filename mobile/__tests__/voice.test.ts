import type { Row } from "../src/api/types";
import { setLocale } from "../src/i18n";
import { fromBase64, toBase64 } from "../src/lib/screen";
import type { Thread } from "../src/state/reducers";
import { DeviceCall, type DeviceCallDeps } from "../src/voice/deviceCall";
import { ServerCall, type CallPatch, type ServerCallDeps, type WsLike } from "../src/voice/serverCall";
import { currentNativeViseme, playbackMotion } from "../src/voice/playbackMotion";
import { voiceCallAvailable } from "../src/voice/availability";
import { cutLast, handshakeStatus, reconnectDelay, recognitionLang, speakable, transcriptOf, withAssistantSentence, withFinal, withPartial, type CallLine } from "../src/voice/text";

setLocale("fr");

class FakeWs implements WsLike {
  binaryType = "blob";
  readyState = 0;
  sent: (string | ArrayBuffer)[] = [];
  closedWith: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onerror: ((e: { message?: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  send(d: string | ArrayBuffer) { this.sent.push(d); }
  close(code?: number) { this.closedWith = code ?? 1005; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  msg(m: unknown) { this.onmessage?.({ data: typeof m === "string" || m instanceof ArrayBuffer ? m : JSON.stringify(m) }); }
  drop(code = 1006, message?: string) { if (message) this.onerror?.({ message }); this.readyState = 3; this.onclose?.({ code }); }
  json() { return this.sent.filter((s): s is string => typeof s === "string").map((s) => JSON.parse(s)); }
}

function serverSetup(over: Partial<ServerCallDeps> = {}, meter = false, failureEvents = false) {
  const sockets: FakeWs[] = [];
  const state: CallPatch = {};
  let lines: CallLine[] = [];
  const audio = {
    capturing: false, played: [] as [number, string][], stops: 0, volume: 1,
    pcm: null as null | ((d: string, l: number) => void), done: null as null | ((id: number) => void),
    startCapture() { this.capturing = true; return true; }, stopCapture() { this.capturing = false; },
    play(id: number, b: string) { this.played.push([id, b]); }, stopPlayback() { this.stops++; }, setVolume(v: number) { this.volume = v; },
    onPcm(fn: (d: string, l: number) => void) { this.pcm = fn; return () => { this.pcm = null; }; },
    onPlayed(fn: (id: number) => void) { this.done = fn; return () => { this.done = null; }; },
    fail: null as null | ((id: number) => void),
    onPlaybackFailed: failureEvents ? (fn: (id: number) => void) => { audio.fail=fn; return () => { audio.fail=null; }; } : undefined,
    output: null as null | ((id: number, level: number, positionMs?: number) => void),
    onPlaybackLevel: meter ? (fn: (id: number, level: number, positionMs?: number) => void) => {
      audio.output = fn; return () => { audio.output = null; };
    } : undefined,
  };
  const timers: (() => void)[] = [];
  const failures: string[] = [];
  let muted = false;
  const call = new ServerCall({
    connect: () => { const w = new FakeWs(); sockets.push(w); return w; },
    audio, lang: "fr-FR",
    patch: (p) => Object.assign(state, p),
    lines: (fn) => { lines = fn(lines); },
    toast: () => undefined,
    failed: (r) => failures.push(r),
    muted: () => muted,
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: () => undefined,
    ...over,
  });
  return { call, sockets, state, audio, timers, failures, getLines: () => lines, setMuted: (m: boolean) => { muted = m; } };
}

describe("server voice call (same protocol as the web)", () => {
  it("fails an active native playback without sending played; old interrupted failure is ignored", () => {
    const s = serverSetup({}, true, true);
    s.call.start();
    const ws = s.sockets[0];
    ws.open(); ws.msg({ type: "ready" });
    const chunk = (id: number) => {
      ws.msg({ type: "audio", id, text: "" });
      ws.msg(new Uint8Array([1]).buffer);
      return s.audio.played.at(-1)![0];
    };
    const a=chunk(1); s.call.bargeIn(); ws.msg({type:"barge_in"});
    const b=chunk(2);
    s.audio.fail!(a); expect(s.failures).toEqual([]);
    s.audio.fail!(b);
    expect(s.failures).toEqual(["playback"]);
    expect(ws.closedWith).toBe(4009);
    expect(ws.json().some(m=>m.type==="played")).toBe(false);
    expect(s.audio.capturing).toBe(false);
    expect(s.audio.fail).toBeNull();
  });


  it("keeps transport open for PCM but waits for the optional capture receipt before showing listening", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.msg({ type: "capture_ready" });
    expect(s.state.status).toBe("connecting");
    ws.msg({ type: "ready", captureAck: true, stt: "a", tts: "b" });
    expect(s.state).toMatchObject({ status: "connecting", listening: false });
    s.audio.pcm!(toBase64(new Uint8Array(640)), 0.05);
    expect(ws.sent.filter(x => x instanceof ArrayBuffer)).toHaveLength(1);
    s.setMuted(true); s.call.mute(true);
    ws.msg({ type: "capture_ready" });
    expect(s.state).toMatchObject({ status: "live", listening: false });
    s.setMuted(false); s.call.mute(false);
    expect(s.state.listening).toBe(true);
    ws.drop(); s.timers[0]();
    const next = s.sockets[1];
    next.open(); next.msg({ type: "ready", captureAck: true });
    expect(s.state).toMatchObject({ status: "reconnecting", listening: false });
    ws.msg({ type: "capture_ready" });
    expect(s.state.status).toBe("reconnecting");
    next.msg({ type: "capture_ready" });
    expect(s.state).toMatchObject({ status: "live", listening: true });
    s.call.stop();
    const old = serverSetup();
    old.call.start(); old.sockets[0].open(); old.sockets[0].msg({ type: "ready" });
    expect(old.state).toMatchObject({ status: "live", listening: true });
    old.call.stop();
  });


  it("uses only rendered output for the talking expression, including silence, stale events and reconnects", () => {
    const s = serverSetup({}, true);
    s.call.start();
    const ws = s.sockets[0];
    ws.open(); ws.msg({ type: "ready" });
    const play = (socket: FakeWs) => {
      socket.msg({ type: "audio", id: 1, text: "bonjour" });
      socket.msg(new Uint8Array([1]).buffer);
      return s.audio.played.at(-1)![0];
    };
    const first = play(ws);
    expect(s.state).toMatchObject({ speaking: true, outputAudible: false });
    s.audio.pcm!(toBase64(new Uint8Array(640)), 0.5);
    s.audio.output!(first, 0);
    expect(s.state.outputAudible).toBe(false);
    s.audio.output!(first, 0.2);
    expect(s.state.outputAudible).toBe(true);
    s.audio.output!(first, 0);
    expect(s.state.outputAudible).toBe(true);
    s.audio.output!(first, 0);
    expect(s.state.outputAudible).toBe(false);
    s.audio.output!(first, Number.NaN);
    expect(s.state.outputAudible).toBe(false);
    s.audio.done!(first);
    expect(ws.json().at(-1)).toEqual({ type: "played", id: 1 });
    expect(s.state.speaking).toBe(false);
    const previous = play(ws);
    ws.drop(); s.timers[0]();
    const next = s.sockets[1];
    next.open(); next.msg({ type: "ready" });
    const current = play(next);
    expect(current).not.toBe(previous);
    s.audio.output!(previous, 0.8);
    s.audio.done!(previous);
    expect(s.state).toMatchObject({ speaking: true, outputAudible: false });
    s.audio.output!(current, 0.1);
    expect(s.state.outputAudible).toBe(true);
    s.call.bargeIn();
    s.audio.output!(current, 0.8);
    expect(s.state).toMatchObject({ speaking: false, outputAudible: false });
    s.call.stop();
    expect(s.audio.output).toBeNull();
  });

  it("forwards only actual output energy to presentation and resets on interruption or replacement", () => {
    const samples: number[] = [];
    const s = serverSetup({ outputLevel: n => samples.push(n) }, true);
    s.call.start();
    const ws = s.sockets[0];
    ws.open(); ws.msg({ type: "ready" });
    ws.msg({ type: "audio", id: 8, text: "bonjour" });
    ws.msg(new Uint8Array([1]).buffer);
    const id = s.audio.played.at(-1)![0];
    s.audio.pcm!(toBase64(new Uint8Array(640)), 0.9);
    s.audio.output!(id + 1, 0.8);
    s.audio.output!(id, NaN);
    expect(samples).toEqual([]);
    s.audio.output!(id, 0.08);
    s.audio.output!(id, 0.25);
    s.audio.output!(id, 0);
    expect(samples).toEqual([0.08, 0.25, 0]);
    s.call.bargeIn();
    expect(samples.at(-1)).toBe(0);
    const count = samples.length;
    s.audio.output!(id, 0.8);
    expect(samples).toHaveLength(count);
    s.call.stop();
    expect(samples.at(-1)).toBe(0);
  });

  it("settles the expression when playback measurements stop, without acknowledging the audio", () => {
    jest.useFakeTimers();
    const samples: number[] = [];
    const s = serverSetup({ outputLevel: n => samples.push(n) }, true);
    try {
      s.call.start();
      const ws = s.sockets[0];
      ws.open(); ws.msg({ type: "ready" });
      ws.msg({ type: "audio", id: 8, text: "bonjour" });
      ws.msg(new Uint8Array([1]).buffer);
      const id = s.audio.played.at(-1)![0];
      s.audio.output!(id, 0.2);
      jest.advanceTimersByTime(219);
      expect(s.state.outputAudible).toBe(true);
      jest.advanceTimersByTime(1);
      expect(s.state).toMatchObject({ speaking: true, outputAudible: false });
      expect(samples.at(-1)).toBe(0);
      expect(ws.json().some(m => m.type === "played")).toBe(false);
      s.audio.output!(id, 0.1);
      expect(s.state.outputAudible).toBe(true);
      s.audio.done!(id);
      expect(ws.json().at(-1)).toEqual({ type: "played", id: 8 });
      expect(s.state.speaking).toBe(false);
    } finally { s.call.stop(); jest.useRealTimers(); }
  });

  it("ignores an older audio chunk or rendered position after the next mouth shape starts", () => {
    const shapes: (string | null)[] = [];
    const s = serverSetup({ outputViseme: shape => shapes.push(shape) }, true);
    s.call.start();
    const ws = s.sockets[0];
    ws.open(); ws.msg({ type: "ready" });
    const track = { version: 1, durationMs: 100, cues: [{ startMs: 0, endMs: 30, shape: "closed" }, { startMs: 30, endMs: 100, shape: "wide" }] };
    const chunk = (id: number) => {
      ws.msg({ type: "audio", id, text: "", ms: 100, visemes: track });
      ws.msg(new Uint8Array([1]).buffer);
      return s.audio.played.at(-1)![0];
    };
    const a = chunk(1), b = chunk(2);
    s.audio.output!(a, 0.2, 10);
    s.audio.output!(b, 0.2, 40);
    expect(shapes.at(-1)).toBe("wide");
    s.audio.output!(a, 0.2, 10);
    expect(shapes.at(-1)).toBe("wide");
    s.audio.output!(b, 0.2, 10);
    expect(shapes.at(-1)).toBe("wide");
    s.audio.done!(a);
    expect(shapes.at(-1)).toBe("wide");
    s.audio.done!(b);
    expect(shapes.at(-1)).toBeNull();
    s.call.stop();
  });

  it("offers the same rendered position and energy in one portrait update without muting sound", () => {
    const outputLevel = playbackMotion.begin("a");
    const outputViseme = playbackMotion.visemes.begin("a");
    const seen: unknown[] = [];
    const off = playbackMotion.subscribe("a", (level) => seen.push([level, currentNativeViseme("a")]), 220);
    const s = serverSetup({ outputLevel, outputViseme }, true);
    try {
      s.call.start();
      const ws = s.sockets[0];
      ws.open(); ws.msg({ type: "ready" });
      ws.msg({ type: "audio", id: 8, ms: 500, visemes: { version: 1, durationMs: 500,
        cues: [{ startMs: 0, endMs: 100, shape: "closed" }, { startMs: 100, endMs: 300, shape: "wide" }] } });
      ws.msg(new Uint8Array([1]).buffer);
      const id = s.audio.played[0][0];
      s.audio.output!(id, 0.1, 25);
      s.audio.output!(id, 0.2, 200);
      s.audio.output!(id, 0.3, 350);
      expect(seen.slice(-3)).toEqual([[0.1, "closed"], [0.2, "wide"], [0.3, "rest"]]);
      expect(s.state).toMatchObject({ outputAudible: true, speaking: true });
      expect(currentNativeViseme("other")).toBeNull();
      s.call.bargeIn();
      expect(seen.at(-1)).toEqual([0, null]);
      expect(ws.json().some(m => m.type === "played")).toBe(false);
    } finally {
      off();
      s.call.stop();
      playbackMotion.clear();
    }
  });

  it("selects visemes against native rendered PCM position, never against arrival time", () => {
    const shapes: (string | null)[] = [];
    const s = serverSetup({ outputViseme: shape => shapes.push(shape) }, true);
    s.call.start();
    const ws = s.sockets[0];
    ws.open(); ws.msg({ type: "ready" });
    ws.msg({ type: "audio", id: 8, text: "bonjour", ms: 500, visemes: { version: 1, durationMs: 500,
      cues: [{ startMs: 0, endMs: 100, shape: "closed" }, { startMs: 100, endMs: 300, shape: "wide" }] } });
    ws.msg(new Uint8Array([1]).buffer);
    const id = s.audio.played.at(-1)![0];
    expect(shapes).toEqual([]);
    s.audio.output!(id, 0.1); // old native bridge: no rendered position
    expect(shapes.at(-1)).toBeNull();
    s.audio.output!(id, 0.1, 25);
    expect(shapes.at(-1)).toBe("closed");
    s.audio.output!(id, 0.2, 200);
    expect(shapes.at(-1)).toBe("wide");
    s.audio.output!(id, 0, 350);
    expect(shapes.at(-1)).toBe("rest");
    s.call.bargeIn();
    expect(shapes.at(-1)).toBeNull();
    const count = shapes.length;
    s.audio.output!(id, 0.8, 200);
    expect(shapes).toHaveLength(count);
    s.call.stop();
  });

  it("explicitly identifies a legacy player without output measurement", () => {
    const s = serverSetup();
    s.call.start();
    expect(s.state.outputAudible).toBeNull();
    s.call.stop();
  });

  it.each([4401, 4403, 4029, 4010, 4011, 1008])("does not reconnect or switch engines after refusal %i", (code) => {
    const s = serverSetup();
    s.call.start();
    s.sockets[0].drop(code);
    expect(s.failures).toEqual([code === 4401 ? "session" : "ended"]);
    expect(s.audio.capturing).toBe(false);
    expect(s.timers).toHaveLength(0);
  });

  it("does not switch engines after an established call loses voice service", () => {
    const s = serverSetup();
    s.call.start();
    s.sockets[0].open();
    s.sockets[0].msg({ type: "ready" });
    s.sockets[0].drop(4409);
    expect(s.failures).toEqual(["ended"]);
  });

  it("waits for ready and discards queued captions and PCM across an explicit interrupt", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    const pcm = () => s.audio.pcm!(toBase64(new Uint8Array(640)), 0.1);
    pcm();
    ws.msg({ type: "ready" });
    ws.msg({ type: "vad", speaking: true });
    ws.msg({ type: "partial", text: "avant" });
    expect(s.state.hearing).toBe(true);
    s.call.bargeIn();
    expect(ws.json().at(-1)).toEqual({ type: "interrupt" });
    ws.msg({ type: "vad", speaking: true });
    ws.msg({ type: "final", text: "en retard" });
    pcm();
    expect(s.state.hearing).toBe(false);
    expect(s.getLines()).toEqual([]);
    expect(ws.sent.filter((b) => b instanceof ArrayBuffer)).toHaveLength(0);
    ws.msg({ type: "barge_in" });
    pcm();
    expect(ws.sent.filter((b) => b instanceof ArrayBuffer)).toHaveLength(1);
  });

  it("restores mute on reconnect and discards late audio after focus loss until explicit resume", () => {
    const s = serverSetup();
    s.call.start();
    const first = s.sockets[0];
    first.open();
    first.msg({ type: "ready" });
    s.setMuted(true);
    s.call.mute(true);
    s.call.bargeIn(true);
    first.msg({ type: "barge_in" });
    first.drop();
    s.timers[0]();
    const ws = s.sockets[1];
    ws.open();
    expect(ws.json().map((m) => m.type)).toEqual(["hello", "mute"]);
    ws.msg({ type: "ready" });
    expect(s.state.listening).toBe(false);
    ws.msg({ type: "partial", text: "ancien" });
    ws.msg({ type: "audio", id: 1, text: "ancien" });
    ws.msg(new Uint8Array([1]).buffer);
    expect(s.audio.played).toEqual([]);
    expect(s.getLines()).toEqual([]);
    s.setMuted(false);
    s.call.mute(false);
    ws.msg({ type: "audio", id: 2, text: "nouveau" });
    ws.msg(new Uint8Array([2]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([2]);
  });

  it("does not let a stale socket open or change a subsequent failure into a fallback", () => {
    const s = serverSetup();
    s.call.start();
    const stale = s.sockets[0];
    stale.drop();
    s.timers[0]();
    stale.open();
    stale.onerror?.({ message: "409 Conflict" });
    s.sockets[1].drop();
    expect(stale.sent).toEqual([]);
    expect(s.failures).toEqual([]);
  });

  it("keeps one caption while playing and acknowledging each streamed chunk", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.msg({ type: "ready", stt: "local", tts: "local" });
    for (const id of [1, 2, 3]) {
      ws.msg({ type: "audio", id, text: id === 1 ? "Bonjour, comment vas-tu ?" : "", mime: "audio/wav", ms: 200 });
      ws.msg(new Uint8Array([id]).buffer);
    }
    expect(s.getLines().map((line) => line.text)).toEqual(["Bonjour, comment vas-tu ?"]);
    expect(s.audio.played.map(([id]) => id)).toEqual([1, 2, 3]);
    expect(ws.json().filter((m) => m.type === "played")).toEqual([]);
    s.audio.done!(1);
    s.audio.done!(2);
    expect(s.state.speaking).toBe(true);
    s.audio.done!(3);
    expect(s.state.speaking).toBe(false);
    expect(ws.json().filter((m) => m.type === "played").map((m) => m.id)).toEqual([1, 2, 3]);
  });

  it("ignores a native played callback already queued when the call closes", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.msg({ type: "audio", id: 1, text: "Réponse", mime: "audio/wav", ms: 200 });
    ws.msg(new Uint8Array([1]).buffer);
    const latePlayed = s.audio.done!;
    s.call.stop();
    const stateAfterClose = { ...s.state };
    latePlayed(1);
    expect(ws.json().filter((m) => m.type === "played")).toEqual([]);
    expect(s.state).toEqual(stateAfterClose);
  });

  it("says hello at 16 kHz, streams the microphone, plays and acknowledges the replies", () => {
    const s = serverSetup();
    expect(s.call.start()).toBe(true);
    const ws = s.sockets[0];
    expect(ws.binaryType).toBe("arraybuffer");
    expect(s.state.status).toBe("connecting");
    ws.open();
    expect(ws.json()[0]).toEqual({ type: "hello", sampleRate: 16000, lang: "fr-FR" });
    ws.msg({ type: "ready", callId: "c", stt: "whisper-cpp", tts: "piper" });
    expect(s.state).toMatchObject({ status: "live", listening: true, providers: "whisper-cpp · piper" });
    const frame = new Uint8Array(640).map((_, i) => i & 255);
    s.audio.pcm!(toBase64(frame), 0.01);
    const bin = ws.sent.find((x) => x instanceof ArrayBuffer) as ArrayBuffer;
    expect(Array.from(new Uint8Array(bin))).toEqual(Array.from(frame));
    ws.msg({ type: "final", text: "Bonjour" });
    ws.msg({ type: "audio", id: 1, text: "Salut.", mime: "audio/wav", ms: 500 });
    const wav = new Uint8Array([82, 73, 70, 70, 1, 2, 3]);
    ws.msg(wav.buffer);
    ws.msg({ type: "audio", id: 2, text: "Ça va ?", mime: "audio/wav", ms: 500 });
    ws.msg(new Uint8Array([9]).buffer);
    expect(s.audio.played.map(([id, b]) => [id, Array.from(fromBase64(b))])).toEqual([[1, Array.from(wav)], [2, [9]]]);
    expect(s.state.speaking).toBe(true);
    expect(s.getLines().map((l) => [l.role, l.text])).toEqual([["user", "Bonjour"], ["assistant", "Salut. Ça va ?"]]);
    s.audio.done!(1);
    expect(s.state.speaking).toBe(true);
    s.audio.done!(2);
    expect(s.state.speaking).toBe(false);
    expect(ws.json().filter((m) => m.type === "played")).toEqual([{ type: "played", id: 1 }, { type: "played", id: 2 }]);
  });

  it("ducks the bot when the user speaks over it, stops on barge-in, and interrupts on demand", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.msg({ type: "ready", stt: "a", tts: "b" });
    ws.msg({ type: "audio", id: 1, text: "Long", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([1]).buffer);
    for (let i = 0; i < 4; i++) s.audio.pcm!(toBase64(new Uint8Array(640)), 0.2);
    expect(s.audio.volume).toBe(0.15);
    ws.msg({ type: "barge_in" });
    expect(s.audio.stops).toBe(1);
    expect(s.audio.volume).toBe(1);
    expect(s.getLines()[0].cut).toBe(true);
    s.call.bargeIn();
    expect(ws.json().some((m) => m.type === "interrupt")).toBe(true);
  });

  it("does not play nor show speech for a sentence sent before the server read the Interrupt button, once per interruption", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.msg({ type: "ready", stt: "a", tts: "b" });
    ws.msg({ type: "audio", id: 1, text: "Long", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([1]).buffer);
    s.call.bargeIn();
    s.call.bargeIn();
    expect(s.state.speaking).toBe(false);
    // Already on its way when the server read the first « interrupt »: stale.
    ws.msg({ type: "audio", id: 2, text: "Suite", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([2]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([1]);
    expect(s.state.speaking).toBe(false);
    ws.msg({ type: "barge_in" });
    ws.msg({ type: "audio", id: 3, text: "Encore", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([3]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([1]);
    ws.msg({ type: "barge_in" });
    // Both interruptions confirmed: the next reply plays.
    ws.msg({ type: "audio", id: 4, text: "Réponse", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([4]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([1, 4]);
    expect(s.getLines().map((l) => l.text).join(" ")).not.toMatch(/Suite|Encore/);
    expect(s.state.speaking).toBe(true);
    // A cut by the user's voice (no « interrupt » sent) does not hold back the next reply.
    ws.msg({ type: "barge_in" });
    ws.msg({ type: "audio", id: 5, text: "Oui", mime: "audio/wav", ms: 900 });
    ws.msg(new Uint8Array([5]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([1, 4, 5]);
  });

  it("a reconnected call is not held back by an interruption the old connection never confirmed", () => {
    const s = serverSetup();
    s.call.start();
    s.sockets[0].open();
    s.sockets[0].msg({ type: "ready", stt: "a", tts: "b" });
    s.call.bargeIn();
    s.sockets[0].drop(1006);
    s.timers.shift()!();
    const ws = s.sockets[1];
    ws.open();
    ws.msg({ type: "ready", stt: "a", tts: "b" });
    ws.msg({ type: "audio", id: 1, text: "Salut", mime: "audio/wav", ms: 500 });
    ws.msg(new Uint8Array([7]).buffer);
    expect(s.audio.played.map(([id]) => id)).toEqual([1]);
    expect(s.state.speaking).toBe(true);
  });

  it("sends nothing while muted, and tells the server", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    s.setMuted(true);
    s.call.mute(true);
    s.audio.pcm!(toBase64(new Uint8Array(640)), 0.5);
    expect(ws.sent.some((x) => x instanceof ArrayBuffer)).toBe(false);
    expect(ws.json()).toContainEqual({ type: "mute", on: true });
  });

  it("reconnects a dropped call, then gives up after five tries", () => {
    const s = serverSetup();
    s.call.start();
    s.sockets[0].open();
    s.sockets[0].msg({ type: "ready", stt: "a", tts: "b" });
    s.sockets[0].drop(1006);
    expect(s.state.status).toBe("reconnecting");
    expect(s.timers).toHaveLength(1);
    s.timers[0]();
    expect(s.sockets).toHaveLength(2);
    s.sockets[1].open();
    expect(s.sockets[1].json()[0].type).toBe("hello");
    s.sockets[1].msg({ type: "ready", stt: "a", tts: "b" });
    expect(s.state.status).toBe("live");
    for (let i = 0; i < 6; i++) { s.sockets[s.sockets.length - 1].drop(1006); s.timers[s.timers.length - 1]?.(); }
    expect(s.failures).toEqual(["ended"]);
    expect(s.audio.capturing).toBe(false);
  });

  it("does not retry refusals: no voice service, no session", () => {
    const a = serverSetup();
    a.call.start();
    a.sockets[0].drop(1006, "Expected HTTP 101 response but was '409 Conflict'");
    expect(a.failures).toEqual(["unavailable"]);
    expect(a.timers).toHaveLength(0);
    const b = serverSetup();
    b.call.start();
    b.sockets[0].open();
    b.sockets[0].drop(4409);
    expect(b.failures).toEqual(["unavailable"]);
    const c = serverSetup();
    c.call.start();
    c.sockets[0].drop(1006, "Expected HTTP 101 response but was '401 Unauthorized'");
    expect(c.failures).toEqual(["session"]);
  });

  it("still closes and releases capture if the socket drops while sending bye", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    ws.send = () => { throw new Error("transport closed"); };
    expect(() => s.call.stop()).not.toThrow();
    expect(ws.closedWith).toBe(1000);
    expect(s.audio.capturing).toBe(false);
    expect(s.audio.pcm).toBeNull();
    ws.drop();
    expect(s.timers).toHaveLength(0);
  });

  it("hangs up with bye and a normal close", () => {
    const s = serverSetup();
    s.call.start();
    const ws = s.sockets[0];
    ws.open();
    s.call.stop();
    expect(ws.json().pop()).toEqual({ type: "bye" });
    expect(ws.closedWith).toBe(1000);
    expect(s.audio.capturing).toBe(false);
    expect(s.audio.pcm).toBeNull();
    ws.drop(1000);
    expect(s.failures).toEqual([]);
  });
});

describe("native voice availability", () => {
  it("preserves Android and refuses missing or unsupported platform modules", () => {
    expect(voiceCallAvailable("android", {})).toBe(true);
    expect(voiceCallAvailable("android", null)).toBe(false);
    expect(voiceCallAvailable("web", { iosPreviewEnabled: true, requestMicrophonePermission() {} })).toBe(false);
  });

  it("requires both the native iOS qualification flag and its microphone adapter", () => {
    expect(voiceCallAvailable("ios", {})).toBe(false);
    expect(voiceCallAvailable("ios", { requestMicrophonePermission() {} })).toBe(false);
    expect(voiceCallAvailable("ios", { iosPreviewEnabled: true })).toBe(false);
    expect(voiceCallAvailable("ios", { iosPreviewEnabled: false, requestMicrophonePermission() {} })).toBe(false);
    expect(voiceCallAvailable("ios", { iosPreviewEnabled: true, requestMicrophonePermission() {} })).toBe(true);
  });
});

function row(seq: number, role: "user" | "assistant", text: string, streaming = false): Row {
  return { botId: "b", generation: 1, seq, rev: seq, createdAt: seq, body: { kind: "message", role, text, streaming } } as Row;
}

function deviceSetup(over: Partial<DeviceCallDeps> = {}) {
  let thread: Thread = { generation: 1, rows: [row(1, "assistant", "old reply")], loaded: true, loading: false, loadingEarlier: false, hasMore: false, error: null };
  const listeners = new Set<() => void>();
  const state: CallPatch = {};
  let lines: CallLine[] = [];
  const sent: string[] = [];
  const said: [string, string][] = [];
  const ended: { id: string; transcript: unknown }[] = [];
  const failures: string[] = [];
  const timers: (() => void)[] = [];
  let speech: ((type: string, text: string | null, code: number | null) => void) | null = null;
  let tts: ((type: string, id: string) => void) | null = null;
  let listens = 0;
  let stops = 0;
  let muted = false;
  let seq = 1;
  const deps: DeviceCallDeps = {
    speech: {
      listen: () => { listens++; }, stopListening: () => { stops++; },
      speak: (id, text) => { said.push([id, text]); }, stopSpeaking: () => undefined,
      onSpeech: (fn) => { speech = fn; return () => { speech = null; }; },
      onTts: (fn) => { tts = fn; return () => { tts = null; }; },
    },
    lang: "fr-FR", rate: 1,
    patch: (p) => Object.assign(state, p),
    lines: (fn) => { lines = fn(lines); },
    getLines: () => lines,
    toast: () => undefined,
    failed: (r) => failures.push(r),
    muted: () => muted,
    sendMessage: async (text) => { sent.push(text); const r = row(++seq, "user", text); thread = { ...thread, rows: [...thread.rows, r] }; return r; },
    thread: () => thread,
    subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
    startRecord: async () => "call1",
    endRecord: async (id, transcript) => { ended.push({ id, transcript }); },
    sendFailed: () => undefined,
    setTimer: (fn) => { timers.push(fn); return timers.length; },
    clearTimer: () => undefined,
    ...over,
  };
  const push = (r: Row) => { thread = { ...thread, rows: [...thread.rows.filter((x) => x.seq !== r.seq), r] }; listeners.forEach((l) => l()); };
  return {
    call: new DeviceCall(deps), state, sent, said, ended, failures, timers, push,
    speech: (t: string, x: string | null = null, c: number | null = null) => speech!(t, x, c),
    tts: (t: string, id: string) => tts!(t, id),
    listens: () => listens, stops: () => stops, lines: () => lines, setMuted: (m: boolean) => { muted = m; }, nextSeq: () => ++seq,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("device voice call (the phone's own speech, like the web's browser mode)", () => {
  it("drops delayed recognition after mute and suppresses speech during an interruption", async () => {
    const d = deviceSetup();
    d.call.start();
    d.speech("final", "Bonjour");
    await flush();
    d.timers.pop()!();
    d.speech("start");
    d.speech("partial", "ignoré");
    d.setMuted(true);
    d.call.mute(true);
    d.call.bargeIn(true);
    d.speech("final", "ignoré");
    d.push(row(d.nextSeq(), "assistant", "ignoré"));
    expect(d.state.hearing).toBe(false);
    expect(d.lines().map((l) => l.text)).toEqual(["Bonjour"]);
    expect(d.sent).toEqual(["Bonjour"]);
    expect(d.said).toEqual([]);
    d.setMuted(false);
    d.call.mute(false);
    d.push(row(d.nextSeq(), "assistant", "repris"));
    expect(d.said.map(([, text]) => text)).toEqual(["repris"]);
  });

  it.each(["done", "error"])("ignores a delayed Android TTS %s from the previous call", async (event) => {
    const first = deviceSetup();
    first.call.start();
    first.speech("final", "Bonjour");
    await flush();
    first.push(row(first.nextSeq(), "assistant", "Premier appel"));
    first.call.stop();
    const next = deviceSetup();
    next.call.start();
    next.speech("final", "Bonjour");
    await flush();
    next.push(row(next.nextSeq(), "assistant", "Deuxième appel"));
    const before = next.listens();
    next.tts(event, first.said[0][0]);
    expect(next.state.speaking).toBe(true);
    expect(next.listens()).toBe(before);
    next.tts("done", next.said[0][0]);
    expect(next.state.speaking).toBe(false);
    expect(next.listens()).toBe(before + 1);
    next.call.stop();
  });

  it("snapshots captions at hang-up even when record creation is delayed", async () => {
    let captions = withFinal([], "user", "premier appel");
    const d = deviceSetup({ getLines: () => captions });
    d.call.start();
    d.call.stop();
    captions = withFinal([], "user", "appel suivant");
    await flush();
    expect(d.ended).toEqual([{ id: "call1", transcript: [{ role: "user", text: "premier appel" }] }]);
  });

  it("does not surface a delayed send failure in the next call", async () => {
    const sendFailed = jest.fn();
    const d = deviceSetup({ sendFailed, sendMessage: async () => { throw new Error("offline"); } });
    d.call.start();
    d.speech("final", "Bonjour");
    d.call.stop();
    await flush();
    expect(sendFailed).not.toHaveBeenCalled();
  });

  it("sends each utterance as a voice message and reads only the new finished replies, without listening meanwhile", async () => {
    const d = deviceSetup();
    d.call.start();
    expect(d.listens()).toBe(1);
    expect(d.state.status).toBe("live");
    d.speech("partial", "Quel");
    expect(d.lines()).toMatchObject([{ text: "Quel", final: false }]);
    d.speech("final", "Quel temps fait-il ?");
    await flush();
    expect(d.sent).toEqual(["Quel temps fait-il ?"]);
    d.push(row(3, "assistant", "Il fait **beau**", true));
    expect(d.said).toEqual([]);
    d.push(row(3, "assistant", "Il fait **beau** : voir https://meteo.fr"));
    expect(d.said.map((x) => x[1])).toEqual(["Il fait beau : voir lien"]);
    expect(d.state.speaking).toBe(true);
    // The restart planned after the utterance must not listen while the bot talks.
    d.timers.forEach((t) => t());
    const before = d.listens();
    d.tts("done", d.said[0][0]);
    expect(d.state.speaking).toBe(false);
    expect(d.listens()).toBe(before + 1);
    expect(d.lines().map((l) => [l.role, l.text])).toEqual([["user", "Quel temps fait-il ?"], ["assistant", "Il fait beau : voir lien"]]);
  });

  it("keeps listening after silence, stops for a missing permission, gives up after repeated failures", () => {
    const a = deviceSetup();
    a.call.start();
    a.speech("error", null, 7);
    a.timers.pop()!();
    expect(a.listens()).toBe(2);
    a.speech("error", null, 9);
    expect(a.failures).toEqual(["micBlocked"]);
    const b = deviceSetup();
    b.call.start();
    for (let i = 0; i < 7; i++) { b.speech("error", null, 2); b.timers.pop()?.(); }
    expect(b.failures).toEqual(["noSpeech"]);
  });

  it("mutes, barges in, and closes the call record with the captions", async () => {
    const d = deviceSetup();
    d.call.start();
    await flush();
    d.setMuted(true);
    d.call.mute(true);
    expect(d.stops()).toBe(1);
    d.setMuted(false);
    d.call.mute(false);
    d.speech("final", "Raconte");
    await flush();
    d.push(row(d.nextSeq(), "assistant", "Il était une fois."));
    d.push(row(d.nextSeq(), "assistant", "La suite."));
    expect(d.said).toHaveLength(1);
    d.call.bargeIn();
    expect(d.said).toHaveLength(1);
    expect(d.state.speaking).toBe(false);
    d.call.stop();
    await flush();
    expect(d.ended).toEqual([{ id: "call1", transcript: [{ role: "user", text: "Raconte" }, { role: "assistant", text: "Il était une fois." }] }]);
  });
});

describe("call text helpers", () => {
  it("speaks words only", () => {
    expect(speakable("# Titre\n- un `x`\n```js\ncode\n```\n[site](https://a.b)")).toBe("Titre un x (code non lu) site");
  });
  it("picks the recognition language", () => {
    expect(recognitionLang({ name: "", rate: 1, lang: "en-GB" }, "fr")).toBe("en-GB");
    expect(recognitionLang({ name: "", rate: 1, lang: "auto" }, "fr")).toBe("fr-FR");
    expect(recognitionLang(undefined, "en")).toBe("en-US");
  });
  it("builds captions like the web", () => {
    let l: CallLine[] = [];
    l = withPartial(l, "bon");
    l = withFinal(l, "user", "bonjour");
    l = withAssistantSentence(l, "Salut.");
    l = withAssistantSentence(l, "Ça va ?");
    l = cutLast(l);
    l = withAssistantSentence(l, "Oui ?");
    expect(l.map((x) => [x.role, x.text, !!x.cut])).toEqual([["user", "bonjour", false], ["assistant", "Salut. Ça va ?", true], ["assistant", "Oui ?", false]]);
    expect(transcriptOf([...l, { id: 99, role: "user", text: "par", final: false }])).toHaveLength(3);
  });
  it("reads refused handshakes and the retry schedule", () => {
    expect(handshakeStatus("Expected HTTP 101 response but was '409 Conflict'")).toBe(409);
    expect(handshakeStatus("Expected HTTP 101 response but was '401 Unauthorized'")).toBe(401);
    expect(handshakeStatus("Failed to connect to /10.0.2.2:8799")).toBeNull();
    expect(handshakeStatus(undefined)).toBeNull();
    expect([0, 1, 2, 3, 4, 5].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 15000, null]);
  });
});
