# Balayage ligne par ligne : AUDIT-ANATOMY (wheresryan22/anatomy)

Date : 30/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code d'anatomy n'a pas été ouvert : tout vient de `AUDIT-ANATOMY.md` et du code de Sklubot.

**Résumé.** Le tableau de comptes de l'audit annonce 10 PARTIEL et 19 MANQUANT ; les tableaux en contiennent **27** (11 PARTIEL, 16 MANQUANT). Je les ai relus un par un. Résultat : **18 FAIT, 6 PARTIEL, 3 MANQUE, 0 ÉCARTÉ**. Les 9 points de « À faire » et les 3 écarts sont couverts par ces lignes ; le point 8 (prévenir qu'une compétence importée de GitHub cite des fichiers absents) et le point 9 (WebGL dans les pages) sont faits.

En clair : la compétence « Figure explicative interactive » (`server/skills-library/figure-explicative`) reprend la méthode d'anatomy (l'objet est l'explication, taille annoncée, vérité d'abord, liste des pièces, cadre, mouvement calme, règles de métier) et fait récupérer le kit de dessin à une version figée sur l'ordinateur du bot, avec ses scripts de captures et de contrôle. Surtout, ce que l'audit jugeait le plus précieux pour tout Sklubot est fait : **chaque page publiée est regardée automatiquement** à 390 et 1280 px, avec les erreurs de la console, et renvoyée au bot (`server/src/pagecheck.ts`). Il reste : une règle générale « estimer et proposer plus petit » pour tous les gros travaux, des fiches imprimables plus riches, et choisir une licence quand on rend une page publique.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| A2 | Annoncer la taille d'un travail avant de commencer et proposer plus petit | Pour une figure : « Figure » par défaut, « plus grand » seulement avec l'accord du patron (`figure-explicative` § 1) ; plan à approuver avant une tâche longue (`plan_propose`, `server/src/agent/richquestion.ts`) | La règle générale « estimer, annoncer la durée, proposer une version plus petite » pour tous les gros travaux n'est pas dans « Méthode de travail » (`methode-de-travail/SKILL.fr.md` : rien sur l'estimation) | oui | S |
| A3 | Une première version visible tôt, puis approfondir ; dire si ça prend plus longtemps que prévu | « Aie tôt une page qui s'ouvre » (`figure-explicative` § 1) ; notice « semble bloqué » (`server/src/agent/watch.ts`) | Pas de « publie une première version privée tôt » dans `pages-soignees` ; le bot ne compare pas son avancement à une estimation | oui | S |
| A12 | Fiches A4 en PDF depuis la figure : affiche, dessin technique, explication détaillée | Version A4 imprimable de toute page publiée, avec bouton Imprimer (`server/src/pageextras.ts` `a4Html`, `server/src/pagea4.ts`) | Une seule forme (la page mise en A4) : pas d'affiche d'une page, de fiche technique avec nomenclature, ni d'explication en 2-4 pages | peu | M |
| A13 | Proposer les formats possibles quand le patron n'a rien choisi | Rien dans `figure-explicative` | Proposer « page, image seule, fiche à imprimer » avant de construire | peu | S |
| A14 | Dire où la figure vivra (page, SVG seul) | Page avec `page_publish` ; fichier avec `file_save` | La compétence ne prévoit que la page : pas de sortie « SVG seul » décrite (React reste non repris, ligne K3) | non | S |
| V9 | Vérifier qu'en mouvement réduit l'animation devient une image fixe | Le contrôle signale une animation sans règle `prefers-reduced-motion` dans le CSS (`pagecheck.ts`, règle `motion`) ; le kit le fait pour les figures | Le contrôle ne rend pas la page en mouvement réduit pour voir qu'elle s'arrête vraiment | peu | S |
| K5 | Un SVG seul, avec aperçu dans le fil | Envoi de fichier (`file_save`, `file_send`) | Aperçu d'un SVG dans le chat non trouvé (grep « svg » dans les aperçus de pièces jointes) | peu | S |
| K8 | Demandes types pour évaluer une compétence | Rien (grep « evals ») | Un jeu de demandes d'essai par compétence de la bibliothèque, pour mesurer sa qualité | non | M |
| P2 | Choisir une licence quand une page devient publique | Rien : la carte d'accord de publication ne parle pas de licence | Proposer « tous droits réservés / CC BY » au moment de rendre une page publique | peu | S |

## 2. Écarté exprès

Aucune ligne PARTIEL / MANQUANT n'est écartée (les lignes A11, V6, V10, K3 étaient déjà « NON REPRIS » dans l'audit).

## 3. Fait

- A1 l'objet est l'explication, A4 vérité d'abord, A5 liste des pièces, A6 géométrie une fois, A7 cadre « Fig 1 », A9 règles de métier → `server/skills-library/figure-explicative/SKILL.fr.md` § 3 (adaptée, MIT, `NOTICE`)
- A8 mouvement calme, clavier, arrêt hors écran, immobile en mouvement réduit → `figure-explicative` § 3.6, `regles-de-mise-en-page`
- A10 WebGL avec repli → `figure-explicative` § 3.6 ; contrôle WebGL des pages et message aux visiteurs sans WebGL (`server/src/pagewebgl.ts`)
- A15 clair et sombre livrés → `figure-explicative` § 3, `pages-soignees` § 3
- V1 capture téléphone + ordinateur + erreurs console renvoyées au bot → `server/src/pagecheck.ts` (`CHECK_SIZES` 390 / 1280), appelé par `page_publish` / `page_edit`, test `server/test/pagecheck.test.ts`
- V2 scénario en un appel et planche de captures → `element_batch` (`server/src/agent/tools-browserplus.ts`), planche-contact à plusieurs largeurs et à plusieurs instants (`server/src/contactsheet.ts`, test `server/test/page-qa-tools.test.ts`), scripts du kit
- V3 regarder chaque image et zoomer → `figure-explicative` § 4 ; l'image du contrôle revient au bot à chaque publication
- V4 audit géométrique, V5 contrôle des fins de traits → scripts du kit lancés sur l'ordinateur du bot (`figure-explicative` § 2 et § 4)
- K1 kit isométrique, K2 pièces de révolution, tuyaux, shaders → kit récupéré à la version `1482e846…` (`figure-explicative` § 2)
- K6 aperçu livré avec la figure → captures du contrôle automatique ; « donne le lien et deux captures » (`figure-explicative` § 5)
- K7 exemples de référence → `examples/` du kit, « ouvre l'exemple le plus proche » (`figure-explicative` § 2)
- (§ À faire 8) prévenir qu'une compétence importée cite des fichiers absents → `server/src/skillsgithub.ts` (en-tête, L26)

## 4. Doutes

- Les lignes V4, V5, K1, K2, K7 sont « FAIT » parce que la compétence fait **récupérer et lancer le kit d'origine** sur l'ordinateur du bot : cela ne marche que sur un bot qui a un ordinateur Linux avec accès à github.com. Je n'ai pas vérifié qu'un test lance ce clonage.
- Aperçu d'un SVG dans le chat : pas trouvé, mais je n'ai pas lu tout le code des aperçus de fichiers.
- Le tableau de comptes de l'audit (10 / 19) ne correspond pas à ses tableaux (11 / 16).
