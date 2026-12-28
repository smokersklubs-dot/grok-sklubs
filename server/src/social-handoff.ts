import type { ToolContext } from "./agent/tools.js";
import { bots, rows } from "./store.js";
import { projectHandoffCard } from "./clientshared/projecthandoff.js";

/** Saving a post has already succeeded. Offering to open it must never replay or roll back that save. */
export function offerSocialHandoff(c: ToolContext, post: { id: string; revision: number }): boolean {
  try {
    const current = bots.byId(c.bot.id);
    if (!current || current.userId !== c.bot.userId || current.generation !== c.bot.generation || c.user.id !== current.userId) return false;
    const card = projectHandoffCard({ studio: "social", ownerId: current.userId, projectId: post.id, version: { kind: "revision", value: post.revision } });
    if (!card) return false;
    rows.append(c.bot, { kind: "card", card }, c.thread);
    return true;
  } catch { return false; }
}
