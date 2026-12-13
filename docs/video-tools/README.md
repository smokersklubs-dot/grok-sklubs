# VIDEO TOOLS MASTER : audit du Studio Vidéo

Audit des 30 familles d'outils demandées, fait sur le code de la branche, sans nouveau développement. Le registre ([VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json)) est la source ; la [matrice](MATRICE-OUTILS-VIDEO.md) en est tirée. Contrôle : `node scripts/video-tools-master.mjs --check` (le test `scripts/video-tools-master.test.mjs` vérifie que chaque fichier, chaque test et chaque commande bot cités existent).

## Constat

- 164 outils et opérations relevés, sans gonfler le total. Les « environ 300 » du cahier des charges ne sont pas atteints : le surplus aurait été du remplissage.
- 51 existants qualifiés (code, accès, test hors ligne), 38 à raccorder, 9 incomplets, 57 manquants, 9 qui exigent un GPU ou un modèle.
- Tests exécutés (13 décembre 2026) : les 19 fichiers `server/test/studio-*`, `ai-video-label` et `social-studio` donnent 101 réussites et 1 ignoré ; après installation du module Python `websocket`, l'export réel (`studio-pipeline-e2e`, FFmpeg et Chromium réels, TikTok et YouTube, 30 i/s, −14 LUFS, couverture) passe sans test ignoré. Après les raccordements ci-dessous, `studio-motion` compte 6 tests réussis.
- Non vérifié : l'export de HyperFrames et des techniques d'animation, la fluidité et zones de sécurité sur iOS/Android, modèles réels (génération, Wan2GP), isolation des comptes rejouée.

## Ce qui est déjà conforme à l'architecture des maquettes

| Maquette | Existant |
| --- | --- |
| Moteur de commandes unique | `video_studio_edit` (`studioops.ts`) : 60 opérations par appel, une seule version annulable, refus des versions périmées |
| Projet vidéo universel | `StudioStory`, un seul format (`videostudio.ts`) |
| File de rendu | `studioqueue.ts`, persistante, reprise après redémarrage |
| Vérification audiovisuelle | contrôle FFprobe du rendu neuf (`docs/STUDIO-VIDEO.md`) |
| Modifiable avant validation | versions et brouillon (`studioAutosave.ts`) |

Écarts à signaler : l'aperçu actuel dessine sur Canvas et l'export passe par Chromium et FFmpeg, pas par WebCodecs ; le « Resource Guardian » n'a pas été audité ici.

## Ce que les captures CapCut apporteraient

Les cinq captures CapCut ne sont pas parvenues. Seule la barre inférieure contextuelle actuelle (`StudioPhoneBar.tsx` : ajouter sans sélection, agir sur l'élément sélectionné) est constatée. La barre défilante à 15 entrées et les sous-menus à aperçu immédiat sont du travail d'interface P0 qui reste à faire.

## Raccordements P0 faits

- `video_studio_edit` : `delete` accepte `ripple: true` (suppression avec raccord, même règle que l'éditeur), et trois opérations de sous-titres : `caption_set`, `caption_delete`, `captions_import` (SRT ou VTT). Tests dans `server/test/studio-motion.test.ts`.
- Export MP4 et normalisation sonore : qualifiés hors appareil par le test d'export réel.

## Reste à faire (P0)

1. Commandes bot pour des outils déjà visibles : contrôle qualité, annulation, bibliothèque de médias, préréglages d'export.
2. Tests des outils sans test : remplacement de média, aimant, sélection multiple, fondus du mixage, export SRT/VTT.
3. Extraction audio en piste, voix off au micro, bouton d'import SRT dans l'interface.
4. Interface mobile : barre défilante et sous-menus, une fois les captures de référence reçues.

Ni fusion, ni déploiement, ni dépense n'ont eu lieu.
