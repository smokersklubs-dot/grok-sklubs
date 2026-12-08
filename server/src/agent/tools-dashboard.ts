/**
 * `dashboard_card` (docs/TABLEAU-DE-BORD.md): the bot keeps cards on its owner's dashboard (Today and the Command
 * Center) — create or update by key, remove, list its own. Data only; the store checks every field (botcards.ts).
 * A routine can call it on a schedule to keep a card fresh (« Ventes du jour » each evening).
 */
import { botCards, checkCard } from "../botcards.js";
import { BOT_CARD_LIMITS as L } from "../botcardtypes.js";
import { clip } from "../store.js";
import type { BuiltinTool, ToolContext, ToolOutput } from "./tools.js";

const shown = (c: { key: string; title: string; value: string; updatedAt: number }) => `- ${c.key}: ${c.title} = ${c.value} (updated ${new Date(c.updatedAt).toISOString().slice(0, 16).replace("T", " ")} UTC)`;

export const dashboardTools: BuiltinTool[] = [{
  spec: {
    name: "dashboard_card",
    description: `Keep a card on the user's dashboard (the Today page and the Command Center): a title, one main value (a figure or a short text), an optional note line, trend and small chart. action "set" creates the card or updates the one with the same key (your own cards only); "remove" deletes one of yours; "list" shows yours. Up to ${L.perBot} cards per bot. Plain text only (no HTML, Markdown or links). Use it for figures the user wants to glance at, kept fresh by a routine (e.g. « Ventes du jour » every evening): call "set" with the same key each time instead of adding a new card. Give real numbers with their source in the note; never invent them.`,
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["set", "remove", "list"] },
        key: { type: "string", description: `Your own id for the card (lower-case letters, digits, "-"; e.g. "ventes-du-jour"). Defaults to one made from the title.` },
        title: { type: "string", description: `set: short title (${L.title} characters at most)` },
        value: { type: "string", description: `set: the main figure or short text, as it should read (« 1 240 € », « 3 devis en attente »; ${L.value} characters at most)` },
        note: { type: "string", description: `set: optional line under the value, e.g. the source and period (${L.note} characters at most)` },
        trend: { type: "object", properties: { dir: { type: "string", enum: ["up", "down", "flat"] }, label: { type: "string", description: `e.g. "+12 % vs hier" (${L.trendLabel} characters at most)` } }, description: "set: optional trend" },
        chart: { type: "object", properties: { kind: { type: "string", enum: ["line", "bar"] }, points: { type: "array", items: { type: "number" }, description: `2 to ${L.points} numbers, oldest first` } }, description: "set: optional small chart" },
      },
      required: ["action"],
    },
  },
  activity: "saving", label: "Updating the dashboard",
  detail: (a) => (typeof a.title === "string" ? clip(a.title, 60) : undefined),
  async run(a: Record<string, any>, c: ToolContext): Promise<ToolOutput> {
    const mine = botCards.ofBot(c.bot);
    if (a.action === "list") return { content: mine.length ? `Your cards on the dashboard:\n${mine.map(shown).join("\n")}` : "You keep no card on the dashboard yet.", summary: `${mine.length} card(s)` };
    if (a.action === "remove") {
      const key = String(a.key ?? "").trim().toLowerCase();
      if (!key) return { content: 'Give the key of the card to remove (action "list" shows them).', isError: true, summary: "not removed" };
      return botCards.remove(c.bot, key) ? { content: "The card is removed from the dashboard.", summary: `removed ${clip(key, 40)}` } : { content: `You keep no card with the key "${clip(key, 40)}" (action "list" shows yours).`, isError: true, summary: "not found" };
    }
    if (a.action !== "set") return { content: 'action must be "set", "remove" or "list".', isError: true, summary: "nothing done" };
    const checked = checkCard(a);
    if ("error" in checked) return { content: `${checked.error} Nothing was changed.`, isError: true, summary: "not saved" };
    try {
      const { card, created } = botCards.set(c.bot, checked);
      return { content: `${created ? "Card added to" : "Card updated on"} the dashboard (key "${card.key}"). Next time, call "set" with the same key to update it.`, summary: clip(`${card.title}: ${card.value}`, 60) };
    } catch (e) {
      return { content: `${(e as Error).message} Nothing was changed.`, isError: true, summary: "not saved" };
    }
  },
}];
