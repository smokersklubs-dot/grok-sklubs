import { q } from "../db.js";
import { config } from "../config.js";
import { seal, unseal } from "../auth.js";
import { guardedFetch } from "../net.js"; import { ANSWER_BYTES, firstBytes, firstJson } from "../textdecode.js";
import { hostedMode, meterOperatorUse, operatorBlock, unitEstimate } from "../hosted.js";
import { bots, users } from "../store.js";
import { recordServiceCost } from "../usage.js";
import { turnAttended } from "../usagecaps.js";
import { assertVoiceBudget } from "./budget.js";
import { OllobuError, ollobuAppel, ollobuDictee, ollobuReady, ollobuView, saveOllobuSettings } from "./ollobu.js";
import { inSttLine } from "./sttqueue.js";
import { whisperFields, whisperText } from "./whisper-context.js";
import { STT_PROVIDERS, TTS_PROVIDERS, type BotVoiceChoice, type BotVoiceRow, type SttProvider, type TtsProvider, type VoiceSettings, type VoiceStatus } from "../shared.js";
import { assignVoices, type AutoVoice } from "./autovoice.js";
import { botVoices } from "./botvoice.js";
import { fishAsr, fishAsrCost, fishBase, fishSttModel, fishTts, fishTtsCost, fishTtsModel } from "./fish.js";
import { elevenBase, elevenStt, elevenSttModel, elevenTts, elevenTtsModel, elevenTtsStream, elevenVoices, validElevenVoiceId } from "./elevenlabs.js";
import { kokoroEnvUrl, kokoroTts, kokoroTtsStream, kokoroVoiceIds, type KokoroEndpoint } from "./kokoro.js";
import { omnivoiceEnvUrl, omnivoiceTts, omniOwnerTag, omniVoiceAllowed, type OmniVoiceEndpoint } from "./omnivoice.js";
import { allowedPocketVoice, pocketDefaultVoice, pocketEnvUrl, pocketTts, pocketVoiceAllowed, type PocketEndpoint } from "./pocket.js";
import { PIPER_VARIANTS, piperModels, piperTts, piperVoice, type PiperEndpoint } from "./piper.js";
import type { Tts } from "./speechqueue.js";
export type { Tts } from "./speechqueue.js";

/**
 * Speech services for server-mediated calls (wave 6). Two of each, documented interfaces only:
 *
 * Speech-to-text
 *  - "whisper-cpp": the whisper.cpp HTTP server (self-hosted, free). `POST {url}/inference`, multipart fields `file`
 *    (WAV), `response_format=json`, `temperature`, `language`; answers `{"text": "..."}`.
 *    https://github.com/ggml-org/whisper.cpp/tree/master/examples/server (and server.cpp, where the `language` field
 *    and the JSON answer are read and written).
 *  - "openai": OpenAI's `POST /v1/audio/transcriptions` (multipart `file`, `model`, `language`, `response_format=json`;
 *    models gpt-4o-mini-transcribe, gpt-4o-transcribe, whisper-1). Also what OpenAI-compatible self-hosted servers
 *    (e.g. Speaches / faster-whisper-server) expose. Paid when it is OpenAI's: optional, needs a key.
 *    https://developers.openai.com/api/reference/typescript/resources/audio/subresources/transcriptions/methods/create
 * Text-to-speech
 *  - "piper": Piper's HTTP server (`python3 -m piper.http_server`, OHF-Voice/piper1-gpl, self-hosted, free).
 *    `POST {url}/synthesize` with JSON `{text, voice?, length_scale?}` answers WAV audio.
 *    https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/API_HTTP.md
 *  - "openai": OpenAI's `POST /v1/audio/speech` with JSON `{model, input, voice, response_format: "wav"}`
 *    (gpt-4o-mini-tts; voices alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer, verse, marin, cedar).
 *    https://developers.openai.com/api/docs/guides/text-to-speech
 *  - "fish": Fish Audio's official API (voice/fish.ts, every endpoint cited there), with the account's own key — both
 *    `POST /v1/tts` (a voice of its library by `reference_id`) and `POST /v1/asr`. A bot can have its own Fish Audio voice
 *    (voice/botvoice.ts): it speaks with it whatever the account's default provider, as long as the account has a key.
 *    Priced from Fish Audio's published price list and written to the account's usage (usage.recordServiceCost).
 *  - "kokoro": the self-hosted Kokoro-FastAPI server (voice/kokoro.ts, sources cited there), free, no key: the operator's
 *    VOICE_KOKORO_URL (compose profile "kokoro", internal network) or an address the user typed. Bots can have their own
 *    Kokoro voice too.
 *  - "pocket": internal authenticated CPU worker with real progressive PCM and account-owned clones.
 *  - "omnivoice": internal authenticated laboratory worker, complete WAV only; pretrained weights CC-BY-NC.
 *    Explicit non-commercial lab opt-in, disabled by default. Both workers use operator configuration only.
 *
 * Addresses: the operator's (VOICE_STT_URL / VOICE_TTS_URL: by default the bundled whisper.cpp and Piper of the compose
 * files, on the internal network "voice"; SKLUBOT_VOICE_LOCAL=0 turns them off) are trusted and fetched directly; an address the user typed in Settings goes through guardedFetch (never this server's
 * own network). API keys are sealed in the account's settings, or come from OPENAI_API_KEY; never sent anywhere else.
 */

