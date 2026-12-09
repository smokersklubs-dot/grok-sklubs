/**
 * The seven destinations of the app (docs/experience/ARCHITECTURE-ET-PARCOURS.md §3, docs/experience/MISE-EN-OEUVRE.md):
 * Accueil, Conversations, Missions, Créations, Connaissances, Agents, Applications — Réglages and the account stay
 * utilities. Every screen of the app (a `View` of the store) belongs to exactly one destination; this file is the one
 * mapping, the address of each screen (`?view=<slug>`), the redirects of the older addresses, and the words the ⌘K
 * palette accepts for each destination (old names and synonyms).
 *
 * Pure (no React, no store): tested by web/scripts/destinations.test.mjs.
 */

/** Every screen the main column can show. The first eight existed before the redesign; the last four are lot A's. */
export const VIEWS = ["chat", "tasks", "today", "surveillance", "announcements", "command", "inbox", "docs", "home", "agents", "apps", "knowledge"] as const;
export type View = (typeof VIEWS)[number];

export const DESTINATIONS = ["home", "conversations", "missions", "creations", "knowledge", "agents", "apps"] as const;
export type Destination = (typeof DESTINATIONS)[number];

/** Which destination each screen belongs to. */
export const DESTINATION_OF: Record<View, Destination> = {
  home: "home", inbox: "home", command: "home", today: "home", surveillance: "home", announcements: "home",
  chat: "conversations",
  tasks: "missions",
  docs: "creations",
  knowledge: "knowledge",
  agents: "agents",
  apps: "apps",
};

/** The screen a destination opens on. */
export const DEFAULT_VIEW: Record<Destination, View> = {
  home: "home", conversations: "chat", missions: "tasks", creations: "docs", knowledge: "knowledge", agents: "agents", apps: "apps",
};

/** The icon of each destination (components/Icon.tsx). */
export const DESTINATION_ICON: Record<Destination, "home" | "chat" | "target" | "layers" | "brain" | "users" | "plug"> = {
  home: "home", conversations: "chat", missions: "target", creations: "layers", knowledge: "brain", agents: "users", apps: "plug",
};

/**
 * The sub-screens shown as tabs inside a destination, in order. Accueil gathers the four existing supervision pages
 * (Synthèse is new; Décisions = « À valider », Pilotage = « Centre de commandement », Journée = « Aujourd'hui »), plus
 * Surveillance and Annonces for the people who have them.
 */
export const DESTINATION_TABS: Record<Destination, readonly View[]> = {
  home: ["home", "inbox", "command", "today", "surveillance", "announcements"],
  conversations: ["chat"], missions: ["tasks"], creations: ["docs"], knowledge: ["knowledge"], agents: ["agents"], apps: ["apps"],
};

/** On a phone, the bottom bar holds these; the others are in the « Plus » sheet. */
export const PHONE_BAR: readonly Destination[] = ["home", "conversations", "missions", "agents"];
export const PHONE_MORE: readonly Destination[] = DESTINATIONS.filter((d) => !PHONE_BAR.includes(d));

/** The address of each screen: `?view=<slug>`. Readable French-free slugs, stable once published. */
export const SLUG: Record<View, string> = {
  home: "home", inbox: "decisions", command: "command", today: "today", surveillance: "surveillance", announcements: "announcements",
  chat: "conversations", tasks: "missions", docs: "creations", knowledge: "knowledge", agents: "agents", apps: "apps",
};

/**
 * Older and alternative addresses → the screen they meant. `?view=today|surveillance|command|docs` come from e-mails,
 * notifications and the Sentinelle (server push.ts, today.ts, sentinel/alerts.ts, announcements.ts): they must keep
 * working forever. The French names are accepted too, so a typed address works.
 */
export const ALIASES: Record<string, View> = {
  chat: "chat", tasks: "tasks", inbox: "inbox", docs: "docs",
  accueil: "home", conversation: "chat", discussions: "chat", taches: "tasks", "tâches": "tasks", creation: "docs", "créations": "docs",
  connaissances: "knowledge", applications: "apps", agent: "agents", equipe: "agents", "équipe": "agents",
  aujourdhui: "today", journee: "today", commandement: "command", pilotage: "command", "a-valider": "inbox", valider: "inbox",
};

/** `?view=` values that open something other than a main-column screen (kept as they were: the store handles them). */
export const SETTINGS_VIEWS = new Set(["security", "account"]);

/** The screen an address names, or null (no `view`, or one this app does not know). */
export function viewFromSearch(search: string): View | null {
  const raw = new URLSearchParams(search).get("view");
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  const bySlug = (Object.entries(SLUG) as [View, string][]).find(([, slug]) => slug === v)?.[0];
  return bySlug ?? ALIASES[v] ?? null;
}

/** Whether the address used an older name that should be rewritten to the canonical one (a redirect). */
export function isLegacyAddress(search: string): boolean {
  const raw = new URLSearchParams(search).get("view");
  const view = viewFromSearch(search);
  return !!raw && !!view && raw !== SLUG[view];
}

/**
 * The address of a screen, keeping the other parameters of `search` that are not routing ones. A conversation keeps its
 * bot (`&bot=<id>`) so a reload or a shared link opens the same one.
 */
export function searchFor(view: View, search: string, botId: string | null): string {
  const p = new URLSearchParams(search);
  p.set("view", SLUG[view]);
  if (view === "chat" && botId) p.set("bot", botId); else p.delete("bot");
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** Which screen a tab click shows: a tab not available to this person (Surveillance, Annonces) is left out by the caller. */
export function tabsFor(dest: Destination, allowed: (v: View) => boolean): View[] {
  return DESTINATION_TABS[dest].filter(allowed);
}

/**
 * The words the ⌘K palette matches for each destination: its name in French and English, the older names of the
 * screens now inside it (« Aujourd'hui », « Centre de commandement », « À valider », « Tâches », « Documents »…) and
 * synonyms, so the words people already use still find the place.
 */
export const DESTINATION_KEYWORDS: Record<Destination, string> = {
  home: "accueil home tableau de bord dashboard synthèse synthese aujourd'hui aujourdhui today journée journee commandement centre de commandement command pilotage décisions decisions à valider a valider inbox approbations approvals incidents surveillance annonces",
  conversations: "conversations discussions chat messages bots fils threads salons rooms groupe",
  missions: "missions tâches taches tasks travail work objectifs goals routines chantiers suivi",
  creations: "créations creations documents docs fichiers partagés résultats results livrables deliverables pages artifacts artefacts vidéos",
  knowledge: "connaissances knowledge mémoire memory sources fichiers files archives import base de connaissances",
  agents: "agents équipe equipe team bots personnages companions compagnons rôles roles modèles d'équipe templates catalogue",
  apps: "applications apps intégrations integrations connecteurs connectors outils tools mcp appareils devices ordinateur computer téléphonie telephony notifications voix voice",
};
