import type { OmniVoiceVoice } from "../shared.js";
import { boundedVoiceJson, createInternalClone, deleteInternalClone, validVoiceOwner, voiceOwnerTag, voiceRequest, voiceSignal, voiceWav, type InternalVoiceEndpoint } from "./internalvoice.js";

/** Laboratory only: official weights are CC-BY-NC, code Apache-2.0.
 * https://huggingface.co/k2-fsa/OmniVoice#license (checked 2026-12-14).
 * Complete-WAV generation, not streaming. The authenticated sidecar checks ownership for every operation.
 */
export const OMNIVOICE_SAMPLE_RATE = 24000;
export const LOCAL_OMNIVOICE_URL = "http://omnivoice:8000";
export const omnivoiceEnvUrl = () => {
  if (process.env.VOICE_OMNIVOICE_NONCOMMERCIAL_LAB !== "1") return "";
  const url = (process.env.VOICE_OMNIVOICE_URL ?? "").trim().replace(/\/$/, "");
  return url === LOCAL_OMNIVOICE_URL && (process.env.VOICE_LOCAL === "0" || process.env.VOICE_OMNIVOICE === "0") ? "" : url;
};
export const validOmniVoice = (v: string) => /^clone:[a-f0-9]{16}$/.test(v) || (/^design:[^\u0000-\u001f\u007f]{1,160}$/.test(v) && !v.includes(".."));
export type OmniVoiceEndpoint = InternalVoiceEndpoint;
export const omniOwnerTag = voiceOwnerTag;
export const omnivoiceCreateClone = createInternalClone;
export const omnivoiceDeleteClone = deleteInternalClone;

export async function omnivoiceTts(e: OmniVoiceEndpoint, o: { text: string; voice: string; speed?: number; owner: string }, signal?: AbortSignal): Promise<Buffer> {
  if (!validOmniVoice(o.voice) || !validVoiceOwner(o.owner) || !o.text.trim() || o.text.length > 1000) throw new Error("Invalid OmniVoice request");
  if (process.env.VOICE_OMNIVOICE_NONCOMMERCIAL_LAB !== "1") throw new Error("OmniVoice is restricted to the non-commercial laboratory");
  const combined = voiceSignal(signal, 180_000);
  const res = await voiceRequest(e, "/v1/audio/speech", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: o.text, voice: o.voice, owner: o.owner, response_format: "wav", speed: Math.min(3, Math.max(0.5, o.speed ?? 1)) }), signal: combined });
  return voiceWav(res, combined);
}

/** Scoped listing; no stale or fail-open clone authorization cache. */
export async function omnivoiceVoices(e: OmniVoiceEndpoint, owner: string): Promise<OmniVoiceVoice[]> {
  if (!validVoiceOwner(owner)) throw new Error("Invalid voice owner");
  const signal = voiceSignal(undefined, 15_000);
  const res = await voiceRequest(e, `/v1/audio/voices?owner=${encodeURIComponent(owner)}`, { signal });
  const j = await boundedVoiceJson(res, signal);
  return (Array.isArray(j.voices) ? j.voices : []).slice(0, 500).flatMap((raw: unknown) => {
    if (!raw || typeof raw !== "object") return [];
    const v = raw as Record<string, unknown>;
    if (typeof v.id !== "string" || !validOmniVoice(v.id) || (v.id.startsWith("clone:") && v.owner !== owner)) return [];
    return [{ id: v.id, name: typeof v.name === "string" ? v.name.slice(0, 120) : v.id, language: typeof v.language === "string" ? v.language.slice(0, 16) : "", gender: v.gender === "female" || v.gender === "male" ? v.gender : "", kind: v.id.startsWith("clone:") ? "clone" : "design" } as OmniVoiceVoice];
  });
}
