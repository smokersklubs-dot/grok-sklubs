# Zouvane — concept art des personnages

**Dossier du 30 novembre 2026, Europe/Paris. Statut : proposition v1. Les images de ce dossier ne constituent pas des modèles 3D ni une identité approuvée par l’utilisateur.**

La famille comprend **ORU** (coordination, ivoire), **VEK** (analyse, pétrole), **NIM** (création, corail) et **TAV** (exécution, olive). **Zouvane est le nom de travail recommandé pour cette proposition**, avec la signature « Vos idées prennent forme. » et le descriptif « Votre équipe IA, dans un seul espace. ». La décision utilisateur et les vérifications de marque restent distinctes du choix de conception.

La bible détaillée se trouve dans [PERSONNAGES-ORIGINAUX.md](../../../docs/experience/PERSONNAGES-ORIGINAUX.md), et le choix de nom dans [IDENTITE-DE-MARQUE.md](../../../docs/experience/IDENTITE-DE-MARQUE.md). Les anciens fichiers `BIBLE-PERSONNAGES.md` et `ASSETS-PERSONNAGES.csv` restent un audit historique de Sklubot et ne décrivent pas la nouvelle direction.

## Les cinq images livrées et inspectées

| Fichier | Dimensions et format | Contenu et statut |
|---|---|---|
| [casting-v1.png](casting-v1.png) | 1752 × 897 px, PNG RGB opaque | Casting commun de référence pour la proposition v1 |
| [oru-v1.png](oru-v1.png) | 1254 × 1254 px, PNG RGBA | Portrait ivoire dérivé du casting, concept art v1 |
| [vek-v1.png](vek-v1.png) | 1254 × 1254 px, PNG RGBA | Portrait pétrole dérivé du casting, concept art v1 |
| [nim-v1.png](nim-v1.png) | 1254 × 1254 px, PNG RGBA | Portrait corail dérivé du casting, concept art v1 |
| [tav-v1.png](tav-v1.png) | 1254 × 1254 px, PNG RGBA | Portrait olive corrigé, export retenu pour la proposition v1 |

Le casting et les quatre portraits ont été ouverts et inspectés. Les caractéristiques dominantes des portraits correspondent au casting : arche haute d’ORU, étages de VEK, éventail de NIM et pont bas de TAV, avec les mêmes familles de couleur, deux yeux encastrés et une encoche bronze. Les métadonnées des quatre portraits indiquent un canal alpha variant de 0 à 255. La transparence existe donc réellement dans les fichiers ; cela ne constitue pas à lui seul une validation complète des bords sur tous les fonds.

De gauche à droite : ORU, VEK, NIM, TAV. Le dessin montre une arche asymétrique haute, un pli vertical à étages, un éventail corail et un pont bas olive. La bible décrit ces formes observées et les règles proposées pour les futures versions d’interface.

## Contrôle des portraits et version retenue de TAV

Les portraits individuels ont été générés séparément à partir de ce casting, avec consigne de préserver l’identité. L’inspection de cette livraison porte sur :

- La même silhouette et les mêmes proportions que la référence choisie.
- Le regard encastré, sans bouche, sourcils ou pupilles ajoutés.
- L’encoche diagonale et la petite tranche bronze à la bonne place.
- La couleur et la matière sous un éclairage cohérent.
- La présence de transparence et le cadrage ; le contrôle final des bords sur fond de produit reste séparé.
- Le cadrage complet, y compris les appuis au sol.

Les cinq fichiers ci-dessus sont couverts par l’inspection visuelle du dossier du 30 novembre 2026. Le rendu sur les fonds clairs et sombres du prototype doit encore être contrôlé dans son contexte. Des couleurs très saturées visibles dans une prévisualisation sur noir peuvent correspondre à des pixels presque transparents : un contrôle ciblé des pixels rouges et jaunes saturés a trouvé des alpha au plus égaux à 4/255 pour ORU et NIM, et à 2/255 pour VEK et TAV. La composition réelle avec le fond est le contrôle pertinent. Aucune valeur alpha n’a été modifiée dans cet audit.

**TAV :** `tav-v1.png`, 941 421 octets et empreinte commençant par `c1a4450b`, est bien l’export corrigé retenu. Son fichier de génération d’origine est `exec-70dadaa1-0714-4f04-8a89-14f44c35fd2e.png` ; `70d…` est un identifiant de fichier, pas son empreinte SHA. Le prompt de correction [prompt-tav-final.txt](prompt-tav-final.txt) supplante le prompt TAV initial de `prompts.json` pour cet export. Le mot « final » dans ce nom de prompt désigne la dernière correction de cette livraison, pas une validation finale de l’identité par l’utilisateur. L’ancienne tentative non retenue en 1536 × 1024 px ne fait pas partie des cinq images ci-dessus.

## Prompts et provenance

Les consignes exactes sont archivées dans [prompts.json](prompts.json) : méthode de génération, prompt du casting et prompts initiaux des quatre portraits. Le fichier [prompt-tav-final.txt](prompt-tav-final.txt) conserve la consigne de correction employée pour le TAV retenu. Les portraits utilisent `casting-v1.png` comme référence d’identité. Ce README n’attribue pas de modèle, de graine ou de paramètre technique non documenté à ces images.

Les copies de ce dossier servent au travail du projet ; les originaux de génération restent conservés par le flux de création. Après cette livraison de la v1, une nouvelle itération doit recevoir une nouvelle version ou un journal de remplacement explicite. Les images sont des rendus raster de concept art. Aucun modèle, rig, matériau 3D éditable ou source vectorielle n’est impliqué par leur existence.

## Empreintes vérifiées

| Fichier | Octets | SHA-256 |
|---|---:|---|
| `casting-v1.png` | 1779176 | `547d3d9f543d955bb0e7cb3c25de96bffa7eb7e7b72a893225ca31ddd9f8e0c0` |
| `oru-v1.png` | 999212 | `33bf968c1c5538ba8b6ab630226bedc3f843d7b9634ed62995f55eb52cf3b2fb` |
| `vek-v1.png` | 948020 | `a78763bd3b7cb635e2cf68691af3ffa06d89fee876259b8714470e693bbe4016` |
| `nim-v1.png` | 949516 | `3aeb79375c7ed45ce08256a3d58ae103a7c4620d78c0caf9978d5160532bb74c` |
| `tav-v1.png` | 941421 | `c1a4450bcec2920928889713f1ee44a2a544a56a2d9652013a4f227722f6bf71` |

## Livrables encore à construire

- Vues canoniques et contours validés.
- SVG adaptés à 24, 40 et 80 px, sur clair et sombre.
- Poses, règles de mouvement et versions sans mouvement.
- Composant commun au web et au mobile.
- Modèles, matériaux, scènes et fichiers 3D éditables si les usages les nécessitent.

Ces éléments ne peuvent pas être déduits comme livrés d’une image raster en perspective. La v1 ne démontre pas de rig, de géométrie arrière, d’animation ou de rendu temps réel.

## Usage dans le dossier de présentation

Présenter les images comme **« Personnages originaux — proposition v1 »**. Ajouter les noms dans la mise en page, hors de l’image, et indiquer les rôles comme intentions de produit. Conserver le statut de proposition tant que la décision utilisateur n’est pas documentée. Ne pas présenter les noms ou le dessin comme juridiquement exclusifs sur la seule base de leur création.
