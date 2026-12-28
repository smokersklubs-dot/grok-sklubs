import { brandSection, brandTable, type BrandSection } from "./brand-scope.js";
import { q } from "./db.js";
import { brandKit } from "./brandkit.js";
import { checkClaims, norm } from "./claimcheck.js";
import { FACT_CATEGORIES, type Claim, type Fact, type FactCategory, type FactStatus } from "./facttypes.js";
import { bots, newId, now } from "./store.js";

/**
 * « Faits validés » — the account's base of facts that its bots may state in marketing and sales content (migration 33).
 * The owner writes a fact (validated at once, by them) or validates one a bot proposed; a bot can only PROPOSE
 * (agent/facttools.ts fact_propose): a proposed or retracted fact never backs a claim. The validated facts are given to
 * every bot in the same scope in its instructions (factsBlock, agent/prompt.ts) and are what the claims check (claimcheck.ts) compares a
 * text with. Texts are one line; the base holds at most MAX_FACTS facts per account.
 */
export class FactError extends Error { constructor(public status: 400 | 404 | 409, message: string) { super(message); } }

export const MAX_FACTS = 500;
/** Proposals waiting for the owner, per account: past this, a bot must wait for the owner to sort them. */
export const MAX_PENDING = 40;

interface FactRow { id: string; user_id: string; text: string; category: string; source: string; status: string; proposed_by_bot: string; proposed_by_name: string; created_at: number; validated_at: number | null; validated_by: string | null; retracted_at: number | null }

/** One line of plain text: control characters and line breaks become spaces, then clipped. */
const line = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
const isCategory = (v: unknown): v is FactCategory => typeof v === "string" && (FACT_CATEGORIES as readonly string[]).includes(v);

const toFact = (r: FactRow): Fact => ({
  id: r.id, text: r.text, category: isCategory(r.category) ? r.category : "other", source: r.source,
  status: (r.status === "validated" || r.status === "retracted" ? r.status : "proposed") as FactStatus,
  proposedBy: r.proposed_by_bot ? { kind: "bot", botId: r.proposed_by_bot, botName: r.proposed_by_name } : { kind: "owner" },
  createdAt: r.created_at, validatedAt: r.validated_at, validatedBy: r.validated_by, retractedAt: r.retracted_at,
});

function clean(input: Record<string, unknown>): { text: string; category: FactCategory; source: string } {
  const text = line(input.text, 400);
  if (text.length < 3) throw new FactError(400, "Write the fact in a few words (3 characters at least).");
  const category = input.category === undefined || input.category === "" ? "other" : input.category;
  if (!isCategory(category)) throw new FactError(400, "Unknown kind of fact.");
  return { text, category, source: line(input.source, 400) };
}