export const DEFAULT_VOICE: VoiceSettings = {
  mode: "auto",
  stt: { provider: config.voiceSttProvider, url: "", model: "", language: "auto", hasKey: false },
  tts: { provider: config.voiceTtsProvider, url: "", model: "", voice: "", hasKey: false },
  bargeIn: { enabled: true, minSpeechMs: 250 },
};

interface Stored { mode?: string; stt?: Record<string, unknown>; tts?: Record<string, unknown>; bargeIn?: Record<string, unknown>; sttKeyEnc?: string; ttsKeyEnc?: string; fishKeyEnc?: string; elevenKeyEnc?: string; ollobu?: Record<string, unknown>; ollobuTokenEnc?: string }
const read = (userId: string): Stored => { try { return JSON.parse(q.get<{ voice: string }>("SELECT voice FROM settings WHERE user_id = ?", userId)?.voice || "{}") as Stored; } catch { return {}; } };
const str = (v: unknown, max: number, fallback = "") => (typeof v === "string" ? v.trim().slice(0, max) : fallback);
const cleanUrl = (v: unknown) => { const s = str(v, 300); if (!s) return ""; try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? s.replace(/\/$/, "") : ""; } catch { return ""; } };

export function voiceSettings(userId: string): VoiceSettings {
  const s = read(userId);
  const stt = s.stt ?? {};
  const tts = s.tts ?? {};
  const ms = Number(s.bargeIn?.minSpeechMs);
  return {
    mode: s.mode === "server" || s.mode === "browser" ? s.mode : "auto",
    stt: { provider: (STT_PROVIDERS as readonly string[]).includes(stt.provider as string) ? stt.provider as SttProvider : DEFAULT_VOICE.stt.provider, url: cleanUrl(stt.url), model: str(stt.model, 80), language: str(stt.language, 10, "auto") || "auto", hasKey: !!s.sttKeyEnc },
    tts: { provider: (TTS_PROVIDERS as readonly string[]).includes(tts.provider as string) ? tts.provider as TtsProvider : DEFAULT_VOICE.tts.provider, url: cleanUrl(tts.url), model: str(tts.model, 80), voice: tts.provider === "pocket" ? allowedPocketVoice(str(tts.voice, 180)) : str(tts.voice, 180), hasKey: !!s.ttsKeyEnc },
    bargeIn: { enabled: s.bargeIn?.enabled !== false, minSpeechMs: Number.isFinite(ms) ? Math.min(1500, Math.max(100, Math.round(ms))) : DEFAULT_VOICE.bargeIn.minSpeechMs },
    fish: { hasKey: !!s.fishKeyEnc },
    elevenlabs: { hasKey: !!s.elevenKeyEnc },
    ollobu: ollobuView(userId),
  };
}

/** The account's Fish Audio key (sealed in its settings), or null. Never leaves the server except to Fish Audio. */
export function fishKey(userId: string): string | null {
  const enc = read(userId).fishKeyEnc;
  if (!enc) return null;
  try { return unseal(enc); } catch { return null; }
}

/** The account's ElevenLabs key (sealed in its settings), or null. Never leaves the server except to ElevenLabs. */
export function elevenKey(userId: string): string | null {
  const enc = read(userId).elevenKeyEnc;
  if (!enc) return null;
  try { return unseal(enc); } catch { return null; }
}

/** Saves the account's voice settings. `sttKey` / `ttsKey` / `fishKey`: a new API key (sealed), "" keeps, null removes. */
export function saveVoiceSettings(userId: string, f: Record<string, any>): VoiceSettings {
  const cur = read(userId);
  const merged: Stored = {
    mode: f.mode ?? cur.mode,
    stt: { ...(cur.stt ?? {}), ...(f.stt && typeof f.stt === "object" ? f.stt : {}) },
    tts: { ...(cur.tts ?? {}), ...(f.tts && typeof f.tts === "object" ? f.tts : {}) },
    bargeIn: { ...(cur.bargeIn ?? {}), ...(f.bargeIn && typeof f.bargeIn === "object" ? f.bargeIn : {}) },
    sttKeyEnc: f.sttKey === null ? undefined : typeof f.sttKey === "string" && f.sttKey ? seal(f.sttKey.trim()) : cur.sttKeyEnc,
    ttsKeyEnc: f.ttsKey === null ? undefined : typeof f.ttsKey === "string" && f.ttsKey ? seal(f.ttsKey.trim()) : cur.ttsKeyEnc,
    fishKeyEnc: f.fishKey === null ? undefined : typeof f.fishKey === "string" && f.fishKey.trim() ? seal(f.fishKey.trim().slice(0, 300)) : cur.fishKeyEnc,
    elevenKeyEnc: f.elevenKey === null ? undefined : typeof f.elevenKey === "string" && f.elevenKey.trim() ? seal(f.elevenKey.trim().slice(0, 300)) : cur.elevenKeyEnc,
    ollobu: cur.ollobu,
    ollobuTokenEnc: cur.ollobuTokenEnc,
  };
  for (const part of [merged.stt!, merged.tts!]) { delete part.hasKey; delete part.key; }
  q.run("INSERT INTO settings (user_id, voice) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET voice = excluded.voice", userId, JSON.stringify(merged));
  // Réglage « Voix Ollobu » (adresse + jeton scellé + consentement) : voice/ollobu.ts en est l'autorité.
  if ((f.ollobu && typeof f.ollobu === "object") || f.ollobuToken !== undefined)
    saveOllobuSettings(userId, { ...(f.ollobu ?? {}), ...(f.ollobuToken !== undefined ? { token: f.ollobuToken } : {}) });
  return voiceSettings(userId);
}

