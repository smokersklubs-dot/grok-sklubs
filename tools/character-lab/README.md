# SKLUBOT — Character Lab / NOVA MASTER

Laboratoire Three.js de la Character Factory, partagé avec le compagnon 3D optionnel de SKLUBOT. Douze formes et profils de collection, douze matières stylisées, quatre styles d’yeux et quatre accessoires. NOVA est le MASTER proposé pour la passe artistique actuelle ; les autres compagnons restent des prototypes.

Lire [la direction artistique](../../docs/COMPANION-ART-DIRECTION.md), [la qualification exécutée](VALIDATION.md), [la feuille de route](../../docs/CHARACTER-3D-ROADMAP.md) et [les consignes du dépôt](../../CLAUDE.md).

## Démarrer

Node >= 22.13 et npm, depuis la racine :

```bash
npm --prefix tools/character-lab ci --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
npm --prefix tools/character-lab run dev
```

Le serveur s’ouvre sur localhost ; aucune clé IA ni GPU serveur n’est nécessaire. Le laboratoire dispose de ses propres dépendances et de son lockfile.

## Examiner le MASTER

Choisir NOVA dans Collection, puis Appliquer. Les contrôles de revue sous le canvas proposent quatre angles fixes et les fonds Ardoise/Craie ; glisser permet la caméra libre. La rotation et l’animation respectent le mouvement réduit du système et du profil. Le cadrage des vues fixes se réajuste aux dimensions du profil et de la fenêtre.

Le moteur combine ressorts, respiration, regard, clignements, contact tactile et audio. Les états du laboratoire sont des démonstrations. Ils ne représentent pas une mission IA en cours.

## Factory et audio

Les profils JSON V2 sont validés strictement ; les profils V1 compatibles sont migrés. L’historique, l’import/export et la sauvegarde locale permettent de retrouver les réglages. Le studio et le chat réutilisent les mêmes fonctions de surface, d’ancrage, de matière et de lumière. Le chat sauvegarde les profils par compte et par bot, localement sur l’appareil.

Le laboratoire analyse un fichier audio local ou un microphone activé explicitement. Il ne stocke ni n’envoie le son. Arrêter coupe la source et les pistes micro. Dans le chat, le compagnon utilise le système vocal existant et son niveau mesuré ou estimé ; il n’ouvre aucun microphone supplémentaire.

## Captures et tests navigateur

Depuis ce dossier :

```bash
npx playwright install chromium
npm run test:e2e
npx playwright test -c playwright.live.config.mjs
node scripts/capture-master.mjs ./artifacts/master
```

Le scénario live requiert aussi les dépendances racine (npm ci). Un navigateur déjà installé peut être sélectionné par PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH. La capture produit huit vues WebGL et une courte vidéo du moteur ; elle ne mesure pas les performances sur un téléphone physique.

## Export Blender

Depuis la racine, avec Blender 4.x :

```bash
blender -b --factory-startup --python-exit-code 1 \
  --python tools/character-lab/blender/build_master.py \
  -- --out /chemin/vers/un/nouveau/dossier
```

Pour un autre profil sans accessoire, employer blender/build_profile.py avec --profile profil.json et --out nouveau-dossier. Le générateur refuse les accessoires qu’il ne sait pas exporter et évite d’écraser des fichiers de sortie existants.

Le MASTER a été exporté et réimporté dans Blender 4.3.2. Le source et le GLB contiennent le corps, les yeux et quatre morphs du corps. Les yeux nécessitent encore un rig animé pour suivre les morphs dans un lecteur GLB. Les comportements, accessoires, audio, microrelief et environnement du navigateur ne sont pas exportés. Le chat continue d’utiliser son maillage procédural.

Les matériaux gel/verre de la vue live restent des approximations sans transmission physique. Le velours n’est pas une fourrure à fibres. Les limites et preuves exactes figurent dans VALIDATION.md.
