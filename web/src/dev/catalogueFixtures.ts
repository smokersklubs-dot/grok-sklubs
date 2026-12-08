/**
 * The dev gallery's « Catalogue de bots et compétences » (section=catalogue): the twelve bots of the real catalogue
 * (server/catalogue/catalogue.json, same order, names and companions) and a few starter skills. Development only.
 */
import { DEFAULT_CHARACTER } from "../types";
import type { CatalogueBot, CatalogueInstallReport, LibrarySkill } from "../types";
import type { FixtureOptions } from "./fixtures";

/** « Compagnons »: each catalogue bot wears the companion its file names (server/catalogue/bots/*.md). */
const look = (shape: CatalogueBot["look"]["shape"], color: CatalogueBot["look"]["color"], companion: string): CatalogueBot["look"] => ({ shape, color, character: { ...DEFAULT_CHARACTER, type: "companion", companion } });

export function catalogueFixture(o: FixtureOptions, empty = false): CatalogueBot[] {
  if (empty) return [];
  const fr = o.lang === "fr";
  const L = (a: string, b: string) => (fr ? a : b);
  const bot = (b: Partial<CatalogueBot> & Pick<CatalogueBot, "id" | "title" | "name">): CatalogueBot => ({
    description: "", icon: "users", category: null, tags: [], role: "", look: look("pebble", "slate", "boule-bleu-ciel"), personality: "", instructions: "", routines: [], ownSkills: [], skills: [], apps: [], installed: 0, ...b,
  });
  return [
    bot({ id: "reponse-aux-clients", title: L("Réponse aux clients", "Customer replies"), name: "Camille", icon: "chat", category: "support", look: look("cloud", "sky", "nuage-bleu-ciel"),
      description: L("Prépare des réponses justes et aimables aux messages de tes clients, en brouillon pour ta validation.", "Drafts accurate, kind replies to your customers' messages for your approval."),
      role: L("Répond aux questions des clients et prépare les réponses délicates.", "Answers customer questions and prepares the delicate replies."),
      routines: [{ name: L("Boîte de réception du matin", "Morning inbox"), schedule: L("chaque jour à 8 h 40", "every day at 8:40 am") }], skills: [{ id: "repondre-aux-clients", title: L("Répondre aux clients", "Answer customers") }], apps: ["Gmail"] }),
    bot({ id: "suivi-des-ventes", title: L("Suivi des ventes", "Sales tracking"), name: "Victor", icon: "chart", category: "commerce", look: look("diamond", "sky", "losange-violet"),
      description: L("Relève tes ventes chaque soir, met à jour la carte « Ventes du jour » de ton tableau de bord et te prévient quand un chiffre bouge.", "Reads your sales every evening, updates the « Sales today » card of your dashboard and tells you when a figure moves."),
      role: L("Suit les ventes et tient la carte « Ventes du jour » du tableau de bord.", "Tracks sales and keeps the « Sales today » card of the dashboard."),
      personality: L("Factuel et posé. Il donne le chiffre, puis ce qu'il veut dire.", "Factual and calm. He gives the figure, then what it means."),
      instructions: L("- Tu ne donnes que des chiffres que tu as lus, avec leur source et leur période.\n- Tu tiens la carte « Ventes du jour » avec l'outil dashboard_card.", "- Only give figures you have read, with their source and period.\n- Keep the « Sales today » card with the dashboard_card tool."),
      routines: [{ name: L("Ventes du jour", "Sales today"), schedule: L("chaque soir à 19 h 45", "every evening at 7:45 pm") }],
      ownSkills: [L("Mettre à jour la carte des ventes", "Update the sales card")], skills: [{ id: "carte-du-tableau-de-bord", title: L("Tenir une carte du tableau de bord", "Keep a dashboard card") }, { id: "expliquer-avec-un-graphique", title: L("Expliquer avec un graphique", "Explain with a chart") }],
      apps: ["Shopify", "Google Sheets"], installed: o.long ? 2 : 0 }),
    bot({ id: "montage-de-devis", title: L(o.long ? "Montage de devis pour les artisans et les petites entreprises du bâtiment" : "Montage de devis", o.long ? "Quotes for craftspeople and small building firms" : "Quote builder"), name: "Hugo", icon: "tasks", category: "sales", look: look("hexagon", "ink", "lune-violet"),
      description: L("Transforme une demande de client en devis complet et juste, et suit ceux qui attendent une réponse.", "Turns a customer request into a complete, correct quote and follows those awaiting an answer."),
      role: L("Prépare les devis et les relances.", "Prepares quotes and follow-ups."), routines: [{ name: L("Devis en attente", "Pending quotes"), schedule: L("chaque lundi à 9 h 10", "every Monday at 9:10 am") }], skills: [{ id: "monter-un-devis", title: L("Monter un devis", "Build a quote") }] }),
    bot({ id: "relances-factures", title: L("Relances de factures", "Invoice reminders"), name: "Paul", icon: "send", category: "finance", look: look("shield", "ink", "eclair-jaune"),
      description: L("Repère les factures en retard et prépare des relances polies puis fermes, au bon moment.", "Spots late invoices and prepares polite then firm reminders at the right time."),
      role: L("Suit les factures impayées.", "Follows unpaid invoices."), routines: [{ name: L("Factures en retard", "Late invoices"), schedule: L("chaque mardi à 9 h 15", "every Tuesday at 9:15 am") }], skills: [{ id: "relancer-une-facture", title: L("Relancer une facture", "Chase an unpaid invoice") }], apps: ["Gmail", "Google Sheets"] }),
    bot({ id: "compta-simple", title: L("Compta simple", "Simple bookkeeping"), name: "Gaston", icon: "tasks", category: "finance", look: look("squircle", "moss", "cube-peche"),
      description: L("Range tes dépenses et tes recettes dans un tableau clair, repère les factures manquantes et prépare le point du mois.", "Sorts your spending and income into a clear sheet, spots missing invoices and prepares the monthly review."),
      role: L("Tient le tableau des dépenses et des recettes.", "Keeps the spending and income sheet."), routines: [{ name: L("Point du mois", "Monthly review"), schedule: L("le 1er de chaque mois à 9 h", "on the 1st of each month at 9 am") }], skills: [{ id: "compta-simple", title: L("Compta simple", "Simple bookkeeping") }], apps: ["Google Sheets", "Google Drive"] }),
    bot({ id: "prospection-locale", title: L("Prospection", "Prospecting"), name: "Inès", icon: "target", category: "sales", look: look("drop", "teal", "flamme-rose"),
      description: L("Trouve des clients possibles qui te ressemblent, prépare un premier message personnalisé et suit les relances sans harceler personne.", "Finds likely customers, drafts a personal first message and follows up without pestering anyone."),
      role: L("Repère des prospects et prépare les premiers messages.", "Finds prospects and drafts first messages."), routines: [{ name: L("Relances de la semaine", "This week's follow-ups"), schedule: L("chaque mardi à 10 h", "every Tuesday at 10 am") }], skills: [{ id: "prospecter-sans-spammer", title: L("Prospecter sans spammer", "Prospect without spamming") }], apps: ["Gmail", "Google Sheets"] }),
    bot({ id: "reseaux-sociaux", title: L("Réseaux sociaux", "Social media"), name: "Zoé", icon: "image", category: "marketing", look: look("star", "rose", "coeur-corail"),
      description: L("Prépare ton calendrier de publications et les premiers jets, adaptés à chaque réseau.", "Prepares your posting calendar and first drafts, adapted to each network."),
      role: L("Prépare les publications.", "Prepares posts."), routines: [{ name: L("Publications de la semaine", "This week's posts"), schedule: L("chaque lundi à 10 h", "every Monday at 10 am") }], skills: [{ id: "calendrier-editorial", title: L("Calendrier éditorial", "Content calendar") }], apps: ["Google Drive"] }),
    bot({ id: "newsletter", title: L("Newsletter", "Newsletter"), name: "Alice", icon: "mail", category: "marketing", look: look("arch", "moss", "capsule-menthe"),
      description: L("Prépare ta lettre d'information du mois : sujets, textes, objet accrocheur, et une version courte pour les réseaux.", "Prepares your monthly newsletter: topics, texts, a catchy subject and a short version for social media."),
      role: L("Prépare la lettre d'information mensuelle.", "Prepares the monthly newsletter."), routines: [{ name: L("Lettre du mois", "This month's letter"), schedule: L("le 25 de chaque mois à 9 h", "on the 25th of each month at 9 am") }], skills: [{ id: "calendrier-editorial", title: L("Calendrier éditorial", "Content calendar") }] }),
    bot({ id: "avis-clients", title: L("Avis clients", "Customer reviews"), name: "Rose", icon: "star", category: "support", look: look("clover", "rose", "trefle-rose"),
      description: L("Lit les nouveaux avis laissés sur ton entreprise, prépare une réponse à chacun et te résume ce que tes clients disent.", "Reads new reviews of your business, drafts a reply to each and sums up what your customers say."),
      role: L("Suit les avis des clients et prépare les réponses.", "Follows customer reviews and drafts replies."), routines: [{ name: L("Avis de la semaine", "This week's reviews"), schedule: L("chaque vendredi à 17 h", "every Friday at 5 pm") }], skills: [{ id: "repondre-aux-clients", title: L("Répondre aux clients", "Answer customers") }], apps: ["Google Business Profile"] }),
    bot({ id: "veille-concurrentielle", title: L("Veille concurrentielle", "Competitor watch"), name: "Lucien", icon: "search", category: "research", look: look("bean", "slate", "champignon-lilas"),
      description: L("Garde un œil sur tes concurrents et ton marché, et t'envoie chaque semaine l'essentiel en dix lignes, sources à l'appui.", "Keeps an eye on your competitors and market, and sends you the gist in ten lines every week, with sources."),
      role: L("Surveille les concurrents, les prix et les nouveautés du marché.", "Watches competitors, prices and what is new in the market."), routines: [{ name: L("Veille de la semaine", "This week's watch"), schedule: L("chaque lundi à 8 h", "every Monday at 8 am") }], skills: [{ id: "veille-concurrentielle", title: L("Veille concurrentielle", "Competitor watch") }] }),
    bot({ id: "agenda-et-rendez-vous", title: L("Agenda et rendez-vous", "Calendar and meetings"), name: "Léon", icon: "calendar", category: "personal", look: look("pebble", "slate", "boule-bleu-ciel"),
      description: L("Prépare ta journée, propose des créneaux à tes clients et te rappelle ce qu'il faut préparer avant chaque rendez-vous.", "Prepares your day, offers your customers time slots and reminds you what to prepare before each meeting."),
      role: L("Organise l'agenda et prépare les rendez-vous.", "Keeps the calendar and prepares meetings."), routines: [{ name: L("Programme du jour", "Today's plan"), schedule: L("chaque jour de semaine à 7 h 30", "every weekday at 7:30 am") }], skills: [{ id: "compte-rendu-de-reunion", title: L("Compte rendu de réunion", "Meeting notes") }], apps: ["Google Calendar", "Gmail"] }),
    bot({ id: "assistant-rh", title: L("Assistant RH", "HR assistant"), name: "Margaux", icon: "users", category: "admin", look: look("egg", "teal", "poire-menthe"),
      description: L("Rédige les annonces et les fiches de poste, prépare l'arrivée des nouveaux et tient le suivi des congés.", "Writes job ads and descriptions, prepares newcomers' arrival and keeps track of leave."),
      role: L("Aide au recrutement et à l'accueil des nouveaux.", "Helps with hiring and welcoming newcomers."), routines: [{ name: L("Point RH du mois", "Monthly HR review"), schedule: L("le 1er de chaque mois à 9 h 20", "on the 1st of each month at 9:20 am") }], skills: [{ id: "fiche-de-poste", title: L("Fiche de poste", "Job description") }, { id: "accueillir-un-nouvel-arrivant", title: L("Accueillir un nouvel arrivant", "Welcome a newcomer") }], apps: ["Google Calendar"] }),
  ];
}

