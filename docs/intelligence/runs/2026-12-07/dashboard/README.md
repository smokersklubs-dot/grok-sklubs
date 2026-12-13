# Tableau de bord : captures de la vérification navigateur

Ces captures ont été produites par Chromium pendant le test du tableau de bord. Elles montrent le [premier rapport Codex réel en échec](../codex-file-create-2026-12-07-01.json), avant les transformations hostiles utilisées ensuite par le test.

- [Vue ordinateur](evaluation-actual-failure-desktop.png) : fenêtre 1280 × 1000, capture complète 1280 × 1604.
- [Vue mobile](evaluation-actual-failure-mobile.png) : fenêtre 390 × 844, capture complète 390 × 2107.

Le rapport affiche 0/1 mission réussie, un appel de transport en échec, zéro opération d'outil, une durée de 7,22 secondes et une consommation inconnue. La capture n'est ni une maquette, ni une illustration d'un succès de modèle.

Le [job de qualification 146712796727](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47843427510/job/146712796727) a réussi au commit `4bc341c302e8d8c1e6d36d5516649398fba734fc` : neuf tests du parcours Chromium/mémoire avec réponses simulées, puis un test navigateur du tableau de bord couvrant les deux formats, sans échec ni test ignoré.

Le test contrôle l'import du rapport réel, les valeurs inconnues, les diagnostics, le rejet des doublons, la remise à zéro, les JSON invalides, les conditions de comparaison, l'affichage inerte des contenus hostiles, l'absence de requêtes réseau lors de l'import, l'accessibilité et le débordement horizontal.

Provenance : [artefact GitHub 16070598409](https://github.com/smokersklubs-dot/grok-sklubs/actions/runs/47843427510/artifacts/16070598409). L'archive téléchargée a été vérifiée : SHA-256 `04d3d9ef3797c6534f9881b5c067f75426c87f7d539aa6bfb6ffa8c5b0022e35`, 604 818 octets. Les images conservées ici sont les octets originaux, sans retouche.
