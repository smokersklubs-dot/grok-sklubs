import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ContaboPilotError, probeContaboPilot, readContaboPilotConfig } from "./contabo-pilot.js";

type PilotEnv = { Variables: { user: { id: string } } };
type Environment = Record<string, string | undefined>;
class PilotRouteError extends Error {
  constructor(readonly code: string, readonly status: number) { super(code); }
}
const BASE = "/qualification/contabo";
const CASE = "arithmetic-v1";
const MAX_CASE_BYTES = 128;
const INPUT_TIMEOUT_MS = 5_000;
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const page = (content: string) => `<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Essai Contabo — SKLUBOT</title><body><main><h1>Essai du modèle Contabo</h1>${content}</main></body></html>`;

/** Small bounded body; never accepts a prompt, bot, history, file, URL or model from the caller. */
async function readCase(request: Request): Promise<"json" | "form"> {
  const media = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  const format = media === "application/json" ? "json" : media === "application/x-www-form-urlencoded" ? "form" : null;
  if (!format || !request.body) throw new PilotRouteError("invalid_case", 400);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      (async () => {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          bytes += part.value.byteLength;
          if (bytes > MAX_CASE_BYTES) throw new PilotRouteError("invalid_case", 413);
          chunks.push(part.value);
        }
      })(),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new PilotRouteError("invalid_case", 408)), INPUT_TIMEOUT_MS); }),
    ]);
    const text = new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks));
    if (format === "json") {
      const value: unknown = JSON.parse(text);
      if (!value || Array.isArray(value) || typeof value !== "object" || Object.keys(value).join() !== "case" ||
          (value as { case?: unknown }).case !== CASE) throw new PilotRouteError("invalid_case", 400);
    } else {
      const values = [...new URLSearchParams(text)];
      if (values.length !== 1 || values[0][0] !== "case" || values[0][1] !== CASE) throw new PilotRouteError("invalid_case", 400);
    }
    return format;
  } catch (error) {
    if (error instanceof PilotRouteError) throw error;
    throw new PilotRouteError("invalid_case", 400);
  } finally {
    clearTimeout(timer);
    void reader.cancel().catch(() => {});
  }
}

/** Mount only AFTER the application's session, origin, suspension and email gates. No store or agent imports. */
export function registerContaboPilotRoutes<E extends PilotEnv>(api: Hono<E>, environment: () => Environment = () => process.env, serverOwner: () => string | null = () => null) {
  let inFlight = false;
  const authorize = (c: Context<E>): Environment => {
    const env = environment();
    if (env.CONTABO_PILOT_ENABLED !== "1") throw new PilotRouteError("not_enabled", 404);
    const user = c.get("user");
    if (!user || typeof user.id !== "string") throw new PilotRouteError("sign_in_required", 401);
    const operator = env.CONTABO_PILOT_OPERATOR_ID;
    if (!operator || operator.length > 128 || operator.trim() !== operator) throw new PilotRouteError("operator_not_configured", 503);
    // "server-owner": the earliest account of this private test instance (googlelogin.ts ownerId), set once it exists.
    if (user.id !== (operator === "server-owner" ? serverOwner() : operator)) throw new PilotRouteError("operator_required", 403);
    c.header("Cache-Control", "no-store");
    return env;
  };
  const failure = (c: Context<E>, error: unknown, asHtml = false) => {
    const known = error instanceof ContaboPilotError || error instanceof PilotRouteError;
    const code = known ? error.code : "pilot_unavailable";
    const status = (known ? error.status : 503) as ContentfulStatusCode;
    c.header("Cache-Control", "no-store");
    if (status === 429) c.header("Retry-After", "2");
    const result = { outcome: "failed", code, modelIdentityVerified: false, deploymentVerified: false, agentMissionVerified: false };
    return asHtml ? c.html(page(`<h2>Le test n'a pas réussi</h2><p>Le résultat reste non validé. Code : <code>${escapeHtml(code)}</code>.</p><p><a href="/api${BASE}">Revenir au test</a></p>`), status) : c.json(result, status);
  };

  api.get(BASE, (c) => {
    try {
      authorize(c);
      return c.html(page(`<p>Ce test envoie une seule demande de démonstration : « Quel est le résultat de 17 + 25 ? »</p><p>Aucun historique de conversation ni fichier n'est envoyé.</p><form method="post" action="/api${BASE}/reply"><input type="hidden" name="case" value="${CASE}"><button type="submit">Envoyer la demande de test</button></form><p>La disponibilité réelle sera vérifiée après cet envoi.</p>`));
    } catch (error) { return failure(c, error); }
  });

  api.get(BASE + "/status", (c) => {
    try {
      const env = authorize(c);
      readContaboPilotConfig(env);
      return c.json({ state: inFlight ? "busy" : "configured_unverified", case: CASE, networkChecked: false, modelIdentityVerified: false, deploymentVerified: false, agentMissionVerified: false });
    } catch (error) { return failure(c, error); }
  });

  api.post(BASE + "/reply", async (c) => {
    let ownsSlot = false;
    let format: "json" | "form" = "json";
    try {
      const env = authorize(c);
      // The parent applies its configured origin policy. Also reject cross-site browser requests if remounted.
      if (c.req.header("sec-fetch-site") === "cross-site") throw new PilotRouteError("cross_site_refused", 403);
      format = await readCase(c.req.raw);
      if (inFlight) throw new PilotRouteError("pilot_busy", 429);
      const config = readContaboPilotConfig(env);
      inFlight = true;
      ownsSlot = true;
      const result = await probeContaboPilot(config, c.req.raw.signal);
      if (format === "json") return c.json(result);
      return c.html(page(`<h2>Réponse reçue : ${escapeHtml(result.answer)}</h2><p>Le calcul de démonstration est correct. Ce résultat ne valide pas encore une mission de programmation.</p><details><summary>Résultat technique du test</summary><pre>${escapeHtml(JSON.stringify(result, null, 2))}</pre></details><p><a href="/api${BASE}">Revenir au test</a></p>`));
    } catch (error) { return failure(c, error, format === "form"); }
    finally { if (ownsSlot) inFlight = false; }
  });
}
