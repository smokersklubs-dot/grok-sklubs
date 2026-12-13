# Feuille de route intelligence

Chaque lot part des écarts **mesurés** par I01, livre une PR sur sa propre branche, relève les seuils de
`server/test/eval-baseline.test.ts` et ne casse aucune fonction existante. Rien n'est fusionné dans `main` sans accord.

Reprise cognitive du 08/12/2026 : lire [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md) et
[BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md). Cette feuille garde sa numérotation historique. Ici **I02 signifie
« garde-fous multilingues »** ; le chantier initial « I02 — intelligence native Grok » demeure une intégration à qualifier.
L'ambition « I03 — Cognitive Engine Pro » couvre la mesure I03 et les améliorations I04–I07, pas seulement la construction
du laboratoire. La [correspondance du masterplan](MASTERPLAN.md#correspondance-des-intitulés) évite de confondre ces états.

| Lot | Contenu | État documentaire au 08/12/2026 | Critère de sortie |
|---|---|---|---|
| **I01** | Audit, documents, harnais initial 307 hors ligne + 104 scénarios réels, seuils en CI | Audit et harnais livrés ; portée statique et déterministe explicitée | Ce dossier + PR brouillon |
| **I02 multilingue** | **Filets de sécurité dans les 7 langues** : listes de mots es, de, it, pt, zh pour `sensitive`, `looksSecret`, `promises`, `claims`, `receipt`, `endcheck`, `grounding`, `messageeffort`, `looksLikeTask`, `difficultyOf` ; découpage du chinois sans espaces (citation, rappel) | Corrections livrées ; acceptation incomplète, anglais à 92,7 % dans le relevé du 07/12 | ≥ 95 % par langue sur la suite hors ligne |
| **I03 — mesure réelle** | Première campagne sur un bot de test (modèle gratuit + abonnement Claude autorisés), comportement sur plusieurs tours, feuille Grok Bot initiale sur 30 scénarios communs | Harnais et rapports présents ; aucun score réel de réussite ni comparaison produit établi par les preuves enregistrées | Rapport avec p50/p95, taux par domaine, provenance et coût connu ou explicitement inconnu ; critères de comportement vérifiés |
| **I04** | Routeur appris : choisir le modèle d'après les taux de réussite mesurés par domaine (pas seulement le prix) ; repli actuel inchangé | Choix actuel par heuristiques et prix ; succès réel par modèle non établi | Gain de réussite à coût égal sur la suite réelle |
| **I05** | Harnais dans l'appli pour voix (latence), multi-agent, proactivité, apprentissage et constance du comportement | Domaines non couverts intégralement en réel | ≥ 20 scénarios par domaine |
| **I06** | Apprentissage relié au score : une leçon ou règle acceptée est suivie de sa mesure avant / après | Mécanismes de leçons présents ; amélioration non mesurée | Rapport hebdo avec effet mesuré |
| **I07** | Voix temps réel : mesure de latence, option temps réel d'un second fournisseur par API officielle si disponible | Latence non mesurée dans les preuves du dossier | p95 publié |

Le [résultat I02 du 07/12/2026](../../server/eval/results/i02-2026-12-07.json) contient **362/368 (98,4 %)**,
100 % en es, de, it, pt, zh, 96,3 % en français et **92,7 % en anglais**. Les 61 cas de contrôle ajoutés ne constituent
pas un jeu tenu à l'écart des auteurs des corrections. Une relecture indépendante reste nécessaire.

`server/test/eval-baseline.test.ts` protège des **planchers par sonde**, pas le critère de 95 % par langue. La réussite
de ce test ne suffit donc pas à clôturer I02. Conserver le seuil annoncé et traiter ou expliquer les cas restants ;
ne pas le remplacer par la moyenne globale.

Les 30 scénarios de comparaison prévus en I03 amorcent une campagne : ils ne suffisent pas à déclarer la parité sur
toutes les briques. [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md) demande au moins **20 scénarios réels communs par
brique comparée**, avec résultats des deux produits, conditions et nombre d'essais affichés.

Priorité : réconcilier l'état des preuves, appliquer le [contrat de comportement](BEHAVIOR-CONTRACT.md), puis mesurer
et corriger les écarts dans le moteur existant. Les travaux d'infrastructure et de GPU ne font pas partie de cette reprise.
