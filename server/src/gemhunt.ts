/**
 * Gem hunt: a daily routine where the bot goes through the business data it can reach and celebrates only real gems.
 * Audit 37/38: its instruction is written in the owner's language (it shows in the routine list), and turning it on says
 * in the chat what was created, when it runs and where to change or stop it.
 */
import { localizeVars } from "./lang/index.js";
import type { Locale } from "./shared.js";
import { GEM_HUNT_MARK } from "./clientshared/gemhunt.js";

export const GEM_HUNT = "Gem hunt";

const LINES = [
  "Gem hunt. Go through the business data you can reach: connected apps (analytics, search console, CRM, sales, ads, mailbox, shop), the user's sites and pages you know, files in your library, and what you remember about the business.",
  "Look for rare, high-value opportunities: a qualified lead ready to buy, a search query or page with large traffic upside and weak competition, a sharp change in a key metric, a deal or saving far above normal, an untapped market signal.",
  "Compare with what you noted after earlier hunts ({mark}) so you judge what is really unusual for this business.",
  "If you find a gem, call celebrate with the numbers, then explain it and suggest the next step. Save one short memory with today's key figures for the next hunt.",
  "If nothing stands out, do not invent anything: end with stay_quiet.",
];

export const GEM_FR: Record<string, string> = {
  "Gem hunt. Go through the business data you can reach: connected apps (analytics, search console, CRM, sales, ads, mailbox, shop), the user's sites and pages you know, files in your library, and what you remember about the business.": "Chasse aux pépites. Passe en revue les données de l'activité que tu peux consulter : applis connectées (statistiques, Search Console, CRM, ventes, publicités, boîte mail, boutique), les sites et pages de l'utilisateur que tu connais, les fichiers de ta bibliothèque et ce dont tu te souviens sur l'activité.",
  "Look for rare, high-value opportunities: a qualified lead ready to buy, a search query or page with large traffic upside and weak competition, a sharp change in a key metric, a deal or saving far above normal, an untapped market signal.": "Cherche des occasions rares et de grande valeur : un prospect qualifié prêt à acheter, une recherche ou une page avec un gros potentiel de trafic et peu de concurrence, un changement net d'un chiffre clé, une affaire ou une économie bien au-dessus de la normale, un signal de marché inexploité.",
  "Compare with what you noted after earlier hunts ({mark}) so you judge what is really unusual for this business.": "Compare avec ce que tu as noté après les chasses précédentes ({mark}) pour juger ce qui est vraiment inhabituel pour cette activité.",
  "If you find a gem, call celebrate with the numbers, then explain it and suggest the next step. Save one short memory with today's key figures for the next hunt.": "Si tu trouves une pépite, appelle celebrate avec les chiffres, puis explique-la et propose la prochaine étape. Garde un court souvenir avec les chiffres clés du jour pour la prochaine chasse.",
  "If nothing stands out, do not invent anything: end with stay_quiet.": "Si rien ne ressort, n'invente rien : termine par stay_quiet.",
  "Gem hunt turned on: “{name}”, {when}. To change the time or stop it: the bot's settings → Routines.": "Chasse aux pépites activée : « {name} », {when}. Pour changer l'heure ou l'arrêter : réglages du bot → Routines.",
};

/** The gem hunt's instruction in the owner's language (tool names and the memory query stay as they are). */
export const gemHuntPrompt = (locale: Locale | string | undefined): string => LINES.map((l) => localizeVars(locale, l, GEM_FR, { mark: GEM_HUNT_MARK })).join("\n");

/** The chat line that says what was created, when it runs and where to change or stop it. */
export const gemHuntCreatedText = (locale: Locale | string | undefined, name: string, when: string): string =>
  localizeVars(locale, "Gem hunt turned on: “{name}”, {when}. To change the time or stop it: the bot's settings → Routines.", GEM_FR, { name, when });
