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
