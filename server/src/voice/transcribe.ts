import type { Context, Hono } from "hono";
import { RateWindow } from "../hardening.js";
import { clip, type UserRecord } from "../store.js";
import { tr } from "../i18n.js";
import { botAccess } from "../workspaces.js";
import { sttFor } from "./providers.js";

/**
 * One-shot dictation: `POST /api/voice/transcribe[?bot=<id>&lang=fr-FR]`, body = one WAV recording (16 kHz, 16-bit PCM,
 * mono — what the app makes from its microphone recording, web/src/lib/dictation.ts) → `{ text }`.
 *
 * Used by the composer's microphone when the browser has no speech recognition of its own or when it fails (iOS Safari,
 * Firefox, Brave, many Android web views answer "network" / "service-not-allowed"). The transcription goes through the
 * configured speech-to-text (whisper.cpp, OpenAI, Fish Audio: providers.sttFor), so it is metered like every other voice
 * use (Fish Audio's price written to the account's usage, the operator's OpenAI key metered in hosted mode).
 *
 * Whose services: with `bot`, that bot's owner's (as in a call; the caller must be allowed to talk to it — 404 when they
 * cannot see it, 403 when their role does not allow talking); without it, the caller's own. Behind the session, the
 * same-site Origin check and the e-mail gate like every /api route (routes.ts).
 *
 * Limits: 60 s of audio at most (≈ 1.9 MB), 0.25 s at least; 12 clips a minute and 120 an hour per caller, 60 a minute on
 * one account's services, 2 at a time per caller; the transcription itself gives up after 45 s.
 */

export const TRANSCRIBE_SAMPLE_RATE = 16000;
export const TRANSCRIBE_MAX_SECONDS = 60;
const MIN_SECONDS = 0.25;
/** 60 s of 16 kHz 16-bit mono, plus room for the header and a few extra chunks. */
export const TRANSCRIBE_MAX_BYTES = TRANSCRIBE_SAMPLE_RATE * 2 * TRANSCRIBE_MAX_SECONDS + 4096;
const STT_TIMEOUT_MS = 45_000;

export const transcribeLimits = {
  perMinute: new RateWindow(12, 60_000),
  perHour: new RateWindow(120, 60 * 60_000),
  perOwner: new RateWindow(60, 60_000),
};
const inFlight = new Map<string, number>();

