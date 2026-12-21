import { guardedFetch } from "../net.js";
import { completeWav } from "./fish.js";
import { omniOwnerTag } from "./omnivoice.js";

/**
 * Pocket TTS (free, self-hosted, CPU-first text-to-speech by Kyutai — measured on this server 2026-12-15:
 * French synthesis at ~0.7–1.1× real-time on a shared VPS CPU, against ~15–25× for OmniVoice) through our
 * sidecar (docker/pocket/server.py, sources and licences in docker/pocket/NOTICE.md): the official Rust
 * binary (MIT), one resident `serve` process per language. Voice ids here are "<lang>:<name>" for catalog
 * voices ("fr:estelle") or "clone:<id>" for a clone of the account. Cloning needs the gated weights: the
 * sidecar answers 503 for clones until the operator sets HF_TOKEN (terms accepted on Hugging Face).
 * No key for catalog voices. Address: VOICE_POCKET_URL (the operator's, by default the bundled
 * http://pocket:8000 — trusted), or an address the user typed in Settings (through the outbound guard).
 */

export const POCKET_SAMPLE_RATE = 24000;

/** The compose files' bundled Pocket sidecar (internal network "voice"). */
export const LOCAL_POCKET_URL = "http://pocket:8000";
/**
 * The operator's Pocket: VOICE_POCKET_URL, except the bundled address while the local voice is off
 * (VOICE_LOCAL=0, SKLUBOT_VOICE_LOCAL=0) or Pocket alone is (VOICE_POCKET=0, SKLUBOT_POCKET=0).
 */
export const pocketEnvUrl = () => {
  const url = (process.env.VOICE_POCKET_URL ?? "").trim().replace(/\/$/, "");
  return url === LOCAL_POCKET_URL && (process.env.VOICE_LOCAL === "0" || process.env.VOICE_POCKET === "0") ? "" : url;
};

export const POCKET_LANGS = ["fr", "en", "de", "es", "it", "pt", "nl"] as const;
/** One Pocket voice as the picker shows it: a catalog voice ("<lang>:<name>") or an account clone ("clone:<id>"). */
export interface PocketVoice { id: string; name: string; language: string; gender: "female" | "male" | ""; kind: "catalog" | "clone" }

/** Built-in catalog voices (names from the pocket-tts README catalog; per-voice licences on HF). */
export const POCKET_CATALOG: { id: string; name: string; language: string; gender: "female" | "male" | "" }[] = [
  { id: "estelle", name: "Estelle", language: "fr", gender: "female" },
  { id: "giovanni", name: "Giovanni", language: "it", gender: "male" },
  { id: "lola", name: "Lola", language: "es", gender: "female" },
  { id: "juergen", name: "Juergen", language: "de", gender: "male" },
  { id: "rafael", name: "Rafael", language: "pt", gender: "male" },
  { id: "daan", name: "Daan", language: "nl", gender: "male" },
  { id: "alba", name: "Alba", language: "en", gender: "female" },
  { id: "anna", name: "Anna", language: "en", gender: "female" },
  { id: "azelma", name: "Azelma", language: "en", gender: "female" },
  { id: "bill_boerst", name: "Bill Boerst", language: "en", gender: "male" },
  { id: "caro_davy", name: "Caro Davy", language: "en", gender: "female" },
  { id: "charles", name: "Charles", language: "en", gender: "male" },
  { id: "cosette", name: "Cosette", language: "en", gender: "female" },
  { id: "eponine", name: "Eponine", language: "en", gender: "female" },
  { id: "eve", name: "Eve", language: "en", gender: "female" },
  { id: "fantine", name: "Fantine", language: "en", gender: "female" },
  { id: "george", name: "George", language: "en", gender: "male" },
  { id: "jane", name: "Jane", language: "en", gender: "female" },
  { id: "jean", name: "Jean", language: "en", gender: "male" },
  { id: "javert", name: "Javert", language: "en", gender: "male" },
  { id: "marius", name: "Marius", language: "en", gender: "male" },
  { id: "mary", name: "Mary", language: "en", gender: "female" },
  { id: "michael", name: "Michael", language: "en", gender: "male" },
  { id: "paul", name: "Paul", language: "en", gender: "male" },
  { id: "peter_yearsley", name: "Peter Yearsley", language: "en", gender: "male" },
  { id: "stuart_bell", name: "Stuart Bell", language: "en", gender: "male" },
  { id: "vera", name: "Vera", language: "en", gender: "female" },
];

/** A catalog voice ("fr:estelle") or a clone ("clone:<16 hex>"). */
export const validPocketVoice = (v: string) => {
  if (/^clone:[a-f0-9]{16}$/.test(v)) return true;
  const m = /^([a-z]{2}):([a-z0-9_]{1,40})$/.exec(v);
  return !!m && (POCKET_LANGS as readonly string[]).includes(m[1]);
};

/** The catalog voice the internal engine falls back to, by language (Estelle in French, Alba in English…). */
export const pocketDefaultVoice = (lang: string) => {
  const l = (lang || "").slice(0, 2).toLowerCase();
  const byLang: Record<string, string> = { fr: "fr:estelle", de: "de:juergen", es: "es:lola", it: "it:giovanni", pt: "pt:rafael", nl: "nl:daan", en: "en:alba" };
  return byLang[l] ?? "en:alba";
};

export interface PocketEndpoint { url: string; trusted: boolean }
export interface PocketClone { id: string; name: string }
const go = (e: PocketEndpoint, url: string, init: RequestInit) => (e.trusted ? fetch(url, init) : guardedFetch(url, init));