/** `operatorKey`: the key is the server's own (OPENAI_API_KEY), so the operator pays (hosted mode meters it). */
interface Endpoint { url: string; trusted: boolean; key: string | null; operatorKey?: boolean }
function endpoint(userId: string, which: "stt" | "tts"): Endpoint | null {
  const s = voiceSettings(userId);
  const stored = read(userId);
  const provider = s[which].provider;
  const userUrl = s[which].url;
  if (provider === "fish") {
    // Fish Audio's own address only (voice/fish.ts); the account's key, never the server's.
    const key = fishKey(userId);
    return key ? { url: fishBase(), trusted: !!process.env.FISH_AUDIO_URL, key } : null;
  }
  if (provider === "elevenlabs") {
    // ElevenLabs' own address only (voice/elevenlabs.ts); the account's key, never the server's.
    const key = elevenKey(userId);
    return key ? { url: elevenBase(), trusted: !!process.env.ELEVENLABS_URL, key } : null;
  }
  if (provider === "kokoro" && which === "tts") {
    if (userUrl) return { url: userUrl, trusted: false, key: null };
    if (kokoroEnvUrl() && reachable(kokoroEnvUrl())) return { url: kokoroEnvUrl(), trusted: true, key: null };
  }
  if (provider === "omnivoice" && which === "tts") {
    if (userUrl) return { url: userUrl, trusted: false, key: null };
    if (omnivoiceEnvUrl() && reachable(omnivoiceEnvUrl())) return { url: omnivoiceEnvUrl(), trusted: true, key: null };
  }
  if (provider === "pocket" && which === "tts") {
    if (userUrl) return { url: userUrl, trusted: false, key: null };
    if (pocketEnvUrl() && reachable(pocketEnvUrl())) return { url: pocketEnvUrl(), trusted: true, key: null };
  }
  if (provider === "openai") {
    const own = stored[which === "stt" ? "sttKeyEnc" : "ttsKeyEnc"] ? unseal(stored[which === "stt" ? "sttKeyEnc" : "ttsKeyEnc"]!) : null;
    // Hosted mode: the server's key only when the account's plan lets the operator's keys pay (else: its own key, or the
    // browser's voice).
    const server = !userUrl && !own && !operatorBlock(userId) ? process.env.OPENAI_API_KEY ?? null : null;
    const key = own ?? server;
    if (!key && !userUrl) return null;
    return userUrl ? { url: userUrl, trusted: false, key } : { url: config.openaiAudioUrl, trusted: true, key, operatorKey: !own && !!server };
  }
  if (userUrl) return { url: userUrl, trusted: false, key: null };
  const env = which === "stt" ? config.voiceSttUrl : config.voiceTtsUrl;
  const envProvider = which === "stt" ? config.voiceSttProvider : config.voiceTtsProvider;
  return env && envProvider === provider && reachable(env) ? { url: env, trusted: true, key: null } : null;
}

/**
 * Whether the operator's own speech service answers (the bundled whisper.cpp may still be downloading its model, or the
 * services were switched off with SKLUBOT_VOICE_LOCAL=0 on a hand-made setup): any HTTP answer counts as up, only a
 * failed connection as down. Checked in the background, at most every 30 s; never checked yet = up, so the first call
 * is not delayed. A service that is down makes the app use the browser's own speech instead of failing every call.
 */
const health = new Map<string, { up: boolean; at: number; busy: boolean }>();
export function reachable(url: string, now = Date.now()): boolean {
  let h = health.get(url);
  if (!h) { h = { up: true, at: 0, busy: false }; health.set(url, h); }
  if (!h.busy && now - h.at > 30_000) {
    const entry = h;
    entry.busy = true;
    fetch(`${url}/`, { signal: AbortSignal.timeout(3000) })
      .then((r) => { void r.body?.cancel().catch(() => undefined); entry.up = true; }, () => { entry.up = false; })
      .finally(() => { entry.at = Date.now(); entry.busy = false; });
  }
  return h.up;
}

