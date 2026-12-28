import { randomUUID } from "node:crypto";
import { storeBytes } from "../computer.js";
import type { Context, Hono } from "hono";
import { audit, bots, clip, type BotRecord, type UserRecord } from "../store.js";
import type { BotVoiceChoice } from "../shared.js";
import { botVoices, validBotVoice } from "./botvoice.js";

/**
 * Account deletion (routes.ts removeAccountData): the account's voice clones (biometric data) are deleted with it on
 * both internal engines, as App Store and Google Play require. An engine that cannot be reached is reported, not
 * allowed to block the deletion of the account itself. Returns how many clones were deleted.
 */
export async function removeVoiceClones(userId: string): Promise<number> {
  const owner = omniOwnerTag(userId);
  const own = (vs: { id: string; kind: string; owner: string }[]) => vs.filter((v) => v.kind === "clone" && v.owner === owner).map((v) => v.id.replace(/^clone:/, ""));
  let removed = 0;
  const p = pocketEndpoint(userId);
  if (p) try { for (const id of own(await pocketVoices(p))) { await pocketDeleteClone(p, id, owner); removed++; } } catch (x) { console.warn(`[voice] account deletion: Pocket TTS clones not all removed: ${clip((x as Error).message, 200)}`); }
  const o = omnivoiceEndpoint(userId);
  if (o) try { for (const id of own(await omnivoiceVoices(o))) { await omnivoiceDeleteClone(o, id, owner); removed++; } } catch (x) { console.warn(`[voice] account deletion: OmniVoice clones not all removed: ${clip((x as Error).message, 200)}`); }
  return removed;
}

const CLONE_CONSENT = "Confirm that this is your own voice, or that the person gave you their written consent to clone it.";
import { FishError, fishCheckKey, fishVoice, fishVoices, validVoiceId } from "./fish.js";
import { ELEVEN_HINTS, ElevenError, elevenVoices } from "./elevenlabs.js";
import { localize } from "../lang/index.js";
import { fishBulkProposals } from "./fishbulk.js";
import { kokoroVoices } from "./kokoro.js";
import { validOmniVoice, omnivoiceCreateClone, omnivoiceDeleteClone, omnivoiceVoices, omniOwnerTag } from "./omnivoice.js";
import { validPocketVoice, pocketCreateClone, pocketDeleteClone, pocketVoices } from "./pocket.js";
import { availablePiperVoices, PIPER_MODELS, piperModelsNow, piperVoice } from "./piper.js";
import { REALTIME_MODELS, REALTIME_VOICES, realtimeSettings, realtimeStatus, XAI_VOICES } from "./realtime.js";
import { autoVoices, botVoiceFor, botVoiceRow, elevenKey, fishKey, kokoroEndpoint, omnivoiceEndpoint, piperEndpoint, pocketEndpoint, ttsFor, voiceSettings, voiceStatus } from "./providers.js";
import { OLLOBU_FR, OllobuError, ollobuAppel, ollobuConsent, ollobuHealth, ollobuView, saveOllobuSettings } from "./ollobu.js";

/**
 * Routes of the voice per bot and of the voice pickers (Fish Audio's library, the self-hosted Kokoro's voices). All
 * behind the session like every /api route. The Fish Audio key is the CALLER's own (sealed in their settings, never sent
 * back); a bot's voice is set by its owner only (a workspace member could otherwise spend the owner's key through the
 * preview). No route takes an id of someone else's thing other than /bots/:id, which is the caller's own bot or a 404.
 *
 *  GET  /voice/fish/voices?q=&language=&page=&self=1&licensed=1  → { items: FishVoice[], total, hasMore, page }
 *  GET  /voice/elevenlabs/voices                               → { voices: ElevenVoice[] } (the account's ElevenLabs voices)
 *  GET  /voice/fish/voice?id=                                    → { voice: FishVoice } (checks a pasted id)
 *  GET  /voice/kokoro/voices                                     → { voices: KokoroVoice[] }
 *  GET  /bots/:id/voice/choice                                   → { choice: BotVoiceChoice | null, account, fish, kokoro }
 *  PUT  /bots/:id/voice/choice { provider, voiceId, name?, author?, language? } | { voiceId: null }
 *  POST /bots/:id/voice/preview { provider, voiceId, text? }     → audio/wav (a short sample in the bot's language)
 *  GET  /voice/piper/voices                                      → { voices: PiperVoiceInfo[], models, available } (free voices)
 *  GET  /voice/bots                                              → { bots: BotVoiceRow[], piper, fish } (the caller's bots)
 *  POST /voice/fish/bulk/propose                                 → { proposals: FishBulkProposal[] } (reads the library only)
 *  POST /voice/fish/bulk/apply { items: [{ botId, voiceId, name?, author?, language? }] } → { applied, bots }
 *    (the caller's own agent bots only; any other id is skipped, never an error that would tell it exists)
 *  GET  /voice/realtime                                          → L167 { realtime: RealtimeStatus, models, voices }
 *  PUT  /voice/realtime { enabled?, model?, voice? }              → the same (the caller's own setting; off by default)
 * `provider` is "fish" | "kokoro" | "piper" | "omnivoice" wherever a voice is named.
 */

