import type { Context, Hono } from "hono";
import { RateWindow } from "./hardening.js";
import { localize, localizeVars } from "./lang/index.js";
import { listMonServiceModels, MonServiceError, monServiceView, removeMonService, saveMonService, serverMonService, testMonService, type Probe } from "./monservice.js";
import type { Locale } from "./shared.js";
import { audit, type UserRecord } from "./store.js";

/**
 * « Mon service » in Settings → Models (monservice.ts). Behind the session; each account acts on its own slot only. The key
 * is write-only: no answer carries it.
 *   GET    /monservice          { slot: { baseUrl, hasKey, models } | null, server }  (server: the .env fallback is set up)
 *   PUT    /monservice          { baseUrl?, key?, models? }  creates (baseUrl and key needed) or changes the slot
 *   DELETE /monservice          removes the slot
 *   POST   /monservice/test     { baseUrl?, key?, model? }  « Tester la connexion »: { ok, detail }
 *   POST   /monservice/models   { baseUrl?, key? }  the service's model list (GET {base}/models): { ok, models?, error? }
 */
const FR: Record<string, string> = {
  "Give the service's https address (for example https://api.example.com/v1).": "Donne l'adresse https du service (par exemple https://api.example.com/v1).",
  "That address is on a private or local network, which this server does not reach.": "Cette adresse est sur un réseau privé ou local, que ce serveur ne joint pas.",
  "That address could not be found.": "Cette adresse est introuvable.",
  "Paste the service's API key first.": "Colle d'abord la clé d'API du service.",
  "Paste the key again for this new address.": "Colle de nouveau la clé pour cette nouvelle adresse.",
  "That key does not look right.": "Cette clé ne semble pas correcte.",
  "Too many tries. Wait a little and try again.": "Trop d'essais. Attends un peu et réessaie.",
  "The connection works.": "La connexion fonctionne.",
  "The service answered {status}: {message}": "Le service a répondu {status} : {message}",
  "The service answered {status}.": "Le service a répondu {status}.",
  "The service sent no model list: type the model names.": "Le service n'envoie pas de liste de modèles : tape le nom des modèles.",
  "The request took too long.": "La demande a pris trop de temps.",
  "That server could not be reached.": "Ce serveur ne répond pas.",
  "At most 10 providers.": "10 fournisseurs au plus.",
};
const say = (loc: Locale | undefined, en: string) => localize(loc, en, FR);
const checks = new RateWindow(20, 60_000);

const cleanKey = (v: unknown): string | null | "bad" => {
  if (typeof v !== "string" || !v.trim()) return null;
  const k = v.trim();
  return k.length > 400 || /[\s\0-\x1f]/.test(k) ? "bad" : k;
};
/** A probe's outcome in the owner's language: ok, or the exact error (status and the service's own message). */
const detailOf = (loc: Locale | undefined, p: Probe) =>
  p.ok ? say(loc, "The connection works.")
  : p.problem ? say(loc, p.problem)
  : p.message ? localizeVars(loc, "The service answered {status}: {message}", FR, { status: p.status ?? 0, message: p.message })
  : localizeVars(loc, "The service answered {status}.", FR, { status: p.status ?? 0 });

export function registerMonServiceRoutes(api: Hono<any>) {
  const user = (c: Context) => c.get("user") as UserRecord;
  const bad = (c: Context, status: 400 | 429, en: string) => c.json({ error: say(user(c).locale, en) }, status);
  const json = async (c: Context): Promise<Record<string, unknown>> => { const b = await c.req.json().catch(() => ({})); return b && typeof b === "object" && !Array.isArray(b) ? b : {}; };

  api.get("/monservice", (c) => c.json({ slot: monServiceView(user(c).id), server: serverMonService() }));
  api.put("/monservice", async (c) => {
    const u = user(c);
    const b = await json(c);
    const key = cleanKey(b.key);
    if (key === "bad") return bad(c, 400, "That key does not look right.");
    try {
      const slot = await saveMonService(u.id, { baseUrl: b.baseUrl, key: key ?? undefined, models: b.models });
      audit(u.id, "apps", `Mon service: ${slot.baseUrl}${key ? " (new key)" : ""} · ${slot.models.length} models`);
      return c.json({ slot });
    } catch (err) {
      if (err instanceof MonServiceError || /At most/.test(String((err as Error)?.message))) return bad(c, 400, (err as Error).message);
      throw err;
    }
  });
  api.delete("/monservice", (c) => {
    const u = user(c);
    if (removeMonService(u.id)) audit(u.id, "apps", "Mon service removed");
    return c.json({ ok: true });
  });
  api.post("/monservice/test", async (c) => {
    const u = user(c);
    if (checks.over(u.id)) return bad(c, 429, "Too many tries. Wait a little and try again.");
    const b = await json(c);
    const key = cleanKey(b.key);
    if (key === "bad") return bad(c, 400, "That key does not look right.");
    const p = await testMonService(u.id, b.baseUrl, key, typeof b.model === "string" && b.model.trim() ? b.model.trim().slice(0, 100) : null);
    return c.json({ ok: p.ok, detail: detailOf(u.locale, p) });
  });
  api.post("/monservice/models", async (c) => {
    const u = user(c);
    if (checks.over(u.id)) return bad(c, 429, "Too many tries. Wait a little and try again.");
    const b = await json(c);
    const key = cleanKey(b.key);
    if (key === "bad") return bad(c, 400, "That key does not look right.");
    const p = await listMonServiceModels(u.id, b.baseUrl, key);
    return c.json(p.ok ? { ok: true, models: p.models } : { ok: false, error: detailOf(u.locale, p) });
  });
}