export function omnivoiceEndpoint(userId: string): OmniVoiceEndpoint | null {
  const s = voiceSettings(userId);
  if (s.tts.provider === "omnivoice") { const e = endpoint(userId, "tts"); if (e) return { url: e.url, trusted: e.trusted }; }
  const env = omnivoiceEnvUrl();
  return env && reachable(env) ? { url: env, trusted: true } : null;
}

/** Where Pocket TTS answers for this account: its own address, else the server's bundled sidecar while it answers. */
export function pocketEndpoint(userId: string): PocketEndpoint | null {
  const s = voiceSettings(userId);
  if (s.tts.provider === "pocket") { const e = endpoint(userId, "tts"); if (e) return { url: e.url, trusted: e.trusted }; }
  const env = pocketEnvUrl();
  return env && reachable(env) ? { url: env, trusted: true } : null;
}

export function kokoroEndpoint(userId: string): KokoroEndpoint | null {
  const s = voiceSettings(userId);
  if (s.tts.provider === "kokoro") { const e = endpoint(userId, "tts"); if (e) return { url: e.url, trusted: e.trusted }; }
  const env = kokoroEnvUrl();
  return env && reachable(env) ? { url: env, trusted: true } : null;
}

/**
 * Where Piper answers for this account: its own Piper address (Settings → Voice, provider Piper), else the server's
 * bundled one (VOICE_TTS_URL with VOICE_TTS_PROVIDER=piper, the default of the compose files) while it answers.
 */
export function piperEndpoint(userId: string): PiperEndpoint | null {
  const s = voiceSettings(userId);
  if (s.tts.provider === "piper") { const e = endpoint(userId, "tts"); if (e) return { url: e.url, trusted: e.trusted }; }
  return config.voiceTtsProvider === "piper" && config.voiceTtsUrl && reachable(config.voiceTtsUrl) ? { url: config.voiceTtsUrl, trusted: true } : null;
}

/** The bot's own voice, when it has one AND the account can use it (a Fish Audio key is saved; Kokoro/Piper/OmniVoice answer). */
export function botVoiceFor(userId: string, botId?: string | null): BotVoiceChoice | null {
  if (!botId) return null;
  const v = botVoices.get(botId);
  if (!v) return null;
  if (v.provider === "omnivoice") {
    const e = omnivoiceEndpoint(userId);
    return e && omniVoiceAllowed(e, userId, v.voiceId) ? v : null;
  }
  if (v.provider === "pocket") {
    const e = pocketEndpoint(userId);
    return e && pocketVoiceAllowed(e, userId, v.voiceId) ? v : null;
  }
  return (v.provider === "fish" ? fishKey(userId) : v.provider === "piper" ? piperEndpoint(userId) : kokoroEndpoint(userId)) ? v : null;
}

/**
 * The free voices given automatically to the account's bots (voice/autovoice.ts): only while the account speaks with
 * Piper (the default) and did not type one voice for all its bots in Settings → Voice. Empty otherwise.
 */
export function autoVoices(userId: string): Map<string, AutoVoice> {
  const s = voiceSettings(userId);
  if (s.tts.provider !== "piper" || s.tts.voice) return new Map();
  const e = piperEndpoint(userId);
  const k = kokoroEndpoint(userId);
  if (!e && !k) return new Map();
  const own = new Map<string, BotVoiceChoice | null>();
  const ownOf = (id: string) => { if (!own.has(id)) own.set(id, botVoiceFor(userId, id)); return own.get(id)!; };
  return assignVoices({ bots: bots.list(userId, true), locale: users.localeOf(userId), own: ownOf, models: e ? piperModels(e) : new Set(), kokoro: k ? kokoroVoiceIds(k) : false });
}
export const autoVoiceFor = (userId: string, botId?: string | null): AutoVoice | null => (botId ? autoVoices(userId).get(botId) ?? null : null);

const piperLabel = (id: string, fallback: string) => piperVoice(id)?.name ?? (fallback || id);

/** The bot's voice as Settings → Voice and the call button show it. */
export function botVoiceRow(userId: string, bot: { id: string; name: string }, auto = autoVoices(userId)): BotVoiceRow {
  const selected = botVoices.get(bot.id);
  const own = selected?.provider === "pocket" || selected?.provider === "omnivoice" ? selected : botVoiceFor(userId, bot.id);
  if (own) {
    const p = own.provider === "piper" ? piperVoice(own.voiceId) : null;
    return { botId: bot.id, name: bot.name, provider: own.provider, voiceId: own.voiceId, voiceName: own.provider === "piper" ? piperLabel(own.voiceId, own.name) : own.name || own.voiceId, auto: false, gender: p?.gender ?? "", licence: p?.licence ?? "" };
  }
  const a = auto.get(bot.id);
  if (a) return { botId: bot.id, name: bot.name, provider: a.voice.provider, voiceId: a.voice.id, voiceName: a.voice.name, auto: true, gender: a.gender, licence: a.voice.licence };
  const s = voiceSettings(userId);
  return { botId: bot.id, name: bot.name, provider: s.tts.provider, voiceId: s.tts.voice, voiceName: s.tts.voice, auto: false, gender: "", licence: "" };
}

