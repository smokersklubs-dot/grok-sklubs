/**
 * Spec 09, V1-062 / V1-063 (sharecheck.ts, audiencecheck.ts): wire types of the check made before something leaves for
 * a shared or outside audience — a reply posted in a group chat, an email to someone outside the team, a Slack post.
 * Shared by the server and the web (approval card, held-reply notice).
 */

/**
 * What was found. `secret`: a key, token or password (shared.ts findSecrets); `vault`: a value of the owner's vault;
 * `card` / `iban`: a payment card or bank account number; `email` / `phone`: contact details not already known to that
 * audience; `memory`: a line of the bot's private memory quoted word for word; `member_pref`: a person's private
 * preference (memberprefs.ts) quoted word for word; `private_chat`: words from a private conversation (the owner's chat,
 * a person's private thread, an outside contact's thread); `internal`: a marker such as « confidentiel » or « usage
 * interne »; `cost`: an internal cost or spending figure; `unread_file`: a file whose content could not be read here
 * (a PDF, a picture…): the owner checks it themselves.
 */
export type ShareFindingKind = "secret" | "vault" | "card" | "iban" | "email" | "phone" | "memory" | "member_pref" | "private_chat" | "internal" | "cost" | "unread_file";

export interface ShareFinding {
  kind: ShareFindingKind;
  count: number;
  /** A short sample for the owner (secrets and numbers masked), or the file's name. */
  example?: string;
}

/** On an approval card (V1-063): what the check found, and the « version expurgée » the owner may choose instead. */
export interface RedactionOffer {
  findings: ShareFinding[];
  /** The card's editable words (subject, body, text) with the sensitive parts taken out; empty when nothing changes. */
  redacted: Record<string, string>;
  /** Text attachments that were copied with the sensitive parts taken out (library paths). */
  files?: { from: string; to: string; name: string }[];
  /** The recipients who are outside the owner's team (email). */
  outside?: string[];
}

/** V1-062: a reply held back from a group chat. `status`: what the owner chose (pending until then). */
export type AudienceHoldStatus = "pending" | "safe" | "original" | "edited" | "dropped";
export interface AudienceNoticeAction {
  kind: "audience";
  holdId: string;
  status: AudienceHoldStatus;
  /** Where it was going: « Projet (Telegram) ». */
  place: string;
  findings: ShareFinding[];
  original: string;
  safe: string;
}
