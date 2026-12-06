import { createHash, randomUUID } from "node:crypto";
import { getCookie } from "hono/cookie";
import { html } from "hono/html";
import type { Hono } from "hono";
import { SESSION_COOKIE } from "./auth.js";
import { config } from "./config.js";
import { readBodyWithinLimit } from "./hardening.js";
import { guardedFetch } from "./net.js";
import type { UserRecord } from "./store.js";

type Env = { Variables: { user: UserRecord } };
type Device = { origin: string; secret: string; account: "owner" | "charley" };
type Operation = {
  kind: "quote_create" | "quote_revise" | "money_record";
  quoteId?: string;
  payload: object;
};
type Draft = {
  userId: string; title: string; fields: [string, string][]; expires: number;
  operation?: Operation; inFlight: boolean; done: boolean;
};
const drafts = new Map<string, Draft>();
const privacy = { "cache-control": "private, no-store", "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };

export function privateCrmDraft(user: UserRecord, title: string, fields: [string, string][], operation?: Operation) {
  const now = Date.now();
  for (const [id, draft] of drafts) if (draft.expires <= now && !draft.inFlight) drafts.delete(id);
  if (drafts.size >= 300) throw new Error("Trop de consultations ouvertes. Réessaie dans quelques minutes.");
  const id = randomUUID();
  drafts.set(id, { userId: user.id, title, fields, operation, inFlight: false, done: false, expires: now + 15 * 60_000 });
  return new URL("/api/crm/review/" + id, config.publicUrl).href;
}

function draftPage(draft: Draft, message = "", needsLink = false) {
  return html`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${draft.title} · Sklubot</title>
  <style>:root{color-scheme:light dark}body{font:1rem/1.5 system-ui,sans-serif;margin:2rem auto;padding:0 1rem;max-width:48rem}
  dt{font-weight:600;margin-top:.7rem}dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}button{font:inherit;padding:.6rem .9rem;margin-top:1rem}a{color:LinkText}</style></head>
  <body><main><a href="/">Retour à Sklubot</a><h1>${draft.title}</h1>
  ${message ? html`<p role="status">${message}</p>` : ""}
  ${needsLink ? html`<p><a href="/api/crm/approvals?link=1" target="_blank" rel="noopener">Relier la session CRM déjà ouverte</a></p>` : ""}
  <dl>${draft.fields.map(([label, value]) => html`<dt>${label}</dt><dd>${value}</dd>`)}</dl>
  ${draft.operation && !draft.done ? html`<form method="post"><button type="submit" name="confirm" value="yes">Confirmer l’enregistrement dans le CRM</button></form>` : ""}
  </main></body></html>`;
}

export function registerCrmOperationRoutes(api: Hono<Env>, authorized: (user: UserRecord) => Device | null) {
  api.on(["GET", "POST"], "/crm/review/:id", async c => {
    const user = c.get("user");
    const id = c.req.param("id");
    const draft = drafts.get(id);
    if (!user || !draft || draft.userId !== user.id || draft.expires <= Date.now()) return c.notFound();
    if (c.req.method === "GET") return c.html(draftPage(draft, draft.done ? "Enregistré dans le CRM." : ""), 200, privacy);
    const device = authorized(user);
    const session = getCookie(c, SESSION_COOKIE);
    if (!device || !session || !draft.operation || c.req.header("origin") !== new URL(config.publicUrl).origin) return c.notFound();
    if (draft.done) return c.html(draftPage(draft, "Déjà enregistré dans le CRM."), 200, privacy);
    if (draft.inFlight) return c.html(draftPage(draft, "Enregistrement en cours. Recharge cette page."), 409, privacy);
    const body = await readBodyWithinLimit(c.req.raw, 64);
    if (body !== "confirm=yes") return c.html(draftPage(draft, "Confirmation requise."), 400, privacy);
    const url = new URL("/api/integrations/sklubot/approvals?mode=device&view=operation", device.origin);
    draft.inFlight = true;
    try {
      const response = await guardedFetch(url, {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
        headers: { authorization: `Bearer ${device.secret}`, "content-type": "application/json",
          "x-sklubot-crm-account": device.account, "x-sklubot-session-binding": createHash("sha256").update(session).digest("hex") },
        body: JSON.stringify({ ...draft.operation, key: id, confirmed: true }),
      });
      if (response.status === 401) return c.html(draftPage(draft, "Relie ta session CRM puis reviens ici.", true), 401, privacy);
      if (response.status === 409) return c.html(draftPage(draft, "Le dossier a changé. Prépare une nouvelle version après vérification."), 409, privacy);
      if (response.status === 422) return c.html(draftPage(draft, "Le CRM a refusé les informations de ce brouillon. Vérifie les éléments du dossier."), 422, privacy);
      const result = await response.json() as { status?: string };
      if (!response.ok || result.status !== "saved") throw new Error("État CRM inconnu");
      draft.done = true;
      return c.html(draftPage(draft, "Enregistré dans le CRM."), 200, privacy);
    } catch {
      return c.html(draftPage(draft, "Le CRM n’a pas confirmé le résultat. Recharge puis utilise la même page pour réessayer."), 502, privacy);
    } finally { draft.inFlight = false; }
  });
}
