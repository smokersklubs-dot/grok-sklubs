import type { ToolUseBlock } from "../llm/index.js";
import type { BotRecord } from "../store.js";
import { floorReason, userWordsFor } from "./grounding.js";

/**
 * Sweep reports (Hermes / Rakazo « brouillon modifiable ») — the approval card of an e-mail lets the owner correct the
 * recipients too (To, Cc), not only the words (L83, draftedit.ts). The rules do not move:
 *  - only e-mail tools (Gmail / Outlook mail_send, mail_draft, mail_draft_update; the bot's own bot_email_send, To only),
 *    only plain addresses (« Camille <camille@x.fr> » or « camille@x.fr »), at most 20 per field;
 *  - an address that was not on the card before is NEW: the deterministic floor is asked again for the edited call
 *    (grounding.ts floorReason, the same function the turn used, with the turn's own « after outside content » flag and
 *    the owner's own chat words). When the floor would ask for it, the card becomes a floor card (single use, with its
 *    reason, so Settings → Security's second factor applies too) and the owner must look at it and approve again: an
 *    edit never carries a new recipient past the floor;
 *  - a card whose recipients changed is approved for this one send only (never « for this conversation » or « for all
 *    my bots »: those grants were offered for the recipients the bot proposed);
 *  - the bot's « destinataires autorisés » list (botmailrecipients.ts) still applies when bot_email_send runs.
 * Our own code.
 */
export const RECIPIENT_FIELDS: { match: RegExp; fields: ("to" | "cc")[]; list: boolean }[] = [
  { match: /__(mail_send|mail_draft|mail_draft_update)$/, fields: ["to", "cc"], list: false },
  { match: /^bot_email_send$/, fields: ["to"], list: true },
];
export const MAX_PER_FIELD = 20;
const ADDRESS = /^(?:[^<>@,;]*<)?([^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+)>?$/;

const ruleOf = (name: string) => RECIPIENT_FIELDS.find((r) => r.match.test(name));
/** The recipients of a call as the card shows them (one comma-separated line per field). */
export function recipientsOf(call: Pick<ToolUseBlock, "name" | "input">): Record<string, string> {
  const rule = ruleOf(call.name);
  if (!rule) return {};
  const out: Record<string, string> = {};
  for (const f of rule.fields) {
    const v = call.input[f];
    out[f] = Array.isArray(v) ? v.map(String).join(", ") : typeof v === "string" ? v : "";
  }
  return out;
}

/** The addresses of one edited field, or the reason it is refused. */
export function parseRecipients(raw: string): { list: string[] } | { error: string } {
  const parts = raw.split(/[,;\n]/).map((s) => s.trim()).filter(Boolean);
  if (parts.length > MAX_PER_FIELD) return { error: `At most ${MAX_PER_FIELD} addresses per field.` };
  for (const p of parts) if (!ADDRESS.test(p)) return { error: `“${p.slice(0, 80)}” is not an e-mail address.` };
  return { list: parts };
}
const bare = (s: string) => (ADDRESS.exec(s.trim())?.[1] ?? s.trim()).toLowerCase();

/** Addresses of the edited recipients that were on none of the call's fields before. */
export function newRecipients(before: Record<string, string>, after: Record<string, string[]>): string[] {
  const had = new Set(Object.values(before).flatMap((v) => v.split(/[,;\n]/)).map(bare).filter(Boolean));
  return [...new Set(Object.values(after).flat().map(bare))].filter((a) => !had.has(a));
}

/** The edited input for the call (bot_email_send keeps an array of addresses), or the reason it is refused. */
export function applyRecipients(call: Pick<ToolUseBlock, "name" | "input">, edited: Record<string, unknown>): { input: Record<string, unknown>; changed: Record<string, string[]>; fresh: string[] } | { error: string } | null {
  const rule = ruleOf(call.name);
  const before = recipientsOf(call);
  const changed: Record<string, string[]> = {};
  for (const f of ["to", "cc"] as const) {
    if (!(f in edited)) continue;
    if (!rule || !rule.fields.includes(f) || typeof edited[f] !== "string") return { error: "Only the recipients of an e-mail can be changed here." };
    if (String(edited[f]).trim() === (before[f] ?? "").trim()) continue;
    const p = parseRecipients(String(edited[f]));
    if ("error" in p) return p;
    changed[f] = p.list;
  }
  if (!Object.keys(changed).length) return null;
  const to = changed.to ?? null;
  if (to && !to.length) return { error: "The e-mail needs at least one recipient." };
  const input = { ...call.input };
  for (const [f, list] of Object.entries(changed)) input[f] = rule!.list ? list : list.join(", ");
  return { input, changed, fresh: newRecipients(before, changed) };
}

/**
 * The floor, asked again for the edited call: its reason when it would ask, else null. `tainted`: the waiting turn's own
 * flag (it read outside content). The owner's chat words count, the card's edit does not (it IS what is checked).
 */
export function floorAfterEdit(bot: BotRecord, call: Pick<ToolUseBlock, "name" | "input">, tainted: boolean, thread: number) {
  const args = { ...call.input };
  delete args.user_quote;
  return floorReason(call.name, args, tainted, userWordsFor(bot, thread, Date.now(), { narrow: true }));
}
