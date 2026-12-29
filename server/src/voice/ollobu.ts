import { createHash } from "node:crypto";
import { q } from "../db.js";
import { seal, unseal } from "../auth.js";
import { guardedFetch } from "../net.js";

/**
 * Voix Ollobu — le moteur vocal natif et gratuit de Sklubot (intégration du 28/12/2026).
 *
 * Ollobu est le serveur vocal du propriétaire (dépôt voix-ollobu, `serveur_vocal.py`) :
 * `GET /sante`, `POST /dictee` (texte ou `audio_base64`), `POST /appel`,
 * `POST /consentement`, authentification par en-tête `X-Voix-Jeton` et isolation
 * par client via `X-Ollobu-Client`. Quand il est configuré et consenti, il est le
 * parcours par défaut de la dictée et de l'appel : aucun fournisseur payant, aucun
 * budget, aucun prix — la voix est native, gratuite et premium. Les anciens
 * fournisseurs (dont les payants Fish Audio / ElevenLabs / OpenAI) sortent du
 * parcours par défaut et ne restent qu'en choix explicite hors Ollobu.
 *
 * Réglage « Voix Ollobu » (Réglages → Voix) : l'adresse du serveur et le jeton
 * vivent hors du code — jeton scellé dans les réglages du compte (jamais renvoyé
 * au navigateur), ou variables d'environnement de l'opérateur
 * `OLLOBU_VOICE_URL` / `OLLOBU_VOICE_TOKEN`. Une adresse tapée par l'utilisateur
 * passe par guardedFetch (jamais le réseau interne du serveur) ; l'adresse de
 * l'opérateur est de confiance, comme les services vocaux intégrés.
 *
 * Consentement : aucun audio ne part sans l'accord explicite du compte, révocable
 * à tout moment dans les réglages (la révocation locale vaut immédiatement, même
 * si le serveur vocal est absent). Serveur absent : repli propre — les appelants
 * (providers.ts) retombent sur la voix locale gratuite quand elle existe, sinon
 * l'erreur française ci-dessous s'affiche et la conversation texte continue.
 */

export type OllobuCode = "non_configure" | "consentement" | "jeton_refuse" | "serveur_absent" | "non_disponible" | "erreur";

/** Une erreur Ollobu, avec le message français montré à la personne (jamais un détail technique brut). */
export class OllobuError extends Error {
  /** `en` : la clé anglaise du message (localisée par la route selon la langue du compte) ; `message` : le français. */
  constructor(public code: OllobuCode, public en: string, public status: number) {
    super(OLLOBU_FR[en] ?? en);
    this.name = "OllobuError";
  }
}

/** Les messages Ollobu : clé anglaise → français (les autres langues : server/src/lang). */
export const OLLOBU_FR: Record<string, string> = {
  "The Ollobu voice is not set up yet. Add your voice server address in Settings → Voice.": "La voix Ollobu n'est pas encore réglée. Ajoute l'adresse de ton serveur vocal dans Réglages → Voix.",
  "Your agreement is needed before your voice is sent to the Ollobu server. You can accept or withdraw it in Settings → Voice.": "Ton accord est nécessaire avant d'envoyer ta voix au serveur Ollobu. Tu peux l'accepter ou le retirer dans Réglages → Voix.",
  "The Ollobu voice server refused the token. Check the token in Settings → Voice.": "Le serveur vocal Ollobu a refusé le jeton. Vérifie le jeton dans Réglages → Voix.",
  "The Ollobu voice server is not answering right now. Written conversation continues; try the voice again in a moment.": "Le serveur vocal Ollobu ne répond pas pour le moment. La conversation écrite continue ; réessaie la voix dans un instant.",
  "Ollobu transcription is not enabled on your voice server yet.": "La transcription Ollobu n'est pas encore activée sur ton serveur vocal.",
  "The Ollobu voice ran into a problem. Try again in a moment.": "La voix Ollobu a rencontré un problème. Réessaie dans un instant.",
  "This voice server address is not valid (https://… expected).": "Cette adresse de serveur vocal n'est pas valable (https://… attendu).",
  "Ollobu voice server connected: the native free voice is ready.": "Serveur vocal Ollobu connecté : la voix native gratuite est prête.",
  "The Ollobu voice returned no audio for this sentence. Written conversation continues.": "La voix Ollobu n'a pas renvoyé d'audio pour cette phrase. La conversation écrite continue.",
};
const MSG = {
  nonConfigure: "The Ollobu voice is not set up yet. Add your voice server address in Settings → Voice.",
  consentement: "Your agreement is needed before your voice is sent to the Ollobu server. You can accept or withdraw it in Settings → Voice.",
  jetonRefuse: "The Ollobu voice server refused the token. Check the token in Settings → Voice.",
  serveurAbsent: "The Ollobu voice server is not answering right now. Written conversation continues; try the voice again in a moment.",
  nonDisponible: "Ollobu transcription is not enabled on your voice server yet.",
  erreur: "The Ollobu voice ran into a problem. Try again in a moment.",
  adresseInvalide: "This voice server address is not valid (https://… expected).",
} as const;