/** What a call will use. With `botId`: that bot's own voice counts as its text-to-speech (it speaks with it). */
/** L167: whether the real-time voice model is on and has a key (set by voice/realtime.ts, which imports this module). */
let realtimeReady: (userId: string) => boolean = () => false;
export const setRealtimeProbe = (fn: (userId: string) => boolean) => { realtimeReady = fn; };

/** A chosen private identity must not be silently replaced by the hosted realtime model's stock voice. */
export function usesPrivateVoice(userId: string, botId?: string | null): boolean {
  const chosen = botId ? botVoices.get(botId) : null;
  const provider = chosen?.provider ?? voiceSettings(userId).tts.provider;
  return provider === "pocket" || provider === "omnivoice";
}

export function voiceStatus(userId: string, botId?: string | null): VoiceStatus {
  const s = voiceSettings(userId);
  const ollobu = ollobuView(userId);
  // Voix Ollobu configurée + consentie : le parcours natif gratuit par défaut, avant tout ancien fournisseur.
  if (ollobu.configured && ollobu.consent && s.mode !== "browser")
    return { mode: "server", stt: "ollobu", tts: "ollobu", reason: "", dictation: true, ollobu: { configured: true, consent: true } };
  // One-shot dictation (POST /voice/transcribe) only needs speech-to-text, whatever the call mode: the app uses it when
  // the browser has no recognition of its own, or when it fails (iOS Safari, Firefox, Brave, many Android web views).
  const stt = endpoint(userId, "stt");
  const dictation = !!stt;
  if (s.mode === "browser") return { mode: "browser", stt: null, tts: null, reason: "browser mode chosen", dictation, ollobu: { configured: ollobu.configured, consent: ollobu.consent } };
  const own = botVoiceFor(userId, botId);
  const accountTts = own ? true : endpoint(userId, "tts");
  // Internal engine: when the account's own TTS is unavailable, the bundled Pocket sidecar speaks (local, no key).
  const pocketFallback = !own && !accountTts ? pocketEndpoint(userId) : null;
  const tts = accountTts || (pocketFallback ? true : null);
  const ttsName = own ? own.provider : accountTts ? s.tts.provider : "pocket";
  // L167: the real-time voice model (voice/realtime.ts) carries a call on its own, without the two services.
  if ((!stt || !tts) && !usesPrivateVoice(userId, botId) && realtimeReady(userId)) return { mode: "server", stt: stt ? s.stt.provider : null, tts: tts ? ttsName : null, reason: "", dictation };
  if (!stt || !tts) return { mode: "browser", stt: stt ? s.stt.provider : null, tts: tts ? ttsName : null, reason: !stt && !tts ? "no speech service configured" : !stt ? "no speech-to-text service" : "no text-to-speech service", dictation };
  const bot = botId ? bots.byId(botId) : null;
  const voice = bot ? botVoiceRow(userId, bot).voiceName : "";
  return { mode: "server", stt: s.stt.provider, tts: ttsName, reason: "", dictation, ...(voice ? { voice } : {}), ollobu: { configured: ollobu.configured, consent: ollobu.consent } };
}

/** Who pays a Fish Audio line: the account's own key ("own" in hosted mode; nothing to say otherwise). */
const ownPayer = () => (hostedMode() ? "own" : "");
const usageBot = (userId: string, botId?: string | null) => botId ?? bots.primary(userId)?.id ?? "";

const go = (e: Endpoint, url: string, init: RequestInit) => (e.trusted ? fetch(url, init) : guardedFetch(url, init));

/** multipart/form-data built by hand (fields first, then the file), so any fetch can send it as plain bytes. */
function multipart(fields: Record<string, string>, file: { name: string; field: string; type: string; data: Buffer }): { body: Buffer; type: string } {
  const boundary = `----sklubot${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${file.field}"; filename="${file.name}"\r\nContent-Type: ${file.type}\r\n\r\n`), file.data, Buffer.from(`\r\n--${boundary}--\r\n`));
  return { body: Buffer.concat(parts), type: `multipart/form-data; boundary=${boundary}` };
}

/** `preview`: words shown while the person is still talking, skipped ("") when the speech service is busy. */
export type Stt = (wav: Buffer, signal?: AbortSignal, preview?: boolean) => Promise<string>;

/** Length of a WAV recording in seconds, from its header (byte rate at offset 28); 0 when it is not a WAV. */
function wavSeconds(wav: Buffer): number {
  if (wav.length < 44 || wav.toString("latin1", 0, 4) !== "RIFF") return 0;
  const byteRate = wav.readUInt32LE(28);
  return byteRate > 0 ? Math.max(0, wav.length - 44) / byteRate : 0;
}

