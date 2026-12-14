# Audit de licences — Canvix d0c249a (CG01 / #192)

Exigence du propriétaire : aucun problème de licence, tout doit lui appartenir. Audit partiel, non juridique.

## Constats (dépendances de production, lues dans node_modules)
- Canvix lui-même : **MIT** (© 2026 Ashiq Hussain Mir). Usage commercial, modification, changement de nom
  et vente autorisés ; **obligation de conserver l'avis de copyright et le texte MIT** dans les copies
  substantielles. On ne peut pas retirer cet avis ; on possède nos modifications et notre code, pas le code d'origine.
- 18 dépendances MIT, 5 Apache-2.0, 2 ISC : compatibles avec un produit fermé (garder les avis).
- **`@imgly/background-removal` 1.7.0 : AGPL-3.0 → RISQUE.** Un produit fermé/SaaS qui l'embarque devrait
  publier son code source. À **exclure** (fonction « supprimer l'arrière-plan » désactivée) ou à remplacer
  par une solution sous licence compatible/commerciale. Décision et éventuel coût : au propriétaire.

## Non encore audité (à faire avant toute qualification commerciale)
- Provenance et droits de `public/photos`, `public/sfx`, `public/plugins`, des 366 modèles et de leurs polices
  (Google Fonts : OFL/Apache à vérifier police par police), icônes, illustrations, stickers.
- Licences des dépendances transitives et de développement ; modèles IA téléchargés à l'exécution.

## Options pour « tout à moi »
1. **MIT + avis conservé (recommandé, rapide)** : l'outil est entièrement rebrandé SKLUBS ; le seul élément
   qui ne nous appartient pas est l'avis de copyright amont, dans une page « Licences ».
2. **Réécriture propre (clean-room)** : seule voie vers une propriété complète du code ; longue et coûteuse,
   et le dépôt a déjà importé du code MIT (`vendor/canvix/snap.ts`).
Dans les deux cas : supprimer ou remplacer la dépendance AGPL et ne livrer que des assets dont les droits sont prouvés.

## Suite — voie 1 engagée (2026-12-13)
- **Fait et vérifié :** `@imgly/background-removal` (AGPL) retiré de Canvix d0c249a :
  `patches/canvix/0001-remove-agpl-background-removal.patch` (code, `package.json`, lockfile).
  Après patch : `tsc --noEmit` sans erreur, 142 fichiers / 1965 tests amont passés, plus aucune occurrence « imgly » dans le lockfile.
  Effet : la découpe d'arrière-plan sur l'appareil est désactivée (erreur claire) ; seul le moteur fournisseur reste.
  Le patch n'est pas encore appliqué dans `web/` (aucun éditeur raccordé).
- **Assets, d'après la documentation amont, NON vérifié par nous :**
  - icônes : lucide, ISC (OK, avis à conserver) ;
  - 48 illustrations et 16 sons : générés par script en interne, annoncés CC0/clean-room ;
  - 42 photos « libres de droits » : **générées par IA** — statut de droit d'auteur incertain, à remplacer ou retirer pour la V1 ;
  - 366 modèles et 369 polices Google : droits modèle par modèle et police par police à contrôler (OFL/Apache).

## Suite — page « Licences » (2026-12-13)
- **Fait et testé hors ligne + navigateur :** page « Licences » dans le Design Studio (lien en pied d'éditeur) : propriétaire SKLUBS,
  avis et texte MIT complets de Canvix (fonctions d'aimantation reprises), Konva et react-konva. Textes verbatim dans
  `web/src/lib/creative-graphics/vendor/{canvix,konva,react-konva}/LICENSE`. Test `web/scripts/cg01-licences.test.mjs` (4) :
  textes + titulaires de copyright présents, moteurs installés en MIT, aucune licence GPL parmi les dépendances **directes** du web.
- **Toujours NON fait :** dépendances transitives, retrait/remplacement des 42 photos générées par IA, droits des modèles et polices.
  Les polices et images de l'éditeur SKLUBS ne sont pas encore auditées : la page le dit, elle ne les déclare pas libres.
- Ce n'est pas un avis juridique.

## Décision d'intégration (2026-12-14)
`main` contient déjà un Design Studio d'origine (FIN03, `web/src/components/design/*`, routes `/design/*`). Le second éditeur
(Konva, `sklubs.graphic.v1`) construit pendant CG01 **n'est pas intégré** : il resterait un chantier concurrent.
Seul est porté sur le studio de `main` : **Magic Layers** (séparation locale par zones de couleur, code SKLUBS, aucun
composant Canvix). Conséquence licences : le studio de `main` n'embarque aucun code de Canvix, de Konva ni de react-konva ;
aucun avis MIT supplémentaire n'est donc dû pour ce qui est intégré. Si du code de Canvix est ajouté plus tard, l'avis MIT
(`LICENSE` amont) devra l'accompagner et figurer dans la page des licences/attributions du studio.
Le patch `patches/canvix/0001-remove-agpl-background-removal.patch` reste valable pour toute reprise ultérieure de Canvix.
Les deux dépôts d'assets (42 photos générées par IA, 366 modèles, polices) ne sont pas dans `main` : à auditer avant tout import.
