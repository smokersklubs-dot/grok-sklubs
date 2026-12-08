/** The dev gallery's « Catalogue de bots et compétences » (section=catalogue): a few bots and starter skills. Development only. */
import { DEFAULT_CHARACTER } from "../types";
import type { CatalogueBot, CatalogueInstallReport, LibrarySkill } from "../types";
import type { FixtureOptions } from "./fixtures";

const look = (shape: CatalogueBot["look"]["shape"], color: CatalogueBot["look"]["color"]): CatalogueBot["look"] => ({ shape, color, character: { ...DEFAULT_CHARACTER, eyes: shape === "diamond" ? "visor" : DEFAULT_CHARACTER.eyes } });

export function catalogueFixture(o: FixtureOptions, empty = false): CatalogueBot[] {
  if (empty) return [];
  const fr = o.lang === "fr";
  const L = (a: string, b: string) => (fr ? a : b);
  const bot = (b: Partial<CatalogueBot> & Pick<CatalogueBot, "id" | "title" | "name">): CatalogueBot => ({
    description: "", icon: "users", category: null, tags: [], role: "", look: look("pebble", "slate"), personality: "", instructions: "", routines: [], ownSkills: [], skills: [], apps: [], installed: 0, ...b,
  });
  return [
    bot({ id: "suivi-des-ventes", title: L("Suivi des ventes", "Sales tracking"), name: "Victor", icon: "chart", category: "commerce", look: look("diamond", "sky"),
      description: L("Relève tes ventes chaque soir, met à jour la carte « Ventes du jour » de ton tableau de bord et te prévient quand un chiffre bouge.", "Reads your sales every evening, updates the « Sales today » card of your dashboard and tells you when a figure moves."),
      role: L("Suit les ventes et tient la carte « Ventes du jour » du tableau de bord.", "Tracks sales and keeps the « Sales today » card of the dashboard."),
      personality: L("Factuel et posé. Il donne le chiffre, puis ce qu'il veut dire.", "Factual and calm. He gives the figure, then what it means."),
      instructions: L("- Tu ne donnes que des chiffres que tu as lus, avec leur source et leur période.\n- Tu tiens la carte « Ventes du jour » avec l'outil dashboard_card.", "- Only give figures you have read, with their source and period.\n- Keep the « Sales today » card with the dashboard_card tool."),
      routines: [{ name: L("Ventes du jour", "Sales today"), schedule: L("chaque soir à 19 h 45", "every evening at 7:45 pm") }],
      ownSkills: [L("Mettre à jour la carte des ventes", "Update the sales card")], skills: [{ id: "carte-du-tableau-de-bord", title: L("Tenir une carte du tableau de bord", "Keep a dashboard card") }, { id: "expliquer-avec-un-graphique", title: L("Expliquer avec un graphique", "Explain with a chart") }],
      apps: ["Shopify", "Google Sheets"], installed: o.long ? 2 : 0 }),
    bot({ id: "reponse-aux-clients", title: L("Réponse aux clients", "Customer replies"), name: "Camille", icon: "chat", category: "support", look: look("circle", "teal"),
      description: L("Prépare des réponses justes et aimables aux messages de tes clients, en brouillon pour ta validation.", "Drafts accurate, kind replies to your customers' messages for your approval."),
      role: L("Répond aux questions des clients et prépare les réponses délicates.", "Answers customer questions and prepares the delicate replies."),
      routines: [{ name: L("Boîte de réception du matin", "Morning inbox"), schedule: L("chaque jour à 8 h 40", "every day at 8:40 am") }], skills: [{ id: "repondre-aux-clients", title: L("Répondre aux clients", "Answer customers") }], apps: ["Gmail"] }),
    bot({ id: "montage-de-devis", title: L(o.long ? "Montage de devis pour les artisans et les petites entreprises du bâtiment" : "Montage de devis", o.long ? "Quotes for craftspeople and small building firms" : "Quote builder"), name: "Hugo", icon: "tasks", category: "sales", look: look("squircle", "ink"),
      description: L("Transforme une demande de client en devis complet et juste, et suit ceux qui attendent une réponse.", "Turns a customer request into a complete, correct quote and follows those awaiting an answer."),
      role: L("Prépare les devis et les relances.", "Prepares quotes and follow-ups."), routines: [{ name: L("Devis en attente", "Pending quotes"), schedule: L("chaque lundi à 9 h 10", "every Monday at 9:10 am") }], skills: [{ id: "monter-un-devis", title: L("Monter un devis", "Build a quote") }] }),
    bot({ id: "relances-factures", title: L("Relances de factures", "Invoice reminders"), name: "Paul", icon: "send", category: "finance", look: look("pebble", "moss"),
      description: L("Repère les factures en retard et prépare des relances polies puis fermes, au bon moment.", "Spots late invoices and prepares polite then firm reminders at the right time."),
      role: L("Suit les factures impayées.", "Follows unpaid invoices."), routines: [{ name: L("Factures en retard", "Late invoices"), schedule: L("chaque mardi à 9 h 15", "every Tuesday at 9:15 am") }], skills: [{ id: "relancer-une-facture", title: L("Relancer une facture", "Chase an unpaid invoice") }], apps: ["Gmail", "Google Sheets"] }),
    bot({ id: "reseaux-sociaux", title: L("Réseaux sociaux", "Social media"), name: "Zoé", icon: "image", category: "marketing", look: look("circle", "rose"),
      description: L("Prépare ton calendrier de publications et les premiers jets, adaptés à chaque réseau.", "Prepares your posting calendar and first drafts, adapted to each network."),
      role: L("Prépare les publications.", "Prepares posts."), routines: [{ name: L("Publications de la semaine", "This week's posts"), schedule: L("chaque lundi à 10 h", "every Monday at 10 am") }], skills: [{ id: "calendrier-editorial", title: L("Calendrier éditorial", "Content calendar") }], apps: ["Google Drive"] }),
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