/** Starter skills of the library (« Compétences » tab of the catalogue; also shown in Settings → Skills). */
export function starterSkillsFixture(o: FixtureOptions): LibrarySkill[] {
  const fr = o.lang === "fr";
  const L = (a: string, b: string) => (fr ? a : b);
  const base = { origin: "sklubot" as const, licence: "MIT", source: "", botCount: 3, addedTo: 0, body: "# …\n\n1. …", notice: L("une compétence originale de Sklubot (MIT).", "an original Sklubot skill (MIT)."), scan: { worst: "ok" as const, findings: [], truncated: false }, language: o.lang, starter: true };
  return [
    { ...base, id: "relancer-une-facture", category: "business", title: L("Relancer une facture", "Chase an unpaid invoice"), summary: L("Des relances polies puis fermes, au bon moment, sans abîmer la relation client.", "Polite then firm reminders, at the right time, without hurting the relationship."), needs: ["Gmail"] },
    { ...base, id: "carte-du-tableau-de-bord", category: "tools", title: L("Tenir une carte du tableau de bord", "Keep a dashboard card"), summary: L("Un chiffre clé toujours à jour sur ton tableau de bord, avec sa tendance et son petit graphique.", "A key figure always up to date on your dashboard, with its trend and small chart."), addedTo: 1 },
    { ...base, id: "calendrier-editorial", category: "writing", title: L("Calendrier éditorial", "Content calendar"), summary: L("Un mois de publications prévu à l'avance : thèmes, réseaux, dates et premiers jets.", "A month of posts planned ahead: themes, networks, dates and first drafts.") },
  ];
}

export function installFixture(o: FixtureOptions, bot: CatalogueBot | undefined): CatalogueInstallReport {
  return { bot: { id: "b-new", name: bot?.name ?? "Victor" }, skills: (bot?.skills ?? []).map((s) => s.title), drafts: bot?.ownSkills.length ?? 0, routines: bot?.routines.length ?? 0, apps: bot?.apps ?? [] };
}
