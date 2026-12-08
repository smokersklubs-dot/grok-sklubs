import { create } from "zustand";
import { api, enc } from "../api";
import type { BotCard } from "../types";

/**
 * Cards the bots keep on the dashboard (server: server/src/botcards.ts, docs/TABLEAU-DE-BORD.md). Kept apart from the
 * main store: loaded by the first page that shows them, again on every `dashboardCards` event (events.ts) and after a
 * reconnection, so an open Today page or Command Center follows a routine's update at once.
 */
interface BotCardsStore {
  cards: BotCard[] | null;
  load(): Promise<void>;
  /** The owner removes a card (any bot's). */
  remove(id: string): Promise<void>;
}

export const useBotCards = create<BotCardsStore>((set, get) => ({
  cards: null,
  async load() {
    try { set({ cards: (await api<{ cards: BotCard[] }>("GET", "/dashboard/cards")).cards }); } catch { if (!get().cards) set({ cards: [] }); }
  },
  async remove(id) {
    const before = get().cards;
    set({ cards: (before ?? []).filter((c) => c.id !== id) });
    try { set({ cards: (await api<{ cards: BotCard[] }>("DELETE", `/dashboard/cards/${enc(id)}`)).cards }); } catch (e) { set({ cards: before }); throw e; }
  },
}));

/** A live event about the cards: reload them only if a page already showed them. */
export function botCardsChanged(): void {
  if (useBotCards.getState().cards !== null) void useBotCards.getState().load();
}
