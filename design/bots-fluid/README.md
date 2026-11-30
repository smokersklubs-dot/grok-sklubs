# Bots fluides — formes vivantes et regards

**Proposition de réalisation du 30 novembre 2026, après correction explicite de l’utilisateur.** Le personnage est une forme abstraite colorée dont le contour se déforme, s’étire et ondule. Deux yeux portent son attention et son expression. Il n’a ni bras, ni jambes, ni bouche, ni anatomie de créature.

Cette direction répond à la référence d’usage **Grok Bot**. La réalisation, les tracés et le moteur de cette proposition restent indépendants. Les noms **Onda, Pico, Milo et Nima** sont des noms de travail ; leur présence ne vaut pas approbation artistique ou commerciale.

## Périmètre

L’atelier présente quatre formes, quatre états visuels, une interaction au pointeur ou au toucher et des réglages de mouvement. Le grand aperçu permet d’observer la souplesse ; la liste d’exemple sert à contrôler la lecture des mêmes identités à 32 px. Les états sont simulés localement. Aucun modèle IA, outil, mémoire ou agent serveur n’est exécuté.

Le contour doit évoluer localement. Une rotation ou une translation de la silhouette entière ne suffit pas à satisfaire cette direction. La reconnaissance de la forme, le placement du regard et la lisibilité à petite taille restent prioritaires.

## Sources

| Fichier | Responsabilité |
| --- | --- |
| `index.html` | Structure de l’atelier et contrôles. |
| `styles.css` | Composition, thèmes et adaptation aux formats. |
| `app.js` | Sélection, réglages et branchement des instances. |
| `fluid.js` | Catalogue, rendu SVG et moteur de déformation. |
| `build.mjs` | Fabrication du dossier statique et des exports. |
| `render-sample.mjs` | Échantillon GIF reproductible de la géométrie du moteur. |
| `generated/index.html` | Interface autonome produite par le build. |
| `generated/exports/` | Fichiers de téléchargement du dossier de publication. |

Les sources constituent le livrable éditable. Les sorties de build sont reproductibles. Le [handoff produit](../../docs/experience/BOTS-FLUIDES.md) détaille les intentions et les critères de recette.

## Construire

Depuis la racine du dépôt :

```bash
node design/bots-fluid/build.mjs
```

Le dossier `generated/` doit pouvoir être distribué comme une unité : le HTML embarque son code, tandis que ses liens de téléchargement utilisent le dossier `exports/` voisin. L’archive proposée par l’atelier est `exports/bots-fluid.zip`. La recette doit vérifier ces chemins dans le paquet réellement produit.

## Contrat du moteur

Le module expose `BOTS`, `STATES`, `FluidAvatar` et `renderStaticAvatar`. L’export pur `renderMotionFrame()` produit aussi une image SVG d’un instant donné avec la même géométrie ; il sert aux échantillons animés et n’est pas requis par l’interface.

```js
import { FluidAvatar, renderStaticAvatar } from './fluid.js';

const avatar = new FluidAvatar(document.querySelector('#avatar'), {
  id: 'onda',
  state: 'idle',
  size: 320,
  interactive: true,
  motion: true,
  intensity: 0.65,
  decorative: false
});

avatar.set({ state: 'curious' });
avatar.pulse();
const snapshot = avatar.toSVG();
const thumbnail = renderStaticAvatar({ id: 'onda', state: 'idle', size: 32 });

// À la suppression du composant ou au changement de surface :
avatar.destroy();
```

`set()` conserve l’instance et met à jour ses options. `pulse()` rejoue une réaction élastique. `toSVG()` produit un SVG de 512 × 512 px de la pose courante ; cet export n’embarque pas la boucle d’animation. `destroy()` libère les écouteurs, l’observation de visibilité et l’animation de l’instance.

Le build fournit quatre SVG de référence, `bots-fluid.json` pour le catalogue, `formes.svg` pour la planche statique et `bots-fluid.zip` pour l’atelier et ses sources. Le HTML inclus dans le ZIP retire le lien de téléchargement récursif vers cette même archive.

Le moteur prend en charge le pointeur, la pression puis le relâchement, ainsi qu’Espace et Entrée sur l’aperçu interactif. L’interface fournit aussi une commande explicite pour relancer le mouvement. La pause visuelle ne signifie pas qu’une mission serveur est suspendue.

## Échantillon animé

```bash
node design/bots-fluid/render-sample.mjs
```

