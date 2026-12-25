import type { ToolSpec } from "../llm/types.js";
import { q } from "../db.js";
import type { Row, RowBody } from "../shared.js";
import { bots, rows, type BotRecord } from "../store.js";
import type { BuiltinTool, ToolContext } from "./tools.js";

/**
 * `identity_propose`: the bot proposes a change to its own description or instructions instead of
 * writing them directly. The proposal is stored as a notice row carrying the full payload
 * (before/after/reason/status); the owner answers in Settings → Identity (identityfiles.ts),
 * which applies it through bots.patch only on "allow" and only if the field has not moved since.
 * Inspired by OpenMan's agent-proposed project updates — our own implementation over our stores.
 */
const obj = (properties: Record<string, unknown>, required: string[] = []): ToolSpec["inputSchema"] => ({ type: "object", properties, required });
const str = (description: string) => ({ type: "string", description });
const tool = (name: string, description: string, schema: ToolSpec["inputSchema"], rest: Omit<BuiltinTool, "spec">): BuiltinTool =>
  ({ spec: { name, description, inputSchema: schema }, ...rest });

export type IdentityField = "description" | "instructions";
export interface IdentityProposal {
  field: IdentityField;
  before: string;
  after: string;
  reason: string;
  status: "pending" | "allowed" | "denied";
  decidedAt?: number;
}
export const IDENTITY_LIMITS: Record<IdentityField, number> = { description: 500, instructions: 8000 };

export function proposalOf(row: Pick<Row, "body"> | null): IdentityProposal | null {
  if (!row || row.body.kind !== "notice") return null;
  const p = (row.body as { proposal?: unknown }).proposal as IdentityProposal | undefined;
  return p && (p.field === "description" || p.field === "instructions") && typeof p.after === "string" ? p : null;
}

// A notice is the sole source of truth. Select by state across the current generation,
// including subthreads, independent of the chat pagination window.
const pending = "kind = 'notice' AND CASE WHEN json_valid(body) THEN json_extract(body, '$.proposal.status') END = 'pending'";
q.run(`CREATE INDEX IF NOT EXISTS rows_pending_identity ON rows(bot_id,generation,seq) WHERE ${pending}`);

export function pendingProposals(bot: BotRecord) {
  return q.all<{ seq: number; at: number; thread: number; body: string }>(
    `SELECT seq, created_at AS at, thread, body FROM rows
      WHERE bot_id = ? AND generation = ? AND ${pending}
        AND EXISTS (SELECT 1 FROM bots WHERE id = ? AND generation = ? AND user_id = ? AND kind = 'agent')
      ORDER BY seq DESC`,
    bot.id, bot.generation, bot.id, bot.generation, bot.userId,
  ).flatMap(({ seq, at, thread, body }) => {
    const proposal = proposalOf({ body: JSON.parse(body) });
    return proposal ? [{ seq, at, thread, proposal }] : [];
  });
}

export function decideProposal(bot: BotRecord, seq: number, decision: "allow" | "deny"): { ok: boolean; status?: number; error?: string } {
  const current = bots.owned(bot.userId, bot.id);
  if (!current || current.kind !== "agent" || current.generation !== bot.generation) return { ok: false, status: 404, error: "That proposal does not exist." };
  const row = rows.get(bot.id, bot.generation, seq);
  const p = proposalOf(row);
  if (!row || !p) return { ok: false, status: 404, error: "That proposal does not exist." };
  if (p.status !== "pending") return { ok: false, status: 409, error: "This proposal was already answered." };
  if (decision === "allow") {
    if (!p.after.trim() || p.after.length > IDENTITY_LIMITS[p.field]) return { ok: false, status: 400, error: "Invalid identity text." };
    if (current[p.field] !== p.before) return { ok: false, status: 409, error: "This field changed since the proposal. Ask the bot to propose it again." };
    bots.patch(bot.id, { [p.field]: p.after });
    bots.announce(current);
  }
  const decided: IdentityProposal = { ...p, status: decision === "allow" ? "allowed" : "denied", decidedAt: Date.now() };
  rows.rewrite(bot, bot.generation, seq, {
    ...row.body,
    text: decision === "allow" ? `Proposition appliquée (${p.field}).` : `Proposition refusée (${p.field}).`,
    proposal: decided,
  } as unknown as RowBody);
  return { ok: true };
}

export const identityProposeTools: BuiltinTool[] = [
  tool("identity_propose",
    "Propose a change to YOUR OWN description or instructions (your SOUL.md sections). Give the FULL new text and why. Nothing changes until the user approves your proposal in Settings → Identity — never claim it is applied before that. Use it when you learn something that should durably change how you work or present yourself; for one-off facts use a memory note instead.",
    obj({
      field: { type: "string", enum: ["description", "instructions"], description: "Which part of your identity changes" },
      after: str("The full new text for that field (description: 500 characters at most; instructions: 8000)"),
      reason: str("Why, in one or two sentences the user will read"),
    }, ["field", "after", "reason"]), {
    activity: "saving", label: "Proposing an identity change", group: "memory", audited: true,
    run: async (a, c: ToolContext) => {
      const field = a.field as IdentityField;
      if (field !== "description" && field !== "instructions") return { content: "field must be description or instructions.", isError: true };
      const after = String(a.after ?? "");
      const limit = IDENTITY_LIMITS[field];
      if (!after.trim()) return { content: "Give the full new text (not empty).", isError: true };
      if (after.length > limit) return { content: `Too long: ${field} holds ${limit} characters at most; shorten it and propose again.`, isError: true };
      const before = c.bot[field] ?? "";
      if (after === before) return { content: "That is already the current text — nothing to propose.", isError: true };
      const proposal: IdentityProposal = { field, before, after, reason: String(a.reason ?? "").slice(0, 500), status: "pending" };
      const row = rows.append(c.bot, {
        kind: "notice", tone: "info",
        text: `Identity change proposed (${field}) — waiting for your validation in Settings → Identity.`,
        proposal,
      } as unknown as RowBody, c.thread);
      return {
        content: `Proposition recorded (row ${row.seq}). It is NOT applied: the user approves or declines it in Settings → Identity. Continue your other work; do not claim the change is live.`,
        summary: `Identity proposal (${field})`,
      };
    },
  }),
];
