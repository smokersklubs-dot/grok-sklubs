/**
 * Audit 14: « Routine « X » : arrêtée (The t…) ». The reason a routine run stopped came from fixed English words
 * (loop.ts: "timed out", "stalled", "stopped", "not started") or from the raw error of the AI provider, and was pasted as
 * it is into the French sentence of routinethread.ts. Here each known reason becomes a clear sentence in the reader's
 * language, with what to do next. A raw error is never pasted into the sentence: it stays in the run log (Routines →
 * history, runs.finish keeps it as it is) and in a technical line of the run's own thread.
 *
 * The run log and the stored rows are unchanged: only the text of the routine's message in the chat is chosen here.
 */
import { localizeVars } from "../lang/index.js";
import { tr } from "../i18n.js";
import type { Locale } from "../shared.js";
import { missingReportText } from "./turn-request.js";
import { NO_AI_MODEL } from "../freeservice.js";

/** Reasons given by the bot itself (routine_fail): its own words, already in the conversation's language (R3). */
const ownReasons = new Set<string>();
export function noteOwnReason(reason: string) {
  if (ownReasons.size > 500) ownReasons.clear();
  ownReasons.add(reason);
}

export const STOP_FR: Record<string, string> = {
  "it took longer than its time limit. Run it again, or split it into shorter steps.": "elle a dépassé son temps limite. Relance-la, ou découpe-la en étapes plus courtes.",
  "it stopped making progress. Run it again; if it happens again, check the bot's computer and model.": "elle n'avançait plus. Relance-la ; si ça recommence, vérifie l'ordinateur et le modèle du bot.",
  "it was stopped. Run it again when you want.": "elle a été arrêtée. Relance-la quand tu veux.",
  "the subscription tool (Claude Code or Codex) stopped on the bot's computer. Run it again.": "l'outil d'abonnement (Claude Code ou Codex) s'est arrêté sur l'ordinateur du bot. Relance-la.",
  "it could not start. Check that the bot has a working model in Settings → Models, then run it again.": "elle n'a pas pu démarrer. Vérifie que le bot a un modèle qui marche dans Réglages → Modèles, puis relance-la.",
  "no AI model is connected. Connect one in Settings → Models, then run it again.": "aucun modèle d'IA n'est branché. Branche un modèle dans Réglages → Modèles, puis relance-la.",
  "the AI model refused the key or the sign-in. Check it in Settings → Models.": "le modèle d'IA a refusé la clé ou la connexion. Vérifie-la dans Réglages → Modèles.",
  "the AI model's usage limit or credit was reached. Wait a little or add credit, then run it again.": "la limite d'usage ou le crédit du modèle d'IA est atteint. Attends un peu ou ajoute du crédit, puis relance-la.",
  "the AI model could not be reached or was overloaded. Run it again in a few minutes.": "le modèle d'IA était injoignable ou surchargé. Relance-la dans quelques minutes.",
  "the bot's computer has no free disk space left. Free some space (Surveillance), then run it again.": "le disque de l'ordinateur du bot est plein. Libère de la place (Surveillance), puis relance-la.",
  "the server has no free disk space left. Tell the person who runs it, then run the routine again.": "le serveur n'a plus de place sur son disque. Préviens la personne qui le gère, puis relance la routine.",
  "the disk is full. Free some space (Surveillance) or tell the person who runs this server, then run it again.": "le disque est plein. Libère de la place (Surveillance) ou préviens la personne qui gère ce serveur, puis relance-la.",
  "this account has no AI it may use yet. In Settings → Models, connect a key or an account, or accept the free service if it is offered there, then run it again.": "ce compte n'a pas encore d'IA qu'il puisse utiliser. Dans Réglages → Modèles, connecte une clé ou un compte, ou accepte le service gratuit s'il y est proposé, puis relance-la.",
  "an unexpected error stopped it. Run it again; the technical detail is in its thread.": "une erreur inattendue l'a arrêtée. Relance-la ; le détail technique est dans son fil.",
  "Technical detail: {detail}": "Détail technique : {detail}",
};

