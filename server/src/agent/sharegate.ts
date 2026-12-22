import { readLibraryFile, storeBytes } from "../computer.js";
import { q } from "../db.js";
import { dropTags, replaceBlocks } from "../htmlscan.js";
import { tr } from "../i18n.js";
import type { ToolUseBlock } from "../llm/index.js";
import { checkShare, findingsText, isHigh, prefLinesOf } from "../sharecheck.js";
import type { RedactionOffer, ShareFinding } from "../sharechecktypes.js";
import { clip, users } from "../store.js";
import type { Ask, Decision } from "./authorize.js";
import type { Turn } from "./loop.js";

/**
 * Spec 09, V1-063 — « analyser un document avant partage externe, et proposer une version expurgée ».
 *
 * Before something leaves for people outside the owner's team, its text is checked (sharecheck.ts, no model call):
 *  - an email to at least one address outside the team (Gmail / Outlook mail_send, the bot's own bot_email_send): its
 *    subject, its body and its text attachments (.txt, .md, .csv, .json, .html…; a PDF, a picture or another file that
 *    cannot be read here is listed for the owner to check); "the team" is the owner, the people of their workspaces and
 *    the owner's own company domain (never a public mailbox domain such as gmail.com);
 *  - a Slack post (slack_post), and a page published at a public address (page_publish, not "private").
 * What it finds: secrets and vault values, card and bank account numbers, contact details the recipients did not give,
 * the bot's private memory or a person's private preference quoted word for word, an "internal" marker, a file it could
 * not read. The owner's own words that asked for this action count as known (a number they dictated is not a finding).
 *
 * The result rides on the approval card (`redaction`): the findings, and a « version expurgée » of the card's editable
 * words (agent/draftedit.ts) and of the text attachments (a redacted copy saved in the library, folder « expurge »). The
 * owner chooses it with one click (the card's words are filled, then « Autoriser »), or edits, or sends the original,
 * or refuses: never a dead end. A send that would have gone without a card (a trusted bot, the owner's words, an
 * "always allow") gets one, single use, only for a serious finding (sharecheck.ts HIGH); otherwise the findings are only
 * added to a card that asks anyway. A "Retry" or an approval the owner already gave for this exact action is kept.
 */

const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
/** Domains of public mailboxes: sharing one with the owner does not make a recipient a colleague. */
const PUBLIC_MAIL = /^(?:gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|pm|gmx|web|orange|free|laposte|sfr|wanadoo|bbox|neuf|yandex|mail|qq|163|126|zoho|tutanota|fastmail)\./i;
const TEXT_FILE = /\.(?:txt|md|markdown|csv|tsv|json|html?|xml|eml|log|ics|vcf|ya?ml|ini|rtf)$/i;
const MAX_FILE = 1_000_000;
export const REDACTED_FOLDER = "expurge";

const addresses = (v: unknown): string[] => [...String(Array.isArray(v) ? v.join(",") : v ?? "").matchAll(ADDRESS)].map((m) => m[0].toLowerCase());
const domainOf = (a: string) => a.slice(a.lastIndexOf("@") + 1).toLowerCase();

/** The owner and the people of the workspaces they belong to. */
function teamOf(userId: string): Set<string> {
  const rows = q.all<{ email: string }>("SELECT DISTINCT u.email FROM workspace_members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id IN (SELECT workspace_id FROM workspace_members WHERE user_id = ?)", userId);
  const own = users.byId(userId)?.email ?? "";
  return new Set([own, ...rows.map((r) => r.email)].filter(Boolean).map((e) => e.toLowerCase()));
}

/** The recipients outside the owner's team. */
export function outsideRecipients(userId: string, recipients: string[]): string[] {
  const team = teamOf(userId);
  const own = users.byId(userId)?.email ?? "";
  const company = own.includes("@") && !PUBLIC_MAIL.test(domainOf(own)) ? domainOf(own) : "";
  return [...new Set(recipients)].filter((r) => !team.has(r) && !(company && domainOf(r) === company));
}

interface Plan { fields: Record<string, string>; editable: boolean; known: string[]; outside: string[]; files: string[] }

/** What this call would send out, or null when it sends nothing outside (or to the team only). */
function planOf(turn: Pick<Turn, "user" | "remote">, call: ToolUseBlock): Plan | null {
  const a = call.input;
  const name = turn.remote.get(call.name)?.remoteName ?? call.name;
  const str = (k: string) => (typeof a[k] === "string" ? String(a[k]) : "");
  if (name === "mail_send" || name === "bot_email_send") {
    const recipients = [...addresses(a.to), ...addresses(a.cc), ...addresses(a.bcc)];
    const outside = outsideRecipients(turn.user.id, recipients);
    if (!outside.length) return null;
    const files = (Array.isArray(a.attachments) ? a.attachments.map(String) : a.attachments ? String(a.attachments).split(",") : []).map((s) => s.trim()).filter(Boolean);
    return { fields: { subject: str("subject"), body: str("body") }, editable: true, known: [...recipients, users.byId(turn.user.id)?.email ?? ""], outside, files };
  }
  if (name === "slack_post") return { fields: { text: str("text") }, editable: true, known: [], outside: [], files: [] };
  if (call.name === "page_publish" && a.visibility !== "private") return { fields: { html: dropTags(replaceBlocks(str("html"), /<(script|style)/, " ")).replace(/&nbsp;/g, " ") }, editable: false, known: [], outside: [], files: [] };
  return null;
}

