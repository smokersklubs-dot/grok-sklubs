/**
 * « Conversation épurée » (28/12/2026, retour du propriétaire : trop d'éléments en trop dans le fil,
 * façon Muse / Grok / ChatGPT / Claude) : la partie pure des règles d'affichage du Mode Simple
 * étendu au fil (lib/simplemode.ts, components/SimpleMode.css). Le texte d'abord ; ce qui est
 * résolu se replie en une ligne dépliante, ce qui attend une décision reste en pleine carte,
 * les métadonnées vivent au survol / appui long / dans les menus. Aucune fonction n'est retirée :
 * tout se déplie sur place, et le mode complet (Mode Simple éteint) rend l'affichage d'avant.
 * Testé dans scripts/cleanchat.test.mjs.
 */

/** Le défaut raisonnable : épuré. Seul un choix explicite enregistré (« 0 ») éteint le Mode Simple. */
export function simpleByDefault(stored: string | null): boolean {
  return stored !== "0";
}

/** Les statuts de carte qui n'attendent plus rien de l'utilisateur : la carte peut se replier. */
const RESOLVED = new Set([
  "allowed", "always", "denied", "expired", "answered", "dismissed", "connected", "skipped",
  "done", "timeout", "cancelled", "saved", "discarded", "continued", "raised", "stopped",
  "kept", "replaced", "approved", "cleaned", "undone", "resolved", "handed", "accepted",
  "declined", "complete", "later", "never", "doing", "checking", "retried", "waiting",
  "released", "replied", "delivered", "restored", "failed",
]);

/** Le contenu demandé reste en pleine taille (le résultat, pas du chrome) tant qu'il n'est pas résolu. */
const CONTENT = new Set(["code", "trajectory", "stepguide", "boardplan", "meetingactions", "batch", "claims"]);

export interface CardLike { type: string; status?: string; state?: string }

/**
 * Une carte se replie-t-elle en une ligne dans le fil épuré ?
 * - en attente d'une décision (pending, proposed, active, running, held…) : jamais, pleine carte ;
 * - résolue : oui, une ligne dépliante (le détail, le résultat et les actions restantes sont dedans) ;
 * - « fichiers modifiés » : toujours repliée (une ligne « N fichiers », la liste et Annuler dedans) ;
 * - un sondage clos se replie, un sondage ouvert reste votable en pleine carte.
 */
export function cardFolds(card: CardLike): boolean {
  if (card.type === "files") return true;
  if (CONTENT.has(card.type)) return false;
  if (card.type === "poll") return card.status === "closed";
  if (card.type === "view") return card.status === "answered" || card.status === "dismissed";
  if (card.type === "mail") return card.status !== "held";
  if (card.type === "task") return card.state === "done" || card.state === "failed" || card.state === "stopped";
  if (card.type === "goal") return card.status === "complete" || card.status === "stopped" || card.status === "declined";
  return !!card.status && RESOLVED.has(card.status);
}

/** Le titre court de la ligne repliée, pris dans la carte elle-même (jamais inventé). */
export function cardFoldTitle(card: Record<string, unknown>): string {
  for (const key of ["title", "question", "objective", "subject", "name", "meeting", "message"]) {
    const v = card[key];
    if (typeof v === "string" && v.trim()) return v.trim().length > 90 ? `${v.trim().slice(0, 89)}…` : v.trim();
  }
  return "";
}

export interface NoticeActionLike { kind: string; status?: string }

/**
 * Une notice devient-elle une ligne discrète repliée (sans action) dans le fil épuré ?
 * Résolue ou simple information : oui. Actionnable (continuer, attendre, annuler…) ou
 * avertissement/erreur : non — elle devient une ligne d'alerte discrète avec point de
 * ton, action compacte et détail dépliant (AlertRows.tsx, alertes épurées 28/12/2026).
 */
export function noticeFolds(tone: string, action?: NoticeActionLike | null): boolean {
  if (!action) return tone === "info";
  return !!action.status && ["done", "expired", "cancelled", "sent", "settled", "over", "switched", "stopped", "back"].includes(action.status);
}

/** Les événements système qui deviennent une ligne discrète ; appel, self-update et relais gardent leur ligne pleine. */
const QUIET_EVENTS = new Set(["routine", "task", "bot", "reset", "computer", "members", "cheer", "progress"]);
export function eventFolds(event: string): boolean {
  return QUIET_EVENTS.has(event);
}

/** La jauge de contexte : métrique d'infra, elle n'apparaît en épuré que quand elle compte (≥ 80 %). */
export function gaugeShown(percent: number | null, simple: boolean): boolean {
  if (!simple) return true;
  return percent !== null && percent >= 80;
}

/**
 * Statut du bot épuré (clientshared/botstatus.ts) : les boutons Attendre / Changer d'IA
 * n'apparaissent en épuré que si le blocage dure vraiment. « Attendre » ne fait rien
 * (c'est le comportement par défaut) : jamais en épuré. « Changer d'IA » et « Vérifier
 * la connexion » seulement après un silence prolongé (la notice watch part à 20 s ;
 * +60 s = ~80 s sans le moindre signe), en action compacte sur la ligne de statut.
 * « Arrêter et reprendre » (blocage de 5 min déjà) reste immédiat. Mode complet : inchangé.
 */
export const WATCH_ACTIONS_AFTER_MS = 60_000;
export function watchActionsShown(watch: "silent" | "stalled", ageMs: number | null, simple: boolean): boolean {
  if (!simple || watch === "stalled") return true;
  return ageMs === null || ageMs >= WATCH_ACTIONS_AFTER_MS;
}

/** Les sources : une ligne « Sources (n) » dépliante dès qu'il y en a plusieurs ; une seule pill reste telle quelle. */
export function sourcesFold(total: number, simple: boolean): boolean {
  return simple && total >= 2;
}
