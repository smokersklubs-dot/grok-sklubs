import type { Hono } from "hono";
import { audit, type UserRecord } from "../store.js";
import { q } from "../db.js";
import { boundedVoiceForm, MAX_VOICE_REFERENCE_BYTES, voiceOwnerTag, VOICE_CLONE_ID } from "./internalvoice.js";
import { omnivoiceCreateClone, omnivoiceDeleteClone, omnivoiceVoices } from "./omnivoice.js";
import { pocketCreateClone, pocketDeleteClone, pocketVoices } from "./pocket.js";
import { omnivoiceEndpoint, pocketEndpoint, saveVoiceSettings, voiceSettings } from "./providers.js";

type Env = { Variables: { user: UserRecord } };
type InternalProvider = "pocket" | "omnivoice";
const engines = {
  pocket: { endpoint: pocketEndpoint, list: pocketVoices, create: pocketCreateClone, remove: pocketDeleteClone },
  omnivoice: { endpoint: omnivoiceEndpoint, list: omnivoiceVoices, create: omnivoiceCreateClone, remove: omnivoiceDeleteClone },
};

/** Saving a clone id requires a live scoped lookup; an unavailable catalogue never authorizes it. */
export async function internalVoiceOwned(userId: string, provider: InternalProvider, id: string): Promise<boolean> {
  const engine = engines[provider], endpoint = engine.endpoint(userId);
  if (!endpoint) return false;
  if (provider === "omnivoice" && id.startsWith("design:")) return true;
  return (await engine.list(endpoint, voiceOwnerTag(userId))).some((v) => v.id === id);
}

/** Mounted in the existing authenticated/CSRF-protected API; owner always comes from the session. */
export function registerInternalVoiceRoutes(api: Hono<Env>): void {
  for (const provider of ["pocket", "omnivoice"] as const) {
    const engine = engines[provider];
    api.get(`/voice/${provider}/voices`, async (c) => {
      const e = engine.endpoint(c.get("user").id);
      if (!e) return c.json({ error: "Moteur vocal interne non configuré ou désactivé.", code: `no_${provider}` }, 409);
      try {
        return c.json({ voices: await engine.list(e, voiceOwnerTag(c.get("user").id)), capabilities: { streaming: provider === "pocket", batch: true, commercialUse: provider === "pocket", training: false } });
      } catch { return c.json({ error: "Le catalogue vocal est indisponible. Réessaie quand le moteur est prêt.", code: "voice_unavailable" }, 502); }
    });
    api.post(`/voice/${provider}/clones`, async (c) => {
      const user = c.get("user"), e = engine.endpoint(user.id);
      if (!e) return c.json({ error: "Moteur vocal interne non configuré ou désactivé.", code: `no_${provider}` }, 409);
      const form = await boundedVoiceForm(c.req.raw).catch(() => null);
      if (!form) return c.json({ error: "Envoi invalide ou trop volumineux (10 Mio maximum).", code: "invalid_reference" }, 400);
      const file = form.get("audio"), rawName = form.get("name"), rawText = form.get("text");
      if (!(file instanceof File) || !file.size || file.size > MAX_VOICE_REFERENCE_BYTES) return c.json({ error: "Choisis un fichier audio de 2 à 30 secondes, de 10 Mio maximum.", code: "invalid_reference" }, 400);
      if (form.get("consent") !== "true" || typeof rawText !== "string" || !rawText.trim() || rawText.length > 2000) return c.json({ error: "Confirme les droits sur cette voix et renseigne sa transcription.", code: "voice_consent" }, 400);
      const name = typeof rawName === "string" ? rawName.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 120) : "";
      if (!name) return c.json({ error: "Donne un nom à ce profil vocal.", code: "voice_name" }, 400);
      try {
        const clone = await engine.create(e, { audio: Buffer.from(await file.arrayBuffer()), filename: file.name, name, text: rawText.trim(), owner: voiceOwnerTag(user.id), consent: true });
        audit(user.id, "account", `Private voice profile created (${provider}): ${clone.id}`);
        return c.json({ clone, voiceId: `clone:${clone.id}` });
      } catch { return c.json({ error: "Création impossible : vérifie la référence audio et la disponibilité du moteur.", code: "voice_clone_failed" }, 502); }
    });
    api.delete(`/voice/${provider}/clones/:cloneId`, async (c) => {
      const user = c.get("user"), e = engine.endpoint(user.id), id = c.req.param("cloneId");
      if (!e) return c.json({ error: "Moteur vocal interne non configuré ou désactivé.", code: `no_${provider}` }, 409);
      if (!VOICE_CLONE_ID.test(id)) return c.json({ error: "Identifiant vocal invalide." }, 400);
      try {
        await engine.remove(e, id, voiceOwnerTag(user.id));
        const voiceId = `clone:${id}`;
        const clearedBotChoices = q.get<{ count: number }>("SELECT COUNT(*) AS count FROM bot_voices WHERE provider = ? AND voice_id = ? AND bot_id IN (SELECT id FROM bots WHERE user_id = ?)", provider, voiceId, user.id)?.count ?? 0;
        q.run("DELETE FROM bot_voices WHERE provider = ? AND voice_id = ? AND bot_id IN (SELECT id FROM bots WHERE user_id = ?)", provider, voiceId, user.id);
        const s = voiceSettings(user.id);
        const clearedAccountVoice = s.tts.provider === provider && s.tts.voice === voiceId;
        if (clearedAccountVoice) saveVoiceSettings(user.id, { tts: { voice: "" } });
        audit(user.id, "account", `Private voice profile removed (${provider}): ${id}`);
        return c.json({ removed: true, clearedBotChoices, clearedAccountVoice });
      } catch { return c.json({ error: "Profil introuvable ou moteur indisponible.", code: "voice_delete_failed" }, 502); }
    });
  }
}