type Env = { Variables: { user: UserRecord } };
/** French of the messages below; the other languages are in server/src/lang (key = the English text). */
const VOICE_FR: Record<string, string> = {
  "That bot does not exist.": "Ce bot n'existe pas.",
  "Add your ElevenLabs API key in Settings → Voice first.": "Ajoute d'abord ta clé API ElevenLabs dans Réglages → Voix.",
  "Choose an ElevenLabs voice in Settings → Voice first.": "Choisis d'abord une voix ElevenLabs dans Réglages → Voix.",
  "ElevenLabs refused the API key. Check it in Settings → Voice.": "ElevenLabs a refusé la clé API. Vérifie-la dans Réglages → Voix.",
  "No characters left on your ElevenLabs plan this month.": "Plus de caractères sur ton offre ElevenLabs ce mois-ci.",
  "Too many requests at once for your ElevenLabs plan. Try again in a moment.": "Trop de demandes en même temps pour ton offre ElevenLabs. Réessaie dans un instant.",
  "This voice or model was not found on your ElevenLabs account.": "Cette voix ou ce modèle est introuvable sur ton compte ElevenLabs.",
  "ElevenLabs did not answer. Try again in a moment.": "ElevenLabs n'a pas répondu. Réessaie dans un instant.",
  "ElevenLabs sent back an empty answer. Try again.": "ElevenLabs a renvoyé une réponse vide. Réessaie.",
  "This is not a voice id.": "Ce n'est pas un identifiant de voix.",
  "This is not a Piper voice.": "Ce n'est pas une voix Piper.",
  "This is not a Kokoro voice.": "Ce n'est pas une voix Kokoro.",
  "No speech service is configured.": "Aucun service de voix n'est configuré.",
  "Kokoro is not set up on this server.": "Kokoro n'est pas installé sur ce serveur.",
  "Kokoro is not set up on this server (see docs/INSTALLATION-VPS.md, profile kokoro).": "Kokoro n'est pas installé sur ce serveur (voir docs/INSTALLATION-VPS.md, profil kokoro).",
  "The free voices (Piper) are not running on this server.": "Les voix gratuites (Piper) ne tournent pas sur ce serveur.",
  "Piper is not available on this server.": "Piper n'est pas disponible sur ce serveur.",
  "This is not an OmniVoice voice.": "Ce n'est pas une voix OmniVoice.",
  "OmniVoice is not set up on this server.": "OmniVoice n'est pas installé sur ce serveur.",
  "OmniVoice is not set up on this server (see docs/INSTALLATION-VPS.md, profile omnivoice).": "OmniVoice n'est pas installé sur ce serveur (voir docs/INSTALLATION-VPS.md, profil omnivoice).",
  "OmniVoice is not available on this server.": "OmniVoice n'est pas disponible sur ce serveur.",
  "Send a reference audio file.": "Envoyez un fichier audio de référence.",
  "That clone does not exist.": "Ce clone n'existe pas.",
  "Confirm that this is your own voice, or that the person gave you their written consent to clone it.": "Confirme que c'est ta propre voix, ou que la personne t'a donné son accord écrit pour la cloner.",
  "This is not a Pocket TTS voice.": "Ce n'est pas une voix Pocket TTS.",
  "Pocket TTS is not set up on this server.": "Pocket TTS n'est pas installé sur ce serveur.",
  "Pocket TTS is not available on this server.": "Pocket TTS n'est pas disponible sur ce serveur.",
  "Reference audio is too large (25 MB at most).": "L'audio de référence est trop volumineux (25 Mo maximum).",
  "This voice is unavailable for this account.": "Cette voix n’est pas disponible pour ce compte.",
  "The voice catalogue is unavailable.": "Le catalogue vocal est indisponible.",
  "Invalid voice or line.": "Voix ou réplique invalide.",
  "The voice could not be generated.": "La voix n'a pas pu être générée.",
  "enabled must be true or false.": "enabled doit valoir true ou false.",
  "The Ollobu voice ran into a problem. Try again in a moment.": "La voix Ollobu a rencontré un problème. Réessaie dans un instant.",
};
/** An error answer, in the account's language (a text without translation stays as it is). */
const err = (c: Context, status: 400 | 401 | 403 | 404 | 409 | 501 | 502, error: string, code?: string) => {
  const locale = (c.get("user") as UserRecord | undefined)?.locale;
  return c.json({ error: localize(locale, error, VOICE_FR), ...(code ? { code } : {}) }, status);
};
/** An ElevenLabs failure: the person gets the short reason in their language, the server's log keeps the details. */
const elevenProblem = (c: Context, e: ElevenError) => {
  console.warn(`[voice] ${clip(e.message, 300)}`);
  return err(c, e.status === 400 ? 400 : 502, e.hint, "elevenlabs");
};
const json = async (c: Context): Promise<Record<string, any>> => { const b = await c.req.json().catch(() => ({})); return b && typeof b === "object" ? b : {}; };
const ownAgent = (c: Context<Env>): BotRecord | null => { const b = bots.owned(c.get("user").id, c.req.param("id") ?? ""); return b && b.kind === "agent" ? b : null; };
const NOT_FOUND = "That bot does not exist.";
const providerOf = (p: unknown): "fish" | "kokoro" | "piper" | "omnivoice" | "pocket" => (p === "kokoro" ? "kokoro" : p === "piper" ? "piper" : p === "omnivoice" ? "omnivoice" : p === "pocket" ? "pocket" : "fish");
/** At most this many bots in one "give a Fish Audio voice to all my bots". */
const BULK_MAX = 50;
const fishProblem = (c: Context, e: unknown) => (e instanceof FishError ? err(c, e.status === 400 || e.status === 404 ? e.status : 502, e.message, "fish") : err(c, 502, `Fish Audio: ${clip((e as Error).message, 200)}`, "fish"));

