/**
 * The composer's microphone. Two ways to turn speech into text (the choice: dictationPlan.ts):
 *  - the browser's own recognition (Web Speech API), as before;
 *  - recording the microphone (MediaRecorder: WebM/Opus on Chrome, Firefox and Android, MP4/AAC on Safari and iOS),
 *    decoding it here with Web Audio into a 16 kHz mono WAV, and sending it to the server's speech-to-text
 *    (POST /api/voice/transcribe, server/src/voice/transcribe.ts). Used first when the bot's owner has server voice,
 *    and automatically when the browser has no recognition or its recognition fails ("network" on Brave and many
 *    Android web views, "service-not-allowed" on iOS…). Without either, the user is told where to turn it on.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { api, apiBlob, enc, errText } from "../api";
import { t } from "../i18n";
import type { VoiceStatus } from "../types";
import { canRecognize, createRecognition, micErrorText, type Recognition } from "./speech";
import { DictationSilence, dictationRoute, encodeWav, fallbackError, MAX_RECORD_MS, pickRecorderType, toMono16k } from "./dictationPlan";
import { useDictationPrefs } from "./dictationPrefs";

type AudioCtor = typeof AudioContext;
const audioCtor = (): AudioCtor | null => (typeof window === "undefined" ? null : window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext ?? null);

/** The browser can record the microphone and decode the recording. */
export function canRecord(): boolean {
  return typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined" && !!audioCtor();
}

/** What the bot owner's server offers (GET /bots/:id/voice), kept a minute per bot. */
const statusCache = new Map<string, { at: number; status: Promise<VoiceStatus | null> }>();
export function botVoiceStatus(botId: string): Promise<VoiceStatus | null> {
  const hit = statusCache.get(botId);
  if (hit && Date.now() - hit.at < 60_000) return hit.status;
  // A failed request is not kept: the next tap asks again instead of saying « unavailable » for a minute.
  const status = api<{ status: VoiceStatus }>("GET", `/bots/${enc(botId)}/voice`).then((r) => r.status, () => {
    if (statusCache.get(botId)?.status === status) statusCache.delete(botId);
    return null;
  });
  statusCache.set(botId, { at: Date.now(), status });
  return status;
}

/** Après un accord Ollobu donné à l'écran, le statut en cache ne doit pas redemander. */
export function clearBotVoiceStatus(botId: string): void { statusCache.delete(botId); }

/** The browser's recognition failed in a way recording gets around: remembered for the rest of the visit. */
let browserBroken = false;

class MicError extends Error {}
function micProblem(e: unknown): MicError {
  const name = (e as { name?: string })?.name ?? "";
  return new MicError(name === "NotAllowedError" || name === "SecurityError" ? t("mic.blocked") : name === "NotFoundError" || name === "OverconstrainedError" ? t("mic.none") : t("composer.micFailed"));
}

interface Clip { stop(): Promise<Blob>; cancel(): void; level(): number; rotate(): Promise<Blob> }
async function startClip(): Promise<Clip> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  } catch (e) {
    throw micProblem(e);
  }
  const type = pickRecorderType((x) => (typeof MediaRecorder.isTypeSupported === "function" ? MediaRecorder.isTypeSupported(x) : false));
  const release = () => stream.getTracks().forEach((tr) => tr.stop());
  // The microphone level, for the pauses and the silence that ends the dictation (never recorded or sent).
  const Ctor = audioCtor();
  const ctx = Ctor ? new Ctor() : null;
  const analyser = ctx?.createAnalyser() ?? null;
  if (ctx && analyser) { analyser.fftSize = 2048; ctx.createMediaStreamSource(stream).connect(analyser); }
  // Created after the microphone prompt: some browsers start it suspended, and a suspended one reads silence forever.
  if (ctx?.state === "suspended") void ctx.resume().catch(() => undefined);
  const buf = new Float32Array(2048);
  const level = () => {
    // No level (no Web Audio, or the browser keeps it suspended): no pause is ever detected, the button still stops.
    if (!analyser || ctx?.state !== "running") return 1;
    analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
    return Math.sqrt(sum / buf.length);
  };
  // One recorder per piece: each piece is a whole file the server can decode on its own.
  const open = () => {
    let rec: MediaRecorder;
    try {
      rec = type ? new MediaRecorder(stream, { mimeType: type }) : new MediaRecorder(stream);
    } catch {
      throw new MicError(t("composer.micFailed"));
    }
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.start(1000);
    const done = () => new Promise<Blob>((resolve) => {
      rec.onstop = () => resolve(new Blob(chunks, { type: rec.mimeType || type || "audio/webm" }));
      if (rec.state === "inactive") rec.onstop(new Event("stop")); else rec.stop();
    });
    return { rec, done };
  };
  let cur: ReturnType<typeof open>;
  try { cur = open(); } catch (e) { release(); void ctx?.close().catch(() => undefined); throw e; }
  const closeAll = () => { release(); void ctx?.close().catch(() => undefined); };
  return {
    level,
    rotate: async () => { const prev = cur; cur = open(); return prev.done(); },
    stop: async () => { const b = await cur.done(); closeAll(); return b; },
    cancel: () => { cur.rec.onstop = null; try { if (cur.rec.state !== "inactive") cur.rec.stop(); } catch { /* already stopped */ } closeAll(); },
  };
}

