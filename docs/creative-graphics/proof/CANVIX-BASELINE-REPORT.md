# Canvix baseline — preuve d'exécution (CG01 / #192)

Upstream : mir-ashiq/canvix, SHA épinglé `d0c249ab82e15f202b70db525a7e14bac2bd8b07` (v0.36.0, MIT).

## Vérifié (environnement cloud isolé, 2026-12-13)
- `git clone` + checkout du SHA épinglé : OK (HEAD vérifié identique).
- `npm ci` natif : 836 paquets, client Prisma généré + patch wasm OK.
- Tests amont `vitest run` : 142 fichiers, 1965 tests passés ; 1 erreur non gérée sur un test réseau
  IPv6 (« dead v6 candidate → live v4 »), attribuée au bac à sable réseau, non investiguée plus loin.
- PostgreSQL 17 (conteneur) + `prisma db push` : schéma synchronisé.
- `next dev` sur 127.0.0.1:4317 : accueil 200 ; création d'un design « Instagram post » ; éditeur Konva
  chargé (barre Magic Layers / Magic Resize, autosave « All changes saved », undo/redo, zoom).
- Captures : `canvix-baseline-desktop-editor.png`, `canvix-baseline-mobile-editor.png` (390×844, barre d'outils basse).

## Défaut corrigé
`scripts/canvix-baseline.sh` : après `git clone --no-checkout`, l'index est vide, donc le contrôle
« source modifiée » échouait dès la première exécution (« Refusing to overwrite source edits »).
Le contrôle n'a lieu désormais que si des fichiers sont déjà extraits.

## Non réussi / limites
- Le chemin Docker du script n'a PAS abouti : `docker build` échoue à `npm ci` (le conteneur de build
  n'hérite pas du proxy réseau du bac à sable). À rejouer sur le PC du propriétaire avec accès direct.
- Aucune interaction d'édition (ajout de calque, export) n'a été testée ; seul le chargement de l'éditeur l'est.
- NON fait : raccordement dans le shell SKLUBOT, DA, Nano Banana 3, Magic Layers réels, sauvegardes/exports
  adaptés, outils des compagnons IA, tests E2E, qualification. Rien de cela n'est comptabilisé comme avancée.
