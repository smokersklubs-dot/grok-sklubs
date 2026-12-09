/**
 * The destinations of the app (docs/experience/ARCHITECTURE-ET-PARCOURS.md §3, docs/experience/MISE-EN-OEUVRE.md):
 * Accueil, Conversations, Missions, Créations, Connaissances, Agents, Applications, then the PRODUCTION group:
 * Automatisations (the workflow studio, docs/architecture/WF01-DS01-NATIVE-STUDIOS.md) and Social Studio
 * (docs/product/SM01-NATIVE-SOCIAL-STUDIO-DELIVERY.md) — Réglages and the account stay
 * utilities. Every screen of the app (a `View` of the store) belongs to exactly one destination; this file is the one
 * mapping, the address of each screen (`?view=<slug>`), the redirects of the older addresses, and the words the ⌘K
 * palette accepts for each destination (old names and synonyms).
 *
 * Pure (no React, no store): tested by web/scripts/destinations.test.mjs.
 */

/**
 * Every screen the main column can show. The first eight existed before the redesign; then lot A's four; then lot B's
 * Missions and Créations (docs/experience/MISSIONS-CREATIONS.md), whose destinations keep the older screens as tabs
 * (Tâches, Documents partagés).
 */
export const VIEWS = ["chat", "tasks", "today", "surveillance", "announcements", "command", "inbox", "docs", "home", "agents", "apps", "knowledge", "missions", "creations", "workflows", "social", "design", "studio3d", "developer"] as const;
export type View = (typeof VIEWS)[number];

export const DESTINATIONS = ["home", "conversations", "missions", "creations", "knowledge", "agents", "apps", "workflows", "social", "design", "studio3d", "developer"] as const;

/** The destinations shown apart, under a « Production » heading (the native studios). */
/** X-Field pages: Design Studio, 3D & Jeu and Developer Studio join them (lib/production.ts; Vidéo & Motion opens its window). */
export const PRODUCTION: readonly Destination[] = ["workflows", "social", "design", "studio3d", "developer"];
export type Destination = (typeof DESTINATIONS)[number];

/** Which destination each screen belongs to. */
export const DESTINATION_OF: Record<View, Destination> = {
  home: "home", inbox: "home", command: "home", today: "home", surveillance: "home", announcements: "home",
  chat: "conversations",
  missions: "missions", tasks: "missions",
  creations: "creations", docs: "creations",
  knowledge: "knowledge",
  agents: "agents",
  apps: "apps",
  workflows: "workflows", social: "social", design: "design", studio3d: "studio3d", developer: "developer",
};

/** The screen a destination opens on. */
export const DEFAULT_VIEW: Record<Destination, View> = {
  home: "home", conversations: "chat", missions: "missions", creations: "creations", knowledge: "knowledge", agents: "agents", apps: "apps", workflows: "workflows", social: "social", design: "design", studio3d: "studio3d", developer: "developer",
};

/** The icon of each destination (components/Icon.tsx). */
export const DESTINATION_ICON: Record<Destination, "home" | "chat" | "target" | "layers" | "brain" | "users" | "plug" | "hook" | "send" | "edit" | "terminal"> = {
  home: "home", conversations: "chat", missions: "target", creations: "layers", knowledge: "brain", agents: "users", apps: "plug", workflows: "hook", social: "send",
  design: "edit", studio3d: "layers", developer: "terminal",
};

/** The icon of each tab (Accueil's Synthèse, Décisions, Pilotage…), as on the mockups (docs/experience/XFIELD-PAGES.md). */
export const TAB_ICON: Record<View, "sparkle" | "hand" | "target" | "calendar" | "layers" | "bell" | "chat" | "tasks" | "file" | "users" | "plug" | "brain" | "hook" | "send" | "edit" | "terminal"> = {
  home: "sparkle", inbox: "hand", command: "target", today: "calendar", surveillance: "layers", announcements: "bell",
  chat: "chat", missions: "target", tasks: "tasks", creations: "layers", docs: "file", knowledge: "brain", agents: "users", apps: "plug",
  workflows: "hook", social: "send", design: "edit", studio3d: "layers", developer: "terminal",
};

/**
 * The sub-screens shown as tabs inside a destination, in order. Accueil gathers the four existing supervision pages
 * (Synthèse is new; Décisions = « À valider », Pilotage = « Centre de commandement », Journée = « Aujourd'hui »), plus
 * Surveillance and Annonces for the people who have them.
 */
export const DESTINATION_TABS: Record<Destination, readonly View[]> = {
  home: ["home", "inbox", "command", "today", "surveillance", "announcements"],
  conversations: ["chat"], missions: ["missions", "tasks"], creations: ["creations", "docs"], knowledge: ["knowledge"], agents: ["agents"], apps: ["apps"], workflows: ["workflows"], social: ["social"],
  design: ["design"], studio3d: ["studio3d"], developer: ["developer"],
};

/** On a phone, the bottom bar holds these; the others are in the « Plus » sheet. */
export const PHONE_BAR: readonly Destination[] = ["home", "conversations", "missions", "agents"];
export const PHONE_MORE: readonly Destination[] = DESTINATIONS.filter((d) => !PHONE_BAR.includes(d));

