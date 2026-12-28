/**
 * Alertes épurées (28/12/2026, retour du propriétaire avec capture : le gros bandeau jaune
 * « Ton crédit OpenRouter baisse : il reste -0.40 $… » répété deux fois dans le fil,
 * « Appel vocal commencé/terminé », « Connexion à vérifier » — même niveau d'épure que
 * les grands modèles). La partie pure, partagée web + mobile :
 *
 * - une alerte a une identité : `body.alert` quand le serveur la nomme, sinon son type
 *   d'action + son texte normalisé (montants, nombres et adresses retirés, donc
 *   « il reste -0.40 $ » et « il reste -0.55 $ » sont la même alerte mise à jour) ;
 * - dans le fil, une seule occurrence par alerte : la dernière (le montant/l'état à jour) ;
 * - si l'alerte a été résolue entre-temps, la ligne résolue reste et une nouvelle
 *   occurrence peut réapparaître après elle (résolue puis revenue = deux lignes) ;
 * - un appel vocal commencé puis terminé = une seule ligne (la terminée, avec durée,
 *   résumé et transcription dépliants) ;
 * - les notices d'info sans action (« Arrêté. »…) ne sont dédupliquées que collées
 *   l'une à l'autre : ce sont des marqueurs d'historique, pas des alertes ;
 * - rien de critique n'est masqué : la dernière occurrence de chaque alerte reste
 *   toujours visible, et les actions ponctuelles à identifiant (annuler, envoi
 *   différé, note…) ne sont jamais dédupliquées.
 *
 * Testé dans web/scripts/alerts.test.mjs.
 */
import type { RowBody } from "../shared.js";

type NoticeBody = Extract<RowBody, { kind: "notice" }>;
type EventBody = Extract<RowBody, { kind: "event" }>;

/** Le texte d'une alerte sans ce qui change d'une fois à l'autre : nombres, montants, adresses. */
export function normalizeAlertText(text: string): string {
  return text
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[-+]?\d[\d\s.,]*\d|\d/g, "#")
    .replace(/[^\p{L}#]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/** Les statuts d'action qui disent « c'est terminé » : l'alerte est résolue. */
const RESOLVED_STATUS = new Set(["done", "expired", "cancelled", "sent", "settled", "over", "switched", "stopped", "back"]);

/** Cette ligne clôt-elle son alerte (résolue, ou appel terminé) ? */
export function alertResolved(body: RowBody): boolean {
  if (body.kind === "notice") {
    if (body.resolved) return true;
    const status = (body.action as { status?: string } | undefined)?.status;
    return !!status && RESOLVED_STATUS.has(status);
  }
  if (body.kind === "event" && body.event === "call") return body.call?.phase === "ended";
  return false;
}

/**
 * L'identité d'une alerte dans le fil, ou null si la ligne n'est pas une alerte
 * dédupliquable (message, carte, étape, action ponctuelle à identifiant).
 */
export function alertKey(body: RowBody): string | null {
  if (body.kind === "notice") return noticeKey(body);
  if (body.kind === "event") return eventKey(body);
  return null;
}

function noticeKey(body: NoticeBody): string | null {
  if (body.alert) return `alert:${body.alert}`;
  const action = body.action as
    | { kind: string; section?: string; watch?: string; reason?: string; noteId?: number; undoId?: string; holdId?: string; resendId?: string; messageSeq?: number }
    | undefined;
  // Annuler / envoi différé / note reprise / renvoi / routage : chaque occurrence est
  // un geste distinct, avec sa propre fenêtre — jamais dédupliquées.
  if (action && (action.noteId !== undefined || action.undoId !== undefined || action.holdId !== undefined || action.resendId !== undefined || action.messageSeq !== undefined)) return null;
  if (action?.kind === "watch") return `notice:watch:${action.watch ?? ""}`;
  const signature = action ? `${action.kind}:${action.section ?? action.reason ?? ""}` : "";
  return `notice:${signature}:${normalizeAlertText(body.text)}`;
}

function eventKey(body: EventBody): string | null {
  if (body.event === "call") return body.call?.id ? `call:${body.call.id}` : null;
  if (body.event === "relay" || body.event === "selfupdate") return null; // geste/contrôle : chaque ligne compte
  return `event:${body.event}:${normalizeAlertText(body.text)}`;
}

/**
 * Les alertes « marqueur d'historique » : info sans action ni identité nommée.
 * Elles ne se dédupliquent que sans message entre les deux occurrences.
 */
function isHistoryMarker(body: RowBody): boolean {
  return body.kind === "notice" && !body.alert && !body.action && body.tone === "info" && !body.resolved;
}

export interface AlertRowLike { seq: number; body: RowBody }

/**
 * Les seq à ne pas afficher : les occurrences remplacées d'une même alerte.
 * On garde la dernière de chaque segment ; un segment se clôt sur une occurrence
 * résolue (qui reste visible), et l'alerte peut alors réapparaître après elle.
 */
export function hiddenAlertSeqs(rows: readonly AlertRowLike[]): Set<number> {
  const hidden = new Set<number>();
  const open = new Map<string, { seq: number; marker: boolean }>();
  for (const row of rows) {
    const body = row.body;
    if (body.kind === "message") {
      // Un message entre deux marqueurs d'historique identiques : les deux restent.
      for (const [key, candidate] of open) if (candidate.marker) open.delete(key);
      continue;
    }
    const key = alertKey(body);
    if (!key) continue;
    const previous = open.get(key);
    if (previous) hidden.add(previous.seq);
    if (alertResolved(body)) open.delete(key);
    else open.set(key, { seq: row.seq, marker: isHistoryMarker(body) });
  }
  return hidden;
}
