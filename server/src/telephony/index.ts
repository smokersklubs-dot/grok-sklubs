import { startApprovalCalls } from "./approvalcall.js";
import { startTwilioChannel } from "./twiliochannel.js";
import { startWhatsAppCloud } from "./whatsappcloud.js";

/**
 * Telephony channels (docs/TELEPHONIE.md): real phone calls, SMS and WhatsApp Business for the bots, all on the server
 * through the owner's own provider accounts (Twilio, Meta's WhatsApp Business Cloud API). Never the phone's own call or
 * SMS permissions. They are channels of a bot like the others (channelstore.ts kinds "twilio" and "whatsapp_cloud",
 * connected in Bot settings → Channels); the account-wide rules, do-not-call list and log are Settings → Telephony.
 * Files: twilio.ts (REST, signatures), phonestore.ts (lines, rules, do-not-call, STOP, log), twiliochannel.ts (the bot's
 * number, SMS), whatsappcloud.ts, phonebridge.ts + phoneline.ts + audio.ts + tickets.ts (a live call), approvalcall.ts,
 * tools.ts, routes.ts.
 */
let started = false;
/** Registers the channel sinks and the owner's notifications (once; index.ts, and tests). */
export function startTelephony() {
  if (started) return;
  started = true;
  startTwilioChannel();
  startWhatsAppCloud();
  startApprovalCalls();
}
export { phoneUpgrade } from "./phoneline.js";
