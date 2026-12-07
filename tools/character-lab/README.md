# SKLUBOT — Living Character Lab V1/V2
Prototype 3D indépendant, ajouté sans modifier le code de production. Il ne contient pas encore le moteur complet V3–V10.

## Démarrage local (Windows, macOS, Linux)
Depuis la racine du dépôt, Node.js >= 22.13 et npm :
```bash
npm --prefix tools/character-lab install --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
npm --prefix tools/character-lab run dev
```
Ouvrir l'adresse locale affichée par Vite (habituellement http://127.0.0.1:5173).
Ne pas exposer le serveur de développement à Internet. Le laboratoire ne nécessite ni clé IA ni GPU serveur.
L'installation initiale génère son propre package-lock.json ; Claude doit le vérifier et le committer, puis utiliser npm ci.

## Ce qui est codé
- WebGL/Three.js : véritable maillage 3D, caméra orbitale, éclairage, environnement, ombres, cinq matériaux stylisés, quatre silhouettes procédurales.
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
