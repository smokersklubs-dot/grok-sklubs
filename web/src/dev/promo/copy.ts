/**
 * The promo film's words and timings (PromoFilm.tsx). French first; English for the captioned English cut.
 * No audio track (owner's decision: no music for now): the captions carry the narration, burned into the picture.
 * Every claim is true of the product today (docs/release/ETAT.md, server/src/freemodels.ts): free account, free
 * OpenRouter model with a daily share, one bot computer at a time, approval before payments and sends.
 */
export type FilmLang = "fr" | "en";

/** Scene boundaries, in seconds. The film ends at END. */
export const S = {
  intro: [0, 5.2],
  team: [5.2, 11.2],
  chat: [11.2, 18.2],
  computer: [18.2, 26.2],
  call: [26.2, 32.2],
  safe: [32.2, 38.2],
  wall: [38.2, 44.2],
  free: [44.2, 48.8],
  end: [48.8, 54],
} as const;
export const END = 54;

const fr = {
  intro1: ["L'IA", "qui", "répond,", "tu", "connais."],
  intro2: ["Voici", "l'IA", "qui", "travaille."],
  teamTitle: "Sklubot",
  teamSub: "Ton équipe de bots IA.",
  chatTitle: ["Tu", "écris.", "Ils", "s'y", "mettent."],
  chatAsk: "Fais-moi une page sur mes ventes de novembre",
  chatReply: "Je m'en occupe : je prépare la page et je te la montre.",
  pcTitle: ["Son", "propre", "ordinateur."],
  pcSub: "Il navigue, cherche, construit.",
  pcWindow: "Ordinateur de Lou",
  pcUrl: "ventes-novembre.page",
  pcPage: "Ventes de novembre",
  pcPageSub: "Page construite par Lou · données d'exemple",
  pcK: [["commandes", 48], ["chiffre d'affaires (€)", 3120], ["panier moyen (€)", 65]] as [string, number][],
  pcTask: "Construit la page",
  callTitle: ["Appelle-le."],
  callWho: "Appel vers Basile…",
  callLive: "En appel avec Basile",
  callLine: "« Le devis de Claire est prêt. Je te l'envoie ? »",
  safeTitle: ["Rien", "d'irréversible", "sans", "ton", "accord."],
  safeSub: "Paiement, envoi, suppression : il demande d'abord.",
  wallTitle: ["Une", "équipe", "entière."],
  wallSub: "Routines · réunions · tableau de travail",
  wallNote: "Captures de l'application · données d'exemple",
  freeTitle: ["Commence", "gratuitement."],
  freeChips: ["Compte gratuit", "Modèle IA gratuit via OpenRouter", "1 ordinateur de bot à la fois"],
  freeNote: "Requêtes gratuites limitées chaque jour. Connecte ton compte OpenRouter pour aller plus loin.",
  endTag: "Ton équipe de bots IA.",
  endWhere: "Web · Android · Ordinateur",
  url: "sklubot.sklubs.fr",
  captions: [
    [0.3, 5.0, "Les assistants IA répondent à tes questions. Sklubot, lui, passe à l'action."],
    [5.4, 11.0, "Une équipe de bots, chacun avec son métier, sa mémoire et sa voix."],
    [11.4, 18.0, "Tu leur parles comme à un collègue : ils comprennent, puis ils s'y mettent."],
    [18.4, 26.0, "Chaque bot a son propre ordinateur : il navigue, cherche, et construit des pages et des applis."],
    [26.4, 32.0, "Appelle ton bot et parle-lui à voix haute : il te répond avec sa propre voix."],
    [32.4, 38.0, "Avant un paiement ou un envoi, il te demande. Tu gardes toujours la main."],
    [38.4, 44.0, "Routines, réunions, tableau de travail : toute ton équipe, au même endroit."],
    [44.4, 48.6, "Compte gratuit, modèle IA gratuit via OpenRouter : de quoi démarrer sans rien payer."],
    [49.0, 53.8, "Sklubot. Sur le web, sur Android et sur ton ordinateur."],
  ] as [number, number, string][],
};

const en: typeof fr = {
  intro1: ["AI", "that", "answers?", "You", "know", "it."],
  intro2: ["Meet", "AI", "that", "works."],
  teamTitle: "Sklubot",
  teamSub: "Your team of AI bots.",
  chatTitle: ["You", "write.", "They", "get", "to", "work."],
  chatAsk: "Make me a page about my November sales",
  chatReply: "On it: I'm building the page and I'll show it to you.",
  pcTitle: ["Its", "own", "computer."],
  pcSub: "It browses, searches, builds.",
  pcWindow: "Lou's computer",
  pcUrl: "november-sales.page",
  pcPage: "November sales",
  pcPageSub: "Page built by Lou · sample data",
  pcK: [["orders", 48], ["revenue (€)", 3120], ["average basket (€)", 65]],
  pcTask: "Building the page",
  callTitle: ["Call", "it."],
  callWho: "Calling Basile…",
  callLive: "On a call with Basile",
  callLine: "“Claire's quote is ready. Shall I send it?”",
  safeTitle: ["Nothing", "irreversible", "without", "your", "OK."],
  safeSub: "Payment, sending, deleting: it asks first.",
  wallTitle: ["A", "whole", "team."],
  wallSub: "Routines · meetings · work board",
  wallNote: "Screenshots of the app · sample data",
  freeTitle: ["Start", "for", "free."],
  freeChips: ["Free account", "Free AI model via OpenRouter", "1 bot computer at a time"],
  freeNote: "Free requests are limited each day. Connect your OpenRouter account to go further.",
  endTag: "Your team of AI bots.",
  endWhere: "Web · Android · Desktop",
  url: "sklubot.sklubs.fr",
  captions: [
    [0.3, 5.0, "AI assistants answer your questions. Sklubot takes action."],
    [5.4, 11.0, "A team of bots, each with its own job, memory and voice."],
    [11.4, 18.0, "Talk to them like a colleague: they understand, then they get to work."],
    [18.4, 26.0, "Every bot has its own computer: it browses, searches, and builds pages and apps."],
    [26.4, 32.0, "Call your bot and talk out loud: it answers in its own voice."],
    [32.4, 38.0, "Before a payment or a send, it asks you. You always stay in control."],
    [38.4, 44.0, "Routines, meetings, a work board: your whole team, in one place."],
    [44.4, 48.6, "Free account, free AI model via OpenRouter: enough to start without paying."],
    [49.0, 53.8, "Sklubot. On the web, on Android and on your computer."],
  ],
};

export const COPY = { fr, en };
export type Copy = typeof fr;
