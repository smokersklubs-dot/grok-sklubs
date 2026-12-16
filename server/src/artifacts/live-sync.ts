/**
 * ART-13 (temps réel) : signale à ceux qui regardent une application que ses données ont changé.
 * Passe par le bus d'événements existant (bus.ts → GET /api/events), jamais par un second canal.
 * L'avis ne porte JAMAIS les données : seulement le jeton de l'application, la portée, la collection
 * éventuelle et la révision. L'application relit elle-même (load / records().list), ce qui repasse
 * par l'approbation humaine et par le contrôle d'accès des routes.
 */
import { emit } from "../bus.js";
import { q } from "../db.js";
import type { ServerEvent } from "../shared.js";
import { guestRole, type GuestRole, type Scope } from "./data-store.js";

export type ArtifactDataEvent = Extract<ServerEvent, { type: "artifactData" }>;

/** Qui a accès MAINTENANT : le propriétaire et les invités dont l'accès est en cours (un accès retiré n'y est plus). */
export function artifactAudience(token: string, owner: string): string[] {
  const guests = q.all<{ member: string; role: GuestRole }>(
    "SELECT member,role FROM artifact_grants WHERE page=? AND owner=?", token, owner,
  ).filter(g => guestRole(g.role)).map(g => g.member);
  return [...new Set([owner, ...guests])];
}

/** Ce qui a changé. `principal` : le propriétaire de l'application (partagé) ou la personne elle-même (personnel). */
export interface ArtifactDataChange { token: string; principal: string; scope: Scope; collections?: Iterable<string>; revision?: number }

/**
 * Données partagées : le propriétaire et les invités actuels. Données personnelles : la même personne seulement
 * (ses autres onglets et appareils). À appeler APRÈS la transaction validée, jamais pendant.
 */
export function notifyArtifactData(change: ArtifactDataChange) {
  const users = change.scope === "shared" ? artifactAudience(change.token, change.principal) : [change.principal];
  const names = change.collections ? [...new Set(change.collections)] : [];
  // Un lot qui touche beaucoup de collections : un seul avis « tout a pu changer » plutôt qu'une rafale.
  const events: ArtifactDataEvent[] = names.length === 0 || names.length > 20
    ? [{ type: "artifactData", token: change.token, scope: change.scope, ...(names.length || change.revision === undefined ? {} : { revision: change.revision }) }]
    : names.map(collection => ({ type: "artifactData", token: change.token, scope: change.scope, collection, ...(names.length === 1 && change.revision !== undefined ? { revision: change.revision } : {}) }));
  for (const user of users) for (const event of events) emit(user, event);
}