/** Ce que l'écran voit du réglage Ollobu — jamais le jeton, seulement s'il est enregistré. */
export interface OllobuView {
  url: string;
  hasToken: boolean;
  consent: boolean;
  configured: boolean;
  /** "compte" : réglé par la personne ; "serveur" : fourni par l'opérateur (variables d'environnement). */
  source: "compte" | "serveur" | "";
}

interface StoredOllobu { url?: string; consent?: boolean; consentAt?: number }
interface StoredVoice { ollobu?: StoredOllobu; ollobuTokenEnc?: string; [k: string]: unknown }

const readVoice = (userId: string): StoredVoice => {
  try { return JSON.parse(q.get<{ voice: string }>("SELECT voice FROM settings WHERE user_id = ?", userId)?.voice || "{}") as StoredVoice; }
  catch { return {}; }
};
const writeVoice = (userId: string, v: StoredVoice) =>
  q.run("INSERT INTO settings (user_id, voice) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET voice = excluded.voice", userId, JSON.stringify(v));

const cleanUrl = (v: unknown): string => {
  const s = typeof v === "string" ? v.trim().slice(0, 300) : "";
  if (!s) return "";
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) && !u.username && !u.password ? s.replace(/\/$/, "") : ""; }
  catch { return ""; }
};

const envUrl = () => cleanUrl(process.env.OLLOBU_VOICE_URL ?? "");
const envToken = () => (process.env.OLLOBU_VOICE_TOKEN ?? "").trim();

interface Endpoint { url: string; token: string; trusted: boolean; consent: boolean }

function endpoint(userId: string): Endpoint | null {
  const v = readVoice(userId);
  const ownUrl = cleanUrl(v.ollobu?.url);
  const ownToken = v.ollobuTokenEnc ? unseal(v.ollobuTokenEnc) ?? "" : "";
  const consent = v.ollobu?.consent === true;
  if (ownUrl) return { url: ownUrl, token: ownToken, trusted: false, consent };
  const url = envUrl();
  return url ? { url, token: envToken(), trusted: true, consent } : null;
}

export function ollobuView(userId: string): OllobuView {
  const v = readVoice(userId);
  const ownUrl = cleanUrl(v.ollobu?.url);
  const e = endpoint(userId);
  return {
    url: ownUrl || envUrl(),
    hasToken: !!(v.ollobuTokenEnc || envToken()),
    consent: v.ollobu?.consent === true,
    configured: !!e,
    source: ownUrl ? "compte" : e ? "serveur" : "",
  };
}

/** Ollobu est-il le parcours vocal par défaut de ce compte (configuré + consenti) ? */
export const ollobuReady = (userId: string): boolean => { const e = endpoint(userId); return !!e && e.consent; };

/**
 * Enregistre le réglage « Voix Ollobu ». `url` : nouvelle adresse ("" = revenir à celle du serveur) ;
 * `token` : nouveau jeton scellé ("" = garder, null = retirer) ; `consent` : accord ou révocation.
 * Le jeton n'est jamais renvoyé.
 */
export function saveOllobuSettings(userId: string, f: { url?: unknown; token?: unknown; consent?: unknown }): OllobuView {
  const v = readVoice(userId);
  const cur: StoredOllobu = { ...(v.ollobu ?? {}) };
  if (f.url !== undefined) {
    const raw = typeof f.url === "string" ? f.url.trim() : "";
    if (raw && !cleanUrl(raw)) throw new OllobuError("erreur", MSG.adresseInvalide, 400);
    cur.url = cleanUrl(raw);
  }
  if (typeof f.consent === "boolean") { cur.consent = f.consent; cur.consentAt = Date.now(); }
  v.ollobu = cur;
  if (f.token === null) delete v.ollobuTokenEnc;
  else if (typeof f.token === "string" && f.token.trim()) v.ollobuTokenEnc = seal(f.token.trim().slice(0, 500));
  writeVoice(userId, v);
  return ollobuView(userId);
}

/** L'identifiant de client envoyé à Ollobu : stable par compte, sans révéler l'identifiant interne. */
export const ollobuClientId = (userId: string) => `sklubot-${createHash("sha256").update(userId).digest("hex").slice(0, 24)}`;

const TIMEOUT_MS = 30_000;