/**
 * Speech-to-text du parcours par défaut : Ollobu (natif, gratuit, sans budget) quand il est
 * configuré et consenti ; repli propre sur la reconnaissance locale gratuite si le serveur
 * vocal est absent — jamais de repli silencieux vers un fournisseur payant.
 */
export function sttFor(userId: string, lang?: string, botId?: string | null, purpose?: "call"): Stt | null {
  // Ollobu configuré mais pas consenti (ou accord retiré) : aucun audio ne part, pas de contournement silencieux.
  const ov = ollobuView(userId);
  if (ov.configured && !ov.consent)
    return async () => { throw new OllobuError("consentement", "Your agreement is needed before your voice is sent to the Ollobu server. You can accept or withdraw it in Settings → Voice.", 403); };
  if (ollobuReady(userId)) {
    const legacy = voiceSettings(userId).stt.provider === "whisper-cpp" ? legacySttFor(userId, lang, botId, purpose) : null;
    return async (wav, signal, preview) => {
      try { return await ollobuDictee(userId, wav, lang ?? "", signal); }
      catch (x) {
        if (legacy && x instanceof OllobuError && (x.code === "serveur_absent" || x.code === "non_disponible")) return legacy(wav, signal, preview);
        throw x;
      }
    };
  }
  return legacySttFor(userId, lang, botId, purpose);
}

