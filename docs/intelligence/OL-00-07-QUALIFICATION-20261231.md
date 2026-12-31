# OL-00 / OL-01 / OL-07 — Comparaison de qualification (31 décembre 2026)

Base inspectée : 63fad3b2bbdd8d404c1f7f9fcaf7cb3510f27339. Lot indépendant, aucune modification des PR existantes ni activation.

Le centre d'évaluation existant `scripts/intelligence/benchmark.mjs` refuse les manifestes invalides/dupliqués ou vides. Son mode `compare baseline.json candidate.json` compare le même manifeste, garde les échecs et les omissions, expose les cas perdus/gagnés, interdit une conclusion de réduction des coûts si la qualité régresse ou si le coût n'est pas renseigné pour tous les cas. Le seuil expérimental reste 40 %. Ce comparateur ne change pas le routage, ne lance pas de modèles, ne certifie pas la provenance des résultats et ne vaut pas une qualification live.

Test exécuté localement sur les fichiers du candidat : `node --test scripts/intelligence/benchmark.test.mjs` (Node v24.24.0) : 10/10 réussis, aucun ignoré. Les réponses sont synthétiques, aucune nouvelle mission IA. Aucune CI distante déclenchée volontairement, aucun achat, aucune fusion, aucun déploiement. Reste notamment la campagne indépendante à 1 000 missions, l'intégration de résultats live et les contrats de publication API/SDK.
