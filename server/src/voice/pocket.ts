import type { PocketVoice } from "../shared.js";
import { boundedVoiceJson, createInternalClone, deleteInternalClone, validVoiceOwner, voiceRequest, voiceSignal, voiceWav, type InternalVoiceEndpoint } from "./internalvoice.js";
import { pcmWavs } from "./pcmstream.js";

/** Native generate_audio_stream yields PCM during inference. Code MIT, weights CC-BY-4.0;
 * see docker/pocket/NOTICE.md. No weights/recordings are committed. French is the first configured language.
 */
export type PocketEndpoint = InternalVoiceEndpoint;
export const POCKET_SAMPLE_RATE = 24000;
export const LOCAL_POCKET_URL = "http://pocket:8000";
export const validPocketVoice = (v: string) => /^clone:[a-f0-9]{16}$/.test(v) || /^preset:[a-z0-9][a-z0-9_-]{0,63}$/.test(v);
export const pocketEnvUrl = () => {
  const url = (process.env.VOICE_POCKET_URL ?? "").trim().replace(/\/$/, "");
  return process.env.VOICE_POCKET !== "1" || (url === LOCAL_POCKET_URL && process.env.VOICE_LOCAL === "0") ? "" : url;
};
export const pocketCreateClone = createInternalClone;
export const pocketDeleteClone = deleteInternalClone;
interface Speech { text: string; voice: string; owner: string; language?: string }
async function requestSpeech(e: PocketEndpoint, o: Speech, stream: boolean, signal: AbortSignal) {
  if (!pocketEnvUrl()) throw new Error("Pocket voice engine is disabled");
  if (!validVoiceOwner(o.owner) || !validPocketVoice(o.voice) || !o.text.trim() || o.text.length > 1000) throw new Error("Invalid Pocket speech request");
  return voiceRequest(e, "/v1/audio/speech", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: o.text, voice: o.voice, owner: o.owner, language: o.language || "fr", stream, response_format: stream ? "pcm" : "wav" }), signal });
}
export async function pocketTts(e: PocketEndpoint, o: Speech, signal?: AbortSignal): Promise<Buffer> {
  const combined = voiceSignal(signal, 60_000);
  return voiceWav(await requestSpeech(e, o, false, combined), combined);
}
export async function* pocketTtsStream(e: PocketEndpoint, o: Speech, signal?: AbortSignal): AsyncGenerator<Buffer> {
  const combined = voiceSignal(signal, 60_000);
  const res = await requestSpeech(e, o, true, combined);
  if (res.headers.get("x-sample-rate") !== String(POCKET_SAMPLE_RATE) || !/audio\/(?:pcm|l16)/i.test(res.headers.get("content-type") ?? "") || res.headers.get("x-audio-format") !== "s16le-mono") {
    void res.body?.cancel().catch(() => undefined);
    throw new Error("Pocket returned an unsupported streaming format");
  }
  yield* pcmWavs(res.body, POCKET_SAMPLE_RATE, combined);
}
export async function pocketVoices(e: PocketEndpoint, owner: string): Promise<PocketVoice[]> {
  if (!validVoiceOwner(owner)) throw new Error("Invalid voice owner");
  const signal = voiceSignal(undefined, 15_000);
  const j = await boundedVoiceJson(await voiceRequest(e, `/v1/audio/voices?owner=${encodeURIComponent(owner)}`, { signal }), signal);
  return (Array.isArray(j.voices) ? j.voices : []).slice(0, 500).flatMap((raw: unknown) => {
    if (!raw || typeof raw !== "object") return [];
    const v = raw as Record<string, unknown>;
    if (typeof v.id !== "string" || !validPocketVoice(v.id) || (v.id.startsWith("clone:") && v.owner !== owner)) return [];
    return [{ id: v.id, name: typeof v.name === "string" ? v.name.slice(0, 120) : v.id, language: typeof v.language === "string" ? v.language.slice(0, 16) : "fr", gender: v.gender === "female" || v.gender === "male" ? v.gender : "", kind: v.id.startsWith("clone:") ? "clone" : "preset" } as PocketVoice];
  });
}
