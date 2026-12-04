import type { Hono } from "hono";
import { apiProviders } from "./apimodels.js";
import { RateWindow } from "./hardening.js";
import { localize } from "./lang/index.js";
import { COARENA_BASE_URL, ERGO_MODEL, isCoarenaErgo } from "./llm/coarena-ergo.js";
import { MON_SERVICE_PRESET } from "./monservice.js";
import { guardedFetch } from "./net.js";
import { audit, type UserRecord } from "./store.js";

const COARENA_PRESET = "coarena";
const modelOf = (p: ReturnType<typeof apiProviders.list>[number]) => p.models.find((m) => isCoarenaErgo(p.baseUrl, m.id));

function connectionFor(userId: string) {
  const owned = apiProviders.list(userId);
  // Keep the existing Mon service reference of accounts that already connected Ergo there.
  return owned.find((p) => p.preset === MON_SERVICE_PRESET && p.hasKey && modelOf(p))
    ?? owned.find((p) => p.hasKey && modelOf(p));
}

export function newBotErgoRef(userId: string): string | null {
  const connection = connectionFor(userId);
  if (!connection) return null;
  const ref = connection.preset === MON_SERVICE_PRESET ? "monservice" : connection.id;
  return `${ref}:${modelOf(connection)!.id}`;
}

const FR = {
  "Enter your own Coarena Model API key.": "Saisis ta propre clé Model API Coarena.",
  "Coarena refused this key. Check that it has permission to call models.": "Coarena a refusé la clé. Vérifie qu’elle autorise l’appel aux modèles.",
  "Could not verify the key with Coarena. Try again shortly.": "La clé n’a pas pu être vérifiée auprès de Coarena. Réessaie dans un instant.",
  "Too many tries. Wait a little and try again.": "Trop d’essais. Attends un peu avant de réessayer.",
  "At most 10 providers.": "Tu peux connecter jusqu’à 10 fournisseurs.",
};

export function registerCoarenaRoutes(api: Hono<any>, fetchQuota = guardedFetch) {
  const checks = new RateWindow(10, 60_000);
  api.get("/coarena", (c) => c.json({ ref: newBotErgoRef((c.get("user") as UserRecord).id) }));
  api.put("/coarena", async (c) => {
    const user = c.get("user") as UserRecord;
    const error = (text: keyof typeof FR, status: 400 | 429 | 502) => c.json({ error: localize(user.locale, text, FR) }, status);
    if (checks.over(user.id)) return error("Too many tries. Wait a little and try again.", 429);
    const body = await c.req.json().catch(() => null);
    const key = typeof body?.key === "string" ? body.key.trim() : "";
    if (!/^coa_[A-Za-z0-9_-]{10,396}$/.test(key)) return error("Enter your own Coarena Model API key.", 400);

    // The Coarena model list is public. The quota endpoint proves the key is accepted without running inference.
    try {
      const res = await fetchQuota(`${COARENA_BASE_URL}/limits`, { headers: { authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(10_000) });
      await res.body?.cancel().catch(() => {});
      if (res.status === 401 || res.status === 403) return error("Coarena refused this key. Check that it has permission to call models.", 400);
      if (!res.ok) return error("Could not verify the key with Coarena. Try again shortly.", 502);
    } catch { return error("Could not verify the key with Coarena. Try again shortly.", 502); }

    const connection = connectionFor(user.id) ?? apiProviders.list(user.id).find((p) => modelOf(p));
    try {
      if (connection) apiProviders.update(user.id, connection.id, { key });
      else apiProviders.create(user.id, { preset: COARENA_PRESET, name: "Coarena", baseUrl: COARENA_BASE_URL, key, images: false, models: [{ id: ERGO_MODEL, contextWindow: 1_000_000, input: null, output: null, cached: null }] });
    } catch (e) {
      if (e instanceof Error && e.message === "At most 10 providers.") return error(e.message, 400);
      throw e;
    }
    audit(user.id, "apps", `Coarena: ${ERGO_MODEL} connected`);
    return c.json({ ref: newBotErgoRef(user.id) });
  });
}
