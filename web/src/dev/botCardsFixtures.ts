import type { BotCard } from "../types";
import { GALLERY_BOT_ID, NOW, type FixtureOptions } from "./fixtures";

/** « Tenu par tes bots » (BotCards.tsx): cards a bot keeps with dashboard_card; « Vide »: none (the section hides). */
export function botCardsFixture(o: FixtureOptions & { empty?: boolean }): BotCard[] {
  if (o.empty) return [];
  const fr = o.lang === "fr";
  const L = (a: string, b: string) => (fr ? a : b);
  return [
    { id: "card_1", botId: GALLERY_BOT_ID, botName: "Juno", key: "ventes-du-jour", title: L("Ventes du jour", "Today's sales"), value: "1 480 €", note: L("Source : boutique, aujourd'hui à 19 h", "Source: shop, today at 7 pm"), trend: { dir: "up", label: L("+12 % vs hier", "+12% vs yesterday") }, chart: { kind: "line", points: [820, 960, 900, 1100, 1240, 1480] }, createdAt: NOW - 86_400_000, updatedAt: NOW - 5 * 60_000 },
    { id: "card_2", botId: GALLERY_BOT_ID, botName: "Max", key: "devis", title: L("Devis en attente", "Quotes waiting"), value: o.long ? L("3 devis en attente de réponse du client depuis plus d'une semaine", "3 quotes waiting for a customer reply for over a week") : "3", trend: { dir: "down" }, createdAt: NOW - 3 * 86_400_000, updatedAt: NOW - 2 * 3_600_000 },
    { id: "card_3", botId: GALLERY_BOT_ID, botName: "Nora", key: "messages-clients", title: L("Messages clients", "Customer messages"), value: L("12 réponses", "12 replies"), trend: { dir: "flat", label: L("comme hier", "same as yesterday") }, chart: { kind: "bar", points: [9, 14, 11, 12, 10, 12, 12] }, note: L("Sur 7 jours", "Over 7 days"), createdAt: NOW - 7 * 86_400_000, updatedAt: NOW - 40 * 60_000 },
  ];
}
