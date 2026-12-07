import { putInTrash, TRASH_DAYS } from "../bottrash.js";
import { emit } from "../bus.js";
import { tr } from "../i18n.js";
import { audit, bots, clip, rows, type BotRecord } from "../store.js";
import { caps as usageCaps } from "../usagecaps.js";
import type { BuiltinTool } from "./tools.js";

/**
 * OBT-013 (docs/cleanroom/11-openbot.md) — a bot deletes other bots of the team when the owner asks for it in the chat.
 *
 * One card names every bot that would go, and it is asked every time: « Toujours » is never offered and an earlier
 * yes does not count, whatever the bot's autonomy. The deletion itself is the sidebar's (routes.ts DELETE /bots/:id):
 * a copy goes to the trash first (L144), so the owner can still restore each bot for TRASH_DAYS days. A bot never
 * deletes itself, the main contact, a helper, or a bot of another account.
 */
export const BOT_DELETE_MAX = 10;

const asked = (a: Record<string, any>): string[] => [...new Set((Array.isArray(a.names) ? a.names : []).map((n: unknown) => String(n ?? "").trim()).filter(Boolean))].slice(0, BOT_DELETE_MAX) as string[];

/** Who would go, and who cannot (with the reason the bot reads). */
export function deletionTargets(self: BotRecord, names: string[]): { go: BotRecord[]; refused: string[] } {
  const go: BotRecord[] = [], refused: string[] = [];
  for (const name of names) {
    const b = bots.byName(self.userId, name);
    if (!b || b.parentId || b.kind !== "agent") refused.push(`"${clip(name, 60)}": no bot of the team has this name`);
    else if (b.id === self.id) refused.push(`"${b.name}": you cannot delete yourself`);
    else if (b.primary) refused.push(`"${b.name}": it is the user's main contact (they must choose another one first)`);
    else if (!go.some((g) => g.id === b.id)) go.push(b);
  }
  return { go, refused };
}

export const botDeleteTool: BuiltinTool = {
  spec: {
    name: "bot_delete",
    description: `Delete other bots of the user's team, only when the user asked for it. One approval card names every bot; each deleted bot stays ${TRASH_DAYS} days in the trash, where the user can restore it. You cannot delete yourself or the user's main contact.`,
    inputSchema: { type: "object", properties: { names: { type: "array", items: { type: "string" }, description: `Exact names of the bots to delete (${BOT_DELETE_MAX} at most)` } }, required: ["names"] },
  },
  activity: "messaging", label: "Deleting bots", group: "team", audited: true, detail: (a) => asked(a).join(", "),
  gate: (a, ctx) => {
    const self = bots.byId(ctx.botId);
    const go = self && !self.parentId ? deletionTargets(self, asked(a)).go : [];
    if (!go.length) return null; // nothing to delete: run says why, no card
    return {
      key: "bot_delete", strict: true, once: true,
      title: go.length === 1 ? "Allow {bot} to delete the bot {names}?" : "Allow {bot} to delete {n} bots: {names}?",
      reason: "delete bots", source: "Team", vars: { names: go.map((b) => b.name).join(", "), n: String(go.length), days: String(TRASH_DAYS) },
      note: "Each one goes to the trash with its conversations, memory and routines: you can restore it for {days} days.",
    };
  },
  run: async (a, c) => {
    if (c.bot.parentId) return { content: "Helpers cannot delete bots.", isError: true };
    const names = asked(a);
    if (!names.length) return { content: "Give the names of the bots to delete.", isError: true };
    const { go, refused } = deletionTargets(c.bot, names);
    if (!go.length) return { content: `Nothing was deleted. ${refused.join("; ")}.`, isError: true };
    const { retireBot } = await import("./retire.js");
    const done: string[] = [];
    for (const b of go) {
      const now = bots.byId(b.id);
      if (!now) continue;
      putInTrash(now); await retireBot(now); usageCaps.forgetBot(now.id);
      audit(c.user.id, "account", `${c.bot.name}: deleted the bot ${now.name}`, c.bot.id);
      done.push(now.name);
    }
    rows.append(c.bot, { kind: "event", event: "bot", text: tr(c.user.locale, "{bot} deleted: {names}. They stay {days} days in the trash.", { bot: c.bot.name, names: done.join(", "), days: String(TRASH_DAYS) }) }, c.thread || undefined);
    emit(c.user.id, { type: "roster" });
    return { content: `Deleted: ${done.join(", ")}. The user can restore them from the trash for ${TRASH_DAYS} days.${refused.length ? ` Not deleted — ${refused.join("; ")}.` : ""}`, summary: done.join(", ") };
  },
};
