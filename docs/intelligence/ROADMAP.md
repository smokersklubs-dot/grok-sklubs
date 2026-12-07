# Feuille de route intelligence

Chaque lot part des écarts **mesurés** par I01, livre une PR sur sa propre branche, relève les seuils de
`server/test/eval-baseline.test.ts` et ne casse aucune fonction existante. Rien n'est fusionné dans `main` sans accord.

| Lot | Contenu | Écart mesuré visé | Critère de sortie |
|---|---|---|---|
| **I01** ✅ | Audit, documents, harnais 307 + 104 scénarios, seuils en CI | — | Ce dossier + PR brouillon |
| **I02** ✅ | **Filets de sécurité dans les 7 langues** : listes de mots es, de, it, pt, zh pour `sensitive`, `looksSecret`, `promises`, `claims`, `receipt`, `endcheck`, `grounding`, `messageeffort`, `looksLikeTask`, `difficultyOf` ; découpage du chinois sans espaces (citation, rappel) | 74 ratés hors ligne, dont vie privée et faux « fait » | ≥ 95 % par langue sur la suite hors ligne |
| **I03** | Première mesure réelle sur un bot de test (modèle gratuit + abonnement Claude), feuille Grok Bot remplie à la main sur 30 scénarios | Réel non mesuré | Rapport avec p50/p95, taux par domaine, coût relevé dans l'appli |
| **I04** | Routeur appris : choisir le modèle d'après les taux de réussite mesurés par domaine (pas seulement le prix) ; repli actuel inchangé | Auto par mots | Gain de réussite à coût égal sur la suite réelle |
| **I05** | Harnais dans l'appli pour voix (latence), multi-agent, proactivité, apprentissage | Domaines non couverts en réel | ≥ 20 scénarios par domaine |
| **I06** | Apprentissage relié au score : une leçon ou règle acceptée est suivie de sa mesure avant / après | Apprentissage non mesuré | Rapport hebdo avec effet mesuré |
| **I07** | Voix temps réel : mesure de latence, option temps réel d'un second fournisseur par API officielle si disponible | Latence non mesurée | p95 publié |

I02 livré le 07/12/2026 : 98,4 % sur 368 scénarios hors ligne, 100 % en es, de, it, pt, zh ([BENCHMARKS.md](BENCHMARKS.md) §2 bis). Suite recommandée : I03 (première mesure réelle).
