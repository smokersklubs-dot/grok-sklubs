# Centre d'évaluation (I01)

Harnais reproductible du moteur cognitif. Méthode, résultats et limites : [docs/intelligence/BENCHMARKS.md](../../docs/intelligence/BENCHMARKS.md).

| Commande | Effet |
|---|---|
| `npm run eval` | Suite hors ligne (307 scénarios, fonctions réelles du moteur, sans modèle ni réseau) |
| `npm run eval -- --failures` | Liste des scénarios ratés |
| `npm run eval -- --json resultat.json` | Résultat complet en JSON |
| `SKLUBOT_EVAL_URL=… SKLUBOT_EVAL_KEY=… npm run eval -- --live` | Suite réelle (104 scénarios) sur un bot de test, par l'API du bot |
| `npm run eval -- --export-grok grok.csv` | Feuille pour comparer à la main avec Grok Bot |

- `probes.ts` : une sonde par fonction déterministe testée.
- `live.ts` : client de l'API du bot et vérifications des réponses.
- `scenarios/offline/*.json`, `scenarios/live/*.json` : les scénarios (attentes écrites avant la mesure).
- `results/` : référentiels mesurés.
- Non-régression : `server/test/eval-baseline.test.ts` (seuils par sonde).