function legacySttFor(userId: string, lang?: string, botId?: string | null, purpose?: "call"): Stt | null {
  const s = voiceSettings(userId);
  const e = endpoint(userId, "stt");
  if (!e) return null;
  const language = (s.stt.language !== "auto" ? s.stt.language : lang && lang !== "auto" ? lang : "").slice(0, 2);
  return async (wav, signal, preview) => {
    assertVoiceBudget(userId, botId);
    if (s.stt.provider === "fish") {
      const model = fishSttModel(s.stt.model);
      const r = await fishAsr(e.key!, wav, { language, model }, signal);
      recordServiceCost(userId, usageBot(userId, botId), `fish:${model}`, fishAsrCost(r.duration || wavSeconds(wav)), ownPayer());
      return r.text;
    }
    if (s.stt.provider === "elevenlabs") {
      // Billed by ElevenLabs on the account's own plan (minutes of transcription): no price is recorded here.
      return (await elevenStt(e.key!, wav, { language, model: elevenSttModel(s.stt.model) }, signal)).text;
    }
    if (s.stt.provider === "whisper-cpp") {
      const form = multipart(whisperFields(wav, language, e.trusted, purpose === "call"), { field: "file", name: "audio.wav", type: "audio/wav", data: wav });
      const until = signal ?? AbortSignal.timeout(30_000);
      return await inSttLine(e.url, preview ? "preview" : purpose === "call" ? "call" : "other", until, async () => {
        const res = await go(e, `${e.url}/inference`, { method: "POST", headers: { "content-type": form.type }, body: new Uint8Array(form.body), signal: until });
        if (!res.ok) throw new Error(`speech-to-text answered ${res.status}`);
        return whisperText(((await firstJson(res)) as { text?: string }).text);
      }) ?? "";
    }
    const form = multipart({ model: s.stt.model || "gpt-4o-mini-transcribe", response_format: "json", ...(language ? { language } : {}) }, { field: "file", name: "audio.wav", type: "audio/wav", data: wav });
    const res = await go(e, `${e.url}/v1/audio/transcriptions`, { method: "POST", headers: { "content-type": form.type, ...(e.key ? { authorization: `Bearer ${e.key}` } : {}) }, body: new Uint8Array(form.body), signal: signal ?? AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`speech-to-text answered ${res.status}`);
    if (e.operatorKey) meterOperatorUse(userId, botId ?? null, "voice:speech-to-text", (wavSeconds(wav) / 60) * unitEstimate("sttUsdPerMinute"));
    return String(((await firstJson(res)) as { text?: string }).text ?? "").trim();
  };
}

export interface TtsFor {
  /** The bot that speaks: its own voice (voice/botvoice.ts), speaking rate and language; its usage line. */
  botId?: string | null;
  attended?: boolean;
  /** Another voice to try (the picker's "Listen"), instead of the bot's or the account's: with `provider`. */
  voiceId?: string;
  provider?: "fish" | "kokoro" | "piper" | "omnivoice" | "pocket";
}

/**
 * Text-to-speech du parcours par défaut : la voix Ollobu quand elle est configurée et
 * consentie (gratuite, sans budget). Garde-fou : l'audio d'Ollobu n'est joué que s'il
 * correspond au texte demandé — sinon, ou si le serveur vocal est absent, repli propre
 * sur la voix locale gratuite (Piper/Kokoro/Pocket), jamais un fournisseur payant.
 */
export function ttsFor(userId: string, opts: TtsFor = {}): Tts | null {
  if (ollobuReady(userId) && !opts.voiceId) {
    const s = voiceSettings(userId);
    const botVoice = botVoiceFor(userId, opts.botId);
    const freeLegacy = ["piper", "kokoro", "pocket", "omnivoice"].includes(s.tts.provider) || (botVoice !== null && botVoice.provider !== "fish");
    const legacy = freeLegacy ? legacyTtsFor(userId, opts) : null;
    const norm = (x: string) => x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const synth: Tts = async (text, signal) => {
      try {
        const r = await ollobuAppel(userId, { texte: text, lang: "" }, signal);
        const spoken = r.reponse || r.texte;
        if (r.audio && r.audio.length && (!spoken || norm(spoken) === norm(text) || norm(spoken).startsWith(norm(text).slice(0, 60)))) return r.audio;
        if (legacy) return legacy(text, signal);
        throw new OllobuError("non_disponible", "The Ollobu voice returned no audio for this sentence. Written conversation continues.", 501);
      } catch (x) {
        if (legacy && x instanceof OllobuError && (x.code === "serveur_absent" || x.code === "non_disponible")) return legacy(text, signal);
        throw x;
      }
    };
    return synth;
  }
  return legacyTtsFor(userId, opts);
}

/** Text-to-speech for the account (and, with `botId`, in that bot's own voice when it has one). */
function legacyTtsFor(userId: string, opts: TtsFor = {}): Tts | null {
  const synth = rawTtsFor(userId, opts);
  if (!synth) return null;
  const check = () => assertVoiceBudget(userId, opts.botId, opts.attended ?? (opts.botId ? turnAttended(opts.botId) : true));
  const wrapped: Tts = async (text, signal) => { check(); return synth(text, signal); };
  if (synth.stream) wrapped.stream = async function* (text, signal) {
    check();
    for await (const chunk of synth.stream!(text, signal)) { check(); yield chunk; }
  };
  return wrapped;
}
function rawTtsFor(userId: string, opts: TtsFor): Tts | null {
  const s = voiceSettings(userId);
  const bot = opts.botId ? bots.byId(opts.botId) : null;
  const botLang = bot?.voice.lang && bot.voice.lang !== "auto" ? bot.voice.lang : "";
  const speed = bot?.voice.rate ?? 1;
  const fish = (key: string, voiceId: string, language: string): Tts => {
    const model = fishTtsModel(s.tts.provider === "fish" ? s.tts.model : "");
    return async (text, signal) => {
      const wav = await fishTts(key, { text, voiceId, model, language, speed }, signal);
      recordServiceCost(userId, usageBot(userId, opts.botId), `fish:${model}`, fishTtsCost(model, text), ownPayer());
      return wav;
    };
  };
  const kokoro = (e: KokoroEndpoint, voice: string, rate = speed): Tts => Object.assign(
    (text: string, signal?: AbortSignal) => kokoroTts(e, { text, voice, speed: rate }, signal),
    { stream: (text: string, signal?: AbortSignal) => kokoroTtsStream(e, { text, voice, speed: rate }, signal) },
  );
  const omnivoice = (e: OmniVoiceEndpoint, voice: string): Tts => (text, signal) => omnivoiceTts(e, { text, voice, speed, owner: omniOwnerTag(userId) }, signal);
  const pocket = (e: PocketEndpoint, voice: string): Tts => (text, signal) => {
    const [lang, name] = voice.startsWith("clone:") ? ["", voice] : voice.split(":", 2);
    return pocketTts(e, { text, voice: name || voice, language: lang || botLang || undefined, speed, owner: omniOwnerTag(userId) }, signal);
  };
  const piper = (e: PiperEndpoint, voiceId: string, variant = 0): Tts => (text, signal) => piperTts(e, { text, voiceId, rate: speed, variant }, signal);
  // A voice being tried, or the bot's own voice: its provider, whatever the account's default one.
  const selected = opts.botId ? botVoices.get(opts.botId) : null;
  const own = opts.voiceId ? { provider: opts.provider ?? "fish", voiceId: opts.voiceId, language: "" }
    : selected?.provider === "pocket" || selected?.provider === "omnivoice" ? selected : botVoiceFor(userId, opts.botId);
  if (own) {
    if (own.provider === "kokoro") { const e = kokoroEndpoint(userId); return e ? kokoro(e, own.voiceId) : null; }
    if (own.provider === "omnivoice") {
      const e = omnivoiceEndpoint(userId);
      return e && omniVoiceAllowed(e, userId, own.voiceId) ? omnivoice(e, own.voiceId) : null;
    }
    if (own.provider === "pocket") {
      const e = pocketEndpoint(userId);
      return e && pocketVoiceAllowed(e, userId, own.voiceId) ? pocket(e, own.voiceId) : null;
    }
    if (own.provider === "piper") { const e = piperEndpoint(userId); return e ? piper(e, own.voiceId) : null; }
    const key = fishKey(userId);
    return key ? fish(key, own.voiceId, own.language || botLang) : null;
  }
  // No voice of its own: the free voice it was given automatically (distinct from the account's other bots).
  const auto = autoVoiceFor(userId, opts.botId);
  if (auto?.voice.provider === "kokoro") {
    const e = kokoroEndpoint(userId);
    // The pace variant (voice/piper.ts PIPER_VARIANTS) as Kokoro's speed: a longer phoneme is a slower voice.
    if (e) return kokoro(e, auto.voice.id, speed / PIPER_VARIANTS[auto.variant][0]);
  } else if (auto) { const e = piperEndpoint(userId); if (e) return piper(e, auto.voice.id, auto.variant); }
  const e = endpoint(userId, "tts");
  if (!e) {
    // Internal engine (no client setup, no external key): the bundled Pocket sidecar, in the bot's language.
    const pe = pocketEndpoint(userId);
    return pe ? pocket(pe, pocketDefaultVoice(botLang || users.localeOf(userId))) : null;
  }
  if (s.tts.provider === "fish") return fish(e.key!, s.tts.voice, botLang);
  if (s.tts.provider === "elevenlabs") {
    // The account's chosen ElevenLabs voice, else the first voice of its ElevenLabs list. Billed on its plan's characters.
    const key = e.key!; const model = elevenTtsModel(s.tts.model);
    const voice = async (signal?: AbortSignal) => {
      signal?.throwIfAborted();
      return validElevenVoiceId(s.tts.voice) ? s.tts.voice : (await elevenVoices(key, userId, signal))[0]?.id ?? "";
    };
    return Object.assign(
      async (text: string, signal?: AbortSignal) => elevenTts(key, { text, voiceId: await voice(signal), model, language: botLang, speed }, signal),
      { stream: async function* (text: string, signal?: AbortSignal) {
        yield* elevenTtsStream(key, { text, voiceId: await voice(signal), model, language: botLang, speed }, signal);
      } },
    );
  }
  if (s.tts.provider === "kokoro") return kokoro({ url: e.url, trusted: e.trusted }, s.tts.voice);
  if (s.tts.provider === "omnivoice") return omniVoiceAllowed({ url: e.url, trusted: e.trusted }, userId, s.tts.voice) ? omnivoice({ url: e.url, trusted: e.trusted }, s.tts.voice) : null;
  if (s.tts.provider === "pocket") return pocketVoiceAllowed({ url: e.url, trusted: e.trusted }, userId, s.tts.voice) ? pocket({ url: e.url, trusted: e.trusted }, s.tts.voice) : null;
  if (s.tts.provider === "piper") return piper({ url: e.url, trusted: e.trusted }, s.tts.voice);
  return async (text, signal) => {
    const req = { url: `${e.url}/v1/audio/speech`, body: { model: s.tts.model || "gpt-4o-mini-tts", input: text, voice: s.tts.voice || "marin", response_format: "wav" } };
    const res = await go(e, req.url, { method: "POST", headers: { "content-type": "application/json", ...(e.key ? { authorization: `Bearer ${e.key}` } : {}) }, body: JSON.stringify(req.body), signal: signal ?? AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`text-to-speech answered ${res.status}`);
    if (e.operatorKey) meterOperatorUse(userId, opts.botId ?? null, "voice:text-to-speech", (text.length / 1000) * unitEstimate("ttsUsdPer1kChars"));
    return await firstBytes(res, ANSWER_BYTES);
  };
}

/**
 * Which speech-to-text runs for the account, and whether it costs anything (shown next to the Telegram voice-note
 * transcription switch, telegramvoice.ts): "local" = the whisper.cpp bundled with this server (free); "own-server" = a
 * free server whose address the account typed (whisper.cpp or an OpenAI-compatible one without a key); "paid" = OpenAI
 * with a key, or Fish Audio (billed per minute by them); "none" = nothing set up.
 */
export function sttCost(userId: string): { provider: SttProvider | "ollobu" | null; cost: "local" | "own-server" | "paid" | "none" } {
  if (ollobuReady(userId)) return { provider: "ollobu", cost: "local" };
  const s = voiceSettings(userId);
  const e = endpoint(userId, "stt");
  if (!e) return { provider: null, cost: "none" };
  const p = s.stt.provider;
  if (p === "fish" || p === "elevenlabs") return { provider: p, cost: "paid" };
  if (p === "openai") return { provider: p, cost: e.key ? "paid" : "own-server" };
  return { provider: p, cost: e.trusted ? "local" : "own-server" };
}

/**
 * L167: the account's OWN OpenAI key, as saved for its OpenAI speech services (never the server's OPENAI_API_KEY, never a
 * key given for another address). null when it saved none.
 */
export function ownOpenAiKey(userId: string): string | null {
  const s = voiceSettings(userId);
  const stored = read(userId);
  for (const which of ["stt", "tts"] as const) {
    const enc = stored[which === "stt" ? "sttKeyEnc" : "ttsKeyEnc"];
    if (enc && s[which].provider === "openai" && !s[which].url) { try { return unseal(enc); } catch { /* unreadable: skip */ } }
  }
  return null;
}
