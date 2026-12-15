import { guardedFetch } from "../net.js";
import { completeWav } from "./fish.js";
import { collectAudio, pcmWavs } from "./pcmstream.js";

/**
 * ElevenLabs (https://elevenlabs.io) through its OFFICIAL API only, with the account's own API key (a paid ElevenLabs plan
 * includes API credits; the free plan too, within its monthly characters). Nothing of a voice is downloaded or cloned here:
 * a voice is named by its `voice_id` in the account's own ElevenLabs voice list. Every endpoint, header and field below is
 * from ElevenLabs' documentation, read on 2026-12-07 (index https://elevenlabs.io/docs/llms.txt):
 *
 *  - Auth: header `xi-api-key: <key>` on every endpoint.
 *  - Text to speech, streamed: `POST https://api.elevenlabs.io/v1/text-to-speech/{voice_id}/stream?output_format=pcm_24000`,
 *    JSON `{ text, model_id, language_code?, voice_settings?: { speed } }`; the answer is the audio as it is made.
 *    PCM 24 kHz is open to every plan (44.1 kHz needs Pro): it is wrapped as a 16-bit mono WAV here.
 *    https://elevenlabs.io/docs/api-reference/text-to-speech/stream
 *  - Models: eleven_flash_v2_5 (~100 ms, 32 languages, half the price per character: the default for calls),
 *    eleven_v4_turbo (~100 ms, 90+ languages), eleven_multilingual_v2 (29 languages; ignores language_code), eleven_v3.
 *    https://elevenlabs.io/docs/overview/models
 *  - Speech to text: `POST https://api.elevenlabs.io/v1/speech-to-text`, multipart/form-data: `model_id` (scribe_v2,
 *    scribe_v3), `file`, `language_code` (ISO 639-1, absent = detected), `tag_audio_events`, `diarize`. Answer
 *    `{ text, language_code, words, audio_duration_secs? }`. https://elevenlabs.io/docs/api-reference/speech-to-text/convert
 *  - The account's voices: `GET https://api.elevenlabs.io/v2/voices?page_size=100` → `{ voices: [{ voice_id, name,
 *    category, labels, preview_url }], has_more, next_page_token }`. https://elevenlabs.io/docs/api-reference/voices/search
 *
 * Cost: ElevenLabs bills the account's plan in characters / minutes; Sklubot spends nothing and records no price.
 * Address: ELEVENLABS_URL (the operator's setting, e.g. a test double) is trusted and fetched directly; the default goes
 * through the outbound guard (net.ts guardedFetch) like any public service.
 */
export const ELEVEN_TTS_MODELS = ["eleven_flash_v2_5", "eleven_v4_turbo", "eleven_multilingual_v2", "eleven_v3"] as const;
export const ELEVEN_DEFAULT_TTS_MODEL = "eleven_flash_v2_5";
export const ELEVEN_STT_MODELS = ["scribe_v2", "scribe_v3"] as const;
export const ELEVEN_DEFAULT_STT_MODEL = "scribe_v2";
export const ELEVEN_SAMPLE_RATE = 24000;

export const elevenBase = () => (process.env.ELEVENLABS_URL || "https://api.elevenlabs.io").replace(/\/$/, "");
const go = (url: string, init: RequestInit) => (process.env.ELEVENLABS_URL ? fetch(url, init) : guardedFetch(url, init));

export const elevenTtsModel = (m: string) => ((ELEVEN_TTS_MODELS as readonly string[]).includes(m) ? m : ELEVEN_DEFAULT_TTS_MODEL);
export const elevenSttModel = (m: string) => ((ELEVEN_STT_MODELS as readonly string[]).includes(m) ? m : ELEVEN_DEFAULT_STT_MODEL);
/** An ElevenLabs voice id as the API shows them (e.g. 21m00Tcm4TlvDq8ikWAM); anything else is refused before any request. */
export const validElevenVoiceId = (id: string) => /^[A-Za-z0-9]{10,40}$/.test(id);