export const facts = {
  list(userId: string, sectionId: BrandSection = null): Fact[] {
    const b = brandTable("validated_facts", userId, sectionId);
    return q.all<FactRow>(`SELECT * FROM ${b.table} WHERE ${b.where} ORDER BY CASE status WHEN 'proposed' THEN 0 WHEN 'validated' THEN 1 ELSE 2 END, created_at DESC`, ...b.args).map(toFact);
  },
  validated(userId: string, sectionId: BrandSection = null): Fact[] {
    const b = brandTable("validated_facts", userId, sectionId);
    return q.all<FactRow>(`SELECT * FROM ${b.table} WHERE ${b.where} AND status = 'validated' ORDER BY validated_at DESC`, ...b.args).map(toFact);
  },
  byId(userId: string, id: string, sectionId: BrandSection = null): Fact | null {
    const b = brandTable("validated_facts", userId, sectionId);
    const r = q.get<FactRow>(`SELECT * FROM ${b.table} WHERE id = ? AND ${b.where}`, id, ...b.args);
    return r ? toFact(r) : null;
  },
  /** The same text already in the base (any status), compared without case or accents. */
  same(userId: string, text: string, sectionId: BrandSection = null): Fact | null {
    const n = norm(line(text, 400));
    return facts.list(userId, sectionId).find((f) => norm(f.text) === n) ?? null;
  },
  /** The owner writes a fact: it is validated at once, by them. */
  addByOwner(userId: string, input: Record<string, unknown>, sectionId: BrandSection = null): Fact {
    const f = clean(input);
    const dup = facts.same(userId, f.text, sectionId);
    if (dup) {
      if (dup.status === "validated") return dup;
      return facts.validate(userId, dup.id, { source: f.source || dup.source, category: f.category }, sectionId);
    }
    if (count(userId) >= MAX_FACTS) throw new FactError(409, "The base already holds the most facts it can (500). Remove old ones first.");
    const id = newId("fact");
    const at = now();
    const b = brandTable("validated_facts", userId, sectionId);
    q.run(`INSERT INTO ${b.table} (id, ${b.columns}, text, category, source, status, created_at, validated_at, validated_by, updated_at) VALUES (?, ${b.marks}, ?, ?, ?, 'validated', ?, ?, ?, ?)`, id, ...b.args, f.text, f.category, f.source, at, at, userId, at);
    return facts.byId(userId, id, sectionId)!;
  },
  /** A bot proposes a fact: it waits for the owner. The same text already there is returned as it is. */
  propose(userId: string, bot: { id: string; name: string; sectionId?: BrandSection }, input: Record<string, unknown>): { fact: Fact; created: boolean } {
    const ownerBot = bots.owned(userId, bot.id);
    if (!ownerBot) throw new FactError(404, "That bot does not exist.");
    if (bot.sectionId !== undefined && ownerBot.sectionId !== bot.sectionId) throw new FactError(409, "Project changed. Start again in the current project.");
    const sectionId = brandSection(ownerBot);
    const f = clean(input);
    const dup = facts.same(userId, f.text, sectionId);
    if (dup) return { fact: dup, created: false };
    if (count(userId) >= MAX_FACTS) throw new FactError(409, "The base already holds the most facts it can (500). Remove old ones first.");
    if (count(userId, true) >= MAX_PENDING) throw new FactError(409, "Too many facts are already waiting for the owner. Ask them to sort the proposals first.");
    const id = newId("fact");
    const at = now();
    const b = brandTable("validated_facts", userId, sectionId);
    q.run(`INSERT INTO ${b.table} (id, ${b.columns}, text, category, source, status, proposed_by_bot, proposed_by_name, created_at, updated_at) VALUES (?, ${b.marks}, ?, ?, ?, 'proposed', ?, ?, ?, ?)`, id, ...b.args, f.text, f.category, f.source, bot.id, line(bot.name, 80), at, at);
    return { fact: facts.byId(userId, id, sectionId)!, created: true };
  },
  /** The owner validates a fact (a proposal, or a retracted one put back), optionally correcting it first. */
  validate(userId: string, id: string, edits: Record<string, unknown> = {}, sectionId: BrandSection = null): Fact {
    const cur = facts.byId(userId, id, sectionId);
    if (!cur) throw new FactError(404, "That fact does not exist.");
    const f = clean({ text: edits.text ?? cur.text, category: edits.category ?? cur.category, source: edits.source ?? cur.source });
    const at = now();
    const b = brandTable("validated_facts", userId, sectionId);
    q.run(`UPDATE ${b.table} SET text = ?, category = ?, source = ?, status = 'validated', validated_at = ?, validated_by = ?, retracted_at = NULL, updated_at = ? WHERE id = ? AND ${b.where}`, f.text, f.category, f.source, at, userId, at, id, ...b.args);
    return facts.byId(userId, id, sectionId)!;
  },
  /** The owner corrects a fact. A validated fact stays validated: the owner's own correction is a new validation. */
  update(userId: string, id: string, input: Record<string, unknown>, sectionId: BrandSection = null): Fact {
    const cur = facts.byId(userId, id, sectionId);
    if (!cur) throw new FactError(404, "That fact does not exist.");
    if (cur.status === "validated") return facts.validate(userId, id, input, sectionId);
    const f = clean({ text: input.text ?? cur.text, category: input.category ?? cur.category, source: input.source ?? cur.source });
    const b = brandTable("validated_facts", userId, sectionId);
    q.run(`UPDATE ${b.table} SET text = ?, category = ?, source = ?, updated_at = ? WHERE id = ? AND ${b.where}`, f.text, f.category, f.source, now(), id, ...b.args);
    return facts.byId(userId, id, sectionId)!;
  },
  /** No longer true: it stays in the list (with its history) but backs nothing. */
  retract(userId: string, id: string, sectionId: BrandSection = null): Fact {
    const cur = facts.byId(userId, id, sectionId);
    if (!cur) throw new FactError(404, "That fact does not exist.");
    const at = now();
    const b = brandTable("validated_facts", userId, sectionId);
    q.run(`UPDATE ${b.table} SET status = 'retracted', retracted_at = ?, updated_at = ? WHERE id = ? AND ${b.where}`, at, at, id, ...b.args);
    return facts.byId(userId, id, sectionId)!;
  },
  remove(userId: string, id: string, sectionId: BrandSection = null): boolean {
    const b = brandTable("validated_facts", userId, sectionId);
    return q.run(`DELETE FROM ${b.table} WHERE id = ? AND ${b.where}`, id, ...b.args).changes > 0;
  },
};