Cette commande facultative demande `sharp` pour Node.js et Python 3 avec Pillow. Ces dépendances servent uniquement à fabriquer l’échantillon ; elles ne sont pas nécessaires à l’atelier ni à son build HTML/ZIP. Le script utilise les dépendances du runtime lorsqu’elles sont indiquées par `CODEX_PRIMARY_RUNTIME_NODE_MODULES` et `CODEX_PRIMARY_RUNTIME_PYTHON`, sinon les installations locales.

Il produit `generated/formes-en-mouvement.gif` et `generated/formes-apercu.png`. Le GIF contrôlé mesure **1000 × 340 px**, compte **112 images**, dure **5,6 secondes** et pèse **1 083 802 octets**. Il échantillonne `renderMotionFrame()` avec des trajectoires et des impulsions prédéfinies. C’est un aperçu animé de la même géométrie, pas un enregistrement du navigateur ni une preuve de performance de l’interaction.

## États

| Identifiant | Libellé | Intention |
| --- | --- | --- |
| `idle` | Repos | Ondulation discrète et regard calme. |
| `curious` | Curieux | Attention orientée vers le pointeur et déformation locale maîtrisée. |
| `focused` | Concentré | Tension plus stable, mouvement réduit et regard resserré. |
| `joyful` | Joyeux | Impulsion souple et réaction du regard, puis retour au calme. |

L’intensité règle l’amplitude visuelle. La préférence système `prefers-reduced-motion` doit primer sur l’animation ; l’état et les commandes restent compréhensibles sans mouvement.

## Vérifications effectuées

Recette du **30 novembre 2026**, sur l’aperçu navigateur du HTML autonome :

| Contrôle | Résultat constaté |
| --- | --- |
| Déformation réelle | L’attribut `d` du contour change entre deux lectures au même état. |
| Regard et pression | Le regard se déplace après ciblage à droite ; un appui de 650 ms suivi du relâchement produit une réaction. |
| Clavier | Espace déclenche la réaction ; une flèche dans le groupe de choix passe d’Onda à Pico. |
| Identités et état | Les quatre formes ont chacune trois chemins SVG : le contour et deux yeux. L’état Joyeux est conservé lors du changement de forme. |
| Intensité et pause | Les valeurs 0 et 100 % sont atteintes. En pause, le contour est exactement figé, la relance est désactivée et l’aperçu expose `aria-disabled`. |
| Formats | Aucun débordement horizontal dans les cadres 390 × 844, 768 × 1024 et 1440 × 900 ; largeurs utiles mesurées : 375, 753 et 1425 px. |
| Thèmes | Le thème sombre a été inspecté sur bureau ; le thème clair a été confirmé sur bureau et mobile. |
| SVG | Téléchargement réel ouvert : 512 × 512 px, trois chemins, aucun script. |
| ZIP | Le premier téléchargement a passé le contrôle CRC avec 15 entrées. Le paquet étendu à 16 entrées inclut `render-sample.mjs` et son contrôle CRC local a également réussi. |
| Journal | Aucune erreur applicative relevée dans le journal consulté ; les erreurs d’extension ont été distinguées. |

Le tactile sur appareil physique et l’activation réelle de la préférence système de mouvement réduit n’ont pas été testés. Les chemins de code correspondants ont été relus. Cette recette ne constitue pas une certification d’accessibilité, un test de tous les navigateurs ou une validation du backend. Les détails et corrections figurent dans le [handoff](../../docs/experience/BOTS-FLUIDES.md).

### Captures du prototype

Les captures suivantes proviennent du navigateur ; elles sont conservées sans retouche :

| Capture | Format |
| --- | --- |
| [Atelier bureau, thème sombre](captures/atelier-desktop-dark.jpg) | 1440 × 900 px |
| [Atelier mobile, thème clair](captures/atelier-mobile-light.jpg) | 390 × 844 px |

L’[aperçu privé](https://sklubot-experience-2026-11-30.guccimex.chatgpt.site) utilise l’adresse existante du projet. La publication de cette nouvelle édition est suivie séparément ; l’adresse seule ne prouve pas sa version déployée.

## Références

- [xAI — Designing Grok Bot](https://x.ai/news/designing-grok-bot).
- [xAI — Bots](https://docs.x.ai/grok-bot/bots).

Ces références publiques situent la demande. Elles ne fournissent pas le code interne de Grok et ne constituent pas une preuve de parité de fonctionnalités.