/**
 * The address of each screen: `?view=<slug>`. Readable French-free slugs, stable once published. A mission or a création
 * open adds its id (`&mission=`, `&creation=`, `&version=`): see `searchFor`.
 */
export const SLUG: Record<View, string> = {
  home: "home", inbox: "decisions", command: "command", today: "today", surveillance: "surveillance", announcements: "announcements",
  chat: "conversations", missions: "missions", tasks: "tasks", creations: "creations", docs: "documents", knowledge: "knowledge", agents: "agents", apps: "apps", workflows: "workflows", social: "social",
  design: "design", studio3d: "studio-3d", developer: "developer",
};

/**
 * Older and alternative addresses → the screen they meant. `?view=today|surveillance|command|docs` come from e-mails,
 * notifications and the Sentinelle (server push.ts, today.ts, sentinel/alerts.ts, announcements.ts): they must keep
 * working forever. The French names are accepted too, so a typed address works.
 */
export const ALIASES: Record<string, View> = {
  chat: "chat", inbox: "inbox", docs: "docs",
  accueil: "home", conversation: "chat", discussions: "chat", taches: "tasks", "tâches": "tasks", board: "tasks", tableau: "tasks", mission: "missions",
  creation: "creations", "création": "creations", "créations": "creations",
  connaissances: "knowledge", applications: "apps", workflow: "workflows", automatisations: "workflows", automations: "workflows", "social-studio": "social", reseaux: "social", "réseaux": "social", agent: "agents", equipe: "agents", "équipe": "agents",
  aujourdhui: "today", journee: "today", commandement: "command", pilotage: "command", "a-valider": "inbox", valider: "inbox",
  "design-studio": "design", "3d": "studio3d", jeu: "studio3d", game: "studio3d", dev: "developer", developpeur: "developer", "développeur": "developer",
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
 * What is open inside Missions, Créations, Agents, Applications or Connaissances (lib/workRoute.ts): a mission, a création
 * and one of its versions, an agent's profile (lot C), an app's page or a source's page (lot D).
 */
export interface WorkOpen { mission: string | null; creation: string | null; version: string | null; agent: string | null; app: string | null; source: string | null }
export const NOTHING_OPEN: WorkOpen = { mission: null, creation: null, version: null, agent: null, app: null, source: null };

/**
 * The address of a screen, keeping the other parameters of `search` that are not routing ones. A conversation keeps its
 * bot (`&bot=<id>`) so a reload or a shared link opens the same one; Missions its mission (`&mission=<id>`), Créations its
 * création and version (`&creation=<id>&version=<id>`), Agents an agent's profile (`&agent=<id>`, lot C), Applications
 * an app (`&app=<id>`) and Connaissances a source (`&source=<id>`, lot D).
 */
export function searchFor(view: View, search: string, botId: string | null, open: WorkOpen = NOTHING_OPEN): string {
  const p = new URLSearchParams(search);
  p.set("view", SLUG[view]);
  if (view === "chat" && botId) p.set("bot", botId); else p.delete("bot");
  if (view === "missions" && open.mission) p.set("mission", open.mission); else p.delete("mission");
  if (view === "creations" && open.creation) p.set("creation", open.creation); else p.delete("creation");
  if (view === "creations" && open.creation && open.version) p.set("version", open.version); else p.delete("version");
  if (view === "agents" && open.agent) p.set("agent", open.agent); else p.delete("agent");
  if (view === "apps" && open.app) p.set("app", open.app); else p.delete("app");
  if (view === "knowledge" && open.source) p.set("source", open.source); else p.delete("source");
  const s = p.toString();
  return s ? `?${s}` : "";
}

/** The mission, création and version an address names (ids as the server makes them; anything else is ignored). */
export function workFromSearch(search: string): WorkOpen {
  const p = new URLSearchParams(search);
  const id = (k: string) => { const v = p.get(k); return v && /^[A-Za-z0-9_-]{1,80}$/.test(v) ? v : null; };
  const creation = id("creation");
  return { mission: id("mission"), creation, version: creation ? id("version") : null, agent: id("agent"), app: id("app"), source: id("source") };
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
  missions: "missions tâches taches tasks tableau board kanban travail work objectifs goals routines chantiers suivi",
  creations: "créations creations documents docs fichiers partagés résultats results livrables deliverables pages artifacts artefacts vidéos",
  knowledge: "connaissances knowledge mémoire memory sources fichiers files archives import base de connaissances",
  agents: "agents équipe equipe team bots personnages companions compagnons rôles roles modèles d'équipe templates catalogue",
  apps: "applications apps intégrations integrations connecteurs connectors outils tools mcp appareils devices ordinateur computer téléphonie telephony notifications voix voice",
  workflows: "automatisations automations workflows workflow scénarios scenarios déclencheurs triggers studio brouillons drafts simulation",
  social: "social studio réseaux sociaux reseaux social media posts publications calendrier calendar postiz instagram linkedin tiktok brouillons drafts",
  design: "design studio visuels maquettes brand marque charte affiches images",
  studio3d: "3d jeu game three webgl scène modèle",
  developer: "développeur developer code ide terminal github dépôt",
};