/**
 * What the person is told, in English (the key of the language files: server/src/lang, voice/routes.ts ELEVEN_FR). The
 * full message (status, ElevenLabs' own detail) stays for the server's log.
 */
export const ELEVEN_HINTS = {
  noVoice: "Choose an ElevenLabs voice in Settings → Voice first.",
  badKey: "ElevenLabs refused the API key. Check it in Settings → Voice.",
  noCredit: "No characters left on your ElevenLabs plan this month.",
  busy: "Too many requests at once for your ElevenLabs plan. Try again in a moment.",
  notFound: "This voice or model was not found on your ElevenLabs account.",
  down: "ElevenLabs did not answer. Try again in a moment.",
  empty: "ElevenLabs sent back an empty answer. Try again.",
} as const;
export type ElevenHint = (typeof ELEVEN_HINTS)[keyof typeof ELEVEN_HINTS];

export class ElevenError extends Error {
  constructor(public status: number, message: string, public hint: ElevenHint = ELEVEN_HINTS.down) { super(message); this.name = "ElevenError"; }
}

async function failure(res: Response, what: string): Promise<ElevenError> {
  let detail = "";
  try {
    const j = (await res.json()) as { detail?: unknown };
    const d = j.detail as { message?: unknown } | Array<{ msg?: unknown }> | string | undefined;
    detail = typeof d === "string" ? d : Array.isArray(d) ? String(d[0]?.msg ?? "") : typeof d?.message === "string" ? d.message : "";
    detail = detail.slice(0, 200);
  } catch { /* no JSON */ }
  const [why, hint] = res.status === 401 ? ["the API key was refused", ELEVEN_HINTS.badKey]
    : res.status === 402 || /quota|credits/i.test(detail) ? ["no characters left on this ElevenLabs plan this month", ELEVEN_HINTS.noCredit]
      : res.status === 429 ? ["too many requests at once for this ElevenLabs plan", ELEVEN_HINTS.busy]
        : res.status === 404 ? ["voice or model not found on this account", ELEVEN_HINTS.notFound] : [`answered ${res.status}`, ELEVEN_HINTS.down];
  return new ElevenError(res.status, `ElevenLabs ${what}: ${why}${detail ? ` (${detail})` : ""}`, hint);
}

export interface ElevenTtsOptions { text: string; voiceId: string; model?: string; language?: string; speed?: number }

/** The documented request body for these options. language_code: two letters, only where the model reads it. */
export function elevenTtsBody(o: ElevenTtsOptions): Record<string, unknown> {
  const model = elevenTtsModel(o.model ?? "");
  const lang = (o.language ?? "").toLowerCase().slice(0, 2);
  const speed = Number(o.speed);
  return {
    text: o.text,
    model_id: model,
    ...(/^[a-z]{2}$/.test(lang) && model !== "eleven_multilingual_v2" ? { language_code: lang } : {}),
    // speed: "below 1.0 slows speech, above 1.0 speeds it up" (no range published): kept within 0.7–1.2.
    ...(Number.isFinite(speed) && speed > 0 && Math.abs(speed - 1) > 0.001 ? { voice_settings: { speed: Math.min(1.2, Math.max(0.7, speed)) } } : {}),
  };
}