// Preserve the existing account-wide limits across all partitions.
function count(userId: string, pending = false) {
  const filter = pending ? " AND status = 'proposed'" : "";
  // The same fact kept by several projects counts once (brand-scope.ts copies them at the update).
  return q.get<{ n: number }>(`SELECT COUNT(*) AS n FROM (SELECT text FROM validated_facts WHERE user_id = ?${filter} UNION SELECT text FROM project_facts WHERE user_id = ?${filter})`, userId, userId)!.n;
}

/**
 * The claims check has two parts. The visible one (cards « Allégations à vérifier » under the bots' content) is OFF
 * until the owner turns it on in Réglages → Pages → Faits validés: on by default, its cards reached customers who never
 * asked for it, under ordinary answers (owner's capture of 2026-12-21). The invisible one (the rule in the bots'
 * instructions, factsBlock) stays on unless the owner switched the check off. An account that used the switch keeps its
 * choice (fact_settings row); the column's DEFAULT 1 only applies to an insert without a value, which never happens.
 */
const checkSetting = (userId: string): number | undefined => q.get<{ check_claims: number }>("SELECT check_claims FROM fact_settings WHERE user_id = ?", userId)?.check_claims;
export const factSettings = {
  /** The visible check (cards): only when the owner turned it on. */
  checkClaims(userId: string): boolean {
    return checkSetting(userId) === 1;
  },
  /** The rule in the bots' instructions: unless the owner turned the check off. */
  claimsRule(userId: string): boolean {
    return checkSetting(userId) !== 0;
  },
  setCheckClaims(userId: string, on: boolean) {
    q.run("INSERT INTO fact_settings (user_id, check_claims) VALUES (?, ?) ON CONFLICT (user_id) DO UPDATE SET check_claims = excluded.check_claims", userId, on ? 1 : 0);
  },
};

/** The brand's own name (brand kit): a text that names it is marketing, and the name is never a claim's anchor. */
export const brandName = (userId: string, sectionId: BrandSection = null) => brandKit(userId, sectionId)?.name ?? "";

/** A text's claims against the account's validated facts. */
export function checkForUser(userId: string, text: string, sectionId: BrandSection = null): Claim[] {
  return checkClaims(text, facts.validated(userId, sectionId), brandName(userId, sectionId));
}

/** How many validated facts the instructions list (the newest first); the rest are still used by the claims check. */
const PROMPT_FACTS = 40;

/**
 * The block in every bot's instructions: the rule, and the validated facts. Only for an account that uses it (a brand
 * kit, or at least one fact); null otherwise, so other accounts' instructions do not change.
 */
export function factsBlock(userId: string, sectionId: BrandSection = null): string | null {
  if (!factSettings.claimsRule(userId)) return null;
  const list = facts.validated(userId, sectionId);
  if (!list.length && !brandKit(userId, sectionId)) return null;
  const parts = [
    "## Validated facts (claims check)",
    "In marketing and sales content (brand texts, posts, product pages, ads, emails, video scripts, slogans) state only the commercial claims these facts back: figures, certifications and labels, client names, awards, guarantees, rankings such as « n°1 » or « the best », origin, environmental claims, history. Never invent or round one up. When a claim you would like to make is not here, write without it, or propose it with fact_propose (with where the proof is) and say it waits for the owner's validation; never present a proposed fact as true." + (factSettings.checkClaims(userId) ? " Your marketing content is checked against this list and the claims it does not back are shown to the owner." : ""),
  ];
  if (list.length) parts.push(...list.slice(0, PROMPT_FACTS).map((f) => `- ${f.text}${f.source ? ` (source: ${f.source})` : ""}`));
  else parts.push("There are no validated facts yet: make no such claim.");
  if (list.length > PROMPT_FACTS) parts.push(`(${list.length - PROMPT_FACTS} more validated facts: use claims_check to see whether one backs a claim.)`);
  return parts.join("\n");
}