/** The PCM layout and length of a WAV file, or a reason it is not one this route accepts. */
export function inspectWav(buf: Buffer): { ok: true; seconds: number } | { ok: false; reason: string } {
  if (buf.length < 44 || buf.toString("latin1", 0, 4) !== "RIFF" || buf.toString("latin1", 8, 12) !== "WAVE") return { ok: false, reason: "not a WAV file" };
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let at = 12;
  while (at + 8 <= buf.length) {
    const id = buf.toString("latin1", at, at + 4);
    const size = buf.readUInt32LE(at + 4);
    const body = at + 8;
    if (id === "fmt " && size >= 16 && body + 16 <= buf.length) {
      fmt = { format: buf.readUInt16LE(body), channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    } else if (id === "data") {
      if (!fmt) return { ok: false, reason: "no format chunk" };
      if (fmt.format !== 1 || fmt.channels !== 1 || fmt.bits !== 16 || fmt.rate !== TRANSCRIBE_SAMPLE_RATE) return { ok: false, reason: "16 kHz 16-bit mono PCM only" };
      const bytes = Math.min(size, buf.length - body);
      return { ok: true, seconds: bytes / (TRANSCRIBE_SAMPLE_RATE * 2) };
    }
    at = body + size + (size % 2);
  }
  return { ok: false, reason: "no audio data" };
}

/** Reads the request body, stopping as soon as it is over `max` bytes (null then). */
async function readCapped(c: Context, max: number, signal?: AbortSignal): Promise<Buffer | null> {
  const stream = c.req.raw.body;
  if (!stream) return Buffer.alloc(0);
  const reader = stream.getReader();
  const parts: Buffer[] = [];
  let total = 0;
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  signal?.addEventListener("abort", cancel, { once: true });
  try {
    signal?.throwIfAborted();
    for (;;) {
      const { done, value } = await reader.read();
      signal?.throwIfAborted();
      if (done) break;
      total += value.byteLength;
      if (total > max) { cancel(); return null; }
      parts.push(Buffer.from(value));
    }
    return Buffer.concat(parts);
  } finally {
    signal?.removeEventListener("abort", cancel);
    reader.releaseLock();
  }
}

type Env = { Variables: { user: UserRecord } };

export function registerTranscribeRoute(api: Hono<Env>) {
  api.post("/voice/transcribe", async (c) => {
    const user = c.get("user");
    const say = (en: string) => tr(user.locale, en);
    const no = (status: 400 | 403 | 404 | 409 | 413 | 415 | 429 | 502, en: string, code: string) => c.json({ error: say(en), code }, status);

    // Whose speech services: the bot's owner's (talk right needed), else the caller's own.
    let owner = user.id;
    const botId = c.req.query("bot");
    if (botId) {
      const a = botAccess(user.id, botId);
      if (!a) return no(404, "That bot does not exist.", "not_found");
      if (!a.canTalk) return no(403, "Your role in this workspace does not allow that.", "forbidden");
      owner = a.bot.userId;
    }
    const type = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!["audio/wav", "audio/wave", "audio/x-wav"].includes(type)) return no(415, "Send the recording as a WAV file (16 kHz mono).", "bad_format");
    if (Number(c.req.header("content-length") ?? 0) > TRANSCRIBE_MAX_BYTES) return no(413, "This recording is too long (one minute at most).", "too_long");
    if (transcribeLimits.perMinute.over(user.id) || transcribeLimits.perHour.over(user.id) || transcribeLimits.perOwner.over(owner))
      return no(429, "Too many dictations. Wait a minute and try again.", "rate_limited");
    if ((inFlight.get(user.id) ?? 0) >= 2) return no(429, "Too many dictations. Wait a minute and try again.", "rate_limited");

    const stt = sttFor(owner, c.req.query("lang") || user.locale, botId);
    if (!stt) return no(409, "Speech recognition is not set up on the server. Turn it on in Settings → Voice.", "no_stt");

    inFlight.set(user.id, (inFlight.get(user.id) ?? 0) + 1);
    try {
      const wav = await readCapped(c, TRANSCRIBE_MAX_BYTES);
      if (!wav) return no(413, "This recording is too long (one minute at most).", "too_long");
      const w = inspectWav(wav);
      if (!w.ok) return no(415, "Send the recording as a WAV file (16 kHz mono).", "bad_format");
      if (w.seconds > TRANSCRIBE_MAX_SECONDS + 0.5) return no(413, "This recording is too long (one minute at most).", "too_long");
      if (w.seconds < MIN_SECONDS) return c.json({ text: "" });
      try {
        const text = await stt(wav, AbortSignal.timeout(STT_TIMEOUT_MS));
        return c.json({ text: clip(text.trim(), 20_000) });
      } catch (e) {
        return c.json({ error: say("The speech recognition service did not answer. Try again in a moment."), code: "stt_failed", detail: clip((e as Error).message, 200) }, 502);
      }
    } finally {
      const n = (inFlight.get(user.id) ?? 1) - 1;
      if (n <= 0) inFlight.delete(user.id); else inFlight.set(user.id, n);
    }
  });
}

/**
 * Isolated windowed dictation: each request provides an independent bounded WAV
 * window. The client owns transcript assembly; the server does not retain
 * audio/segments, persist a draft, or submit messages. This is not streaming ASR.
 */
const MAX_WINDOW_SECONDS = 60;
const WINDOW_BYTES = TRANSCRIBE_SAMPLE_RATE * 2 * MAX_WINDOW_SECONDS + 44;
// These are operator declarations for the model installed, not proof by device.
function dictationLanguages() {
  return [...new Set((process.env.SKLUBOT_DICTATION_LANGUAGES ?? "").split(",").map(x => x.trim().toLowerCase())
    .filter(x => x === "auto" || /^[a-z]{2}$/.test(x)))];
}

function dictationLanguage(tag: string | undefined) {
  if (!tag || tag.length > 35) return null;
  const languages = dictationLanguages();
  if (tag === "auto") return languages.includes(tag) ? tag : null;
  try {
    const locale = new Intl.Locale(tag);
    return languages.includes(locale.language) ? locale.toString() : null;
  } catch { return null; }
}

