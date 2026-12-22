import { securitySettings } from "./securitysettings.js";
import type { Card } from "./shared.js";
import { approvals, rows, type ApprovalRecord } from "./store.js";

/**
 * L44: which approvals need the owner's second factor (what the code is, and how it is checked: floorapproval.ts), and the
 * rule every yes ends on (agent/loop.ts decideApproval). On its own so that the loop can ask without loading the mail,
 * the passkeys and the routes.
 */
export const needsFloorCode = (card: Pick<Extract<Card, { type: "approval" }>, "irreversible" | "once" | "why"> | null | undefined) => !!card && (!!card.irreversible || (!!card.once && !!card.why));

/** Whether a yes to this approval needs the code now: its owner turned the option on, and the card is one of the floor. */
export function floorHeld(approval: ApprovalRecord | string | null): boolean {
  const a = typeof approval === "string" ? approvals.byId(approval) : approval;
  if (!a || !securitySettings.get(a.userId).floorSecondFactor) return false;
  const row = rows.get(a.botId, a.generation, a.seq);
  return needsFloorCode(row?.body.kind === "card" && row.body.card.type === "approval" ? row.body.card : null);
}

/** What floorapproval.ts checkFloorApproval hands back once the code was right: good for that approval, made nowhere else. */
export interface FloorPass { approvalId: string }
const passes = new WeakSet<FloorPass>();
export function floorPass(approvalId: string): FloorPass { const pass = { approvalId }; passes.add(pass); return pass; }

/**
 * The rule itself, asked by the one place where every yes ends: the app, a button or an « oui » on a messaging service,
 * the voice, the approval call. A held card passes with its own proof, or not at all.
 */
export const floorClears = (approval: ApprovalRecord, pass?: FloorPass): boolean => !floorHeld(approval) || (!!pass && passes.has(pass) && pass.approvalId === approval.id);
