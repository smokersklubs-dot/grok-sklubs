import { q } from "../db.js";
import type { ToolUseBlock } from "../llm/index.js";
import { approvals, audit, bots, clip, paused, rows, users } from "../store.js";
import { withoutQuote } from "./authorize.js";
import { actionHash } from "./executions.js";
import { describeArgs } from "./loop.js";
import { applyRecipients, floorAfterEdit, recipientsOf } from "./draftrecipients.js"; // To / Cc on the card (sweep reports)
import { tr } from "../i18n.js";
import { swapAttachments } from "./sharegate.js";
import type { RedactionOffer } from "../sharechecktypes.js";

/**
 * L83 — the draft is editable inside the approval card (backlog A-FAIRE L83; behaviour from the Rakazo and Hermes audits,
 * our own code).
 *
 * An approval card for sending an email or a message (Gmail / Outlook mail_send, mail_draft, mail_draft_update, Slack
 * slack_post, the bot's own bot_email_send) shows its subject and text in fields the owner can correct before saying yes.
 * Only the words change — never the recipients, the account, the tool or anything else. On "Allow" with an edited text:
 * - the waiting call's arguments are replaced by the edited words (they ARE the approved action);
 * - its fingerprint (executions.ts actionHash) is recomputed and the approval re-bound to it, so the single-use, exact-
 *   action check (approvals.consume) still holds — for the edited text and nothing else;
 * - L29 (native/mailproof.ts) keeps working unchanged: it compares the message built for the wire with these (edited)
 *   arguments, so what leaves is exactly the text the owner approved.
 * Editing is offered only while the turn waits on the card on disk (a paused turn); a subscription turn waiting live
 * cannot take an edit, and its card shows the text read-only.
 */
const EDITABLE: { match: RegExp; fields: string[] }[] = [
  { match: /__(mail_send|mail_draft|mail_draft_update)$/, fields: ["subject", "body"] },
  { match: /__slack_post$/, fields: ["text"] },
  { match: /^bot_email_send$/, fields: ["subject", "body"] },
];
export const MAX_DRAFT = 50_000;

/** The words of this call the owner may edit on its card ({} when none). */
export function draftOf(call: Pick<ToolUseBlock, "name" | "input">): Record<string, string> {
  const rule = EDITABLE.find((r) => r.match.test(call.name));
  if (!rule) return {};
  const out: Record<string, string> = {};
  for (const f of rule.fields) if (typeof call.input[f] === "string") out[f] = String(call.input[f]);
  return out;
}
/** The card's extra field (spread into the approval card): nothing for a call without editable words. */
export const draftField = (call: Pick<ToolUseBlock, "name" | "input">, verdict?: { redaction?: RedactionOffer }) => {
  const d = { ...recipientsOf(call), ...draftOf(call) };
  // V1-063 (sharegate.ts): what the check before an outside share found, and the « version expurgée » the owner may choose.
  return { ...(Object.keys(d).length ? { draft: d } : {}), ...(verdict?.redaction ? { redaction: verdict.redaction } : {}) };
};

interface Waiting { pending: ToolUseBlock[]; approvalId: string; tainted?: boolean; thread?: number; recipientsEdited?: boolean; remoteApprovalBound?: boolean }

/**
 * Applies the owner's edited words to the call that waits on this approval, before it is allowed. Returns null when done
 * (or nothing changed), else why it cannot (the route answers 409 with it).
 */
