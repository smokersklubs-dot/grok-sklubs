import { guardedFetch } from "../net.js"; import { ANSWER_BYTES, firstBytes, firstJson } from "../textdecode.js";
import type { OmniVoiceVoice } from "../shared.js";
import { completeWav } from "./fish.js";

/**
 * OmniVoice (free, self-hosted zero-shot TTS: voice cloning + voice design, 600+ languages) through our own
 * sidecar (docker/omnivoice/server.py, sources and licences in docker/omnivoice/NOTICE.md): the engine is
 * k2-fsa/OmniVoice (Apache-2.0 code, pip `omnivoice`; weights k2-fsa/OmniVoice with a Boson Higgs Audio 2
 * community-licensed tokenizer — read 2026-12-14 from the repos above). NOT copied from the AGPL
 * OmniVoice-Studio desktop app: only its feature ideas (clone/design/dub) are ours, reimplemented.
 *
 * Wire shape (our sidecar, Kokoro-FastAPI-like):
 *  - `POST /v1/audio/speech` JSON `{ input, voice, speed?, owner? }` -> WAV (24 kHz mono).
 *    `voice`: "design:<instruct>" (comma-separated attributes: gender, age, pitch, style, accent),
 *    "clone:<id>" (a registered clone of the account, `owner` = the account's tag, checked by the sidecar),
 *    or "" (the model picks a voice).
 *  - `GET /v1/audio/voices` -> `{ voices: [{ id, name, gender, language, kind, owner? }] }` (design presets
 *    of the sidecar + every clone; the account's tag filters clones on our side, below).
 *  - `POST /v1/voices/clone` (multipart: audio, name, owner, text?) -> `{ id, name }`;
 *    `DELETE /v1/voices/clone/{id}?owner=...`.
 * No key. Address: VOICE_OMNIVOICE_URL (the operator's, by default the bundled http://omnivoice:8000 on the
 * internal "voice" network — trusted, fetched directly), or an address the user typed in Settings (through
 * the outbound guard). CPU generation is slow (seconds per sentence): timeouts here are generous, and the
 * llm/calls paths already fall back to the browser voice when a service takes too long or is down.
 */

/** The sidecar outputs 24 kHz audio (k2-fsa/OmniVoice README: arrays at 24 kHz). */
export const OMNIVOICE_SAMPLE_RATE = 24000;

/** The compose files' bundled OmniVoice sidecar (internal network "voice"). */
export const LOCAL_OMNIVOICE_URL = "http://omnivoice:8000";
/**
 * The operator's OmniVoice: VOICE_OMNIVOICE_URL, except the bundled address while the local voice is off
 * (VOICE_LOCAL=0, SKLUBOT_VOICE_LOCAL=0) or OmniVoice alone is (VOICE_OMNIVOICE=0, SKLUBOT_OMNIVOICE=0).
 */
export const omnivoiceEnvUrl = () => {
  const url = (process.env.VOICE_OMNIVOICE_URL ?? "").trim().replace(/\/$/, "");
  return url === LOCAL_OMNIVOICE_URL && (process.env.VOICE_LOCAL === "0" || process.env.VOICE_OMNIVOICE === "0") ? "" : url;
};

/** A design voice ("design:female, young, british accent") or a clone ("clone:<16 hex>"). */
export const validOmniVoice = (v: string) =>
  /^clone:[a-f0-9]{16}$/.test(v) || (/^design:[^\u0000-\u001f\u007f]{1,160}$/.test(v) && !v.includes(".."));

export interface OmniVoiceEndpoint { url: string; trusted: boolean }
export interface OmniClone { id: string; name: string }
const go = (e: OmniVoiceEndpoint, url: string, init: RequestInit) => (e.trusted ? fetch(url, init) : guardedFetch(url, init));

export async function omnivoiceTts(e: OmniVoiceEndpoint, o: { text: string; voice: string; speed?: number; owner?: string }, signal?: AbortSignal): Promise<Buffer> {
  const speed = Number(o.speed);
  const body: Record<string, unknown> = { input: o.text, voice: o.voice || "", response_format: "wav" };
  if (Number.isFinite(speed) && speed > 0 && Math.abs(speed - 1) > 0.001) body.speed = Math.min(3, Math.max(0.5, speed));
  if (o.owner) body.owner = o.owner;
  const res = await go(e, `${e.url}/v1/audio/speech`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`OmniVoice answered ${res.status}`);
  const audio = await firstBytes(res, ANSWER_BYTES);
  if (audio.length < 2) throw new Error("OmniVoice: empty answer");
  return completeWav(audio, OMNIVOICE_SAMPLE_RATE);
}