/** Any recording the browser made → a 16 kHz mono 16-bit WAV, what the server's speech-to-text takes. */
export async function recordingToWav(blob: Blob): Promise<Blob> {
  const Ctor = audioCtor();
  if (!Ctor) throw new MicError(t("mic.unavailable"));
  const ctx = new Ctor();
  try {
    const audio = await ctx.decodeAudioData(await blob.arrayBuffer());
    const channels = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i));
    return new Blob([encodeWav(toMono16k(channels, audio.sampleRate)) as Uint8Array<ArrayBuffer>], { type: "audio/wav" });
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

export async function transcribeRecording(botId: string, lang: string, blob: Blob): Promise<string> {
  const wav = await recordingToWav(blob);
  const r = await apiBlob<{ text: string }>(`/voice/transcribe?bot=${enc(botId)}&lang=${enc(lang)}`, wav);
  return (r.text ?? "").trim();
}

export type DictationState = "idle" | "recording" | "transcribing";

/** A whole dictation may last this long (pieces of under a minute each); the recorder then stops itself. */
const MAX_DICTATION_MS = 10 * 60_000;
const TICK_MS = 100;

/**
 * Mode dictée for the composer. The words arrive while the user talks: `onText(text, partial)` — a `partial` text is the
 * browser's running guess for the current phrase (replaced by the next call), a final one is kept. On the server way,
 * each piece cut at a pause is transcribed once and arrives as final text. A long silence (Settings, ~2 s) or the
 * button ends it; `onDone(heard)` then lets the composer send by itself when the user turned that on. `onUnavailable`:
 * neither way works here (the composer shows the message with a button to Settings → Voice).
 */
