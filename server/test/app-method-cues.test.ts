import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "method-cues-"));
process.env.DB_PATH = ":memory:";
process.env.SESSION_SECRET = "test-shared-method-cues-in-isolation";
process.env.DEFAULT_MODEL = "demo";
process.env.NO_SCHEDULER = "1";
const { contextualMethods, methodCues } = await import("../src/agent/methodcues.js");
const { rankMethods } = await import("../src/agent/appmethods.js");
const { guideKey } = await import("../src/agent/workmethods.js");
const { libraryEntries } = await import("../src/skillslibrary.js");
const { findGuide } = await import("../src/agent/guides.js");

test("all cue pairs refer to shipped methods and require context", () => {
  const keys = new Set(libraryEntries().map(e => e.id));
  for (const [id] of methodCues) assert.ok(keys.has(id) || findGuide(id), id);
  for (const text of ["Le client est là", "A team", "un tableau", "la mise à jour", "Ma nouvelle caméra", "le bouton", "c’est payé"]) {
    assert.equal(contextualMethods(guideKey(text)).size, 0, text);
  }
  assert.equal(rankMethods("Bonjour")[0], undefined);
});

test("explicit tasks and descriptions of outcomes select the intended method", () => {
  const examples = [
    ["video-github", "Monte deux rushs pour un Reel vertical avec un titre et des sous-titres."],
    ["video-github", "Fais le montage de ma vidéo au format 9:16."],
    ["audio-ffmpeg", "Comment corriger le volume et nettoyer le souffle de la voix ?"],
    ["sous-titres", "Cale mes sous-titres sur la piste finale et exporte en srt."],
    ["studio-animation", "Anime les images clés avec un easing plus doux."],
    ["monter-un-devis", "Prépare un devis pour ces produits avec la TVA et une remise."],
    ["relancer-une-facture", "Rédige une relance pour la facture impayée."],
    ["relecture-de-code", "Relis cette pull request GitHub et liste les erreurs critiques."],
    ["tdd-et-debogage", "Débogage de ma régression dans le formulaire."],
    ["publier-une-appli", "Vérifie le déploiement de cette nouvelle version."],
    ["carte-du-depot", "Retrouve dans le dépôt où se fait le routage."],
    ["accessibilite-mesuree", "Vérifie l’accessibilité de cette page au clavier."],
    ["seo-methode-et-audit", "Audit référencement de la boutique."],
    ["seo-donnees-structurees", "Vérifie mon JSON-LD et le balisage de cette fiche produit."],
    ["recherche-synthese", "Cherche des sources officielles pour vérifier ce rapport."],
    ["nettoyer-des-donnees", "Nettoie ce CSV et rapproche les doublons."],
    ["calendrier-editorial", "Prépare mon calendrier éditorial pour janvier."],
    ["stocks-et-reassort", "Analyse mes stocks et calcule le réassort."],
    ["compte-rendu-de-reunion", "Fais le compte rendu de ma réunion avec les décisions."],
    ["presentations", "Prépare une présentation PowerPoint de dix diapositives."],
    ["questionnaire-a-envoyer", "Prépare un questionnaire de satisfaction."],
    ["retouche-d-images", "Je veux recadrer une photo et faire un détourage."],
    ["design-de-marque", "Propose un logo pour la marque."],
    ["livres-numeriques", "Prépare mon livre au format EPUB pour une liseuse."],
    ["fiche-de-poste", "Crée une fiche de poste pour un commercial."],
    ["diagrammes", "Dessine le diagramme en Mermaid."],
    ["testeur-de-site", "Teste la navigation sur mobile avec Playwright."],
    ["veille-concurrentielle", "Prépare une veille concurrentielle sur les prix publics."],
    ["comparer-a-et-b", "Compare les offres A et B à conditions égales."],
    ["passation-et-bilan", "Prépare une passation avec le dernier état vérifié."],
    ["verifier-avant-de-livrer", "Vérifie les critères de recette avant de livrer."],
    ["carte-du-tableau-de-bord", "Prépare mes KPI et indicateurs du tableau de bord."],
    ["video-github", "Transforme la captation du concert en trois formats verticaux courts de quinze secondes."],
    ["audio-ffmpeg", "On entend le ventilateur derrière la personne qui parle, rends sa voix claire."],
    ["monter-un-devis", "Un client veut 2 000 unités avec remise de 5 % et livraison. Prépare une proposition chiffrée hors taxes."],
    ["compte-rendu-de-reunion", "Lis cette transcription, résume les décisions et qui doit faire quoi avant vendredi."],
    ["tdd-et-debogage", "Le bouton de paiement ne répond plus depuis la mise à jour. Cherche la cause."],
    ["relecture-de-code", "Dis-moi si les modifications de cette PR risquent de casser la connexion."],
    ["stocks-et-reassort", "Il me reste 14 articles et j’en vends 3 par jour. Quand dois-je commander ?"],
    ["sous-titres", "Ajoute du texte synchronisé à ce que je dis pour qu’on puisse regarder sans le son."],
    ["nettoyer-des-donnees", "Il y a plusieurs fois les mêmes lignes dans mon tableau de contacts. Garde une seule entrée par adresse."],
    ["seo-methode-et-audit", "Pourquoi Google ne montre plus nos pages ?"],
    ["passation-et-bilan", "L’autre équipe doit reprendre demain. Donne-leur les fichiers et ce que tu as déjà vérifié."],
    ["relancer-une-facture", "Le client n’a toujours pas payé, prépare un rappel poli."],
    ["relecture-de-code", "Will this patch break the billing flow?"],
    ["relancer-une-facture", "A customer is overdue. Please remind them politely."],
    ["tdd-et-debogage", "After the update the submit button stopped working."],
    ["video-github", "Turning this footage into three vertical clips."],
    ["passation-et-bilan", "My new team will take over next week, write up the current state."],
    ["calendrier-editorial", "On va publier deux posts par semaine, propose une organisation."],
    ["sous-titres", "Je dois pouvoir lire les paroles sans le son."],
    ["seo-methode-et-audit", "Le trafic de mon site depuis Bing a chuté."],
    ["monter-un-devis", "Quel est le total pour ces tarifs unitaires ?"],
    ["compte-rendu-de-reunion", "Here is the call transcript. Which actions did we agree on?"],
  ];
  for (const [method, request] of examples) assert.equal(rankMethods(request)[0]?.entry.id, method, request);
});
