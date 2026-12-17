/**
 * « Téléphonie » in the dev gallery (section=telephonie, docs/TELEPHONIE.md): the two telephony channel cards of a bot
 * (TelephonyChannels.tsx) — « SMS et appels (Twilio) » and « WhatsApp Business (API officielle) » — as the owner first
 * sees them (forms to fill), then connected (webhooks to set, link code), and Settings → Téléphonie (rules, do-not-call
 * list, log). Sample data only: nothing here reaches Twilio or Meta. view=connected · view=settings.
 */
import { TwilioCard, WhatsappCloudCard } from "../components/TelephonyChannels";
import { TelephonySection, type TelView } from "../components/TelephonySettings";
import type { BotChannels } from "../types";
import { channelsFixture } from "./GalleryChannels";
import { NOW, type FixtureOptions } from "./fixtures";

const HOOK = "https://sklubot.example.com/api/telephony";

/** The channels view with the telephony cards either not connected (setup forms) or connected and waiting. */
export function telephonyChannels(o: FixtureOptions, connected: boolean): BotChannels {
  const base = channelsFixture(o, true);
  if (!connected) return base;
  return {
    ...base,
    twilio: { connected: true, number: "+33100000001", accountSid: "AC" + "1".repeat(32), sms: true, voice: true, linked: false, linkCode: "T4MK8QZP", webhooksSet: false, webhooks: { voice: `${HOOK}/twilio/voice`, sms: `${HOOK}/twilio/sms`, status: `${HOOK}/twilio/status` }, error: null },
    whatsappCloud: { connected: true, phoneNumberId: "100000000000001", displayNumber: "+33 1 00 00 00 02", linked: false, linkCode: null, callbackUrl: `${HOOK}/whatsapp-cloud/0123456789abcdef01234567`, verifyToken: "q8Zr0yLkN3vT5uWx7aBc9dEf", verified: false, templateName: "sklubot_notification", templateLang: o.lang === "fr" ? "fr" : "en_US", error: null },
  };
}

export function telephonyView(o: FixtureOptions): TelView {
  return {
    lines: [{ botId: "bot_juno", botName: o.long ? "Juno — standard téléphonique de l'atelier de Villeurbanne" : "Juno", number: "+33100000001", sms: true, voice: true }],
    rules: {
      ownerNumber: "+33600000001", ownerNumberShown: "+33600000001", timezone: "Europe/Paris", days: [1, 2, 3, 4, 5], start: "10:00", end: "20:00",
      maxCallsPerDay: 10, maxSmsPerDay: 20, maxCallMinutes: 10, monthlyCapCents: 2000, costPerMinuteCents: 15, costPerSmsCents: 8,
      recording: "off", inbound: "assistant", transfer: true, approvalCalls: false, approvalCallDelayMin: 3, ownerSmsCommands: false,
    },
    dnc: [{ number: "+33699999999", note: o.lang === "fr" ? "A demandé à ne plus être appelé" : "Asked not to be called again", createdAt: NOW - 3 * 86_400_000 }],
  };
}

/** GET /telephony/log in the gallery (fakeApi.ts). */
export function telephonyLog(o: FixtureOptions) {
  const fr = o.lang === "fr";
  return {
    log: [
      { id: "pl_1", botId: null, channel: "call", direction: "in", kind: "inbound", peer: "+33655555555", line: "+33100000001", purpose: "", status: "completed", summary: fr ? "Demande un rendez-vous jeudi matin pour un devis." : "Asks for an appointment on Thursday morning for a quote.", durationS: 94, costCents: 30, createdAt: NOW - 40 * 60_000 },
      { id: "pl_2", botId: null, channel: "sms", direction: "in", kind: "message", peer: "+33633333333", line: "+33100000001", purpose: fr ? "Bonjour, c'est pour un devis" : "Hello, it is about a quote", status: "received", summary: "", durationS: 0, costCents: 0, createdAt: NOW - 2 * 3_600_000 },
      { id: "pl_3", botId: null, channel: "sms", direction: "out", kind: "message", peer: "+33612345678", line: "+33100000001", purpose: "Outside the hours you allow for calls and SMS (Settings → Telephony).", status: "refused", summary: "", durationS: 0, costCents: 0, createdAt: NOW - 5 * 3_600_000 },
      { id: "pl_4", botId: null, channel: "whatsapp_cloud", direction: "in", kind: "text", peer: "+33644444444", line: "+33 1 00 00 00 02", purpose: fr ? "Vous êtes ouverts samedi ?" : "Are you open on Saturday?", status: "received", summary: "", durationS: 0, costCents: 0, createdAt: NOW - 26 * 3_600_000 },
    ],
  };
}

export function GalleryTelephony({ o, view }: { o: FixtureOptions; view: string }) {
  const fr = o.lang === "fr";
  const act = async () => true;
  if (view === "settings") {
    return (
      <main className="gallery-body">
        <section className="gallery-section" aria-label={fr ? "Téléphonie" : "Telephony"}>
          <div className="gallery-page is-auto settings-pane"><TelephonySection initial={telephonyView(o)} /></div>
        </section>
      </main>
    );
  }
  const v = telephonyChannels(o, view === "connected");
  return (
    <main className="gallery-body">
      <section className="gallery-section" aria-label={fr ? "Téléphonie" : "Telephony"}>
        <h2>{fr ? "Réglages du bot → Canaux : téléphonie" : "Bot settings → Channels: telephony"}</h2>
        <div className="gallery-page is-auto settings-pane bot-channels">
          <TwilioCard view={v} act={act} />
          <WhatsappCloudCard view={v} act={act} />
        </div>
      </section>
    </main>
  );
}