export function useDictation(botId: string, lang: string, onText: (text: string, partial?: boolean) => void, onError: (message: string) => void, onUnavailable: () => void, onDone?: (heard: boolean) => void, onConsentNeeded?: () => void) {
  const [state, setState] = useState<DictationState>("idle");
  const rec = useRef<Recognition | null>(null);
  const clip = useRef<Clip | null>(null);
  const starting = useRef<{ stopAsked: boolean; cancelled: boolean } | null>(null);
  const finals = useRef("");
  /** Browser way: when the last words arrived (it gives no sound level; the wave follows the words instead). */
  const wordsAt = useRef(0);
  const cancelled = useRef(false);
  const switching = useRef(false);
  const browserStopped = useRef(false);
  const autoStop = useRef(0);
  const status = useRef<VoiceStatus | null>(null);
  const cb = useRef({ onText, onError, onUnavailable, onDone, onConsentNeeded });
  useEffect(() => {
    cb.current = { onText, onError, onUnavailable, onDone, onConsentNeeded };
  });
  const generation = useRef(0); // invalidates all callbacks from an abandoned draft or previous conversation
  const queue = useRef<Promise<boolean>>(Promise.resolve(false));
  const ticker = useRef(0);
  const lastResult = useRef(0);
  useEffect(() => {
    status.current = null;
    let dead = false;
    void botVoiceStatus(botId).then((s) => { if (!dead) status.current = s; });
    return () => { dead = true; };
  }, [botId]);

  const route = () => dictationRoute({
    serverMode: status.current?.mode === "server",
    serverDictation: !!status.current?.dictation,
    browser: canRecognize(),
    recorder: canRecord(),
    browserFailed: browserBroken,
  });

  /** Transcribe one piece after the ones before it, so the words always arrive in the order they were said. */
  const enqueue = useCallback((piece: Promise<Blob>) => {
    const token = generation.current;
    queue.current = queue.current.then(async (heard) => {
      try {
        const blob = await piece;
        if (token !== generation.current) return false;
        const text = await transcribeRecording(botId, lang, blob);
        if (token !== generation.current) return false;
        if (text) { cb.current.onText(text); return true; }
      } catch (e) {
        if (token === generation.current) cb.current.onError(errText(e));
      }
      return heard;
    });
  }, [botId, lang]);

  const finishClip = useCallback(async () => {
    const c = clip.current;
    if (!c) return;
    const token = generation.current;
    clip.current = null;
    window.clearTimeout(autoStop.current);
    window.clearInterval(ticker.current);
    setState("transcribing");
    enqueue(c.stop());
    const heard = await queue.current;
    if (token !== generation.current) return;
    queue.current = Promise.resolve(false);
    setState("idle");
    cb.current.onDone?.(heard);
  }, [enqueue]);

  const startServer = useCallback(async () => {
    const token = generation.current;
    const pending = { stopAsked: false, cancelled: false };
    starting.current = pending;
    setState("recording");
    try {
      const c = await startClip();
      if (starting.current !== pending || token !== generation.current || pending.cancelled) { c.cancel(); return; }
      starting.current = null;
      clip.current = c;
      queue.current = Promise.resolve(false);
      autoStop.current = window.setTimeout(() => void finishClip(), MAX_DICTATION_MS);
      const silence = new DictationSilence(useDictationPrefs.getState().silenceMs);
      let rotating = false;
      ticker.current = window.setInterval(() => {
        if (clip.current !== c || rotating) return;
        const step = silence.push(c.level(), TICK_MS);
        // A piece close to the server's one-minute limit is cut even without a pause.
        if (step === "stop") { void finishClip(); return; }
        if (step === "cut" || silence.segmentMs >= MAX_RECORD_MS) {
          silence.cut();
          rotating = true;
          const piece = c.rotate();
          enqueue(piece);
          void piece.finally(() => { rotating = false; });
        }
      }, TICK_MS);
      if (pending.stopAsked) void finishClip();
    } catch (e) {
      if (starting.current !== pending || token !== generation.current) return;
      starting.current = null;
      setState("idle");
      cb.current.onError(e instanceof Error ? e.message : t("composer.micFailed"));
    }
  }, [finishClip, enqueue]);

  const startBrowser = useCallback(() => {
    const token = generation.current;
    const r = createRecognition(lang);
    if (!r) { browserBroken = true; return false; }
    finals.current = "";
    cancelled.current = false;
    switching.current = false;
    browserStopped.current = false;
    r.continuous = true;
    r.interimResults = true;
    lastResult.current = 0;
    r.onresult = (e) => {
      if (token !== generation.current || rec.current !== r || cancelled.current || switching.current) return;
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const said = (res[0]?.transcript ?? "").trim();
        if (res.isFinal) { if (said) { finals.current = `${finals.current} ${said}`.trim(); cb.current.onText(said); } }
        else interim = `${interim} ${said}`.trim();
      }
      if (interim) cb.current.onText(interim, true);
      lastResult.current = Date.now();
      wordsAt.current = Date.now();
    };
    // The silence that ends the dictation: no new word for the chosen time, once the user has said something.
    const stopMs = useDictationPrefs.getState().silenceMs;
    window.clearInterval(ticker.current);
    if (stopMs > 0) ticker.current = window.setInterval(() => {
      if (rec.current !== r || !lastResult.current || Date.now() - lastResult.current < stopMs) return;
      window.clearInterval(ticker.current);
      browserStopped.current = true;
      setState("transcribing");
      try { r.stop(); } catch { /* already stopped */ }
    }, 250);
    r.onerror = (e) => {
      if (token !== generation.current || rec.current !== r || cancelled.current || switching.current) return;
      if (fallbackError(e.error)) {
        // The browser's service cannot work here: record and send the audio to the server instead, or say what to do.
        browserBroken = true;
        switching.current = true;
        if (route() !== "server") cb.current.onUnavailable();
        else if (browserStopped.current || cancelled.current) { if (!cancelled.current) cb.current.onError(t("mic.switched")); }
        else void startServer();
        return;
      }
      const message = micErrorText(e.error);
      if (message) cb.current.onError(message);
    };
    r.onend = () => {
      if (token !== generation.current || rec.current !== r) return;
      rec.current = null;
      if (switching.current) { switching.current = false; if (!clip.current && !starting.current) setState("idle"); return; }
      window.clearInterval(ticker.current);
      setState("idle");
      if (!cancelled.current) cb.current.onDone?.(!!finals.current);
    };
    rec.current = r;
    try {
      r.start();
      setState("recording");
      return true;
    } catch {
      rec.current = null;
      browserBroken = true;
      return false;
    }
  }, [lang, startServer]);

  const start = useCallback(() => {
    if (rec.current || clip.current || starting.current) return;
    // Voix Ollobu configurée mais pas encore consentie : aucun audio ne part avant l'accord explicite à l'écran.
    const needsConsent = (st: VoiceStatus | null) => !!st?.ollobu?.configured && !st.ollobu.consent;
    if (needsConsent(status.current) && cb.current.onConsentNeeded) { cb.current.onConsentNeeded(); return; }
    if (status.current === null && cb.current.onConsentNeeded) {
      const pending = { stopAsked: false, cancelled: false };
      starting.current = pending;
      void botVoiceStatus(botId).then((st) => {
        if (starting.current !== pending) return;
        starting.current = null;
        status.current = st;
        if (pending.cancelled || pending.stopAsked) return;
        if (needsConsent(st)) { cb.current.onConsentNeeded?.(); return; }
        start();
      });
      return;
    }
    const token = ++generation.current;
    const go = () => {
      if (token !== generation.current) return;
      const way = route();
      if (way === "browser" && startBrowser()) return;
      if (route() === "server") { void startServer(); return; }
      cb.current.onUnavailable();
    };
    // Tapped before the server's voice status came back: wait for it rather than say « unavailable » too soon.
    if (status.current === null && route() === "unavailable") {
      const pending = { stopAsked: false, cancelled: false };
      starting.current = pending;
      void botVoiceStatus(botId).then((s) => {
        if (starting.current !== pending || token !== generation.current) return;
        starting.current = null;
        status.current = s;
        if (!pending.cancelled && !pending.stopAsked) go();
      });
      return;
    }
    go();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, startBrowser, startServer]);

  const stop = useCallback(() => {
    if (starting.current) { starting.current.stopAsked = true; return; }
    if (clip.current) { void finishClip(); return; }
    if (!rec.current) return;
    browserStopped.current = true;
    setState("transcribing");
    try {
      rec.current.stop();
    } catch {
      rec.current = null;
      setState("idle");
    }
  }, [finishClip]);

  const cancel = useCallback(() => {
    generation.current++;
    queue.current = Promise.resolve(false);
    if (starting.current) starting.current.cancelled = true;
    starting.current = null;
    window.clearTimeout(autoStop.current);
    window.clearInterval(ticker.current);
    const c = clip.current;
    clip.current = null;
    c?.cancel();
    cancelled.current = true;
    const r = rec.current;
    rec.current = null;
    try { r?.abort(); } catch { /* already stopped */ }
    setState("idle");
  }, []);

  useEffect(() => cancel, [cancel, botId, lang]);
  /** The voice's level now (0 to ~0.1 for speech), for the wave under the text. */
  const level = useCallback(() => {
    const c = clip.current;
    if (c) { const v = c.level(); return v >= 1 ? 0.03 + Math.random() * 0.03 : v; }
    if (!rec.current) return 0;
    const ago = Date.now() - wordsAt.current;
    return ago < 700 ? 0.03 + Math.random() * 0.07 * (1 - ago / 700) : 0.004 * Math.random();
  }, []);
  return { state, start, stop, cancel, level };
}