const say = (locale: Locale | string | undefined, en: string, vars: Record<string, string | number> = {}) => localizeVars(locale, en, STOP_FR, vars);

/** Fixed reasons written by loop.ts (English words, never shown as they are). */
const FIXED: Record<string, string> = {
  "timed out": "it took longer than its time limit. Run it again, or split it into shorter steps.",
  "stalled": "it stopped making progress. Run it again; if it happens again, check the bot's computer and model.",
  "stopped": "it was stopped. Run it again when you want.",
  "the subscription tool stopped": "the subscription tool (Claude Code or Codex) stopped on the bot's computer. Run it again.",
  "not started": "it could not start. Check that the bot has a working model in Settings → Models, then run it again.",
};

/** Raw provider and system errors, read by their usual words (any provider, any language of the error). */
const RAW: Array<[RegExp, string]> = [
  [/no model provider|no (ai )?model (is )?(configured|connected)|_API_KEY|model unavailable/i, "no AI model is connected. Connect one in Settings → Models, then run it again."],
  // SQLite's own words are always about the server's database, and a computer that cannot even be made or woken lacks
  // room on the server (its image, its container); « no space left » alone does not say whose disk it was.
  [/database or disk is full|server's disk is (almost )?full|could not (create|wake|start) (the|its|my) computer\b.*?(no space left|ENOSPC|EDQUOT)/is, "the server has no free disk space left. Tell the person who runs it, then run the routine again."],
  [/\bcomputer\b.{0,60}\b(disk (is )?(almost )?full|(no|not enough) (free |disk )*space|out of (disk )?space|ENOSPC)\b|\b(disk (is )?(almost )?full|(no|not enough) (free |disk )*space|out of (disk )?space|ENOSPC)\b.{0,60}\bcomputer\b/i, "the bot's computer has no free disk space left. Free some space (Surveillance), then run it again."],
  [/ENOSPC|EDQUOT|no space left|disk (is )?full|quota exceeded on the disk|disk quota/i, "the disk is full. Free some space (Surveillance) or tell the person who runs this server, then run it again."],
  [/\b(401|403)\b|unauthori[sz]ed|forbidden|invalid[^.]{0,20}(api[ _-]?)?key|authentication|not signed in|login (is )?required/i, "the AI model refused the key or the sign-in. Check it in Settings → Models."],
  [/\b429\b|rate.?limit|quota|usage limit|insufficient|credit|billing|payment required|\b402\b/i, "the AI model's usage limit or credit was reached. Wait a little or add credit, then run it again."],
  [/timed? ?out|ETIMEDOUT|ECONN\w*|EAI_AGAIN|ENOTFOUND|network|fetch failed|socket|\b50[234]\b|overloaded|unavailable|bad gateway/i, "the AI model could not be reached or was overloaded. Run it again in a few minutes."],
];

/**
 * The reason a routine run stopped, as shown in the chat: `text` is a sentence in the reader's language with a remedy;
 * `detail` is the raw reason when it was a technical error (to keep in a technical place, never in the sentence).
 */
export function stopReasonText(locale: Locale | string | undefined, raw: string): { text: string; detail: string } {
  const reason = raw.trim();
  // Not a technical error: the account has to choose an AI (freeservice.ts), and the card of the thread offers it.
  const fixed = reason.startsWith(NO_AI_MODEL) ? "this account has no AI it may use yet. In Settings → Models, connect a key or an account, or accept the free service if it is offered there, then run it again." : FIXED[reason];
  if (fixed) return { text: say(locale, fixed), detail: "" };
  // The bot's own words (routine_fail), or the server's own "no final report" text (already in the reader's language).
  if (ownReasons.has(reason) || reason === tr(locale, missingReportText) || reason === missingReportText) return { text: reason, detail: "" };
  const known = RAW.find(([re]) => re.test(reason));
  return { text: say(locale, known ? known[1] : "an unexpected error stopped it. Run it again; the technical detail is in its thread."), detail: reason };
}

export const technicalLine = (locale: Locale | string | undefined, detail: string) => say(locale, "Technical detail: {detail}", { detail });
