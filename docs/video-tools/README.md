# VIDEO TOOLS MASTER : audit du Studio Vidéo

Audit des 30 familles d'outils demandées, fait sur le code de la branche, sans nouveau développement. Le registre ([VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json)) est la source ; la [matrice](MATRICE-OUTILS-VIDEO.md) en est tirée. Contrôle : `node scripts/video-tools-master.mjs --check` (le test `scripts/video-tools-master.test.mjs` vérifie que chaque fichier, chaque test et chaque commande bot cités existent).

## Constat

- 164 outils et opérations relevés, sans gonfler le total. Les « environ 300 » du cahier des charges ne sont pas atteints : le surplus aurait été du remplissage.
- 63 existants qualifiés (code, accès, test hors ligne), 34 à raccorder, 6 incomplets, 52 manquants, 9 qui exigent un GPU ou un modèle.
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

## Barre mobile : captures CapCut et état réel

Les cinq captures CapCut ont été reçues. Ce qu'elles montrent : barre défilante à deux niveaux (catégories, puis sous-menu avec flèche de retour), grand aperçu, timeline à tête de lecture fixe avec pistes « Ajouter un son » et « Ajouter du texte », annuler/rétablir et export en haut. La barre SKLUBOT suit ce principe, avec ses propres libellés et sans reprendre les visuels ni les marques de CapCut.

| Entrée CapCut | Entrée SKLUBOT | Ouvre |
| --- | --- | --- |
| Son | Son ▸ Musique, Son, Voix off | musique du film, piste sonore, enregistrement micro |
| Texte | Texte ▸ Ajouter du texte, Modèles de texte | texte à la tête de lecture, Graphismes |
| Effets | Effets | Graphismes (16 effets, préréglages) |
| Superposition | Superposition | Calques et sons (fusion, incrustation) |
| Légendes | Légendes | panneau Textes et sous-titres |
| Filtres | Filtres | Film (looks) |
| Format | Format | Film (plateforme, format) |
| Modifier | Barre contextuelle d'un élément sélectionné | couper, dupliquer, supprimer, animation, volume, extraire le son |
| Ajuster, Stickers, Générer un fichier multimédia, Avatar IA, Arrière-plan | absentes | aucun outil derrière ; pas de bouton factice (voir la matrice : manquants ou matériel) |

Vérifié par le test navigateur iPhone 13 émulé (`web/scripts/studio-phone.test.mjs`) : liste des entrées, retour, cibles tactiles d'au moins 44 px, enregistrement automatique. Pas de vérification sur appareil réel.

## Raccordements P0 faits

- `video_studio_edit` : `delete` accepte `ripple: true` (suppression avec raccord, même règle que l'éditeur) ; sous-titres : `caption_set`, `caption_delete`, `captions_import` (SRT ou VTT, analyseur commun avec le bouton d'import de l'éditeur, `studiosubtitleparse.ts`).
- Nouveaux outils bot : `video_studio_restore` (ramène une ancienne version comme la plus récente, rien n'est perdu), `video_studio_library` (médias du bot à placer), et les préréglages d'export de chaque plateforme dans `video_studio_catalog`.
- Éditeur : « Extraire le son » (piste sonore sur le même passage d'une vidéo en calque), « Voix off » au micro et « Importer des sous-titres » dans la barre mobile et le volet sous-titres ; 12 chaînes traduites en 7 langues.
- Export MP4 et normalisation sonore : qualifiés hors appareil par le test d'export réel.
- Tests : `server/test/studio-motion.test.ts` (9 tests).

## Reste à faire

1. ~~Voix off et import SRT~~ : exécutés dans Chromium (faux micro, vrais fichiers SRT) par `web/scripts/studio-voice-srt.test.mjs`, qualifiés. Le micro d'un appareil réel reste non vérifié.
2. ~~Contrôle qualité pour les bots~~ : `studioquality.ts` est côté serveur, outil `video_studio_check`. Le noir et le gel d'image restent propres à l'éditeur (ils exigent des images échantillonnées) ; l'outil le dit dans `notChecked`.
3. ~~Préréglages d'export~~ : opération `platform` de `video_studio_edit` (règle `film.platform` et le format d'image, comme le panneau), testée dans `studio-motion`.
4. **HyperFrames et techniques d'animation** : rejeu impossible ici, ils exigent l'image du bureau Linux du bot (`/opt/sklubot/video-tools`) et un démon Docker absent de cette session.
5. **Appareil réel iOS/Android** : seul l'émulation Playwright (iPhone 13) existe dans la CI.
6. **Interface mobile CapCut** : deux niveaux faits ; la piste fantôme « Ajouter un son / Ajouter du texte » est faite (test `studio-phone`, Chromium iPhone 13) ; restent les sous-menus à aperçu immédiat et un essai sur appareil réel.
7. **Étalonnage (13 outils)** : [plan par phases](PLAN-ETALONNAGE.md) : phases 0 et 1 faites (réglages de base, curseurs), courbes, HSL, roues, LUT et scopes à faire ; **hors périmètre** : multicaméra, retouche et avatars IA.

Ni fusion, ni déploiement, ni dépense n'ont eu lieu.
