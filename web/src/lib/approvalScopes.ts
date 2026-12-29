/**
 * The scopes an approval card can offer besides « Autoriser une fois » (P1-b, audit UX/UI 29/12/2026, validé par
 * Bernard) : they used to take a second and third row of buttons under the card; they now live in one
 * « Autoriser ▾ » menu next to Refuser / Autoriser, so the card keeps a single action row.
 *
 * The rules here are the security rules of the card, in one place :
 *  - « pour cette conversation » (server agent/conversationgrants.ts) : only when the server offers it
 *    (card.conversation), never on a « once » card, never for a guest on a shared bot ;
 *  - « toujours » : never on a « once » card (a payment, a file, an irreversible action…), never for a guest ;
 *  - « pour tous mes bots » (server computershare.ts) : only on the computer-control card, same exclusions.
 * A scope that is not returned here is not rendered anywhere : the menu cannot widen what the card allowed.
 */
export type ApprovalScope = "conversation" | "always" | "allbots";

export interface ApprovalScopeFlags {
  /** card.once : the server asks every time ; no lasting scope exists for this card. */
  once?: boolean;
  /** The viewer is a guest on someone else's bot (bot.access) : scopes belong to the owner only. */
  guest?: boolean;
  /** card.conversation : the server offers the conversation grant on this card. */
  conversationOffered?: boolean;
  /** card.tool is the computer-control request (« mycomputer: control: … »). */
  computerControl?: boolean;
}

/** The lasting scopes of a card, in menu order (narrowest first). Empty when the card only allows once / deny. */
export function approvalScopes(f: ApprovalScopeFlags): ApprovalScope[] {
  if (f.once || f.guest) return [];
  const out: ApprovalScope[] = [];
  if (f.conversationOffered) out.push("conversation");
  out.push("always");
  if (f.computerControl) out.push("allbots");
  return out;
}
