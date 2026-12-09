import { startApprovalCalls } from "./approvalcall.js";
import { startSms } from "./sms.js";
import { startWhatsApp } from "./whatsapp.js";

/**
 * Telephony channels (docs/TELEPHONIE.md): real phone calls, SMS and WhatsApp for the bots, all on the server through the
 * owner's own provider accounts (Twilio, Meta's WhatsApp Business Cloud API). Never the phone's own call or SMS permissions.
 * Files: twilio.ts (account, REST, signatures), phonestore.ts (numbers, rules, do-not-call, STOP, log), phonebridge.ts +
 * phoneline.ts + audio.ts (a live call), sms.ts, whatsapp.ts, approvalcall.ts, tools.ts, routes.ts.
 */
let started = false;
/** Registers the channel sinks and the owner's notifications (once; index.ts, and tests). */
export function startTelephony() {
  if (started) return;
  started = true;
  startSms();
  startWhatsApp();
  startApprovalCalls();
}
export { phoneUpgrade } from "./phoneline.js";
