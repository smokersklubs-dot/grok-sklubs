import { z } from "zod";
import { q } from "./db.js";
import { CrmError } from "./sklubs-crm.js";
import type { UserRecord } from "./store.js";

/**
 * Fil des nouvelles du CRM (contrat v1 du 7 décembre 2026, ADR-044 côté CRM) : `GET /api/ai/events?after=&limit=`.
 *
 * Sklubot garde, par compte autorisé, le dernier numéro déjà lu et le renvoie en `after`. Les numéros ne font que monter
 * et il peut en manquer. Un type inconnu est ignoré sans erreur. Le fil ne porte qu'un titre court : le détail se lit
 * avec les autres actions du même compte. Rien ici n'écrit dans le CRM.
 */
q.run("CREATE TABLE IF NOT EXISTS crm_event_cursor (user_id TEXT PRIMARY KEY, last_id INTEGER NOT NULL, updated_at INTEGER NOT NULL)");

export const CRM_NEWS_KINDS: Record<string, string> = {
  "request.created": "Nouvelle demande client", "request.deleted": "Demande client supprimée", "request.restored": "Demande client restaurée",
  "proposal.accepted": "Proposition acceptée", "proposal.rejected": "Proposition refusée",
  "project.stage_moved": "Projet : étape changée", "project.closed": "Projet clôturé",
  "money.declared": "Argent : mouvement déclaré", "money.state_changed": "Argent : état changé", "money.received": "Argent reçu",
  "money.validated": "Argent validé", "money.voided": "Argent : mouvement annulé",
  "email.received": "E-mail reçu", "parcel.status_changed": "Colis : statut changé", "task.assigned": "Tâche attribuée",
};
const PAGE = 200;
/** One call reads at most this many pages (1 000 nouvelles); the rest waits for the next call. */
export const CRM_NEWS_MAX_PAGES = 5;

const id = z.string().nullish();
const event = z.object({
  id: z.number().int().positive(), kind: z.string(), occurredAt: z.string(),
  brandId: id, projectId: id, clientRequestId: id,
  ref: z.object({ table: z.string(), id: z.string() }).nullish(),
  title: z.string().max(500), detail: z.string().max(5000).nullish(),
});
const feed = z.object({ events: z.array(event).max(PAGE), next: z.number().int().min(0), more: z.boolean() });
export type CrmNews = z.infer<typeof event>;
type Request = (user: UserRecord, path: string, signal: AbortSignal) => Promise<unknown>;

export const crmNewsCursor = {
  get: (userId: string) => q.get<{ last_id: number }>("SELECT last_id FROM crm_event_cursor WHERE user_id = ?", userId)?.last_id ?? 0,
  /** Never goes back: the numbers only go up. */
  set: (userId: string, last: number) => q.run(
    "INSERT INTO crm_event_cursor (user_id, last_id, updated_at) VALUES (?, ?, ?) ON CONFLICT (user_id) DO UPDATE SET last_id = MAX(last_id, excluded.last_id), updated_at = excluded.updated_at",
    userId, last, Date.now()),
};

/** Reads the feed after `after`, page by page while the CRM says there is more. Unknown kinds are dropped. */
export async function collectCrmNews(user: UserRecord, after: number, signal: AbortSignal, request: Request): Promise<{ events: CrmNews[]; next: number; more: boolean }> {
  const events: CrmNews[] = [];
  let next = after, more = true;
  for (let page = 0; page < CRM_NEWS_MAX_PAGES && more; page++) {
    const got = feed.parse(await request(user, `events?after=${next}&limit=${PAGE}`, signal));
    // A feed that does not move forward would loop: stop there and keep what was read.
    if (got.next < next || (got.more && got.next === next)) throw new CrmError(502, "crm_events_not_advancing");
    events.push(...got.events.filter((e) => e.id > after && e.kind in CRM_NEWS_KINDS));
    next = got.next; more = got.more;
  }
  return { events, next, more };
}

/** How many of each kind, with the French label (what the bot may say without opening the private page). */
export function crmNewsCounts(events: CrmNews[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const e of events) { const label = CRM_NEWS_KINDS[e.kind]; out[label] = (out[label] ?? 0) + 1; }
  return out;
}

/** The lines of the private page: when and what, then the short title and detail the CRM gave. */
export function crmNewsFields(events: CrmNews[], locale = "fr"): [string, string][] {
  const when = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Paris" });
  return events.map((e) => {
    const at = new Date(e.occurredAt);
    return [`${Number.isNaN(at.getTime()) ? e.occurredAt : when.format(at)} · ${CRM_NEWS_KINDS[e.kind]} · n° ${e.id}`, [e.title, e.detail ?? ""].filter(Boolean).join("\n")] as [string, string];
  });
}