/** The sample read by "Listen", in the bot's language (the first two letters of a BCP-47 tag). */
const SAMPLES: Record<string, string> = {
  fr: "Bonjour, je suis {name}. Voici ma voix : est-ce qu'elle te plaît ?",
  en: "Hello, I'm {name}. This is my voice: do you like it?",
  es: "Hola, soy {name}. Esta es mi voz: ¿te gusta?",
  de: "Hallo, ich bin {name}. Das ist meine Stimme: gefällt sie dir?",
  it: "Ciao, sono {name}. Questa è la mia voce: ti piace?",
  pt: "Olá, eu sou {name}. Esta é a minha voz: você gosta?",
  ja: "こんにちは、{name}です。これが私の声です。気に入ってもらえるかな？",
  zh: "你好，我是{name}。这是我的声音，你喜欢吗？",
  ar: "مرحبًا، أنا {name}. هذا صوتي: هل يعجبك؟",
  hi: "नमस्ते, मैं {name} हूँ। यह मेरी आवाज़ है: क्या आपको पसंद आई?",
};
export const sampleText = (lang: string, name: string) => (SAMPLES[lang.slice(0, 2).toLowerCase()] ?? SAMPLES.en).replace("{name}", name.slice(0, 40));

export function registerVoiceRoutes(api: Hono<Env>) {
  // ── Voix Ollobu (voice/ollobu.ts) : le moteur vocal natif et gratuit, parcours par défaut ──
  // Le jeton est scellé hors du code et n'est jamais renvoyé ; le consentement est révocable.
  const ollobuProblem = (c: Context, x: unknown) =>
    x instanceof OllobuError ? c.json({ error: localize((c.get("user") as UserRecord | undefined)?.locale, x.en, OLLOBU_FR), code: `ollobu_${x.code}` }, (x.status === 400 || x.status === 401 || x.status === 403 || x.status === 409 || x.status === 501 ? x.status : 502) as 400 | 401 | 403 | 409 | 501 | 502)
      : err(c, 502, "The Ollobu voice ran into a problem. Try again in a moment.", "ollobu_erreur");
  api.get("/voice/ollobu", (c) => c.json({ ollobu: ollobuView(c.get("user").id), status: voiceStatus(c.get("user").id) }));
  api.put("/voice/ollobu", async (c) => {
    const user = c.get("user");
    const b = await json(c);
    try {
      const ollobu = saveOllobuSettings(user.id, { url: b.url, token: b.token });
      audit(user.id, "account", "Réglage Voix Ollobu modifié (adresse/jeton)");
      return c.json({ ollobu, status: voiceStatus(user.id) });
    } catch (x) { return ollobuProblem(c, x); }
  });
  api.get("/voice/ollobu/sante", async (c) => c.json(await ollobuHealth(c.get("user").id)));
  api.post("/voice/ollobu/consentement", async (c) => {
    const user = c.get("user");
    const b = await json(c);
    if (typeof b.accord !== "boolean") return err(c, 400, "enabled must be true or false.");
    try {
      const ollobu = await ollobuConsent(user.id, b.accord);
      audit(user.id, "account", b.accord ? "Consentement voix Ollobu accordé" : "Consentement voix Ollobu retiré");
      return c.json({ ollobu, status: voiceStatus(user.id) });
    } catch (x) { return ollobuProblem(c, x); }
  });
  // Appel compagnon Ollobu : phrase écrite ou dite (audio_base64) → transcription + réponse (+ audio si fourni).
  api.post("/voice/ollobu/appel", async (c) => {
    const user = c.get("user");
    const b = await json(c);
    const texte = typeof b.texte === "string" ? b.texte.trim().slice(0, 4000) : "";
    const audio = typeof b.audio_base64 === "string" && b.audio_base64 ? Buffer.from(b.audio_base64, "base64") : undefined;
    if (!texte && !audio) return err(c, 400, "Invalid voice or line.");
    if (audio && audio.length > 4 * 1024 * 1024) return err(c, 400, "Reference audio is too large (25 MB at most).");
    try {
      const r = await ollobuAppel(user.id, { texte: texte || undefined, audio, lang: typeof b.langue === "string" ? b.langue : user.locale });
      return c.json({ texte: r.texte, reponse: r.reponse, ...(r.audio ? { audio_base64: r.audio.toString("base64") } : {}) });
    } catch (x) { return ollobuProblem(c, x); }
  });

  // L167: the real-time voice model option (voice/realtime.ts). It never shows or takes a key: it uses the one already saved.
  const realtimeView = (userId: string) => ({ realtime: realtimeStatus(userId), models: REALTIME_MODELS, voices: [...REALTIME_VOICES, ...XAI_VOICES] });
  api.get("/voice/realtime", (c) => c.json(realtimeView(c.get("user").id)));
  api.put("/voice/realtime", async (c) => {
    const user = c.get("user");
    const b = await json(c);
    if (b.enabled !== undefined && typeof b.enabled !== "boolean") return err(c, 400, "enabled must be true or false.");
    const next = realtimeSettings.set(user.id, b);
    audit(user.id, "account", `Real-time voice model ${next.enabled ? `on (${next.model}, ${next.voice})` : "off"}`);
    return c.json(realtimeView(user.id));
  });

  // Is the saved Fish Audio key accepted, and how much API credit is left (nothing is synthesized or billed)?
  api.get("/voice/fish/check", async (c) => {
    const key = fishKey(c.get("user").id);
    if (!key) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    try { return c.json(await fishCheckKey(key)); } catch (e) { return fishProblem(c, e); }
  });

  api.get("/voice/fish/voices", async (c) => {
    const key = fishKey(c.get("user").id);
    if (!key) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    try {
      return c.json(await fishVoices(key, c.get("user").id, {
        q: c.req.query("q") ?? "", language: c.req.query("language") ?? "", page: Number(c.req.query("page") ?? 1),
        self: c.req.query("self") === "1", licensed: c.req.query("licensed") === "1",
      }));
    } catch (e) { return fishProblem(c, e); }
  });

  // The account's own ElevenLabs voices, for the voice field of Settings → Voice (voice/elevenlabs.ts).
  api.get("/voice/elevenlabs/voices", async (c) => {
    const key = elevenKey(c.get("user").id);
    if (!key) return err(c, 409, "Add your ElevenLabs API key in Settings → Voice first.", "no_key");
    try { return c.json({ voices: await elevenVoices(key, c.get("user").id) }); }
    catch (e) { return e instanceof ElevenError ? elevenProblem(c, e) : err(c, 502, ELEVEN_HINTS.down, "elevenlabs"); }
  });

  api.get("/voice/fish/voice", async (c) => {
    const key = fishKey(c.get("user").id);
    if (!key) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    const id = (c.req.query("id") ?? "").trim();
    if (!validVoiceId(id)) return err(c, 400, "This is not a Fish Audio voice id.");
    try { return c.json({ voice: await fishVoice(key, id) }); } catch (e) { return fishProblem(c, e); }
  });

  api.get("/voice/kokoro/voices", async (c) => {
    const e = kokoroEndpoint(c.get("user").id);
    if (!e) return err(c, 409, "Kokoro is not set up on this server (see docs/INSTALLATION-VPS.md, profile kokoro).", "no_kokoro");
    try { return c.json({ voices: await kokoroVoices(e) }); } catch (x) { return err(c, 502, `Kokoro: ${clip((x as Error).message, 200)}`, "kokoro"); }
  });

  // OmniVoice (voice/omnivoice.ts): design presets for everyone, clones only the caller's own (owner tag).
  api.get("/voice/omnivoice/voices", async (c) => {
    const userId = c.get("user").id;
    const e = omnivoiceEndpoint(userId);
    if (!e) return err(c, 409, "OmniVoice is not set up on this server (see docs/INSTALLATION-VPS.md, profile omnivoice).", "no_omnivoice");
    try {
      const tag = omniOwnerTag(userId);
      const all = await omnivoiceVoices(e);
      return c.json({ voices: all.filter((v) => v.kind === "design" || v.owner === tag).map(({ owner: _o, ...v }) => v) });
    } catch (x) { return err(c, 502, `OmniVoice: ${clip((x as Error).message, 200)}`, "omnivoice"); }
  });

  // A clone of the caller's own voice (3–10 s sample; the transcript is optional — Whisper on the sidecar
  // transcribes it on CPU when omitted). The reference audio goes straight to the sidecar and is not kept here.
  api.post("/voice/omnivoice/clones", async (c) => {
    const user = c.get("user");
    const e = omnivoiceEndpoint(user.id);
    if (!e) return err(c, 409, "OmniVoice is not set up on this server.", "no_omnivoice");
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!(file instanceof File)) return err(c, 400, "Send a reference audio file.");
    if (!file.size) return err(c, 400, "That file is empty.");
    if (file.size > 25 * 1024 * 1024) return err(c, 400, "Reference audio is too large (25 MB at most).");
    const name = clip(String(form?.get("name") ?? ""), 120) || "Clone";
    // Store rules (App Store / Google Play) and L30: no copy of a voice without the person's consent, attested here.
    if (form?.get("consent") !== "true") return err(c, 400, CLONE_CONSENT);
    const text = clip(String(form?.get("text") ?? ""), 2000);
    try {
      const clone = await omnivoiceCreateClone(e, { audio: Buffer.from(await file.arrayBuffer()), filename: file.name || "ref.wav", name, owner: omniOwnerTag(user.id), text });
      audit(user.id, "account", `OmniVoice clone created: ${clone.name}`);
      return c.json({ clone: { id: clone.id, name: clone.name }, voiceId: `clone:${clone.id}` });
    } catch (x) { return err(c, 502, `OmniVoice: ${clip((x as Error).message, 200)}`, "omnivoice"); }
  });

  api.delete("/voice/omnivoice/clones/:cloneId", async (c) => {
    const user = c.get("user");
    const id = c.req.param("cloneId");
    // Non-revealing: a malformed, unknown or someone else's clone id all answer the same 404.
    const e = omnivoiceEndpoint(user.id);
    if (!e || !/^[a-f0-9]{16}$/.test(id)) return err(c, 404, "That clone does not exist.");
    try {
      await omnivoiceDeleteClone(e, id, omniOwnerTag(user.id));
      const clearedBotChoices = botVoices.forgetClone(user.id, "omnivoice", `clone:${id}`);
      audit(user.id, "account", `OmniVoice clone removed: ${id}`);
      return c.json({ removed: true, clearedBotChoices });
    } catch (x) {
      const msg = (x as Error).message;
      if (msg.includes("403") || msg.includes("404")) return err(c, 404, "That clone does not exist.");
      return err(c, 502, `OmniVoice: ${clip(msg, 200)}`, "omnivoice");
    }
  });

  // Pocket TTS (voice/pocket.ts): catalog voices by language + the account's own clones.
  api.get("/voice/pocket/voices", async (c) => {
    const userId = c.get("user").id;
    const e = pocketEndpoint(userId);
    if (!e) return err(c, 409, "Pocket TTS is not set up on this server.", "no_pocket");
    try {
      const tag = omniOwnerTag(userId);
      const all = await pocketVoices(e);
      return c.json({ voices: all.filter((v) => v.kind === "catalog" || v.owner === tag).map(({ owner: _o, ...v }) => v) });
    } catch (x) { return err(c, 502, `Pocket TTS: ${clip((x as Error).message, 200)}`, "pocket"); }
  });

  api.post("/voice/pocket/clones", async (c) => {
    const user = c.get("user");
    const e = pocketEndpoint(user.id);
    if (!e) return err(c, 409, "Pocket TTS is not set up on this server.", "no_pocket");
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("audio");
    if (!(file instanceof File)) return err(c, 400, "Send a reference audio file.");
    if (!file.size) return err(c, 400, "That file is empty.");
    if (file.size > 25 * 1024 * 1024) return err(c, 400, "Reference audio is too large (25 MB at most).");
    const name = clip(String(form?.get("name") ?? ""), 120) || "Clone";
    // Store rules (App Store / Google Play) and L30: no copy of a voice without the person's consent, attested here.
    if (form?.get("consent") !== "true") return err(c, 400, CLONE_CONSENT);
    const language = clip(String(form?.get("language") ?? ""), 8) || user.locale.slice(0, 2) || "fr";
    try {
      const clone = await pocketCreateClone(e, { audio: Buffer.from(await file.arrayBuffer()), filename: file.name || "ref.wav", name, owner: omniOwnerTag(user.id), language });
      audit(user.id, "account", `Pocket TTS clone created: ${clone.name}`);
      return c.json({ clone: { id: clone.id, name: clone.name }, voiceId: `clone:${clone.id}` });
    } catch (x) { return err(c, 502, `Pocket TTS: ${clip((x as Error).message, 200)}`, "pocket"); }
  });

  api.delete("/voice/pocket/clones/:cloneId", async (c) => {
    const user = c.get("user");
    const id = c.req.param("cloneId");
    const e = pocketEndpoint(user.id);
    if (!e || !/^[a-f0-9]{16}$/.test(id)) return err(c, 404, "That clone does not exist.");
    try {
      await pocketDeleteClone(e, id, omniOwnerTag(user.id));
      const clearedBotChoices = botVoices.forgetClone(user.id, "pocket", `clone:${id}`);
      audit(user.id, "account", `Pocket TTS clone removed: ${id}`);
      return c.json({ removed: true, clearedBotChoices });
    } catch (x) {
      const msg = (x as Error).message;
      if (msg.includes("403") || msg.includes("404")) return err(c, 404, "That clone does not exist.");
      return err(c, 502, `Pocket TTS: ${clip(msg, 200)}`, "pocket");
    }
  });

  api.get("/bots/:id/voice/choice", (c) => {
    const bot = ownAgent(c);
    if (!bot) return err(c, 404, NOT_FOUND);
    const userId = c.get("user").id;
    const s = voiceSettings(userId);
    return c.json({
      choice: botVoices.get(bot.id),
      account: { provider: s.tts.provider, voice: s.tts.voice },
      fish: { hasKey: !!fishKey(userId) },
      kokoro: { available: !!kokoroEndpoint(userId) },
      omnivoice: { available: !!omnivoiceEndpoint(userId) },
      pocket: { available: !!pocketEndpoint(userId) },
      piper: { available: !!piperEndpoint(userId) },
      current: botVoiceRow(userId, bot),
      status: voiceStatus(userId, bot.id),
    });
  });

  api.put("/bots/:id/voice/choice", async (c) => {
    const bot = ownAgent(c);
    if (!bot) return err(c, 404, NOT_FOUND);
    const b = await json(c);
    let choice: BotVoiceChoice | null;
    if (b.voiceId === null || b.voiceId === "") choice = botVoices.set(bot.id, null);
    else {
      const provider = providerOf(b.provider);
      const voiceId = typeof b.voiceId === "string" ? b.voiceId.trim() : "";
      if (!validBotVoice(provider, voiceId)) return err(c, 400, provider === "fish" ? "This is not a Fish Audio voice id." : provider === "piper" ? "This is not a Piper voice." : provider === "omnivoice" ? "This is not an OmniVoice voice." : provider === "pocket" ? "This is not a Pocket TTS voice." : "This is not a Kokoro voice.");
      const p = provider === "piper" ? piperVoice(voiceId) : null;
      choice = botVoices.set(bot.id, { provider, voiceId, name: p ? p.name : b.name, author: p ? `Piper · ${p.licence}` : b.author, language: p ? p.language : b.language });
    }
    audit(c.get("user").id, "account", choice ? `Voice of the bot set: ${choice.provider} ${choice.name || choice.voiceId}` : "Voice of the bot reset to the account's", bot.id);
    return c.json({ choice, status: voiceStatus(c.get("user").id, bot.id) });
  });

  api.post("/bots/:id/voice/studio-take", async c => {
    const bot = ownAgent(c);
    if (!bot || bot.hidden) return err(c, 404, NOT_FOUND);
    const user = c.get("user"), b = await json(c);
    // Video-studio voice-over take: Piper by default, or an OmniVoice/Pocket design or clone voice.
    const provider = b.provider === "omnivoice" || b.provider === "pocket" ? b.provider : "piper";
    const voiceOk = typeof b.voice === "string" && (provider === "piper" ? !!piperVoice(b.voice) : provider === "omnivoice" ? validOmniVoice(b.voice) : validPocketVoice(b.voice));
    if (typeof b.text !== "string" || !b.text.trim() || b.text.length > 300 || !voiceOk)
      return err(c, 400, "Invalid voice or line.");
    if (provider === "piper" && !piperEndpoint(user.id)) return err(c, 409, "Piper is not available on this server.");
    if (provider === "omnivoice" && !omnivoiceEndpoint(user.id)) return err(c, 409, "OmniVoice is not available on this server.", "no_omnivoice");
    if (provider === "pocket" && !pocketEndpoint(user.id)) return err(c, 409, "Pocket TTS is not available on this server.", "no_pocket");
    const synth = ttsFor(user.id, {botId:bot.id, voiceId:b.voice, provider});
    if (!synth) return err(c, 409, provider === "piper" ? "Piper is not available on this server." : provider === "omnivoice" ? "OmniVoice is not available on this server." : "Pocket TTS is not available on this server.", provider === "piper" ? undefined : `no_${provider}`);
    try {
      const wav = await synth(b.text.trim(), AbortSignal.timeout(provider === "omnivoice" ? 180_000 : provider === "pocket" ? 60_000 : 45_000));
      if (!bots.owned(user.id,bot.id)) return err(c,404,NOT_FOUND);
      return c.json({path:storeBytes(bot.id,"audio","studio-"+randomUUID()+".wav",wav).path});
    } catch { return err(c, 502, "The voice could not be generated."); }
  });

  api.post("/bots/:id/voice/preview", async (c) => {
    const bot = ownAgent(c);
    if (!bot) return err(c, 404, NOT_FOUND);
    const user = c.get("user");
    const b = await json(c);
    const provider = providerOf(b.provider);
    const voiceId = typeof b.voiceId === "string" ? b.voiceId.trim() : "";
    if (voiceId && !validBotVoice(provider, voiceId)) return err(c, 400, "This is not a voice id.");
    if (voiceId && provider === "fish" && !fishKey(user.id)) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    if (voiceId && provider === "kokoro" && !kokoroEndpoint(user.id)) return err(c, 409, "Kokoro is not set up on this server.", "no_kokoro");
    if (voiceId && provider === "omnivoice" && !omnivoiceEndpoint(user.id)) return err(c, 409, "OmniVoice is not set up on this server.", "no_omnivoice");
    if (voiceId && provider === "pocket" && !pocketEndpoint(user.id)) return err(c, 409, "Pocket TTS is not set up on this server.", "no_pocket");
    if (voiceId && provider === "piper" && !piperEndpoint(user.id)) return err(c, 409, "The free voices (Piper) are not running on this server.", "no_piper");
    const lang = (typeof b.language === "string" && b.language) || (bot.voice.lang !== "auto" ? bot.voice.lang : "") || user.locale;
    const text = typeof b.text === "string" && b.text.trim() ? b.text.trim().slice(0, 200) : sampleText(lang, bot.name);
    const tts = voiceId ? ttsFor(user.id, { botId: bot.id, voiceId, provider, attended: true }) : ttsFor(user.id, { botId: bot.id, attended: true });
    if (!tts) return err(c, 409, "No speech service is configured.");
    try {
      const wav = await tts(text);
      return new Response(new Uint8Array(wav), { headers: { "content-type": "audio/wav", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
    } catch (e) { return e instanceof FishError ? fishProblem(c, e) : e instanceof ElevenError ? elevenProblem(c, e) : err(c, 502, clip((e as Error).message, 200)); }
  });

  api.get("/voice/piper/voices", async (c) => {
    const e = piperEndpoint(c.get("user").id);
    const models = e ? await piperModelsNow(e) : null;
    return c.json({ available: !!e, voices: availablePiperVoices(models), models: PIPER_MODELS.filter((m) => !models || models.has(m.id)) });
  });

  // Every agent bot of the caller with the voice it speaks with: chosen, given automatically (free), or the account's.
  api.get("/voice/bots", (c) => {
    const userId = c.get("user").id;
    const auto = autoVoices(userId);
    const rows = bots.list(userId).filter((b) => b.kind === "agent").map((b) => botVoiceRow(userId, b, auto));
    return c.json({ bots: rows, piper: { available: !!piperEndpoint(userId) }, fish: { hasKey: !!fishKey(userId) } });
  });

  // "Give a Fish Audio voice to all my bots": a proposal only (the library is read, nothing is spent or saved).
  api.post("/voice/fish/bulk/propose", async (c) => {
    const user = c.get("user");
    const key = fishKey(user.id);
    if (!key) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    const list = bots.list(user.id).filter((b) => b.kind === "agent" && botVoiceFor(user.id, b.id)?.provider !== "fish").slice(0, BULK_MAX);
    if (!list.length) return c.json({ proposals: [] });
    try { return c.json({ proposals: await fishBulkProposals(key, user.id, list, user.locale) }); } catch (e) { return fishProblem(c, e); }
  });

  // The owner confirmed: each proposed voice is saved on its bot. Only the caller's own agent bots; the rest is skipped.
  api.post("/voice/fish/bulk/apply", async (c) => {
    const user = c.get("user");
    if (!fishKey(user.id)) return err(c, 409, "Add your Fish Audio API key in Settings → Voice first.", "no_key");
    const b = await json(c);
    const items = Array.isArray(b.items) ? (b.items as unknown[]).slice(0, BULK_MAX) : [];
    let applied = 0;
    for (const it of items) {
      if (!it || typeof it !== "object") continue;
      const x = it as Record<string, unknown>;
      const bot = typeof x.botId === "string" ? bots.owned(user.id, x.botId) : null;
      const voiceId = typeof x.voiceId === "string" ? x.voiceId.trim() : "";
      if (!bot || bot.kind !== "agent" || !validVoiceId(voiceId)) continue;
      botVoices.set(bot.id, { provider: "fish", voiceId, name: x.name, author: x.author, language: x.language });
      applied++;
    }
    if (applied) audit(user.id, "account", `Fish Audio voices given to ${applied} bot(s)`);
    const auto = autoVoices(user.id);
    return c.json({ applied, bots: bots.list(user.id).filter((x) => x.kind === "agent").map((x) => botVoiceRow(user.id, x, auto)) });
  });
}