function merge(into: Map<string, ShareFinding>, found: ShareFinding[]) {
  for (const f of found) { const cur = into.get(f.kind); if (cur) cur.count += f.count; else into.set(f.kind, { ...f }); }
}

/** A text attachment's redacted copy in the library (the same bytes reuse the copy already there). */
function redactedCopy(botId: string, rel: string, text: string): string {
  const name = rel.split("/").pop() || "file";
  const bytes = Buffer.from(text, "utf8");
  try { if (readLibraryFile(botId, `${REDACTED_FOLDER}/${name}`).equals(bytes)) return `${REDACTED_FOLDER}/${name}`; } catch { /* not there yet */ }
  return storeBytes(botId, REDACTED_FOLDER, name, bytes).path;
}

/** The analysis of one call: the offer for its card, or null when nothing was found. */
export function shareOffer(turn: Pick<Turn, "user" | "bot" | "remote">, call: ToolUseBlock, ownWords = ""): RedactionOffer | null {
  const plan = planOf(turn, call);
  if (!plan) return null;
  const loc = turn.user.locale;
  const prefLines = prefLinesOf(turn.bot.id);
  const ctx = { userId: turn.user.id, botId: turn.bot.id, locale: loc, audience: "external" as const, known: [...plan.known, ownWords], prefLines };
  const found = new Map<string, ShareFinding>();
  const redacted: Record<string, string> = {};
  for (const [k, v] of Object.entries(plan.fields)) {
    if (!v) continue;
    const r = checkShare(v, ctx);
    merge(found, r.findings);
    if (r.changed && plan.editable) redacted[k] = r.safe;
  }
  const files: NonNullable<RedactionOffer["files"]> = [];
  for (const rel of plan.files) {
    const name = rel.split("/").pop() || rel;
    let bytes: Buffer | null = null;
    try { bytes = readLibraryFile(turn.bot.id, rel.replace(/^(~|\/root)\/files\//, "").replace(/^\.\//, "")); } catch { bytes = null; }
    if (!bytes || !TEXT_FILE.test(rel) || bytes.length > MAX_FILE || bytes.includes(0)) {
      merge(found, [{ kind: "unread_file", count: 1, example: clip(name, 60) }]);
      continue;
    }
    const r = checkShare(bytes.toString("utf8"), ctx);
    merge(found, r.findings.map((f) => ({ ...f, example: f.example ? `${clip(name, 40)} — ${f.example}` : clip(name, 40) })));
    if (r.changed) files.push({ from: rel, to: redactedCopy(turn.bot.id, rel, r.safe), name });
  }
  if (!found.size) return null;
  return { findings: [...found.values()], redacted, ...(files.length ? { files } : {}), ...(plan.outside.length ? { outside: plan.outside } : {}) };
}

/** Adds the check to the decision (authorize.ts, after every other gate). */
export function shareGate(turn: Turn, call: ToolUseBlock, d: Decision): Decision {
  if (d.kind === "block" || (d.kind === "allow" && (d.grant?.by === "retry" || d.grant?.by === "approval"))) return d;
  const offer = shareOffer(turn, call, d.kind === "allow" ? d.grant?.quote ?? "" : (d as Ask).quote ?? "");
  if (!offer) return d;
  const loc = turn.user.locale;
  const what = findingsText(loc, offer.findings);
  const why = Object.keys(offer.redacted).length || offer.files?.length
    ? tr(loc, "Before it leaves: it may show {what}. A redacted version is ready on this card.", { what })
    : tr(loc, "Before it leaves: it may show {what}. Check it before you allow.", { what });
  if (d.kind === "ask") return { ...d, redaction: offer, why: d.why ? `${d.why} ${why}` : why };
  if (!isHigh(offer.findings)) return d;
  return {
    kind: "ask", policyKey: `share check: ${call.name}`, once: true, fixed: true, source: "Sklubot", redaction: offer, why,
    title: tr(loc, "{bot} is about to send something that may be private. Look at it before it leaves?", { bot: turn.bot.name }),
    reason: tr(loc, "send something that may be private"),
  };
}

/**
 * The owner chose the redacted copies on the card (draftedit.ts): each attachment may only become the redacted copy the
 * card offered for it. Returns the new list, null when nothing changes, or why it cannot.
 */
export function swapAttachments(current: unknown, wanted: unknown, offer: RedactionOffer | undefined): string[] | null | string {
  const now = (Array.isArray(current) ? current.map(String) : current ? String(current).split(",") : []).map((s) => s.trim()).filter(Boolean);
  // "redacted": every attachment the card offered a copy of becomes that copy (what the web card sends).
  if (wanted === "redacted") wanted = now.map((p) => offer?.files?.find((f) => f.from === p)?.to ?? p);
  if (!Array.isArray(wanted) || wanted.length !== now.length) return "Only the redacted copies offered on this card can replace the attachments.";
  const next = wanted.map(String);
  for (let i = 0; i < now.length; i++) {
    if (next[i] === now[i]) continue;
    if (!offer?.files?.some((f) => f.from === now[i] && f.to === next[i])) return "Only the redacted copies offered on this card can replace the attachments.";
  }
  return next.every((x, i) => x === now[i]) ? null : next;
}
