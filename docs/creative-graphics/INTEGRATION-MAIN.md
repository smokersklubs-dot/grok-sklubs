# Intégration de Canvix (CG01) sur `main`

Branche locale `integration/canvix-on-main` : `origin/main` (29db539c) + le travail CG01 de
`claude/cg01-design-studio-archive`. Rien n'est fusionné dans `main`, rien n'est déployé.

## Ce qui change

- **L'écran « Design » (`view === "design"`)** affiche maintenant le Design Studio Canvix
  (`web/src/components/DesignStudio.tsx`, éditeur Konva, document `sklubs.graphic.v1`) à la place du studio de `main`.
  Le lien `/?studio=design` et la section `design` de la galerie de développement ouvrent le même éditeur.
- **Compagnons** : quatre outils `design_list`, `design_read`, `design_create`, `design_edit`
  (`server/src/agent/design-studio-bot-tools.ts`) agissent directement sur les designs du compte, un design après
  l'autre (accord par design), par lots atomiques avec numéro de version attendu (409 si le design a changé).
- **Stockage** : table `graphic_docs` par compte (`server/src/graphicdocs.ts`, routes `/api/designs`,
  `server/src/graphicdocroutes.ts`). Les routes sont enregistrées dans `routes.ts`.
- **Magic Layers** : séparation locale en zones de couleur. Aucun pixel visible n'est perdu (les pixels d'opacité 1 à 15,
  bords adoucis et ombres, rejoignent la zone qu'ils touchent ; correction du 2026-12-16).
- **Licences** : page de licences des moteurs embarqués, `konva` et `react-konva` (MIT) ajoutés à `web/package.json`.
- **Traductions** : clés `cvx.*` (fr et en). Le préfixe `canvix.*` appartient déjà au Canvix V1 de l'Atelier, et
  `design.*` au studio de `main`.

## Ce qui n'est PAS touché

- Le studio de `main` (`web/src/components/design/*`, `server/src/design-*.ts`, routes `/api/design/*`, tables
  `design_docs`, `design_versions`…) reste dans le dépôt, avec ses données et ses tests. Il n'est plus monté dans
  l'interface. Aucune migration n'est supprimée ni renumérotée : Canvix crée ses tables lui-même.
- Le Canvix V1 de l'Atelier (`CanvixEditor.tsx`, `creative-graphics/project.ts`, `editor.ts`, `render.ts`) est inchangé.
- Les outils `design_list`, `design_read`, `design_propose` de `server/src/design-agent.ts` (studio de `main`, commit
  4d31e5ed) portent les mêmes noms que ceux de Canvix. Sur cette branche, le registre des outils
  (`server/src/agent/tools.ts`) enregistre ceux de Canvix à la place : les compagnons agissent sur les designs affichés
  par l'interface. Le code de `main` et ses tests restent en place, non enregistrés. Pour revenir en arrière, enregistrer
  `designTools` au lieu de `designStudioBotTools`.

## Revenir en arrière

Dans `web/src/App.tsx`, remettre `<DesignStudio />` (studio de `main`) dans la branche `view === "design"` et retirer
`CanvixStudio`. Les données de `main` n'ont pas bougé ; les designs Canvix restent dans `graphic_docs`.

## Ce que Canvix ne fait pas (par rapport au studio de `main`)

Un seul « page » par design (pas de pages multiples), pas de modèles, pas de charte de marque, pas de bibliothèque visuelle (une simple liste « Mes designs »),
pas de redimensionnement avec mise en page adaptée, pas d'effets ni d'animation, pas d'historique de versions côté
serveur (annuler/rétablir sur 100 étapes dans l'onglet ouvert seulement). `main` a une partie de ces fonctions (modèles,
charte, bibliothèque, versions) : elles ne sont plus accessibles depuis l'interface tant que le studio de `main` n'est
pas remonté.

## Vérifications faites sur cette branche

Voir le rapport de la session : `tsc` serveur et web, `check:size`, `check:i18n`, `check:palette`, `check:contrast`,
`check:bundle`, `check:docs`, build, tests CG01 (22), `graphic-docs` (13), `isolation` (21), `design-studio` et
`fin03-design-http` de `main` (9), e2e navigateur du studio (60/60), e2e à deux comptes avec compagnon (28/28).
