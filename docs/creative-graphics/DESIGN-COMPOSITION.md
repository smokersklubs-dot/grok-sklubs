# Design — Composition native des calques (candidat d'intégration)

Cette extension de `sklubs.graphic.v1` est additive : aucun ancien document n'est migré ni aplati.
Les calques, sources, recadrages, masques, textes, opacité, z-order et animations restent les mêmes.

## API native

Importer depuis `web/src/lib/creative-graphics/compose.ts` (réexport de `server/src/clientshared/graphiccompose.ts`).

- `expandGroupSelection(doc, page, ids)` : sélection de tous les membres du groupe, ordre de la page.
- `groupLayers(doc, page, ids, groupId, baseRevision?)` : groupe plat, pas de réordonnancement. Utiliser un identifiant neuf. Fusionne les groupes entièrement sélectionnés.
- `ungroupLayers(doc, page, ids, baseRevision?)` : supprime seulement les liens du groupe.
- `composeLayers(doc,page,ids,{kind:"align",axis:"x"|"y",edge:"start"|"center"|"end",relativeTo:"selection"|"page"},baseRevision?)`
- `composeLayers(doc,page,ids,{kind:"distribute",axis:"x"|"y"},baseRevision?)` : espaces égaux non négatifs entre les bords visuels, 3 objets/groupes au minimum. Les deux ancres extrêmes restent en place. Refus si la largeur disponible ne permet pas la distribution sans chevauchement.
- `composeLayers(doc,page,ids,{kind:"translate",dx,dy},baseRevision?)` : déplacement collectif sans transformation des rapports internes.

Rotation prise en compte autour de l'origine du calque ; ellipse suivant sa vraie boîte tournée. Le texte utilise son cadre déclaré (pas les glyphes dépendant de la police). Les ombres et le flou n'agrandissent pas les cadres d'alignement.

Une sélection de groupe est traitée comme un seul objet pour l'alignement et la distribution. Les opérations mutantes refusent tout le groupe si l'un de ses membres est verrouillé ou masqué ; elles ne déplacent pas silencieusement une partie seulement. Les groupes sont propres à une page. Un résultat inchangé rend le même document. Intégrer `if (next !== current) commit(history,next)` pour un seul annuler/rétablir, et conserver les contrôles de révision/copie existants.

## Styles natifs (à brancher au rendu Design)

- `Layer.groupId` est facultatif. Un identifiant de groupe n'est pas ajouté via une modification générique de calque ; les opérations ci-dessus gèrent les liens.
- `Layer.gradient` est facultatif sur rectangle/ellipse : `{angle:0,stops:[{offset:0,color:"#000000"},{offset:1,color:"#ffffff"}]}`. 2 à 8 arrêts strictement ordonnés, positions 0..1, couleurs hex valides ou palette CSS existante. Pas d'URL. Le `fill` solide reste présent ; sélectionner une couleur solide doit effacer `gradient`. Aucun dégradé texte/radial dans ce lot.
- `gradientPoints(layer, gradient, css)` renvoie `{start,end,colorStops}` : passer au shape Konva `fillPriority="linear-gradient"`, `fillLinearGradientStartPoint=start`, `fillLinearGradientEndPoint=end`, `fillLinearGradientColorStops=colorStops`. Pour une ellipse, l'origine locale est le centre. La fonction `css` existante doit résoudre les couleurs de la palette.
- `Layer.blendMode` facultatif : `source-over`, `multiply`, `screen`, `overlay`, `darken`, `lighten`. Passer au shape Konva `globalCompositeOperation`; par défaut `source-over`.

**Ne pas livrer la branche de modèle seule** : la sélection multi-calques, les contrôles, le rendu des styles et l'export réel doivent être branchés au même moteur Design. Vérifier également l'édition par un compagnon via les commandes existantes ; les nouvelles opérations ne sont pas déclarées nouvelles capacités d'agent automatique. Les groupes ne créent pas un sous-arbre Konva ou un raster, ce qui conserve les calques éditables et leur z-order.

## Preuves

7 tests locaux de composition (ancien document inchangé, validation de style, géométrie tournée, alignement, distribution, groupes, contraintes, gradients) et 8 anciens tests de recadrage réussis dans Node24. TypeScript strict des modules natifs réussi. Pas de navigateur/aperçu/export pixels validés dans ce lot ; CI et intégration du studio nécessaires.
