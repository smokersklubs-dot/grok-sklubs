/**
 * The gallery's « mock=xfield » variant (section=app&mock=xfield): SAMPLE answers close to the owner's mockups
 * (docs/experience/XFIELD-PAGES.md), so the X-Field pages can be photographed and laid over the mockups at 1586×992
 * (web/scripts/shots-xfield.mjs). Development only: nothing here reaches the app.
 */
import type { TodayReport } from "../types";
import { NOW, todayReport, type FixtureOptions } from "./fixtures";

const MIN = 60_000;
const HOUR = 60 * MIN;
const JUNO = "cmd_juno";

/** Accueil as on the mockup: one decision, two incidents, three recent results. */
export function xfieldToday(o: FixtureOptions): TodayReport {
  const L = (fr: string, en: string) => (o.lang === "fr" ? fr : en);
  const base = todayReport(o, false);
  const juno = { kind: "bot" as const, botId: JUNO };
  return {
    ...base,
    limits: [],
    needs: [
      { kind: "approval", botId: JUNO, botName: "Juno", title: L("Envoyer la demande de devis à Cartonnages du Rhône", "Send the quote request to Cartonnages du Rhône"), detail: L("Mission : Fournisseurs d’emballages", "Mission: Packaging suppliers"), at: NOW - 6 * MIN, link: juno },
      { kind: "incident", botId: null, botName: "", title: L("Anomalie Cloud sur la limite d’utilisation", "Cloud anomaly on the usage limit"), detail: L("Augmentation d’usage à 92 %", "Usage up to 92%"), at: NOW - 20 * MIN, link: { kind: "surveillance", incidentId: "inc_crit" } },
      { kind: "routine", botId: "cmd_atlas", botName: "Atlas", title: L("Les données échouent en veille", "Data fails while idle"), detail: L("Relance prévue demain à 8 h", "Retry planned tomorrow at 8 am"), at: NOW - HOUR, link: { kind: "bot", botId: "cmd_atlas" } },
    ],
    done: [
      { botId: JUNO, botName: "Juno", shared: false, minutes: 20, items: [
        { kind: "emailSent", at: NOW - 12 * MIN, title: L("Devis reçu de PackPro", "Quote received from PackPro"), detail: "", count: 1, counted: 1, minutes: 5, link: juno },
        { kind: "fileEdit", at: NOW - 3 * HOUR, title: L("Brouillon de réponse au fournisseur (exemple)", "Draft reply to the supplier (sample)"), detail: "", count: 1, counted: 1, minutes: 10, link: juno },
        { kind: "emailSent", at: NOW - 24 * HOUR, title: L("Envoi refusé : en attente de ton accord (exemple)", "Sending refused: waiting for your OK (sample)"), detail: "", count: 1, counted: 1, minutes: 5, link: juno },
      ] },
    ],
  };
}
