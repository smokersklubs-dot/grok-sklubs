# Centre d'évaluation (I01)

Harnais reproductible du moteur cognitif. Méthode, résultats et limites : [docs/intelligence/BENCHMARKS.md](../../docs/intelligence/BENCHMARKS.md).

Reprise cognitive : [CLAUDE-START-HERE.md](../../docs/intelligence/CLAUDE-START-HERE.md) et
[BEHAVIOR-CONTRACT.md](../../docs/intelligence/BEHAVIOR-CONTRACT.md). Le harnais distingue fonctions déterministes,
scénarios prêts à lancer et résultats réellement mesurés ; il ne fournit pas un score global d'intelligence.

| Commande | Effet |
|---|---|
| `npm run eval` | Suite hors ligne (368 scénarios après I02, dont les 307 initiaux ; fonctions réelles du moteur, sans modèle ni réseau) |
| `npm run eval -- --failures` | Liste des scénarios ratés |
| `npm run eval -- --json resultat.json` | Résultat complet en JSON |
| `SKLUBOT_EVAL_URL=… SKLUBOT_EVAL_KEY=… npm run eval -- --live` | Lance les 104 scénarios sur un vrai bot de test, par son API ; leur présence seule ne signifie pas qu'ils ont été exécutés |
| `npm run eval -- --export-grok grok.csv` | Exporte les consignes pour une comparaison manuelle avec Grok Bot ; ne produit aucun résultat de comparaison |
| `npm run eval -- --save` | Garde la mesure dans `results/run-<date>-<commit>.json` et ajoute une ligne à `results/history.json` (jamais d'écrasement) |
| `npm run eval -- --history` | Score de chaque mesure gardée, version par version (« non mesuré » reste écrit tel quel) |
| `npm run eval -- --compare a.json b.json` | Écart par sonde, scénarios corrigés et cassés entre deux mesures |
| `… --live --repeat 3` | Rejoue chaque scénario réel 3 fois ; « stable » = réussi à chaque essai (une seule réussite ne prouve rien) |
| `npm run eval -- --import-grok grok.csv --against run.json` | Feuille Grok Bot remplie à la main, côte à côte avec une mesure réelle de SKLUBOT ; une case vide reste « non noté » |

- `probes.ts` : une sonde par fonction déterministe testée.
- `live.ts` : client de l'API du bot et vérifications des réponses.
- `scenarios/offline/*.json`, `scenarios/live/*.json` : les scénarios. Les attentes initiales précèdent la première mesure ; les 61 contrôles I02 ont été ajoutés après les corrections et ne constituent pas un jeu à l'aveugle.
- `results/` : référentiels mesurés.
- Non-régression : `server/test/eval-baseline.test.ts` (seuils par sonde).

## Référentiels historiques et acceptation

Les fichiers `results/baseline-2026-12-07.json` et `results/i02-2026-12-07.json` conservent respectivement **233/307**
et **362/368** réussites hors ligne. Leur champ `live.measured` vaut `false` : aucune qualité de modèle réel ne doit
être déduite de ces chiffres. Une nouvelle exécution conserve son propre résultat, sa date et son commit.

I02 désigne ici les **garde-fous multilingues**, pas l'intégralité du chantier historique « intelligence native Grok ».
La moyenne de 98,4 % ne satisfait pas tous les critères : **l'anglais reste à 38/41, soit 92,7 %, sous la cible de 95 %
par langue**. Les planchers par sonde du test de non-régression ne vérifient pas ce critère par langue.

Le banc de `scripts/intelligence` est distinct : ses 300 cas textuels, ses missions et son vérificateur ont une portée
décrite dans [EVALUATION-CENTER.md](../../docs/intelligence/EVALUATION-CENTER.md). Ne pas additionner les résultats des
deux harnais comme des missions indépendantes ni les assimiler à une comparaison avec Grok Bot. Le [contrat de
comportement](../../docs/intelligence/BEHAVIOR-CONTRACT.md) précise les scénarios complémentaires attendus.
