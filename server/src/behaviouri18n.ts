/** French of the server texts of « comportement, médias et voix Grok » (29/11/2026); other languages: lang/<code>.ts. */
export const BEHAVIOUR_FR: Record<string, string> = {
  // show_view: where a chart's numbers come from (agent/viewcard.ts).
  "Source: {source}": "Source : {source}",
  "Source: from memory (not checked)": "Source : de mémoire (non vérifié)",
  // Groups: an @name two members share (agent/team.ts, agent/roommentions.ts).
  "Two members of this group are called {name}: rename one of them so @{name} is clear. Nobody was woken by that name.": "Deux membres de ce groupe s'appellent {name} : renomme l'un d'eux pour que @{name} soit clair. Personne n'a été réveillé par ce nom.",
  "Two of these bots are called {name}: rename one of them first, so @{name} names only one.": "Deux de ces bots s'appellent {name} : renomme d'abord l'un d'eux, pour que @{name} n'en désigne qu'un.",
  // image_edit and the daily image cap (agent/tools-imageedit.ts, imagecap.ts).
  "Editing an image": "Retouche une image", "edit a picture": "retoucher une image", "daily limit": "limite du jour", "no edit": "pas de retouche",
  "Allow {bot} to edit a picture? It is billed by the picture service.": "Autoriser {bot} à retoucher une image ? C'est facturé par le service d'images.",
  // « Deuxième avis » (agent/secondopinion.ts).
  "Second opinion from {model}": "Deuxième avis de {model}", "Comparison: {verdict}": "Comparaison : {verdict}",
  "agrees": "d'accord", "partly agrees": "en partie d'accord", "disagrees": "pas d'accord",
  "no other model": "pas d'autre modèle", "second opinion: {model}": "deuxième avis : {model}", "Asking for a second opinion": "Demande un deuxième avis",
};