export function applyDraftEdit(userId: string, approvalId: string, edited: unknown, decision = "allow"): string | null {
  // Recipients changed on this card (now or before): approved for this one send only (agent/draftrecipients.ts).
  if ((!edited || typeof edited !== "object") && decision !== "allow" && decision !== "deny") { const w = waitingOn(approvalId); return w?.state.recipientsEdited ? tr(userLocale(userId), "The recipients were changed on this card: it can be allowed for this one send only.") : null; }
  if (!edited || typeof edited !== "object") return null;
  const a = approvals.byId(approvalId);
  if (!a || a.userId !== userId || a.status !== "pending") return "This request no longer waits for an answer.";
  const bot = bots.byId(a.botId);
  const lane = bot ? paused.lanes<Waiting>(bot.id).find((l) => l.state.approvalId === approvalId) : undefined;
  const call = lane?.state.pending[0];
  if (!bot || !lane || !call) return "This text cannot be edited here: refuse it and tell the bot what to change.";
  if(lane.state.remoteApprovalBound)return "This provider request is bound to the displayed connection and arguments. Refuse it and prepare a new request to change any value.";
  const allowed = draftOf(call);
  const { to, cc, attachments, ...words } = edited as Record<string, unknown>;
  // V1-063: an attachment may only become the redacted copy the card offered for it (sharegate.ts).
  const offer = attachments === undefined ? undefined : (() => { const r = rows.get(bot.id, a.generation, a.seq); return r?.body.kind === "card" && r.body.card.type === "approval" ? r.body.card.redaction : undefined; })();
  const files = attachments === undefined ? null : swapAttachments(call.input.attachments, attachments, offer);
  if (typeof files === "string") return tr(userLocale(userId), files);
  const who = applyRecipients(call, { ...(to !== undefined ? { to } : {}), ...(cc !== undefined ? { cc } : {}) });
  if (who && "error" in who) return tr(userLocale(userId), who.error);
  if (who && decision !== "allow") return tr(userLocale(userId), "The recipients were changed on this card: it can be allowed for this one send only.");
  const changes: Record<string, string> = {};
  for (const [k, v] of Object.entries(words)) {
    if (!(k in allowed) || typeof v !== "string") return `Only the words can be edited (${Object.keys(allowed).join(", ") || "nothing here"}).`;
    if (v.length > MAX_DRAFT) return "That text is too long.";
    if (v !== allowed[k]) changes[k] = v;
  }
  if (!Object.keys(changes).length && !who && !files) return null;
  if ("body" in changes && !changes.body.trim()) return "The text cannot be empty.";
  call.input = { ...(who ? who.input : call.input), ...changes, ...(files ? { attachments: files } : {}) };
  // A NEW recipient: the deterministic floor is asked again for the edited call; when it would ask, the card becomes a
  // floor card and must be approved again (never carried past the floor by the edit).
  const floor = who?.fresh.length ? floorAfterEdit(bot, call, !!lane.state.tainted, lane.state.thread ?? 0) : null;
  if (who) lane.state.recipientsEdited = true;
  const hash = actionHash(call.name, call.input);
  q.tx(() => {
    paused.set(lane.key, lane.state);
    q.run("UPDATE approvals SET action_hash = ? WHERE id = ? AND status = 'pending'", hash, approvalId);
  });
  const why = floor ? tr(userLocale(userId), floor.reason, floor.vars) : null;
  rows.updateCard(bot, a.generation, a.seq, (c) => (c.type === "approval" ? { ...c, draft: { ...(c.draft ?? {}), ...changes, ...(who ? recipientsOf(call) : {}) }, edited: true, detail: clip(describeArgs(withoutQuote(call.input)), 9000), ...(why ? { once: true, why } : {}) } : c));
  audit(userId, "approval", `${bot.name}: ${a.tool} — ${who ? `recipients ${who.fresh.length ? `added (${who.fresh.join(", ")})` : "changed"}${Object.keys(changes).length ? " and text" : ""}` : Object.keys(changes).length ? "text" : "attachments"}${files ? " (redacted copies of the attachments)" : ""} edited on the card before approving`, bot.id);
  return why ? tr(userLocale(userId), "You added someone new to this e-mail: look at the card again and approve it.") : null;
}

const waitingOn = (approvalId: string) => { const a = approvals.byId(approvalId); return a ? paused.lanes<Waiting>(a.botId).find((l) => l.state.approvalId === approvalId) : undefined; };
const userLocale = (userId: string) => users.byId(userId)?.locale;