async function elevenAudio(key: string, o: ElevenTtsOptions, signal?: AbortSignal): Promise<Response> {
  if (!validElevenVoiceId(o.voiceId)) throw new ElevenError(400, ELEVEN_HINTS.noVoice, ELEVEN_HINTS.noVoice);
  const res = await go(`${elevenBase()}/v1/text-to-speech/${encodeURIComponent(o.voiceId)}/stream?output_format=pcm_${ELEVEN_SAMPLE_RATE}`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": "application/json" },
    body: JSON.stringify(elevenTtsBody(o)),
    signal: signal ?? AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await failure(res, "text-to-speech");
  return res;
}

/** File path for previews/notes: one complete WAV, with bounded reads and abort cleanup. */
export async function elevenTts(key: string, o: ElevenTtsOptions, signal?: AbortSignal): Promise<Buffer> {
  signal ??= AbortSignal.timeout(30_000);
  const res = await elevenAudio(key, o, signal);
  const pcm = await collectAudio(res.body, signal);
  if (pcm.length < 2) throw new ElevenError(502, "ElevenLabs text-to-speech: empty answer", ELEVEN_HINTS.empty);
  return completeWav(pcm, ELEVEN_SAMPLE_RATE);
}

/** Calls receive complete short WAVs before the provider response ends. Never retry after delivering a piece. */
export async function* elevenTtsStream(key: string, o: ElevenTtsOptions, signal?: AbortSignal): AsyncGenerator<Buffer> {
  signal ??= AbortSignal.timeout(30_000);
  const res = await elevenAudio(key, o, signal);
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type && !["audio/pcm", "audio/x-pcm", "application/octet-stream"].includes(type)) {
    void res.body?.cancel().catch(() => undefined);
    throw new ElevenError(502, "ElevenLabs text-to-speech: expected PCM audio");
  }
  yield* pcmWavs(res.body, ELEVEN_SAMPLE_RATE, signal);
}

/** Recording → text. `language`: a two-letter hint ("" = detected). */
export async function elevenStt(key: string, wav: Buffer, o: { language?: string; model?: string }, signal?: AbortSignal): Promise<{ text: string; duration: number }> {
  const fields: Record<string, string> = { model_id: elevenSttModel(o.model ?? ""), tag_audio_events: "false", diarize: "false" };
  const lang = (o.language ?? "").toLowerCase().slice(0, 2);
  if (/^[a-z]{2}$/.test(lang)) fields.language_code = lang;
  const boundary = `----sklubot11${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio.wav"\r\nContent-Type: audio/wav\r\n\r\n`), wav, Buffer.from(`\r\n--${boundary}--\r\n`));
  const res = await go(`${elevenBase()}/v1/speech-to-text`, {
    method: "POST",
    headers: { "xi-api-key": key, "content-type": `multipart/form-data; boundary=${boundary}` },
    body: new Uint8Array(Buffer.concat(parts)),
    signal: signal ?? AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw await failure(res, "speech-to-text");
  const j = (await res.json()) as { text?: unknown; audio_duration_secs?: unknown };
  return { text: String(j.text ?? "").replace(/\s+/g, " ").trim(), duration: Number(j.audio_duration_secs) || 0 };
}

export interface ElevenVoice { id: string; name: string; category: string; labels: Record<string, string>; previewUrl: string }

const cache = new Map<string, { at: number; value: ElevenVoice[] }>();
export const clearElevenVoiceCache = () => cache.clear();

/** The voices this ElevenLabs account can use (its own, saved and premade), first page of 100; cached 60 s per account. */
export async function elevenVoices(key: string, cacheKey: string, signal?: AbortSignal): Promise<ElevenVoice[]> {
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < 60_000) return hit.value;
  const res = await go(`${elevenBase()}/v2/voices?page_size=100`, { headers: { "xi-api-key": key }, signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(15_000)]) : AbortSignal.timeout(15_000) });
  if (!res.ok) throw await failure(res, "voice list");
  const j = (await res.json()) as { voices?: unknown };
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : "");
  const value = (Array.isArray(j.voices) ? j.voices : []).map((v: Record<string, unknown>) => ({
    id: s(v.voice_id, 40), name: s(v.name, 120), category: s(v.category, 20),
    labels: Object.fromEntries(Object.entries((v.labels as Record<string, unknown>) ?? {}).filter(([, x]) => typeof x === "string").slice(0, 8).map(([k, x]) => [k.slice(0, 30), (x as string).slice(0, 40)])),
    previewUrl: s(v.preview_url, 400),
  })).filter((v) => validElevenVoiceId(v.id));
  if (cache.size > 500) cache.clear();
  cache.set(cacheKey, { at: Date.now(), value });
  return value;
}
