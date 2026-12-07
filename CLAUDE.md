# SKLUBOT — consignes de travail pour Claude Code

## Mission active : Living Character Engine 3D
Lire README.md, docs/CHARACTER-3D-ROADMAP.md et tools/character-lab/README.md. Reprendre le prototype isolé sur feat/living-character-3d-lab, sans réécrire l'application.
Le dépôt utilise Node >=22.13, npm workspaces server/web, React 19 et Zustand. Android natif est dans mobile/. Le produit existant et ses avatars restent la référence de compatibilité. Ne pas casser les connexions IA, données, permissions, voix ou déploiement.

## Ordre obligatoire
1. Vérifier git status, branche, versions et accès. Ne pas supprimer de modifications de l'utilisateur.
2. Installer le laboratoire dans son propre dossier : npm --prefix tools/character-lab install --workspaces=false. Vérifier/committer le lockfile. Lancer npm --prefix tools/character-lab test puis run build et run dev. Corriger tous les défauts constatés.
3. Vérifier WebGL et interactions dans un vrai navigateur, y compris mobile, audio et arrêt du micro. Documenter les performances et limites ; fournir captures/vidéos réelles.
4. Si Blender est disponible, lancer blender -b --python tools/character-lab/blender/build_master.py ; inspecter .blend et .glb, morph targets et rig. Si absent, expliquer et demander l'autorisation avant toute installation système.
5. Intégrer le MASTER derrière un feature flag et un fallback, via BotAvatar/Character et l'état/son réels ; ne pas remplacer tous les avatars d'un coup. Auditer la revue actuelle et les tests existants.
6. Seulement après validation du MASTER, développer Character Factory et le studio V3, puis les versions V4–V10 selon la feuille de route.

## Garde-fous
Ne pas utiliser les simulations d'état du laboratoire comme preuve de travail du modèle. Pas de secrets, appels API payants, installation système avec privilèges, publication ou fusion non autorisés. Ne pas masquer les erreurs. Tester sur une branche dédiée, préserver i18n et accessibilité ; ne pas qualifier une version à 100 % sans preuve.
Avant livraison : npm run typecheck, npm test, npm run build pour le produit (si l'environnement le permet), tests Android adaptés aux changements, tests du laboratoire, matrice de régression et documentation des résultats effectifs. Signaler les bloqueurs et ce qui n'a pas été testé.

## Qualification de la suite Studio
Les fondations V3 (profil JSON validé, historique, sauvegarde locale) sont présentes dans tools/character-lab. L'adaptateur live-adapter.mjs couvre les neuf états actuels du bot et filtre les niveaux audio par identifiant ; il n'est pas encore raccordé à l'application principale. Les tests de logique ont été exercés dans un runtime JavaScript isolé (9/9) ; ce n'est pas une exécution native Node ni une preuve de rendu.
Sur le poste de développement :
```bash
npm --prefix tools/character-lab install --workspaces=false
npm --prefix tools/character-lab test
npm --prefix tools/character-lab run build
cd tools/character-lab
npx playwright install chromium
npm run test:e2e
```
Le workflow Character Lab 3D effectue la qualification navigateur sur la PR #84. Vérifier son résultat, inspecter les captures et traces, et conserver les résultats. Si Blender manque ou si WebGL échoue, traiter le blocage avant toute intégration. Le studio de profils reste local ; ne pas présenter cette version comme une V3 complète ni un produit déployé.

## V3.1 — qualification mobile et rendu
La qualification GitHub 47911442552 a réussi installation, 9 tests Node, compilation et scénario desktop. Le scénario mobile a atteint la capture après les actions (caméra, personnalité et sommeil) mais a dépassé le délai total. Trace et captures dans l'artefact character-lab-browser-evidence de ce run. Les images prouvent l'affichage, pas la qualité commerciale ni la fluidité sur téléphone réel.
Les corrections V3.1 utilisent un rendu à la demande en mouvement réduit, une suspension hors écran, une géométrie plus légère sur mobile, un studio sans horizon contrasté et une ombre de contact diffuse. Les captures Playwright ciblent le viewport, vérifient les contrôles et disposent d'un délai adapté à SwiftShader. Le gel mobile est une approximation sans transmission physique. Vérifier la qualification du commit fc4f2f013e9b099578b10ade37745ffb2fad0c5f (run 47913860628). Ne pas confondre l'émulation Chromium avec un appareil Android/iOS réel.
Le lockfile généré par npm est dans l'artefact du run 47911442552 : le récupérer, comparer au package.json et le committer dans tools/character-lab/package-lock.json avant npm ci. Ensuite : validation Blender/GLB et qualité artistique, puis intégration progressive derrière une option désactivée par défaut. Ne pas modifier main ni déployer avant validation.

## V4 — Character Factory, état de reprise
V3.1 a réussi la qualification GitHub 47913860628 (10 tests unitaires Node, build et deux scénarios Chromium). Le lockfile correspondant est désormais committé : employer npm --prefix tools/character-lab ci --workspaces=false. Les fondations Factory V4 sont codées dans shape-engine.mjs, material-engine.mjs, eye-engine.mjs et accessory-engine.mjs, avec migration JSON V1 vers V2, intégration dans le laboratoire et tests. Seize scénarios de logique V4 reproduits avec succès dans un runtime JavaScript isolé ; la nouvelle qualification GitHub est à confirmer. Les presets sont des prototypes et non douze personnages finalisés.
Priorité : valider l'affichage et les interactions V4, affiner les ancrages/accessoires et l'identité artistique, puis exécuter blender/build_profile.py selon le README. Les accessoires ne sont pas exportés par ce script, et les matériaux/yeux exportés ne reproduisent pas encore les shaders et l'animation complète du navigateur. Tester avant d'intégrer dans SKLUBOT. Ensuite, V5 : adaptateur des événements et du niveau audio réel du bot, composant 3D optionnel chargé à la demande, fallback 2D et aucune régression des avatars existants. Aucune fusion automatique ni déploiement.

### Preuve de qualification V4
Le run GitHub Actions 47914889194 (commit f28c037e65a850f47c3a30d24b5a10fcbd3e6cdd) a réussi npm ci, 16/16 tests Node, compilation Vite et 3/3 tests Chromium, y compris scène Factory et migration V1. Captures dans l'artefact character-lab-browser-evidence 16100808934. La capture fantôme avec halo confirme le rendu, mais l'apparence reste un prototype à affiner. Les commits ultérieurs (optimisation et export Blender) doivent être vérifiés séparément. V5 n'est pas encore intégré : aucune modification des composants de production. Priorité : valider Blender, les ancrages, les matières et le rendu sur appareils réels, puis raccorder le moteur aux vrais événements et à l'audio du bot.
