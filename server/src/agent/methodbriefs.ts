/**
 * Short, actionable decision rules for small context windows. Each key names a shipped skill.
 * Only these reviewed instructions and the installed manuals are eligible for automatic recall.
 */
export const briefs: Record<string, { keywords: string; fr: string; en: string }> = {
  "video-github": {
    keywords: "montage monteur rush rushes découpage reel reels tiktok mp4 timeline clip clips shorts editing video edit",
    fr: "Garde l’ordre indiqué. Note le point d’entrée et la sortie source (entrée + durée). Sur la timeline sans transition, cumule les durées depuis zéro. Vérifie les raccords sur les deux images voisines. Sépare voix et musique, cale les sous-titres après les coupes, puis décode le MP4 jusqu’à la fin et livre aussi le projet éditable.",
    en: "Keep the specified order. Source out = in-point + duration. For straight cuts, accumulate durations from zero on the timeline. Inspect both frames around each cut. Separate dialogue and music, time captions after cutting, then decode the entire MP4 and deliver the editable project too.",
  },
  "audio-ffmpeg": {
    keywords: "audio mix mixage voix musique volume souffle microphone ffmpeg sound loudness dialogue ducking",
    fr: "Écoute la voix seule puis avec le fond. Réduis la musique sous les mots masqués. Contrôle les crêtes, les fondus et la dernière syllabe sur le fichier exporté.",
    en: "Listen to the voice alone and in the mix. Duck music under masked words. Check peaks, fades and the last syllable in the export.",
  },
  "sous-titres": {
    keywords: "srt vtt sous-titres sous-titrage sous-titrer subtitles captions transcription",
    fr: "Aligne les repères sur la parole du montage final. Coupe aux groupes de sens, vérifie les chevauchements et lis le résultat au format de diffusion.",
    en: "Time cues to speech in the final edit. Split on phrases, check for overlapping cues and watch at delivery size.",
  },
  "studio-animation": {
    keywords: "animation animer motion keyframes easing animated",
    fr: "Fixe les poses clés et la trajectoire, puis ajuste l’accélération. Compare le départ, les transitions et la dernière image au rythme demandé.",
    en: "Set key poses and trajectories before tuning easing. Check the first frame, transitions and final pose against the requested timing.",
  },
  "tdd-et-debogage": {
    keywords: "bug débogage debugger erreur exception panne crash régression reproduire debug failing regression",
    fr: "Reproduis le défaut par le parcours réel. Isole la cause avec un cas qui échoue, applique une correction ciblée, puis rejoue ce cas et les parcours voisins.",
    en: "Reproduce the fault through the real entry point. Isolate it with a failing case, apply a targeted fix, then rerun the case and adjacent flows.",
  },
  "relecture-de-code": {
    keywords: "github diff pull-request revue relecture review patch",
    fr: "Compare la branche à sa base commune. Relie chaque problème à un scénario reproductible et à la ligne modifiée. Vérifie la régression sur le correctif.",
    en: "Diff against the merge base. Connect each finding to a reproducible case and changed line. Verify the regression on the patch.",
  },
  "carte-du-depot": {
    keywords: "dépôt repository codebase architecture cartographie",
    fr: "Pars du point d’entrée, suis un cas réel jusqu’aux données et retrouve ses tests. Cite les fichiers qui justifient chaque lien.",
    en: "Trace a real request from its entry point to storage and tests. Cite the files supporting each link.",
  },
  "frontend-design": {
    keywords: "interface frontend refonte maquette landing dashboard responsive UI",
    fr: "Pars de l’action principale et des données réelles. Prévois chargement, erreur et état vide. Vérifie le parcours au clavier, sur mobile et sur grand écran.",
    en: "Start from the primary action and real content. Include loading, error and empty states. Verify keyboard, mobile and desktop use.",
  },
  "seo-methode-et-audit": {
    keywords: "seo référencement indexation sitemap crawl serp",
    fr: "Vérifie les pages accessibles, les codes HTTP, les canoniques et les intentions de recherche. Classe les problèmes par impact et donne un contrôle après correction.",
    en: "Check accessible pages, HTTP responses, canonical URLs and search intent. Rank findings by impact and specify a retest.",
  },
  "nettoyer-des-donnees": {
    keywords: "csv xlsx excel tableur doublons dédoublonner spreadsheet duplicates",
    fr: "Conserve la source. Vérifie les types, les valeurs manquantes et la clé de dédoublonnage. Réconcilie les lignes et les totaux avant et après transformation.",
    en: "Preserve the source. Check types, missing values and the deduplication key. Reconcile row counts and totals before and after the change.",
  },
  "monter-un-devis": {
    keywords: "devis chiffrage deviser quotation estimate",
    fr: "Calcule chaque ligne HT nette = quantité × prix unitaire HT × (1 − taux de remise). Additionne uniquement les lignes nettes et le port HT pour le total HT. Par taux, TVA = base taxable nette × taux. TTC = total HT + TVA. Vérifie le calcul et indique les prix manquants.",
    en: "Each net line = quantity × unit price excluding tax × (1 − discount rate). Add only net lines and net shipping. For each tax rate compute tax on its discounted taxable base. Gross = net + taxes. Recheck totals and flag missing prices.",
  },
  "compte-rendu-de-reunion": {
    keywords: "réunion procès-verbal meeting minutes",
    fr: "Distingue les décisions, sujets ouverts et actions. Pour chaque action, retrouve le responsable et l’échéance dans la source et signale les informations manquantes.",
    en: "Separate decisions, open questions and actions. Trace owners and deadlines to the source and flag gaps.",
  },
  "presentations": {
    keywords: "diapositives slides powerpoint pptx présentation pitch deck",
    fr: "Construis chaque diapositive autour d’une conclusion et d’une preuve. Vérifie titres, recadrages, sources et lisibilité dans le fichier rendu.",
    en: "Build each slide around a conclusion and supporting evidence. Inspect titles, crops, sources and legibility in the rendered file.",
  },
  "etude-de-marche": {
    keywords: "concurrents concurrence marché benchmark compétiteurs competitors market",
    fr: "Compare les mêmes usages, périodes et unités. Rattache chaque chiffre à une source datée. Distingue les mesures des estimations et explicite ce qui ferait changer la décision.",
    en: "Use comparable use cases, time periods and units. Tie figures to dated sources, distinguish measurements from estimates and identify what could change the decision.",
  },
  "brouillon-email": {
    keywords: "email courriel mail e-mail rédige draft",
    fr: "Adapte l’ouverture au destinataire, donne le contexte indispensable et termine par la décision ou l’action attendue. Vérifie noms, dates et pièces jointes.",
    en: "Address the recipient directly, give the necessary context and close with the decision or action needed. Check names, dates and attachments.",
  },
  "expliquer-avec-un-graphique": {
    keywords: "ventes chiffre statistiques diagramme graphique courbe graphe sales chart plot revenue",
    fr: "Précise la période, l’unité et les exclusions. Rapproche les totaux de la source, choisis une échelle lisible et explique ce que les chiffres permettent de conclure.",
    en: "Define period, unit and exclusions. Reconcile totals with the source, choose readable scales and state what the figures support.",
  },
  "design-de-marque": {
    keywords: "logo identité charte branding brand logotype",
    fr: "Repars des références approuvées, fixe silhouette, couleurs et typographie. Vérifie la reconnaissance en petit format, sur fond clair et sur fond sombre.",
    en: "Start from approved references and fix silhouette, palette and typography. Check recognition at small sizes on light and dark backgrounds.",
  },
  "explique-simplement": {
    keywords: "résumé résumer synthétise synthèse résume simplifie summarize summary explain",
    fr: "Commence par le résultat utile au lecteur. Rattache les points décisifs aux passages d’origine et conserve les conditions et incertitudes importantes.",
    en: "Lead with the result the reader needs. Trace key points to source passages and retain material conditions and uncertainties.",
  },
  "code-sobre": {
    keywords: "logiciel implémente implémenter programme développer programmer application app coding implement refactor",
    fr: "Repère les conventions du projet et le parcours à modifier. Réutilise les composants disponibles, traite les erreurs et vérifie le changement par le point d’entrée habituel.",
    en: "Identify project conventions and the affected flow. Reuse existing components, handle errors and verify through the normal entry point.",
  },
  "prospecter-sans-spammer": {
    keywords: "prospection prospects prospecter outreach",
    fr: "Définis le profil recherché. Pour chaque prospect, vérifie la source et le motif concret de contact. Prépare une approche personnalisée à relire.",
    en: "Define the audience. Verify a source and a concrete reason for contacting each prospect. Prepare personalised drafts for review.",
  },
  "skill-distill": {
    keywords: "distillation distill apprentissage méthodes transfert savoir-faire",
    fr: "Isole les choix qui ont changé le résultat. Généralise les étapes puis rejoue la méthode sur trois exemples indépendants. Consigne les écarts et garde les sources privées.",
    en: "Identify decisions that changed the result. Generalise the steps and replay them on three independent examples. Record differences and keep source data private.",
  },
};

/** Text-only runtimes cannot follow tool references. Keep the actual procedure. */
export function textMethodBrief(brief: string) {
  return brief.replace(/^(?:skill_read|guide_read) [^\n]+? — /gm, "");
}