async function call(userId: string, path: string, body?: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, any>> {
  const e = endpoint(userId);
  if (!e) throw new OllobuError("non_configure", MSG.nonConfigure, 409);
  const init: RequestInit = {
    method: body ? "POST" : "GET",
    headers: {
      "content-type": "application/json",
      ...(e.token ? { "x-voix-jeton": e.token } : {}),
      "x-ollobu-client": ollobuClientId(userId),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: signal ?? AbortSignal.timeout(TIMEOUT_MS),
  };
  let res: Response;
  try {
    res = e.trusted ? await fetch(`${e.url}${path}`, init) : await guardedFetch(`${e.url}${path}`, init);
  } catch (x) {
    if (signal?.aborted) throw x;
    throw new OllobuError("serveur_absent", MSG.serveurAbsent, 502);
  }
  if (res.status === 401) throw new OllobuError("jeton_refuse", MSG.jetonRefuse, 401);
  if (res.status === 403) throw new OllobuError("consentement", MSG.consentement, 403);
  if (res.status === 501) throw new OllobuError("non_disponible", MSG.nonDisponible, 501);
  if (!res.ok) throw new OllobuError("erreur", MSG.erreur, 502);
  const data = await res.json().catch(() => ({}));
  return data && typeof data === "object" ? data as Record<string, any> : {};
}

const requireConsent = (userId: string) => {
  const e = endpoint(userId);
  if (!e) throw new OllobuError("non_configure", MSG.nonConfigure, 409);
  if (!e.consent) throw new OllobuError("consentement", MSG.consentement, 403);
};

const textOf = (d: Record<string, any>, keys: string[]): string => {
  for (const k of keys) if (typeof d[k] === "string" && d[k].trim()) return d[k].trim();
  return "";
};

/** État de connexion clair, pour Réglages → Voix : le serveur répond-il, et le jeton est-il accepté ? */
export async function ollobuHealth(userId: string): Promise<{ ok: boolean; message: string }> {
  try {
    await call(userId, "/sante");
    return { ok: true, message: OLLOBU_FR["Ollobu voice server connected: the native free voice is ready."] };
  } catch (x) {
    return { ok: false, message: x instanceof OllobuError ? x.message : OLLOBU_FR[MSG.erreur] };
  }
}

/**
 * Transmet l'accord (ou sa révocation) au serveur vocal. La révocation locale est
 * déjà enregistrée par saveOllobuSettings : si le serveur est absent, elle vaut
 * quand même ici, et aucun audio ne partira.
 */
export async function ollobuConsent(userId: string, granted: boolean): Promise<OllobuView> {
  const view = saveOllobuSettings(userId, { consent: granted });
  if (view.configured) {
    try { await call(userId, "/consentement", { accord: granted, consent: granted, granted }); }
    catch (x) { if (granted) throw x; /* révocation : le local fait foi, serveur absent ou non */ }
  }
  return view;
}

/** Dictée : un enregistrement WAV → le texte, via POST /dictee. Aucun envoi sans accord. */
export async function ollobuDictee(userId: string, wav: Buffer, lang = "", signal?: AbortSignal): Promise<string> {
  requireConsent(userId);
  const langue = lang.slice(0, 10);
  const d = await call(userId, "/dictee", { audio_base64: wav.toString("base64"), ...(langue ? { langue, language: langue } : {}) }, signal);
  return textOf(d, ["texte", "text", "transcription"]);
}

export interface OllobuAppelResult { texte: string; reponse: string; audio: Buffer | null }

/**
 * Appel compagnon : une phrase dite (audio) ou écrite (texte) → la transcription,
 * la réponse et, quand le serveur la fournit, la voix de la réponse (audio WAV).
 * Aucun envoi sans accord.
 */
export async function ollobuAppel(userId: string, input: { texte?: string; audio?: Buffer; lang?: string }, signal?: AbortSignal): Promise<OllobuAppelResult> {
  requireConsent(userId);
  const langue = (input.lang ?? "").slice(0, 10);
  const d = await call(userId, "/appel", {
    ...(input.texte ? { texte: input.texte.slice(0, 4000), text: input.texte.slice(0, 4000) } : {}),
    ...(input.audio ? { audio_base64: input.audio.toString("base64") } : {}),
    ...(langue ? { langue, language: langue } : {}),
  }, signal);
  const audioB64 = typeof d.audio_base64 === "string" ? d.audio_base64 : "";
  return {
    texte: textOf(d, ["texte", "transcription", "text"]),
    reponse: textOf(d, ["reponse", "réponse", "response", "answer"]),
    audio: audioB64 ? Buffer.from(audioB64, "base64") : null,
  };
}

/** Audio for reading existing companion text: only an exact reported answer, never a new answer or transcript. */
export async function ollobuSpeak(userId: string, text: string, lang = "", signal?: AbortSignal): Promise<Buffer | null> {
  const r = await ollobuAppel(userId, { texte: text, lang }, signal);
  // A transcript merely describes the input, not what the returned audio says.
  // Normalise Unicode and spacing only; preserving punctuation also preserves numbers and meaning.
  const norm = (s: string) => s.normalize("NFC").replace(/\s+/gu, " ").trim();
  const expected = norm(text);
  return r.audio?.length && expected && norm(r.reponse) === expected ? r.audio : null;
}
