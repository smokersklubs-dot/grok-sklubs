import { byLocale } from "./lang/index.js";
import type { Locale } from "./shared.js";

const aliases = {
  "guidelines-composants-web": "guides-composants-web",
  "lessons-mon-travail": "lecons-de-mon-travail",
} as const;

export const productionPhases = {
  direction: {
    skills: ["production-creative-verifiable", "design-de-marque", "metier-du-design", "styles-de-base", "theme-factory", "canvas-design", "illustration-animee", "figure-explicative"],
    fr: "Fixe le public, la durée et les éléments de marque approuvés. Prépare une direction graphique et une carte par séquence, avec la voix et le texte à l’écran. Suppose le minimum et conserve les médias approuvés.",
    en: "Set the audience, duration and approved brand assets. Choose a visual direction and storyboard each sequence with narration and on-screen words. Keep the approved media.",
  },
  montage: {
    skills: ["montage-video-mesure", "effets-visuels-proceduraux", "video-github", "frontend-design", "code-sobre"],
    fr: "Mesure le rush avec video_studio_media_inspect si nécessaire. Propose les coupes avec video_studio_review_silences, en protégeant les passages à garder ; fais valider les choix. Pour un rush continu, video_studio_prepare_cut_review sauvegarde les propositions dans le panneau de dérushage sans appliquer les coupes. Utilise video_studio_rank_highlights sur les sous-titres réels pour suggérer des passages à examiner. Pour plusieurs sources, utilise video_studio_assemble_sources. Pour des passages choisis par le propriétaire, video_studio_assemble_rush crée un montage privé avec pistes audio et vidéo appariées. Ouvre le montage éditable avec le rush et ses sous-titres réels. Utilise le catalogue pour les sources et effets adaptés. Pour une séquence de graphismes éditables, video_studio_compose_motion place les compositions en une seule version ; vérifie les images réelles avant livraison. Réutilise les graphismes autorisés entre projets privés avec video_studio_export_motion_pack et video_studio_import_motion_pack, sans transférer les médias ni exécuter de code tiers. Coupe au rythme mesuré si demandé. Corrige les zones de sécurité, le mixage et les fondus en prévisualisation.",
    en: "Inspect source media with video_studio_media_inspect if needed. Propose cuts with video_studio_review_silences, preserve protected intervals, and review the choices with the owner. For a continuous rush, video_studio_prepare_cut_review saves proposals for graphical approval without cutting. Use video_studio_rank_highlights on actual timed captions to suggest passages for review. For several sources use video_studio_assemble_sources. For owner-selected passages, video_studio_assemble_rush creates a private timeline with paired audio and video tracks. Open the editable timeline with the rush and its measured captions. Use the source and effects catalog. For a sequence of editable graphics, video_studio_compose_motion saves the compositions in one version; inspect real frames before delivery. Reuse authorized graphics across private projects with video_studio_export_motion_pack and video_studio_import_motion_pack, without transferring media or executing third-party code. Cut to measured beats when requested. Review safe areas, sound mix and fades.",
  },
  validation: {
    skills: ["production-creative-verifiable", "guides-composants-web", "accessibilite-mesuree", "testeur-de-site", "relecture-de-code"],
    fr: "Vérifie les métadonnées du MP4 livré avec video_studio_verify_export, le décodage avec video_studio_decode_export et la sonie avec video_studio_measure_loudness si le son doit être normalisé. Corrige seulement le défaut constaté dans une nouvelle version et contrôle le nouveau fichier. Relis le début, le milieu, la fin et les raccords sur le fichier rendu. Contrôle les sous-titres, la voix, les fondus et la durée. Pour la page ou les commandes, vérifie le clavier, le mobile, les contrastes et les erreurs.",
    en: "Verify the delivered MP4 metadata with video_studio_verify_export, decode with video_studio_decode_export, and loudness with video_studio_measure_loudness when required. Correct only the measured defect in a new revision and check the new output. Review the beginning, middle, end and cuts in the rendered file. Check captions, voice, fades and duration. For pages and controls, test keyboard, mobile, contrast and errors.",
  },
  livraison: {
    skills: ["pages-soignees", "modeles-de-pages", "seo-contenu", "seo-visibilite-ia", "seo-local", "lecons-de-mon-travail"],
    fr: "Livre le MP4, la version éditable et les sous-titres disponibles. Si une page publique est demandée, adapte la présentation, la transcription et les informations locales au public. Archive les choix de production avec l’accord du propriétaire.",
    en: "Deliver the MP4, editable version and available caption tracks. If a public page is requested, tailor its presentation, transcript and any local information to the audience. Record production decisions with the owner's approval.",
  },
  integration: {
    skills: ["production-creative-verifiable", "carte-du-depot", "installer-un-outil-cli", "petit-outil-cli"],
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
