import { byLocale } from "./lang/index.js";
import type { Locale } from "./shared.js";

const aliases = {
  "guidelines-composants-web": "guides-composants-web",
  "lessons-mon-travail": "lecons-de-mon-travail",
} as const;

export const productionPhases = {
  direction: {
    skills: ["design-de-marque", "metier-du-design", "styles-de-base", "theme-factory", "canvas-design", "illustration-animee", "figure-explicative"],
    fr: "Fixe le public, la durée et les éléments de marque approuvés. Prépare une direction graphique et une carte par séquence, avec la voix et le texte à l’écran. Suppose le minimum et conserve les médias approuvés.",
    en: "Set the audience, duration and approved brand assets. Choose a visual direction and storyboard each sequence with narration and on-screen words. Keep the approved media.",
  },
  montage: {
    skills: ["montage-usine", "video-github", "frontend-design", "code-sobre"],
    fr: "Pour les séries de rushs, utilise video_studio_series et le guide montage-usine. Lis video-github pour la méthode de montage. Utilise la feuille de montage de production.md pour vérifier les timecodes de la séquence et les points d’entrée des rushs. Utilise le catalogue pour les sources et effets adaptés. Coupe au rythme mesuré si demandé. Corrige les zones de sécurité, le mixage et les fondus en prévisualisation.",
    en: "For footage series use video_studio_series with montage-usine. Read video-github for the editing method. Use the edit sheet in production.md to check sequence times and source in-points. Use the source and effects catalog. Cut to measured beats when requested. Review safe areas, sound mix and fades.",
  },
  validation: {
    skills: ["guides-composants-web", "accessibilite-mesuree", "testeur-de-site", "relecture-de-code"],
    fr: "Relis le début, le milieu, la fin et les raccords sur le fichier rendu. Contrôle les sous-titres, la voix, les fondus et la durée. Pour la page ou les commandes, vérifie le clavier, le mobile, les contrastes et les erreurs.",
    en: "Review the beginning, middle, end and cuts in the rendered file. Check captions, voice, fades and duration. For pages and controls, test keyboard, mobile, contrast and errors.",
  },
  livraison: {
    skills: ["pages-soignees", "modeles-de-pages", "seo-contenu", "seo-visibilite-ia", "seo-local", "lecons-de-mon-travail", "skill-distill"],
    fr: "Livre le MP4, la version éditable et les sous-titres disponibles. Si une page publique est demandée, adapte la présentation, la transcription et les informations locales au public. Archive les choix de production avec l’accord du propriétaire.",
    en: "Deliver the MP4, editable version and available caption tracks. If a public page is requested, tailor its presentation, transcript and any local information to the audience. Record production decisions with the owner's approval.",
  },
  integration: {
    skills: ["carte-du-depot", "installer-un-outil-cli", "petit-outil-cli"],
    fr: "Vérifie la source épinglée, la licence, les modèles, les services et le coût avant d’installer. Prépare un essai isolé, un contrôle du fichier exporté et un mode d’emploi réutilisable.",
    en: "Verify pinned sources, licence, models, services and costs before installing. Prepare an isolated run, an output check and reusable usage notes.",
  },
} as const;

type Phase = keyof typeof productionPhases;
const skillIds = new Set<string>(Object.values(productionPhases).flatMap(phase => phase.skills));

export function findProductionSkill(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const id = Object.hasOwn(aliases, value) ? aliases[value as keyof typeof aliases] : value;
  return skillIds.has(id) ? id : undefined;
}

export function productionGuidance(value: unknown, locale: Locale): string | undefined {
  if (typeof value !== "string" || !Object.hasOwn(productionPhases, value)) return undefined;
  const phase = productionPhases[value as Phase];
  const instruction = {
    fr: "Lis une compétence de cette liste avec video_workflow et skill_id.",
    en: "Use video_workflow with skill_id to read one of these skills.",
  };
  return [
    byLocale(locale, phase),
    ...phase.skills.map(id => "- " + id),
    byLocale(locale, instruction),
  ].join("\n");
}
