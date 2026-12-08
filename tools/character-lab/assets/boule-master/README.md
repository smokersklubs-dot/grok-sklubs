# Boule 01 — source artistique Blender

Cette étude statique vise la Boule violette de la planche originale. Le rendu
Cycles et la fourrure en courbes sont distincts du prototype WebGL. La fidélité
artistique reste à recevoir ; ce dossier ne contient pas un rig final.

## Ouvrir la source complète

Depuis la racine du dépôt, avec Python 3.11 ou plus récent :

```sh
python3 tools/character-lab/blender/assemble_boule_master.py
blender tools/character-lab/assets/boule-master/boule-master.blend
```

Le fichier `.blend` compressé est versionné en deux parties binaires pour rester
dans la taille de transfert disponible. L'assembleur vérifie chaque partie et
l'empreinte du fichier complet. Il restitue les octets originaux sans modifier
la scène et refuse de remplacer un fichier différent. La référence PNG est
packée dans la scène ; elle ne sert pas de texture projetée sur le personnage.

## Contenu

| Fichier | Rôle |
| --- | --- |
| `boule-master.blend.part001` et `part002` | Source complète avec courbes de fourrure, matériaux, studio, caméra et référence. |
| `source-manifest.json` | Tailles et empreintes des parties et de la source assemblée. |
| `boule-master-front.png` | Rendu réel de la scène, sans retouche générative. |
| `boule-master-report.json` | Version du générateur, paramètres et durée du rendu. |
| `boule-core-no-fur.glb` | Corps et visage statiques, sans fourrure, rig ni animation. |

Le GLB ne remplace pas le maître et ne reproduit pas son pelage. Lire
[`PLUSH-FIDELITY-PRODUCTION.md`](../../../../docs/PLUSH-FIDELITY-PRODUCTION.md)
pour la réception visuelle et l'adaptation au navigateur.

## Recréer une étude

```sh
blender -b --factory-startup --python-exit-code 1 \
  --python tools/character-lab/blender/build_boule_master.py -- \
  --output-dir /tmp/sklubot-boule-study --preview --export-core \
  --samples 256 --resolution 768 \
  --reference-image web/public/companions/plush/boule-original-reference.png
```

La génération vise Blender 4.3.2. Elle ne télécharge aucun asset et ne nécessite
aucun service payant. Le rendu CPU dépend de la machine ; les paramètres et le
temps réellement mesurés sont consignés dans le rapport livré.
