# VIDEO TOOLS MASTER : audit du Studio Vidéo

Audit des 30 familles d'outils demandées, fait sur le code de la branche, sans nouveau développement. Le registre ([VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json)) est la source ; la [matrice](MATRICE-OUTILS-VIDEO.md) en est tirée. Contrôle : `node scripts/video-tools-master.mjs --check` (le test `scripts/video-tools-master.test.mjs` vérifie que chaque fichier, chaque test et chaque commande bot cités existent).

## Constat

- 164 outils et opérations relevés, sans gonfler le total. Les « environ 300 » du cahier des charges ne sont pas atteints : le surplus aurait été du remplissage.
- 55 existants qualifiés (code, accès, test hors ligne), 37 à raccorder, 6 incomplets, 57 manquants, 9 qui exigent un GPU ou un modèle.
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

- `video_studio_edit` : `delete` accepte `ripple: true` (suppression avec raccord, même règle que l'éditeur) ; sous-titres : `caption_set`, `caption_delete`, `captions_import` (SRT ou VTT, analyseur commun avec le bouton d'import de l'éditeur, `studiosubtitleparse.ts`).
- Nouveaux outils bot : `video_studio_restore` (ramène une ancienne version comme la plus récente, rien n'est perdu), `video_studio_library` (médias du bot à placer), et les préréglages d'export de chaque plateforme dans `video_studio_catalog`.
- Éditeur : « Extraire le son » (piste sonore sur le même passage d'une vidéo en calque), « Voix off » au micro et « Importer des sous-titres » dans la barre mobile et le volet sous-titres ; 12 chaînes traduites en 7 langues.
- Export MP4 et normalisation sonore : qualifiés hors appareil par le test d'export réel.
- Tests : `server/test/studio-motion.test.ts` (9 tests).

## Reste à faire

1. **Voix off au micro et import SRT dans l'interface** : écrits et typés, jamais exécutés avec un vrai micro ni un vrai fichier dans un navigateur.
2. **Contrôle qualité pour les bots** : `studioQuality.ts` vit côté web et importe le serveur ; l'exposer aux bots demande de le déplacer côté serveur.
3. **Préréglages d'export** : lus par le bot, pas encore appliqués par une opération dédiée (`film.platform`).
4. **HyperFrames et techniques d'animation** : rejeu impossible ici, ils exigent l'image du bureau Linux du bot (`/opt/sklubot/video-tools`) et un démon Docker absent de cette session.
5. **Appareil réel iOS/Android** : seul l'émulation Playwright (iPhone 13) existe dans la CI.
6. **Interface mobile CapCut** : barre défilante et sous-menus à aperçu immédiat, après réception des captures. La barre actuelle défile déjà horizontalement et respecte `env(safe-area-inset-bottom)`.
7. **Hors périmètre** : étalonnage (13 outils), multicaméra, retouche et avatars IA.

Ni fusion, ni déploiement, ni dépense n'ont eu lieu.
