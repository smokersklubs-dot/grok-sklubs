import { fail } from "./routeinput.js";
import { securitySettings } from "./securitysettings.js";
import type { ApprovalRecord } from "./store.js";
import { checkSecondFactor, twoFactorOn } from "./twofactor.js"; import { consumeProof, hasPasskey } from "./passkeys.js"; import { consumeEmailCode, emailFloorOn } from "./flooremail.js";
import { floorHeld, floorPass, type FloorPass } from "./floorrule.js";
export { floorHeld, needsFloorCode, type FloorPass } from "./floorrule.js";

/**
 * L44 (option, off by default — Settings → Security): approving an action of the floor needs the approver's second factor.
 *
 * "Floor" here is what the card itself says: an action that cannot be undone (`irreversible`: a payment, a deletion, a
 * message or email sent, a publication…) or a single-use card that says why it always asks (`once` + `why`: the
 * deterministic floor — a new recipient after outside content, a command on the owner's computer after outside content —,
 * a reviewer's objection, a voice or face copy). The same rule the web app uses to show the code field on the card.
 * A refusal ("deny") never needs a code. Whoever answers (the owner, or a workspace admin allowed to approve) types the
 * code of THEIR two-factor app; without two-factor sign-in on their account they cannot approve such a card while the
 * option is on (they are told how to turn it on).
 * L44 (25/11): a passkey also does (passkeys.ts): its answer, checked with user verification required — possession plus
 * PIN or biometrics, two factors on their own (W3C WebAuthn L3 §6.2.3, https://www.w3.org/TR/webauthn-3/#sctn-authenticator-uv) —
 * becomes a one-time proof "pk:…" bound to THIS approval, sent in place of the code.
 * Platform item 2 (29/11): a 6-digit code sent by e-mail to the approver's own confirmed address, opt-in (flooremail.ts),
 * sent as "em:123456"; bound to the same purpose, used once.
 */
/** Whether this account can answer a floor card: a two-factor app or at least one passkey. */
export const hasFloorFactor = (userId: string) => twoFactorOn(userId) || hasPasskey(userId) || emailFloorOn(userId);
/** A two-factor code, or a passkey proof made for `purpose` ("floor:<approval id>", "floor-off", "floor-link"). Used once either way. */
export const checkFloorFactor = (userId: string, code: unknown, purpose: string): boolean =>
  String(code ?? "").startsWith("pk:") ? consumeProof(userId, purpose, code)
    : String(code ?? "").startsWith("em:") ? emailFloorOn(userId) && consumeEmailCode(userId, purpose, String(code).slice(3))
    : twoFactorOn(userId) && !!checkSecondFactor(userId, String(code ?? ""));

/** A missing or refused code answers 403, never 401: the apps take a 401 for a lost session. */
export function checkFloorApproval(ownerId: string, approverId: string, approval: ApprovalRecord | null, decision: string, code: unknown): FloorPass | undefined {
  if (!approval || decision === "deny" || approval.userId !== ownerId || !floorHeld(approval)) return undefined;
  if (!hasFloorFactor(approverId)) fail(403, "This approval needs the code of your two-factor app or a passkey (Settings → Security). Turn on two-factor sign-in (Settings → Account) or add a passkey first.");
  if (!String(code ?? "").trim()) fail(403, "Type the code of your two-factor app (or use your passkey) to approve this action.");
  if (!checkFloorFactor(approverId, code, `floor:${approval.id}`)) fail(403, "That code is not right (or was already used). Type the current code of your two-factor app, or use your passkey again.");
  return floorPass(approval.id);
}

/**
 * With the option on, linking a messaging service to a bot, or changing the number its calls ring, needs the code too: who
 * answers there speaks as the owner. 403 here too.
 */
export function checkFloorLink(userId: string, code: unknown): void {
  if (!securitySettings.get(userId).floorSecondFactor) return;
  if (!hasFloorFactor(userId)) fail(403, "This approval needs the code of your two-factor app or a passkey (Settings → Security). Turn on two-factor sign-in (Settings → Account) or add a passkey first.");
  if (!String(code ?? "").trim()) fail(403, "Type the code of your two-factor app (or use your passkey) to link this.");
  if (!checkFloorFactor(userId, code, "floor-link")) fail(403, "That code is not right (or was already used). Type the current code of your two-factor app, or use your passkey again.");
}
