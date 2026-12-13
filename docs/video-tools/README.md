# VIDEO TOOLS MASTER : audit du Studio Vidéo

Audit des 30 familles d'outils demandées, fait sur le code de la branche, sans nouveau développement. Le registre ([VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json)) est la source ; la [matrice](MATRICE-OUTILS-VIDEO.md) en est tirée. Contrôle : `node scripts/video-tools-master.mjs --check` (le test `scripts/video-tools-master.test.mjs` vérifie que chaque fichier, chaque test et chaque commande bot cités existent).

## Constat

- 164 outils et opérations relevés, sans gonfler le total. Les « environ 300 » du cahier des charges ne sont pas atteints : le surplus aurait été du remplissage.
- 47 existants qualifiés (code, accès, test hors ligne), 41 à raccorder, 10 incomplets, 57 manquants, 9 qui exigent un GPU ou un modèle.
- Tests exécutés pour cet audit : les 19 fichiers `server/test/studio-*`, `ai-video-label` et `social-studio` donnent 101 réussites et 1 test ignoré. Le test ignoré est l'export MP4 réel (module Python websocket absent) : **la fidélité de l'export n'est pas qualifiée**.
- Non vérifié : fluidité et zones de sécurité sur iOS/Android, modèles réels (génération, Wan2GP), isolation des comptes rejouée.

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

## Ordre de raccordement proposé (P0)

1. Commandes bot manquantes pour des outils déjà visibles : correction des sous-titres, contrôle qualité, annulation, bibliothèque de médias, préréglages d'export.
2. Qualifier l'export réel : installer le module Python websocket et rejouer le test ignoré.
3. Tests des outils sans test : remplacement de média, aimant, sélection multiple, fondus du mixage, sous-titres SRT/VTT.
4. Lacunes P0 : suppression avec raccord côté bot, extraction audio en piste, voix off au micro, import SRT.
5. Interface mobile : barre défilante et sous-menus, une fois les captures de référence reçues.

Ni fusion, ni déploiement, ni dépense n'ont eu lieu.
