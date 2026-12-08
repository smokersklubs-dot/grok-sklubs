/**
 * « Faits validés » and the claims check (facts.ts, factsroutes.ts, agent/facttools.ts, the chantier check
 * claims_supported): the texts the server writes for the owner. English is the key; French here; the other languages in
 * lang/<code>.ts (docs/LANGUES.md).
 */
export const FACTS_FR: Record<string, string> = {
  "Proposing a fact to validate": "Propose un fait à valider",
  "Checking claims": "Vérifie les allégations",
  "{bot} proposes a fact to validate: “{text}”": "{bot} propose un fait à valider : « {text} »",
  "this reply": "cette réponse",
  "Claims to check: {n}": "Allégations à vérifier : {n}",
  "Validated fact added: “{text}”": "Fait validé ajouté : « {text} »",
  "Fact validated: “{text}”": "Fait validé : « {text} »",
  "Fact retracted: “{text}”": "Fait retiré : « {text} »",
  "That fact does not exist.": "Ce fait n'existe pas.",
  "Write the fact in a few words (3 characters at least).": "Écris le fait en quelques mots (3 caractères au moins).",
  "Unknown kind of fact.": "Type de fait inconnu.",
  "The base already holds the most facts it can (500). Remove old ones first.": "La base contient déjà le maximum de faits (500). Supprime d'abord les anciens.",
  "Too many facts are already waiting for the owner. Ask them to sort the proposals first.": "Trop de faits attendent déjà une validation. Trie d'abord les propositions.",
  "checkClaims must be true or false.": "checkClaims doit valoir true ou false.",
  "action must be validate or dismiss.": "action doit valoir validate ou dismiss.",
  "That claim is not on the card.": "Cette allégation n'est pas sur la carte.",
  "There is no such card here.": "Il n'y a pas cette carte ici.",
  "This card was already answered.": "Cette carte a déjà eu sa réponse.",
};
