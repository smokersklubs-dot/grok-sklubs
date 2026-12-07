# NOVA — direction artistique du MASTER

## Intention

NOVA propose une présence calme, tactile et attentive pour SKLUBOT. Cette passe artistique privilégie un personnage principal reconnaissable en petit format. Les onze autres profils de la collection restent des prototypes à affiner après réception visuelle du MASTER.

Le rendu décrit ici existe dans le laboratoire et dans le panneau optionnel du chat. Les captures de réception proviennent de WebGL ; aucune image de synthèse externe ne remplace le personnage interactif.

## Grammaire visuelle retenue

| Élément | Décision | Mise en œuvre |
| --- | --- | --- |
| Silhouette | Cinq masses souples inégales, centre facial calme | Lobes sphériques continus dans shape-engine.mjs |
| Corps | Ivoire chaud #e8dfd3, fini satiné | Silicone PBR, rugosité .49, vernis .12, microrelief .003 |
| Regard | Deux ovales noirs #090a0d, reflet principal large | Matériau commun, environnement à deux panneaux, ancrage sur la normale du corps |
| Contact des yeux | Bord de la lentille encastré | Décalage normal -.012 × taille de l’œil pour NOVA |
| Lumière | Grande source chaude, remplissage froid discret | Studio partagé entre le laboratoire et le chat, généré localement |
| Présentation | Ardoise #252735 ou craie #eeeae3 | Même personnage et même lumière, seul le fond change |
| Mouvement | Respiration discrète, regard réactif, ressort amorti | Énergie .5, rigidité 75, amortissement 16 |

Le MASTER est présenté sans accessoire. Son identité repose d’abord sur le contour, le regard et le contraste des matières. La couleur reste modifiable dans la Factory ; le preset n’écrase pas les profils déjà sauvegardés.

## Revue reproductible

Dans Character Lab, choisir **NOVA**, puis **Appliquer le personnage**. La barre de revue propose Face, Trois quarts, Profil et Dos, ainsi que les fonds Ardoise/Craie. La caméra se recadre lorsque les dimensions du viewport ou du profil changent. La caméra libre reste accessible par glissement et par « Caméra initiale ».

Le bouton Rotation 360° pilote la caméra orbitale. La préférence système de mouvement réduit et celle du profil restent prioritaires ; la rotation s’arrête lorsqu’un mouvement réduit devient effectif. Un changement de préférence système ne réécrit pas le profil utilisateur.

Depuis tools/character-lab :

```bash
node scripts/capture-master.mjs ./artifacts/master
```

Cette commande produit huit captures du vrai canvas, une courte vidéo WebM et un fichier de contexte. Les captures sont statiques pour une comparaison stable ; la vidéo enregistre le moteur en mouvement. Il s’agit d’une preuve fonctionnelle et visuelle, pas d’une mesure de fluidité sur GPU ou téléphone physique.

Pour employer un Chromium déjà installé, définir PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH avec son chemin absolu. Le navigateur installé par Playwright reste utilisé par défaut.

## Source Blender et GLB

Le MASTER Blender utilise le même profil enregistré et la même sculpture NOVA. Le générateur historique du nuage a été remplacé par le pipeline Factory commun.

```bash
blender -b --factory-startup --python-exit-code 1 \
  --python tools/character-lab/blender/build_master.py \
  -- --out /chemin/vers/un/nouveau/dossier
```

Le contrôle blender/verify_export.py ouvre le source puis réimporte réellement le GLB. Il vérifie les maillages, valeurs finies, bornes, profil embarqué, orientation des yeux et quatre morphs du corps. Le test Node blender-profile.test.mjs contrôle que le profil MASTER reste identique au preset NOVA.

La pose de repos et les morphs du corps sont exportés. Les yeux nécessitent encore un rig pour suivre ces morphs dans un lecteur GLB. L’audio, les comportements, accessoires, microrelief et environnement du navigateur ne sont pas inclus dans le GLB. Le chat continue d’utiliser le maillage procédural partagé.

## Réception artistique

Les vues face, trois quarts, profil et dos ont été inspectées ; les captures du chat couvrent les thèmes clair/sombre et la présentation mobile compacte/agrandie. Les décisions de goût restent à valider sur cette proposition de MASTER. Les qualités de rendu propres à Cycles, aux navigateurs et aux écrans réels peuvent différer.

Prochaine réception : observer NOVA sur le PC et le téléphone de l’utilisateur, puis avec un appel vocal authentifié. Affiner ensuite les autres profils à partir de cette grammaire commune. Les tests de la galerie utilisent des données et événements de démonstration ; ils ne prouvent pas une mission réelle d’un modèle.
