/**
 * « Tableau de bord tenu par les bots » (docs/TABLEAU-DE-BORD.md): the wire type of a card a bot keeps on its owner's
 * dashboard with the `dashboard_card` tool (server/src/botcards.ts). Plain data only: the app draws every field as text
 * (React escapes it) and the small chart as its own SVG; no HTML, link or picture from the model reaches the page.
 * Shared by the server and the web app.
 */

export type BotCardTrend = "up" | "down" | "flat";

export interface BotCard {
  id: string;
  botId: string;
  botName: string;
  /** The bot's own name for the card (lower-case letters, digits, "-"), unique per bot: a later call with it updates it. */
  key: string;
  title: string;
  /** The main figure or a short text (« 1 240 € », « 3 devis en attente »). */
  value: string;
  /** One optional line under the value. */
  note?: string;
  trend?: { dir: BotCardTrend; label?: string };
  /** A small chart: up to BOT_CARD_LIMITS.points finite numbers, oldest first. */
  chart?: { kind: "line" | "bar"; points: number[] };
  createdAt: number;
  updatedAt: number;
}

export const BOT_CARD_LIMITS = {
  /** Cards per bot, and per account. */
  perBot: 8, perAccount: 24,
  key: 40, title: 60, value: 60, note: 160, trendLabel: 30, points: 30,
} as const;