export function registerWindowedDictationRoute(api: Hono<Env>) {
  const minute = new RateWindow(30, 60_000);
  const hour = new RateWindow(240, 60 * 60_000);
  const ownerMinute = new RateWindow(60, 60_000);
  const active = new Set<string>();
  let totalActive = 0;
  const scope = (c: Context<Env>) => {
    const user = c.get("user");
    const botId = c.req.query("bot");
    if (!botId) return { user, owner: user.id, botId };
    const a = botAccess(user.id, botId);
    if (!a || !a.canTalk) return null;
    return { user, owner: a.bot.userId, botId };
  };
  const error = (c: Context<Env>, status: 400 | 404 | 409 | 413 | 415 | 429 | 502, code: string, message: string) =>
    c.json({ code, error: tr(c.get("user").locale, message) }, status);
  api.get("/voice/dictation", (c) => {
    c.header("Cache-Control", "no-store");
    const access = scope(c);
    if (!access) return error(c, 404, "not_found", "That bot does not exist.");
    const language = dictationLanguage(c.req.query("lang") || "auto");
    const available = !!language && !!sttFor(access.owner, language, access.botId, "windowed-dictation");
    return c.json({ available, mode: "windowed", sampleRate: TRANSCRIBE_SAMPLE_RATE, maxWindowSeconds: MAX_WINDOW_SECONDS,
      language, languages: dictationLanguages(), validatedLanguages: [], ...(available ? {} : { reason: language ? "unavailable" : "unsupported_language" }) });
  });
  api.post("/voice/dictation", async (c) => {
    c.header("Cache-Control", "no-store");
    const access = scope(c);
    if (!access) return error(c, 404, "not_found", "That bot does not exist.");
    const { user, owner, botId } = access;
    const language = dictationLanguage(c.req.query("lang") || "auto");
    const sessionId = c.req.query("sessionId") ?? "";
    const segmentRaw = c.req.query("segment") ?? "";
    const revisionRaw = c.req.query("revision") ?? "";
    const finalRaw = c.req.query("final");
    if (!language) return error(c, 400, "unsupported_language", "This speech recognition language is not available.");
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(sessionId) || !/^\d{1,4}$/.test(segmentRaw) || Number(segmentRaw) >= 1024 ||
        !/^\d{1,4}$/.test(revisionRaw) || (finalRaw !== "0" && finalRaw !== "1"))
      return error(c, 400, "bad_segment", "This dictation segment is invalid.");
    const segment = Number(segmentRaw), revision = Number(revisionRaw), final = finalRaw === "1";
    const type = (c.req.header("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "audio/wav") return error(c, 415, "bad_format", "Send the recording as a WAV file (16 kHz mono).");
    if (Number(c.req.header("content-length") ?? 0) > WINDOW_BYTES) return error(c, 413, "too_long", "This dictation segment is too long.");
    const stt = sttFor(owner, language, botId, "windowed-dictation");
    if (!stt) return error(c, 409, "no_stt", "Speech recognition is not set up on the server. Turn it on in Settings → Voice.");
    // One window at a time per account, with a server-level bound on concurrent work.
    if (active.has(user.id) || totalActive >= 8 || minute.over(user.id) || hour.over(user.id) || ownerMinute.over(owner))
      return error(c, 429, "rate_limited", "Too many dictations. Wait a minute and try again.");
    active.add(user.id);
    totalActive++;
    try {
      const wav = await readCapped(c, WINDOW_BYTES, AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(15_000)]));
      if (!wav) return error(c, 413, "too_long", "This dictation segment is too long.");
      const info = inspectWav(wav);
      if (!info.ok || wav.toString("latin1", 8, 16) !== "WAVEfmt " || wav.readUInt32LE(16) !== 16 ||
          wav.toString("latin1", 36, 40) !== "data" || wav.length % 2 !== 0 ||
          wav.readUInt32LE(4) !== wav.length - 8 || wav.readUInt32LE(40) !== wav.length - 44 ||
          wav.readUInt32LE(28) !== TRANSCRIBE_SAMPLE_RATE * 2 || wav.readUInt16LE(32) !== 2)
        return error(c, 415, "bad_format", "Send the recording as a WAV file (16 kHz mono).");
      if (info.seconds > MAX_WINDOW_SECONDS) return error(c, 413, "too_long", "This dictation segment is too long.");
      // Do not infer on continuous digital silence, nor on an empty final marker.
      const silence = wav.subarray(44).every(b => b === 0);
      const text = info.seconds === 0 || silence ? "" : await stt(wav, AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(STT_TIMEOUT_MS)]));
      return c.json({ sessionId, segment, revision, final, text: clip(text.trim(), 20_000) });
    } catch {
      return error(c, 502, "stt_failed", "The speech recognition service did not answer. Try again in a moment.");
    } finally {
      active.delete(user.id);
      totalActive--;
    }
  });
}
