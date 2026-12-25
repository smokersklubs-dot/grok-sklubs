/**
 * « Faits validés » (facts.ts, claimcheck.ts): the account's base of facts its owner validated (certifications, figures,
 * client references, awards, guarantees…) and the claims check that compares what a bot writes for marketing with it.
 * Wire types shared with the web app.
 */

/** What a fact (or a claim) is about. `other` matches any kind. */
export const FACT_CATEGORIES = ["certification", "figure", "reference", "award", "guarantee", "superlative", "origin", "environment", "history", "other"] as const;
export type FactCategory = (typeof FACT_CATEGORIES)[number];

/** proposed: a bot (or the owner) wrote it, nobody validated it yet; validated: the owner said it is true; retracted: no longer true. */
export type FactStatus = "proposed" | "validated" | "retracted";

export interface Fact {
  id: string;
  text: string;
  category: FactCategory;
  /** Where the proof is (a certificate number, a document, a link…): the owner's note. */
  source: string;
  status: FactStatus;
  /** Who wrote it: the owner, or a bot (only ever as « proposed »). */
  proposedBy: { kind: "owner" } | { kind: "bot"; botId: string; botName: string };
  createdAt: number;
  validatedAt: number | null;
  /** The account (user id) that validated it: only the human owner ever does. */
  validatedBy: string | null;
  retractedAt: number | null;
}

/** One commercial claim found in a text: the words, the kinds of claim, and the validated fact that backs it, if any. */
export interface Claim { text: string; kinds: FactCategory[]; supported: boolean; factId?: string }

/**
 * The card under a bot's work when its marketing content states claims that no validated fact backs. The claims are
 * flagged, never removed: the owner validates one as a fact here (writing its source), or dismisses the card; the bot was
 * told to rewrite without them or to propose the fact.
 */
export interface ClaimsCard {
  type: "claims";
  /** Original scope, so a pending card cannot populate another brand after a move. */
  sectionId?: string | null;
  /** What was checked, in a few words (a page's name, « ta réponse »…). */
  where: string;
  /** Up to 12 claims; `total` counts them all. `validated`: the owner validated it from this card. */
  claims: { text: string; kinds: FactCategory[]; validated?: boolean }[];
  total: number;
  status: "pending" | "done" | "dismissed";
}
