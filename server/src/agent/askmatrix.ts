/**
 * « Qui peut demander quoi à qui » (Settings → Team, web TeamAskMatrix.tsx): the account's ask rule (askrules.ts) read
 * out for every pair of its bots, so the owner sees it before a bot meets a refusal. Nothing new is decided here: each
 * cell is askPath(from, to), the very check bot_message and helpers go through.
 *
 *   GET /team/ask-matrix (turncontrolroutes.ts) →{ mode, bots: [{ id, name, sectionId, lead, primary }], cells: { [from]: { [to]: { ok, via } } },
 *                            maxHelpers, queued }
 *
 * `via`: the bot to go through when `ok` is false (null: nobody to name). `maxHelpers`: helpers at work at once per bot
 * before new ones wait their turn (team.ts MAX_HELPERS); `queued`: helper requests of the account waiting right now.
 * At most MATRIX_BOTS bots (the main bot first, then by creation), so the table stays readable and cheap.
 */
import { q } from "../db.js";
import { bots, type BotRecord } from "../store.js";
import { askMode, askPath, sectionLead, type AskMode } from "./askrules.js";
import { MAX_HELPERS } from "./team.js";

export const MATRIX_BOTS = 40;

export interface AskCell { ok: boolean; via: string | null }
export interface AskMatrix {
  mode: AskMode;
  bots: { id: string; name: string; sectionId: string | null; lead: boolean; primary: boolean }[];
  cells: Record<string, Record<string, AskCell>>;
  maxHelpers: number; queued: number;
}

/** The account's own top-level agent bots (no helper, no shared bot), the main bot first. */
function teamOf(userId: string): BotRecord[] {
  return bots.list(userId).filter((b) => b.kind === "agent" && !b.parentId)
    .sort((a, b) => Number(b.primary) - Number(a.primary) || a.createdAt - b.createdAt).slice(0, MATRIX_BOTS);
}

export function askMatrix(userId: string): AskMatrix {
  const team = teamOf(userId);
  const leads = new Set(team.map((b) => (b.sectionId ? sectionLead(userId, b.sectionId)?.id : undefined)).filter(Boolean));
  const cells: AskMatrix["cells"] = {};
  for (const from of team) {
    cells[from.id] = {};
    for (const to of team) {
      if (to.id === from.id) continue;
      const p = askPath(from, to);
      cells[from.id][to.id] = p.ok ? { ok: true, via: null } : { ok: false, via: p.via?.id ?? null };
    }
  }
  const queued = q.get<{ n: number }>("SELECT COUNT(*) AS n FROM helper_queue h JOIN bots b ON b.id = h.parent_id WHERE b.user_id = ?", userId)?.n ?? 0;
  return {
    mode: askMode(userId),
    bots: team.map((b) => ({ id: b.id, name: b.name, sectionId: b.sectionId ?? null, lead: leads.has(b.id), primary: !!b.primary })),
    cells, maxHelpers: MAX_HELPERS, queued,
  };
}