export async function pocketTts(e: PocketEndpoint, o: { text: string; voice: string; speed?: number; owner?: string; language?: string }, signal?: AbortSignal): Promise<Buffer> {
  const speed = Number(o.speed);
  const body: Record<string, unknown> = { input: o.text, voice: o.voice, response_format: "wav" };
  if (o.language) body.language = o.language;
  if (Number.isFinite(speed) && speed > 0 && Math.abs(speed - 1) > 0.001) body.speed = Math.min(3, Math.max(0.5, speed));
  if (o.owner) body.owner = o.owner;
  const res = await go(e, `${e.url}/v1/audio/speech`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: signal ?? AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Pocket TTS answered ${res.status}`);
  const audio = Buffer.from(await res.arrayBuffer());
  if (audio.length < 2) throw new Error("Pocket TTS: empty answer");
  return completeWav(audio, POCKET_SAMPLE_RATE);
}

interface RawVoice { id?: unknown; name?: unknown; gender?: unknown; language?: unknown; kind?: unknown; owner?: unknown }
/** Catalog voices and clones as the picker shows them (full voice ids: "<lang>:<name>" / "clone:<id>"). */
export async function pocketVoices(e: PocketEndpoint): Promise<(PocketVoice & { owner: string })[]> {
  const res = await go(e, `${e.url}/v1/audio/voices`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Pocket TTS answered ${res.status}`);
  const j = (await res.json()) as { voices?: unknown };
  const raw = Array.isArray(j.voices) ? (j.voices as RawVoice[]) : [];
  return raw.flatMap((v) => {
    if (typeof v.id !== "string" || !v.id) return [];
    const kind = v.kind === "clone" ? "clone" : "catalog";
    // (catalog kind stays "catalog" here; the picker labels it by language)
    const id = kind === "clone" ? v.id : `${typeof v.language === "string" && v.language ? v.language : "en"}:${v.id}`;
    if (!validPocketVoice(id)) return [];
    return [{
      id, kind: kind as PocketVoice["kind"],
      name: typeof v.name === "string" && v.name.trim() ? v.name.trim().slice(0, 120) : v.id,
      language: typeof v.language === "string" ? v.language.slice(0, 16) : "",
      gender: (v.gender === "female" || v.gender === "male" ? v.gender : "") as PocketVoice["gender"],
      owner: typeof v.owner === "string" ? v.owner : "",
    }];
  }).slice(0, 500);
}

export interface CloneRequest { audio: Buffer; filename: string; name: string; owner: string; consent: boolean; language?: string; transcript?: string }
/** The audio reference a clone may use: 2–30 s, up to 10 MiB (front checks locally; the server re-validates). */
export const CLONE_MAX_BYTES = 10 * 1024 * 1024;
export class CloneRefused extends Error { constructor(readonly code: "consent" | "size" | "duration" | "format" | "limit" | "token") { super(code); } }
export async function pocketCreateClone(e: PocketEndpoint, o: CloneRequest): Promise<PocketClone> {
  if (!o.consent) throw new CloneRefused("consent");
  if (o.audio.length > CLONE_MAX_BYTES) throw new CloneRefused("size");
  const boundary = `----sklubot${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const field = (name: string, value: string) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`);
  const body = Buffer.concat([
    field("name", o.name.slice(0, 120)), field("owner", o.owner), field("language", o.language || "fr"), field("consent", o.consent ? "true" : "false"), field("text", (o.transcript || "").slice(0, 2000)),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="audio"; filename="${o.filename.replace(/["\r\n]/g, "")}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    o.audio, Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  const res = await go(e, `${e.url}/v1/voices/clone`, { method: "POST", headers: { "content-type": `multipart/form-data; boundary=${boundary}` }, body: new Uint8Array(body), signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`Pocket TTS answered ${res.status}`);
  const j = (await res.json()) as { id?: unknown; name?: unknown };
  if (typeof j.id !== "string" || !/^[a-f0-9]{16}$/.test(j.id)) throw new Error("Pocket TTS: invalid clone answer");
  return { id: j.id, name: typeof j.name === "string" && j.name.trim() ? j.name.trim().slice(0, 120) : o.name.slice(0, 120) };
}

export async function pocketDeleteClone(e: PocketEndpoint, id: string, owner: string): Promise<void> {
  const res = await go(e, `${e.url}/v1/voices/clone/${encodeURIComponent(id)}?owner=${encodeURIComponent(owner)}`, { method: "DELETE", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`Pocket TTS answered ${res.status}`);
}

const knownClones = new Map<string, { at: number; ids: Set<string> | null; busy: boolean }>();
/** The clones this account owns (refreshed in the background, like the other providers'). */
export function pocketCloneIds(e: PocketEndpoint, userId: string, now = Date.now()): Set<string> | null {
  const key = `${e.url}|${userId}`;
  let h = knownClones.get(key);
  if (!h) { h = { at: 0, ids: null, busy: false }; knownClones.set(key, h); }
  if (!h.busy && now - h.at > 10 * 60_000) {
    const entry = h;
    entry.busy = true;
    pocketVoices(e)
      .then((vs) => { entry.ids = new Set(vs.filter((v) => v.kind === "clone" && v.owner === omniOwnerTag(userId)).map((v) => v.id.slice("clone:".length))); })
      .catch(() => undefined)
      .finally(() => { entry.at = Date.now(); entry.busy = false; });
  }
  return h.ids;
}
export const clearPocketClones = () => knownClones.clear();

/** Whether this voice id may be used by this account (catalog voices belong to no one; clones must be theirs once known). */
export function pocketVoiceAllowed(e: PocketEndpoint, userId: string, voiceId: string): boolean {
  if (!voiceId.startsWith("clone:")) return validPocketVoice(voiceId);
  const ids = pocketCloneIds(e, userId);
  return ids === null || ids.has(voiceId.slice("clone:".length));
}
