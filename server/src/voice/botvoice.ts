import { q } from "../db.js";
import type { BotVoiceChoice } from "../shared.js";
import { validVoiceId } from "./fish.js";
import { validKokoroVoice } from "./kokoro.js";
import { validOmniVoice } from "./omnivoice.js";
import { allowedPocketVoice, POCKET_REPLACEMENT, validPocketVoice } from "./pocket.js";
import { validPiperVoice } from "./piper.js";

/**
 * A voice per bot (migration 7, table bot_voices): the voice a bot speaks with in calls and spoken replies, chosen in
 * its settings: from Fish Audio's library (by the voice's public id) or the self-hosted Kokoro (by its voice name). A
 * bot without one speaks with a free voice given automatically (voice/autovoice.ts), or the account's default voice.
 * Provider "piper": one of the bundled free Piper voices (voice/piper.ts, id "<model>" or "<model>#<speaker>"), stored in
 * the same table (its `provider` column is free text: no migration; older code ignores such rows). Fish Audio's key stays
 * the account's own (voice/providers.ts); Kokoro and Piper need none.
 */
interface Row { provider: BotVoiceChoice["provider"] | string; voice_id: string; name: string; author: string; language: string }

/** Whether `voiceId` is a voice id of that provider (checked before anything is stored or sent). */
export const validBotVoice = (provider: string, voiceId: string) => (provider === "piper" ? validPiperVoice(voiceId) : provider === "kokoro" ? validKokoroVoice(voiceId) : provider === "omnivoice" ? validOmniVoice(voiceId) : provider === "pocket" ? validPocketVoice(voiceId) : validVoiceId(voiceId));

export const botVoices = {
  get(botId: string): BotVoiceChoice | null {
    const r = q.get<Row>("SELECT provider, voice_id, name, author, language FROM bot_voices WHERE bot_id = ?", botId);
    if (r?.provider === "pocket" && allowedPocketVoice(r.voice_id) !== r.voice_id) return { provider: "pocket", ...POCKET_REPLACEMENT, author: "" };
    return r && (r.provider === "fish" || r.provider === "kokoro" || r.provider === "piper" || r.provider === "omnivoice" || r.provider === "pocket") ? { provider: r.provider, voiceId: r.voice_id, name: r.name, author: r.author, language: r.language } : null;
  },
  /** Saves (or, with null, removes) the bot's voice. Throws on an id that is not a voice id. */
  set(botId: string, v: { provider?: unknown; voiceId: string; name?: unknown; author?: unknown; language?: unknown } | null): BotVoiceChoice | null {
    if (!v) { q.run("DELETE FROM bot_voices WHERE bot_id = ?", botId); return null; }
    const provider = v.provider === "kokoro" ? "kokoro" : v.provider === "piper" ? "piper" : v.provider === "omnivoice" ? "omnivoice" : v.provider === "pocket" ? "pocket" : "fish";
    if (!validBotVoice(provider, v.voiceId)) throw new Error(provider === "fish" ? "This is not a Fish Audio voice id." : provider === "piper" ? "This is not a Piper voice." : provider === "omnivoice" ? "This is not an OmniVoice voice." : provider === "pocket" ? "This is not a Pocket TTS voice." : "This is not a Kokoro voice.");
    const text = (x: unknown, max: number) => (typeof x === "string" ? x.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");
    const lang = text(v.language, 16);
    q.run(
      "INSERT INTO bot_voices (bot_id, provider, voice_id, name, author, language, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(bot_id) DO UPDATE SET provider = excluded.provider, voice_id = excluded.voice_id, name = excluded.name, author = excluded.author, language = excluded.language, updated_at = excluded.updated_at",
      botId, provider, v.voiceId, text(v.name, 120), text(v.author, 80), /^[A-Za-z0-9_-]*$/.test(lang) ? lang : "", Date.now(),
    );
    return botVoices.get(botId);
  },
  /** After a clone is deleted: the account's bots that spoke with it fall back to their automatic voice. Returns how many. */
  forgetClone(userId: string, provider: "omnivoice" | "pocket", voiceId: string): number {
    return Number(q.run("DELETE FROM bot_voices WHERE provider = ? AND voice_id = ? AND bot_id IN (SELECT id FROM bots WHERE user_id = ?)", provider, voiceId, userId).changes ?? 0);
  },
};
