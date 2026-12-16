/**
 * Combine a subject and an intended outcome. Either cue alone is ambiguous.
 * Input is accent-folded, punctuation-separated and bounded before matching.
 * These rules only rank existing methods. They cannot grant tools or pass user text to the prompt.
 */
export const methodCues: [string, RegExp, RegExp][] = [
  ["video-github", /\b(captation|film\w*|footage|recording|extraits?|interview|rush\w*|video\w*)\b/, /\b(vertica\w*|coupe\w*|decoup\w*|monte\w*|seconde\w*|seconds?|shorts?|clips?|reels?|9 16|trim|cut)\b/],
  ["audio-ffmpeg", /\b(voix|parole|micro\w*|dialogue|voice\w*|audio|speech)\b/, /\b(bruit\w*|souffle|ventilateur|echo|parasite\w*|music\w*|musique|gain|noise|hiss|hum|inaudible)\b/],
  ["sous-titres", /\b(texte\w*|mots?|paroles?|lire|text|words?|read)\b/, /\b(synchron\w*|sans (le )?son|muet\w*|au rythme|muted|without sound|on screen)\b/],
  ["studio-animation", /\b(objet\w*|image\w*|personnage\w*|shape\w*|character\w*)\b/, /\b(bouge\w*|mouvement\w*|deplace\w*|animer|animate|motion|moves?)\b/],
  ["monter-un-devis", /\b(quantite\w*|unites?|prix|tarifs?|remises?|tva|unitaire\w*|units?|price\w*|discount\w*|vat)\b/, /\b(chiffr\w*|combien|revient|offre\w*|proposition\w*|devis|ht|ttc|quote\w*|total|how much)\b/],
  ["relancer-une-facture", /\b(clients?|factures?|reglement\w*|paiement\w*|customers?|invoice\w*|payment\w*)\b/, /\b(pas (encore )?pay\w*|impay\w*|retard|relanc\w*|rappel\w*|overdue|unpaid|not paid|remind\w*)\b/],
  ["stocks-et-reassort", /\b(reste\w*|disponibles?|reserves?|stock\w*|left|available|on hand)\b/, /\b(commander|racheter|approvision\w*|vend\w*|rupture|jours de vente|reorder\w*|sell|restock\w*|running out)\b/],
  ["compte-rendu-de-reunion", /\b(transcription\w*|transcript\w*|appel\w*|discussions?|enregistrement\w*|reunion\w*|calls?|meeting\w*)\b/, /\b(decisions?|actions?|echeances?|qui (fait|doit)|prochaines etapes|owners?|next steps|who will|follow up)\b/],
  ["tdd-et-debogage", /\b(bouton\w*|formulaire\w*|page\w*|ecran\w*|mise a jour|dernier\w* version|clic|button\w*|form\w*|update\w*|upgrade\w*)\b/, /\b(ne (repond|marche|fonctionne|charge|s ouvre) (plus|pas)|plant\w*|bloqu\w*|cass\w*|panne|crash\w*|broken|stopped working|unresponsive|fails?)\b/],
  ["relecture-de-code", /\b(pr|diff|commit\w*|merge request|pull request|correctif\w*|patch\w*)\b/, /\b(cass\w*|risque\w*|modification\w*|regression\w*|avant de fusionner|relis|review\w*|break\w*|changes?|risk\w*)\b/],
  ["nettoyer-des-donnees", /\b(lignes?|tableau\w*|colonne\w*|fichier\w*|contacts?|adresses?|rows?|sheets?|records?)\b/, /\b(plusieurs fois|en double|en triple|doublon\w*|uniques?|une seule|meme\w* lignes?|duplicat\w*|only one|dedup\w*)\b/],
  ["seo-methode-et-audit", /\b(google|bing|moteurs? de recherche|search engines?)\b/, /\b(pages?|site\w*|resultat\w*|position\w*|index\w*|visibilite|classement|ranking\w*|results?|traffic)\b/],
  ["passation-et-bilan", /\b(equipe\w*|collegue\w*|successeur\w*|relais|teams?|colleague\w*|handoff)\b/, /\b(reprend\w*|repris\w*|poursuiv\w*|transmet\w*|take over|pick up|continue)\b/],
  ["accessibilite-mesuree", /\b(page\w*|ecran\w*|interface\w*|site\w*|form\w*|screen\w*)\b/, /\b(clavier|lecteur d ecran|contraste\w*|daltonien\w*|screen reader|keyboard|low vision)\b/],
  ["calendrier-editorial", /\b(posts?|publication\w*|publier|contenu\w*|reseaux|social media)\b/, /\b(semaine\w*|mois|chaque jour|hebdomadaire\w*|mensuel\w*|daily|weeks?|months?|weekly|monthly)\b/],
  ["recherche-synthese", /\b(confirme\w*|verifi\w*|verify|cross check|fact check)\b/, /\b(preuves?|sources?|officiel\w*|fiabilite|exactitude|evidence|official|accuracy)\b/],
];

export function contextualMethods(key: string) {
  const request = key.replaceAll("-", " ");
  return new Set(methodCues.filter(([,a,b]) => a.test(request) && b.test(request)).map(([id]) => id));
}
