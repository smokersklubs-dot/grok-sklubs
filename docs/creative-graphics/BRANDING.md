> Note 2026-12-14 : l'éditeur Konva décrit ici n'est pas intégré à `main` (voir « Décision d'intégration » dans LICENSE-AUDIT.md). Ce document reste l'historique de CG01.

# Marque de l'éditeur graphique (CG01 / #192) — exigence du propriétaire

« L'outil doit être à mon nom et à mon code couleur. »

## Nom
- Tout texte visible s'appelle **SKLUBS** (nom proposé : « Design Studio SKLUBS ») : logo, titre d'onglet,
  en-tête, accueil, écran de chargement, exports, e-mails, métadonnées de partage.
- « Canvix » n'apparaît plus à l'écran, ni dans les fichiers exportés. Il subsiste uniquement là où la licence
  MIT l'impose : `LICENSE`, `PROVENANCE.md`, page « Licences / attributions ».

## Couleurs
- Uniquement les jetons de `web/src/styles/tokens.css` (DA des compagnons, `docs/DESIGN.md`) : encre/action
  bleu nuit `#1b2f5c`, neutres blanc perle `#f7f4f0` (clair) et charbon `#121115` (sombre), couleurs `--bot-*`.
- Remplacer le dégradé cyan→violet et le violet de la barre supérieure d'upstream (teintes qu'aucun compagnon
  ne porte, interdites par `docs/DESIGN.md`).
- Aucune couleur en dur ; thèmes clair et sombre à égalité ; vérifié à 390 px.

## Vérification (avant de déclarer fait)
- Capture desktop + 390 px, clair et sombre, de l'éditeur et de l'accueil.
- Recherche de la chaîne « canvix » dans le rendu et les exports : zéro occurrence hors attributions.

Statut : **exigence enregistrée, non implémentée** (aucun éditeur n'est encore raccordé au shell SKLUBOT).
