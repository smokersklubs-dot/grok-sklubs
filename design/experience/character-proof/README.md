# Planche des vrais personnages Sklubot

`index.html` est autonome : styles, jetons et SVG sont intégrés. Il ne charge aucun script, police, image ou service externe. Il peut être ouvert comme fichier statique ou publié par l’aperçu du dossier de conception.

## Contenu

- Trois familles, Mascotte / Points / Muse, à 24, 40 et 80 px, sur clair et sombre.
- Trois configurations existantes de Juno, aux mêmes tailles et dans les deux thèmes : inscription, promotion et fixture du centre de commande.
- 36 rendus au total, tous dans l’état `idle`.
- Animations et transitions explicitement arrêtées. Le SSR n’exécute pas les effets de suivi du pointeur, clignement et audio. La planche ne valide pas ces comportements.

Les SVG viennent directement de `web/src/components/Character.tsx` avec `renderToStaticMarkup`. Ils ne sont pas redessinés dans le générateur. La géométrie, les expressions, la matière et les seuils de taille sont ceux du composant.

Les jetons de `web/src/styles/tokens.css` sont limités aux panneaux pour juxtaposer clair et sombre. Le sélecteur sombre de `character.css` reçoit la même adaptation. Les trois règles de base `.avatar` sont extraites de `web/src/styles/base.css`.

`Character.tsx` génère aussi des règles CSS au chargement pour la bouche de Points et les formes de Muse. Le générateur recueille cette sortie exacte avec un collecteur de style minimal, puis retire le collecteur avant le rendu SSR. Il ne lance pas de navigateur et n’invente pas de position de points. Un contrôle bloque la génération si ces règles ne sont pas recueillies.

## Génération

Depuis la racine du dépôt, avec les dépendances déjà installées :

```bash
node design/experience/character-proof/build.mjs
```

Un répertoire de dépendances existant peut être fourni, sans installer ni copier de paquets :

```bash
node design/experience/character-proof/build.mjs /chemin/du/depot/node_modules
```

Le script construit le générateur TSX avec esbuild dans un répertoire temporaire, l’exécute, puis supprime ce répertoire. Seul `index.html` est écrit dans le dossier de la planche. Aucun fichier de l’application n’est modifié.

## Sources des configurations de Juno

| Variante | Source |
|---|---|
| Inscription | `server/src/routes.ts`, `server/src/publicsignup.ts` et `DEFAULT_CHARACTER` dans `server/src/shared.ts` |
| Promotion | `marketing/promo/src/build/extract-characters.tsx` |
| Galerie | `web/src/dev/commandFixtures.ts` ; données fictives |

Les configurations sont des données de comparaison copiées depuis ces sources. Les formes sont toujours rendues par le composant réel. Vérifier ces données lors d’une régénération après évolution des profils.

## Portée de la preuve

Cette planche expose des références existantes non approuvées. Elle sert à comparer les formes, les détails et les différences entre tailles et supports. Elle ne constitue pas un nouveau design validé.

La génération vérifie la disponibilité des styles et produit un document sans dépendances externes. L’inspection visuelle dans le navigateur et les captures doivent être effectuées séparément. La planche ne prétend pas valider l’animation, les appels vocaux, tous les comportements accessibles ou le rendu sur tous les appareils.