interface RawVoice { id?: unknown; name?: unknown; gender?: unknown; language?: unknown; kind?: unknown; owner?: unknown }
const asVoice = (v: RawVoice): OmniVoiceVoice | null => {
  if (typeof v.id !== "string" || !validOmniVoice(v.id)) return null;
  return {
    id: v.id,
    name: typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 120) : v.id,
    language: typeof v.language === "string" ? v.language.slice(0, 16) : "",
    gender: v.gender === "female" || v.gender === "male" ? v.gender : "",
    kind: v.kind === "clone" ? "clone" : "design",
  };
};

/** Every voice the sidecar has (design presets + all clones, with their owner tag). */
export async function omnivoiceVoices(e: OmniVoiceEndpoint): Promise<(OmniVoiceVoice & { owner: string })[]> {
  const res = await go(e, `${e.url}/v1/audio/voices`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`OmniVoice answered ${res.status}`);
  const j = (await firstJson(res)) as { voices?: unknown };
  const raw = Array.isArray(j.voices) ? (j.voices as RawVoice[]) : [];
  return raw.flatMap((v) => { const voice = asVoice(v); return voice ? [{ ...voice, owner: typeof v.owner === "string" ? v.owner : "" }] : []; }).slice(0, 500);
}

/** The account's clone tag on the sidecar (never a secret: it only namespaces its clones). */
export const omniOwnerTag = (userId: string) => `u-${userId.replace(/[^A-Za-z0-9-]/g, "").slice(0, 24)}`;

/** Registers a clone on the sidecar for this account (the reference audio never returns here). */
export async function omnivoiceCreateClone(e: OmniVoiceEndpoint, o: { audio: Buffer; filename: string; name: string; owner: string; text?: string }): Promise<OmniClone> {
  const boundary = `----sklubot${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const field = (name: string, value: string) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const body = Buffer.concat([
    field("name", o.name.slice(0, 120)), field("owner", o.owner), ...(o.text?.trim() ? [field("text", o.text.trim().slice(0, 2000))] : []),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="${o.filename.replace(/["\r\n]/g, "")}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    o.audio, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await go(e, `${e.url}/v1/voices/clone`, { method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: new Uint8Array(body), signal: AbortSignal.timeout(300_000) });
  if (!res.ok) throw new Error(`OmniVoice answered ${res.status}`);
  const j = (await firstJson(res)) as { id?: unknown; name?: unknown };
  if (typeof j.id !== "string" || !/^[a-f0-9]{16}$/.test(j.id)) throw new Error("OmniVoice: invalid clone answer");
  return { id: j.id, name: typeof j.name === "string" && j.name.trim() ? j.name.trim().slice(0, 120) : o.name.slice(0, 120) };
}

export async function omnivoiceDeleteClone(e: OmniVoiceEndpoint, id: string, owner: string): Promise<void> {
  const res = await go(e, `${e.url}/v1/voices/clone/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner)}`, { method: "DELETE", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`OmniVoice answered ${res.status}`);
}

/**
 * The clones this account owns, as the picker shows them (the sidecar lists every clone with its owner tag;
 * only the caller's are theirs). Refreshed in the background at most every 10 minutes, like Kokoro's ids.
 */
const knownClones = new Map<string, { at: number; ids: Set<string> | null; busy: boolean }>();
export function omniCloneIds(e: OmniVoiceEndpoint, userId: string, now = Date.now()): Set<string> | null {
  const key = `${e.url}|${userId}`;
  let h = knownClones.get(key);
  if (!h) { h = { at: 0, ids: null, busy: false }; knownClones.set(key, h); }
  if (!h.busy && now - h.at > 10 * 60_000) {
    const entry = h;
    entry.busy = true;
    omnivoiceVoices(e)
      .then((vs) => { entry.ids = new Set(vs.filter((v) => v.kind === "clone" && v.owner === omniOwnerTag(userId)).map((v) => v.id.slice("clone:".length))); })
      .catch(() => undefined)
      .finally(() => { entry.at = Date.now(); entry.busy = false; });
  }
  return h.ids;
}
export const clearOmniClones = () => knownClones.clear();

/** Whether this voice id may be used by this account (design voices belong to no one; clones must be theirs once known). */
export function omniVoiceAllowed(e: OmniVoiceEndpoint, userId: string, voiceId: string): boolean {
  if (!voiceId.startsWith("clone:")) return validOmniVoice(voiceId);
  const ids = omniCloneIds(e, userId);
  return ids === null || ids.has(voiceId.slice("clone:".length));
}
