# SKLUBOT — Living Character Lab V4 — Character Factory
Prototype 3D indépendant, ajouté sans modifier le code de production. Il ne contient pas encore le moteur complet V3–V10.

## Démarrage local (Windows, macOS, Linux)
Depuis la racine du dépôt, Node.js >= 22.13 et npm :
```bash
npm --prefix tools/character-lab ci --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
npm --prefix tools/character-lab run dev
```
Ouvrir l'adresse locale affichée par Vite (habituellement http://127.0.0.1:5173).
Ne pas exposer le serveur de développement à Internet. Le laboratoire ne nécessite ni clé IA ni GPU serveur.
Le package-lock.json issu de la qualification V3.1 est versionné ; utiliser npm ci.

## Ce qui est codé
- WebGL/Three.js : véritable maillage 3D, caméra orbitale, éclairage, environnement, ombres, douze matières stylisées, huit silhouettes procédurales.
- Ressorts amortis, respiration, déformations de sommets, conservation du volume du transform global, ancrage procédural des yeux, clignements, regard, toucher, douze états de test, trois profils de personnalité.
- Audio réel local : analyse RMS d'un fichier audio ou d'un microphone autorisé. Aucun envoi, stockage de son ni écoute micro en sortie. Le mode micro est une démonstration de la réactivité de la parole, pas une reconnaissance vocale.
- Contrôles de caméra, physique, matière, couleur, énergie, compteur FPS, export profil JSON et mouvement réduit.
- Tests unitaires du moteur pur. Ne pas confondre états de test et événements IA réels.

## Blender (optionnel)
Installer Blender 4.x ou une version compatible. Depuis la racine :
```bash
blender -b --python tools/character-lab/blender/build_master.py
```
Le script produit public/generated/nova-master.blend et nova-master.glb. Les fichiers sont générés localement, pas encore livrés ni vérifiés ; le navigateur utilise actuellement son maillage procédural, pas le GLB. Les yeux nécessitent un rig d'ancrage dans le moteur pour suivre les shape keys du GLB. Ne pas prétendre que le pipeline est validé avant export et contrôle réel.

## Suite
Lire ../../docs/CHARACTER-3D-ROADMAP.md et ../../CLAUDE.md. Préserver Character, CharacterEditor, BotAvatar, la revue ?dev=characters, le modèle de données et les états audio existants. Le nouveau moteur n'est pas branché à l'application principale.

## Factory V4 — nouveaux contrôles
Le studio utilise une surface paramétrique commune au corps, aux yeux et à certains ancrages d'accessoires. Huit silhouettes, réglages des lobes et proportions, quatre styles d'yeux (taille, écartement, couleur), quatre accessoires originaux, douze presets PBR. Le gel et le verre mobile utilisent une approximation sans transmission physique. Les accessoires suivent le groupe et des ancrages procéduraux ; leur ajustement doit être contrôlé visuellement, particulièrement sur les formes extrêmes.
Le profil JSON V2 conserve les paramètres V1 et migre les sauvegardes V1 sans supprimer leurs réglages. La Factory permet l'import/export local ; aucun compte ni synchronisation cloud ne sont ajoutés.

## Export Blender d'un profil V2
Depuis la racine, dans Blender 4.x :
```bash
blender -b --factory-startup --python-exit-code 1 --python tools/character-lab/blender/build_profile.py -- --profile tools/character-lab/blender/master-profile.json --out tools/character-lab/public/generated/master-v4
```
Ou remplacer master-profile.json par un profil exporté depuis le studio. Sorties character.blend et character.glb, avec shape keys. Cette version exporte le corps et les yeux statiques, et les matières de base ; les accessoires ne sont pas exportés et un profil qui en comporte un est refusé explicitement. Les shaders avancés, le rig des yeux pendant les morphs et la parité visuelle restent à réaliser. Le script Blender n'a pas encore été exécuté dans un vrai Blender pour V4.

## Qualification
V3.1 : GitHub Actions 47913860628 réussi (10 tests Node et deux tests Chromium). V4 : 16 scénarios de logique reproduits dans un runtime JavaScript isolé, pas encore une validation Node/WebGL de la nouvelle version. Lancer npm test, npm run build et npm run test:e2e dans tools/character-lab. Examiner les captures et les traces, valider le MASTER et les accessoires sur appareils réels. Ne pas considérer les douze matières ni les huit silhouettes comme un catalogue de personnages finalisés.
