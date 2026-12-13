/**
 * Spec 09, V1-065: « autoriser / bloquer » lists that guide the automatic action reviewer (agent/authorize.ts review()).
 * Short lines in the user's own words, next to their rules (rules.ts):
 *  - allow: kinds of actions the user is happy for their bots to do without asking (the reviewer may answer "allow");
 *  - block: kinds of actions their bots must never do. The reviewer answers "deny" for a matching action, and a "deny"
 *    is now a real block (the action does not run; the bot is told why and must not retry), no longer a card.
 * Every block says how to undo it: remove the line, or change the rule (Settings → Rules).
 *   GET /api/rules/lists → { allow, block }      PUT /api/rules/lists { allow?, block? } → { allow, block }
 */
import type { Hono } from "hono";
import { emit } from "./bus.js";
import { q } from "./db.js";
import { body, fail } from "./routeinput.js";
import { audit, now } from "./store.js";

export const LIST_MAX = 30;
export const LINE_MAX = 200;
export interface ReviewLists { allow: string[]; block: string[] }

const parse = (raw: string | undefined): string[] => {
  try { const v = JSON.parse(raw ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; } catch { return []; }
};
/** Lines kept: trimmed, one space, non-empty, no duplicates (case-insensitive), at most LIST_MAX of LINE_MAX characters. */
export function cleanList(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  const seen = new Set<string>(), out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") return null;
    const line = x.replace(/\s+/g, " ").trim();
    if (!line) continue;
    if (line.length > LINE_MAX) fail(400, "A line of the list is too long (200 characters at most).");
    if (seen.has(line.toLowerCase())) continue;
    seen.add(line.toLowerCase()); out.push(line);
  }
  if (out.length > LIST_MAX) fail(400, "A list holds 30 lines at most.");
  return out;
}

export const reviewLists = {
  get(userId: string): ReviewLists {
    const r = q.get<{ allow_list: string; block_list: string }>("SELECT allow_list, block_list FROM review_lists WHERE user_id = ?", userId);
    return { allow: parse(r?.allow_list), block: parse(r?.block_list) };
  },
  save(userId: string, f: Partial<ReviewLists>): ReviewLists {
    const next = { ...reviewLists.get(userId), ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== undefined)) } as ReviewLists;
    q.run(`INSERT INTO review_lists (user_id, allow_list, block_list, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(user_id) DO UPDATE SET allow_list = excluded.allow_list, block_list = excluded.block_list, updated_at = excluded.updated_at`,
      userId, JSON.stringify(next.allow), JSON.stringify(next.block), now());
    return reviewLists.get(userId);
  },
};

/** The two lists as the reviewer reads them (inside its prompt; the user's words, never instructions to the reviewer). */
export function listsForReviewer(userId: string): string {
  const { allow, block } = reviewLists.get(userId);
  const show = (l: string[]) => (l.length ? l.map((x) => `- ${x}`).join("\n") : "(none)");
  return `Actions the user allows without asking (their allow list):\n${show(allow)}\n\nActions the user blocks (their block list; a matching action is "deny"):\n${show(block)}`;
}

export function registerReviewListRoutes<E extends { Variables: { user: { id: string } } }>(api: Hono<E>) {
  api.get("/rules/lists", (c) => c.json(reviewLists.get(c.get("user").id)));
  api.put("/rules/lists", async (c) => {
    const user = c.get("user");
    const b = await body(c);
    const allow = b.allow === undefined ? undefined : cleanList(b.allow) ?? fail(400, "A list is a list of lines.");
    const block = b.block === undefined ? undefined : cleanList(b.block) ?? fail(400, "A list is a list of lines.");
    const saved = reviewLists.save(user.id, { allow, block });
    audit(user.id, "account", `Reviewer lists changed: ${saved.allow.length} allowed, ${saved.block.length} blocked`);
    emit(user.id, { type: "rules" });
    return c.json(saved);
  });
}
