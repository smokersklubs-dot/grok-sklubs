# Matrice des outils du Studio Vidéo (VIDEO TOOLS MASTER)

Fichier généré par `node scripts/video-tools-master.mjs` à partir de [VIDEO-TOOLS-MASTER.json](VIDEO-TOOLS-MASTER.json). Ne pas l'éditer à la main.

## Ce que cette matrice affirme et n'affirme pas

- « Existant qualifié » signifie : code, accès par l'interface ou par un bot, et un test automatisé hors ligne qui passe. Cela ne couvre ni la fluidité sur téléphone, ni la fidélité d'un export réel, ni un modèle réel.
- Aucun outil n'a été vérifié sur un appareil iOS ou Android. Seul l'export MP4 a été rejoué avec FFmpeg et Chromium réels (test `studio-pipeline-e2e`) ; HyperFrames et les techniques d'animation ne l'ont pas été.
- Le catalogue cible n'a pas été gonflé : une capacité sans implémentation trouvée est « manquante », pas planifiée comme faite.

## Synthèse

| N° | Famille | existant qualifié | existant à raccorder | incomplet | manquant | matériel incompatible | Total |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Montage vidéo | 7 | 4 | 1 | 5 | 0 | 17 |
| 2 | Audio et musique | 8 | 5 | 0 | 4 | 1 | 18 |
| 3 | Texte et typographie | 4 | 3 | 0 | 4 | 0 | 11 |
| 4 | Légendes et sous-titres | 3 | 3 | 0 | 3 | 0 | 9 |
| 5 | Effets visuels | 3 | 0 | 0 | 4 | 0 | 7 |
| 6 | Transitions | 1 | 0 | 1 | 2 | 0 | 4 |
| 7 | Étalonnage professionnel | 10 | 1 | 0 | 4 | 0 | 15 |
| 8 | Superposition et compositing | 7 | 0 | 1 | 2 | 1 | 11 |
| 9 | Animation et images clés | 2 | 1 | 1 | 2 | 0 | 6 |
| 10 | Vitesse et contrôle temporel | 2 | 0 | 0 | 4 | 0 | 6 |
| 11 | Filtres | 1 | 1 | 0 | 1 | 0 | 3 |
| 12 | Stickers | 0 | 1 | 0 | 2 | 0 | 3 |
| 13 | Dessin | 0 | 1 | 0 | 1 | 0 | 2 |
| 14 | Format | 1 | 0 | 0 | 1 | 0 | 2 |
| 15 | Arrière-plan | 1 | 1 | 0 | 0 | 0 | 2 |
| 16 | Transformation | 3 | 1 | 0 | 1 | 0 | 5 |
| 17 | Médias IA | 0 | 2 | 0 | 0 | 0 | 2 |
| 18 | Avatars IA | 0 | 0 | 0 | 0 | 1 | 1 |
| 19 | Retouche IA | 0 | 0 | 0 | 0 | 3 | 3 |
| 20 | Amélioration vidéo | 1 | 0 | 0 | 0 | 3 | 4 |
| 21 | Motion Design | 0 | 4 | 0 | 2 | 0 | 6 |
| 22 | Montage automatique | 4 | 2 | 0 | 0 | 0 | 6 |
| 23 | Montage multicaméra | 0 | 0 | 0 | 1 | 0 | 1 |
| 24 | Montage par transcription | 0 | 0 | 1 | 0 | 0 | 1 |
| 25 | Bibliothèque | 2 | 0 | 0 | 1 | 0 | 3 |
| 26 | Identité de marque | 1 | 0 | 1 | 0 | 0 | 2 |
| 27 | Assistant réalisateur | 2 | 0 | 0 | 1 | 0 | 3 |
| 28 | Gestion des projets | 2 | 1 | 0 | 1 | 0 | 4 |
| 29 | Export professionnel | 2 | 1 | 0 | 1 | 0 | 4 |
| 30 | Réseaux sociaux | 0 | 2 | 0 | 1 | 0 | 3 |
| | **Total** | **67** | **34** | **6** | **48** | **9** | **164** |

## Correspondance avec les commandes illustratives

| Illustratif | Contrat réel du dépôt |
| --- | --- |
| `clip.split` | video_studio_edit {op:split} |
| `clip.speed` | video_studio_edit {op:update, set:{speed}} |
| `color.adjust` | aucun (étalonnage manquant) |
| `audio.add` | video_studio_edit {op:add_clip} |
| `captions.generate` | video_studio_from_rush (Whisper) + video_studio_edit {op:captions} |
| `transition.add` | video_studio_edit {op:update, set:{transition}} |
| `tracking.run` | video_studio_reframe (suivi pour recadrage seulement) |
| `keyframe.add` | video_studio_edit {op:keyframe} |
| `media.generate` | video_generate / image_generate |
| `project.render` | video_studio_render |

## 1. Montage vidéo

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Scinder à la tête de lecture (`f01.split`) | existant qualifié | P0 | `video_studio_edit:split` | `studioTimelineOps.ts`, `studioops.ts` | `StudioTimeline.tsx`, `StudioPhoneBar.tsx` | `studio-motion.test.ts`, `studio-features.test.ts` | — |
| Rogner (début / fin) (`f01.trim`) | existant qualifié | P0 | `video_studio_edit:trim` | `studioTimelineOps.ts`, `studioops.ts` | `StudioTimeline.tsx` | `studio-motion.test.ts` | — |
| Déplacer (`f01.move`) | existant qualifié | P0 | `video_studio_edit:move` | `studioTimelineOps.ts`, `studioops.ts` | `StudioTimeline.tsx` | `studio-motion.test.ts` | — |
| Dupliquer (`f01.duplicate`) | existant qualifié | P0 | `video_studio_edit:duplicate` | `studioTimelineEdit.ts`, `studioops.ts` | `StudioPhoneBar.tsx` | `studio-motion.test.ts` | — |
| Supprimer (`f01.delete`) | existant qualifié | P0 | `video_studio_edit:delete` | `studioTimelineEdit.ts`, `studioops.ts` | `StudioPhoneBar.tsx` | `studio-motion.test.ts` | — |
| Remplacer le média d'un plan (`f01.replace-media`) | existant à raccorder | P0 | `video_studio_edit:update` | `studioops.ts` | `StudioShotPanel.tsx` | — | à faire : test |
| Suppression avec raccord (ripple) (`f01.ripple-delete`) | existant qualifié | P0 | `video_studio_edit:delete` | `studioTimelineEdit.ts`, `studioops.ts` | `StudioTimeline.tsx` | `studio-motion.test.ts` | Même règle côté éditeur et côté bot (avant reste, dedans se replie, après recule) : calques, sous-titres, mots, repères, musique. |
| Magnétisme (aimant sur coupes, tête de lecture, temps forts) (`f01.magnet`) | existant à raccorder | P0 | — | `studioTimelineOps.ts` | `StudioTimeline.tsx` | — | à faire : bot, test. Aide de manipulation : pas de commande bot utile. |
| Sélection multiple (`f01.multi-select`) | existant à raccorder | P0 | `video_studio_edit:batch` | `studioTimelineEdit.ts` | `StudioTimeline.tsx` | — | à faire : test |
| Grouper / dégrouper (`f01.group`) | existant qualifié | P1 | `video_studio_edit:break_apart` | `studioops.ts`, `studiolayers.ts` | — | `studio-motion.test.ts` | Calques d'animation uniquement (type group) ; pas de groupe de clips vidéo. |
| Repères de timeline (`f01.markers`) | existant à raccorder | P1 | — | `studioTimelineEdit.ts`, `videostudio.ts` | `StudioTimeline.tsx` | `studio-layers.test.ts` | à faire : bot |
| Montage en J / en L (`f01.jl-cut`) | incomplet | P1 | `video_studio_edit:update` | `studioclips.ts` | — | — | à faire : ui, test. Un son indépendant a son propre départ : un J/L se fait à la main, sans paire liée. |
| Inverser la lecture (`f01.reverse`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Arrêt sur image (`f01.freeze`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Rolling edit (`f01.rolling-edit`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Slip edit / Slide edit (`f01.slip-slide`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Piste magnétique (remplissage automatique des trous) (`f01.magnetic-track`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 2. Audio et musique

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Importer une musique (`f02.music-import`) | existant à raccorder | P0 | `video_studio_edit:add_clip` | `studioclips.ts` | `StudioLibraryAudio.tsx` | `studio-features.test.ts` | à faire : test |
| Volume d'une piste (`f02.volume`) | existant qualifié | P0 | `video_studio_edit:update` | `studioclips.ts`, `studioAudio.ts` | `StudioClipTools.tsx` | `studio-features.test.ts` | — |
| Courbe de volume / fondus (`f02.volume-curve`) | existant qualifié | P0 | `video_studio_edit:update` | `studioclips.ts` | `StudioLevels.tsx` | `studio-features.test.ts` | — |
| Fondu entrant et sortant du mixage général (`f02.mix-fade`) | existant à raccorder | P0 | — | `studioAudio.ts` | `StudioSoundSettings.tsx` | — | à faire : bot, test |
| Atténuation sous les voix (`f02.ducking`) | existant qualifié | P0 | `video_studio_plan` | `studioducking.ts` | `StudioDucking.tsx` | `studio-features.test.ts` | — |
| Réduction du bruit de la voix (`f02.noise-reduction`) | existant à raccorder | P0 | — | `studioclean.ts` | `StudioSoundSettings.tsx` | — | à faire : bot, audio-réel. calcul : cpu (FFmpeg, bureau Linux du bot). Tâche d'arrière-plan ; aucune commande bot directe. |
| Normalisation sonore (LUFS / crête) (`f02.loudness`) | existant qualifié | P0 | `video_studio_render` | `studioplatforms.ts` | — | `studio-features.test.ts`, `studio-pipeline-e2e.test.ts` | Passe loudnorm ; export réel TikTok et YouTube rejoué à −14 LUFS (FFmpeg réel, 13 déc. 2026). |
| Mixage multipiste (`f02.multitrack`) | existant qualifié | P0 | `video_studio_edit:add_clip` | `studioclips.ts`, `studioAudio.ts` | `StudioTimeline.tsx` | `studio-features.test.ts` | — |
| Synchronisation sur le rythme (`f02.beat-sync`) | existant qualifié | P0 | `video_studio_audio_rhythm` | `studiorhythm.ts`, `studiopresets.ts` | — | `studio-presets.test.ts`, `studio-pacing.test.ts` | — |
| Voix off par réplique (prises, solo) (`f02.voice-takes`) | existant à raccorder | P0 | — | `studioretakes.ts` | `StudioSpeech.tsx` | `studio-features.test.ts` | à faire : bot |
| Musique de film générée (`f02.score`) | existant à raccorder | P1 | — | `studioscore.ts` | `StudioScore.tsx` | `studio-series.test.ts` | à faire : bot, modèle-réel. calcul : service ou GPU externe |
| Extraire le son d'une vidéo en piste (`f02.audio-extract`) | existant qualifié | P0 | `video_studio_edit:add_clip` | `studioTimelineEdit.ts`, `studioclips.ts` | `StudioEditor.tsx` | `studio-motion.test.ts` | Piste sonore sur le même passage et à la même vitesse (calque image conservé). Bouton « Extraire le son » dans la barre mobile ; le bot utilise add_clip avec le chemin de la vidéo. |
| Enregistrement voix off au micro (`f02.voice-record`) | existant qualifié | P0 | `video_studio_edit:add_clip` | `StudioEditor.tsx` | `StudioEditor.tsx` | `studio-voice-srt.test.mjs` | Bouton « Voix off » de la barre mobile (MediaRecorder, dépôt, nouvelle piste au point de lecture). Test navigateur avec micro factice de Chromium (ton de test, pas une voix) ; refus du micro testé. Pas essayé sur un vrai micro de téléphone. |
| Balance gauche/droite (`f02.pan`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |
| Égaliseur (`f02.eq`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |
| Compresseur / limiteur (`f02.compressor-limiter`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |
| Suppression des échos (`f02.echo-removal`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Isolation de la voix (séparation neuronale) (`f02.voice-isolation`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU ou modèle externe. Hors adaptation actuelle (docs/STUDIO-VIDEO.md). |

## 3. Texte et typographie

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ajouter du texte (`f03.add-text`) | existant qualifié | P0 | `video_studio_edit:add_layer` | `studioops.ts`, `studiolayers.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts` | — |
| Modèles de texte (titres, tiers inférieurs, citations, listes) (`f03.text-templates`) | existant qualifié | P1 | `video_studio_edit:preset`, `video_studio_catalog` | `studiomotionpresets.ts` | `StudioPresetPicker.tsx` | `studio-motion.test.ts` | 41 préréglages en 10 catégories. |
| Texte animé (mots, masque, lettres, tiers inférieur) (`f03.text-animation`) | existant qualifié | P1 | `video_studio_edit:update` | `studiopresets.ts`, `studioPresets.ts` | `StudioShotPanel.tsx` | `studio-presets.test.ts` | — |
| Contours et ombres (`f03.text-outline-shadow`) | existant à raccorder | P1 | `video_studio_edit:update` | `studiolayers.ts`, `studioeffects.ts` | — | — | à faire : test |
| Alignement, taille, graisse, majuscules (`f03.text-align`) | existant qualifié | P1 | `video_studio_edit:update` | `studiolayers.ts` | — | `studio-motion.test.ts` | — |
| Texte vers parole (Piper) (`f03.tts`) | existant à raccorder | P0 | — | `studiomp4.ts` | `StudioSpeech.tsx` | `studio-features.test.ts` | à faire : bot |
| Génériques / frise animée HyperFrames (`f03.credits`) | existant à raccorder | P1 | `video_studio_from_rush` | `studiomotion.ts` | `StudioCredits.tsx` | `studio-motion.test.ts` | à faire : export-réel |
| Bibliothèque de polices importables (`f03.font-library`) | manquant | P1 | — | — | — | — | Polices fixes du moteur ; aucune importation. |
| Texte 3D (`f03.text-3d`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Dégradés de texte (`f03.text-gradient`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Espacement des caractères (`f03.letter-spacing`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 4. Légendes et sous-titres

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Transcription automatique (Whisper local) (`f04.transcribe`) | existant qualifié | P0 | `video_studio_from_rush` | `studiorush.ts`, `studiocaptions.ts` | — | `studio-rush-captions.test.ts` | — |
| Sous-titres mot par mot animés (`f04.word-captions`) | existant à raccorder | P0 | `video_studio_edit:captions` | `studiowords.ts`, `studioWordCaptions.ts` | `StudioWordCaptions.tsx` | `studio-features.test.ts` | à faire : export-réel |
| Styles dynamiques (look, couleur, accent, emplacement, emoji) (`f04.caption-styles`) | existant à raccorder | P0 | `video_studio_edit:captions` | `studiowords.ts` | — | — | à faire : test |
| Correction du texte et des repères (`f04.caption-edit`) | existant qualifié | P0 | `video_studio_edit:caption_set`, `video_studio_edit:caption_delete` | `studioSubtitles.ts`, `studioops.ts` | `StudioSubtitles.tsx` | `studio-motion.test.ts` | — |
| Import / export SRT et VTT (`f04.srt-vtt`) | existant qualifié | P0 | `video_studio_edit:captions_import` | `studioSubtitles.ts`, `studiosubtitleparse.ts`, `studioops.ts` | `StudioSubtitles.tsx` | `studio-motion.test.ts`, `studio-voice-srt.test.mjs` | Analyseur commun bot et interface ; export relu à l'identique (test serveur) ; import par fichier réel testé dans Chromium (fichier valide, chevauchement et fichier illisible refusés). |
| Sous-titres incrustés à l'export (`f04.burn-in`) | existant à raccorder | P0 | `video_studio_render` | `studiomp4.ts` | — | — | à faire : export-réel |
| Traduction multilingue des sous-titres (`f04.translate`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Identification des intervenants (`f04.speaker-id`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Paroles de chansons synchronisées (`f04.lyrics`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 5. Effets visuels

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 effets (grain, lueur, VHS, mosaïque, flou, ombre…) (`f05.effects`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set`, `video_studio_edit:effect_remove` | `studioeffects.ts`, `studioEffects.ts` | `StudioClipTools.tsx` | `studio-motion.test.ts` | — |
| Combinaison (6 effets par élément) et intensité (`f05.effect-chain`) | existant qualifié | P1 | `video_studio_edit:effect_add` | `studioeffects.ts` | — | `studio-motion.test.ts` | — |
| Calque d'effet global (adjust) (`f05.adjust-layer`) | existant qualifié | P1 | `video_studio_edit:add_layer` | `studiolayers.ts` | — | `studio-motion.test.ts` | — |
| Particules, pluie, neige, fumée (`f05.particles`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Flou cinétique réel (`f05.motion-blur`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Reflets et lentilles (`f05.lens`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Effets corporels (suivi du corps) (`f05.body-effects`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 6. Transitions

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 22 transitions classiques et stylisées (`f06.transitions`) | existant qualifié | P0 | `video_studio_edit:update` | `studiopresets.ts`, `studioeffects.ts`, `studioStylized.ts` | `StudioShotPanel.tsx` | `studio-presets.test.ts`, `studio-motion.test.ts` | — |
| Durée et courbe d'une transition (`f06.transition-duration`) | incomplet | P1 | — | `studiopresets.ts` | — | — | à faire : ui, bot. Durée fixe par transition ; aucun réglage de courbe. |
| Transition par masque personnalisé (`f06.transition-mask`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Transition 3D (`f06.transition-3d`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 7. Étalonnage professionnel

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Looks de film (neutre, chaud, ciné, noir et blanc doux) (`f07.looks`) | existant qualifié | P1 | `video_studio_edit:film` | `studiopresets.ts`, `studioPresets.ts` | `StudioFilmPanel.tsx` | `studio-presets.test.ts`, `studio-motion.test.ts` | — |
| Exposition et contraste (`f07.exposure-contrast`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-phone.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits). Export réel rejoué : écart moyen 2,85/255 avec la prédiction de la fonction (13 déc. 2026). Appareil réel non testé. |
| Luminosité et saturation (`f07.saturation-brightness`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-phone.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits). Export réel rejoué : écart moyen 2,85/255 avec la prédiction de la fonction (13 déc. 2026). Appareil réel non testé. |
| Température et teinte (`f07.temperature-tint`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-phone.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits). Export réel rejoué : écart moyen 2,85/255 avec la prédiction de la fonction (13 déc. 2026). Appareil réel non testé. |
| Hautes lumières et ombres (`f07.highlights-shadows`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-phone.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits). Export réel rejoué : écart moyen 2,85/255 avec la prédiction de la fonction (13 déc. 2026). Appareil réel non testé. |
| Blancs et noirs (`f07.blacks-whites`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-phone.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits). Export réel rejoué : écart moyen 2,85/255 avec la prédiction de la fonction (13 déc. 2026). Appareil réel non testé. |
| Courbes RGB (`f07.rgb-curves`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGradePanel.tsx`, `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-grade-ui.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits, tables de 17³ à 33³). Export réel rejoué (Chromium + FFmpeg) : écart moyen 3,08/255 avec la prédiction pour un grade riche déplaçant l'image de 21,2/255 (13 déc. 2026). Appareil réel non testé. |
| HSL (8 bandes de teinte) (`f07.hsl`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGradePanel.tsx`, `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-grade-ui.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits, tables de 17³ à 33³). Export réel rejoué (Chromium + FFmpeg) : écart moyen 3,08/255 avec la prédiction pour un grade riche déplaçant l'image de 21,2/255 (13 déc. 2026). Appareil réel non testé. |
| Roues colorimétriques (lift, gamma, gain) (`f07.wheels`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts` | `StudioGradePanel.tsx`, `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-grade-ui.test.mjs`, `studio-pipeline-e2e.test.ts` | Effet « grade » (sRVB 8 bits, tables de 17³ à 33³). Export réel rejoué (Chromium + FFmpeg) : écart moyen 3,08/255 avec la prédiction pour un grade riche déplaçant l'image de 21,2/255 (13 déc. 2026). Appareil réel non testé. |
| Import de LUT (.cube 3D) (`f07.lut-import`) | existant qualifié | P1 | `video_studio_edit:effect_add`, `video_studio_edit:effect_set` | `studioGrade.ts`, `studioeffects.ts`, `studiolut.ts` | `StudioGradePanel.tsx`, `StudioGraphics.tsx` | `studio-motion.test.ts`, `studio-grade.test.mjs`, `studio-grade-ui.test.mjs`, `studio-pipeline-e2e.test.ts` | Fichier .cube 3D lu dans l'éditeur ou depuis la bibliothèque du bot, rééchantillonné en 17³ et stocké dans le projet ; LUT 1D refusées. Export réel rejoué : écart moyen 3,08/255 (13 déc. 2026). Appareil réel non testé. |
| Duotone, poster, mono, vignette (pseudo-étalonnage par effets) (`f07.grade-effects`) | existant à raccorder | P1 | `video_studio_edit:effect_add` | `studioeffects.ts` | — | `studio-motion.test.ts` | à faire : export-réel. Ne remplace pas un étalonnage. |
| Histogramme (`f07.histogram`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Vectorscope (`f07.vectorscope`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Waveform vidéo (`f07.waveform`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Correspondance colorimétrique entre plans (`f07.shot-match`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 8. Superposition et compositing

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Calques vidéo et image indépendants (`f08.video-layers`) | existant qualifié | P0 | `video_studio_edit:add_clip` | `studioclips.ts` | `StudioComposite.tsx` | `studio-features.test.ts` | — |
| Image dans l'image (`f08.pip`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts` | `StudioComposite.tsx` | `studio-features.test.ts` | — |
| Incrustation chromatique (fond vert) (`f08.chroma-key`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts`, `studioComposite.ts` | `StudioComposite.tsx` | `studio-features.test.ts` | Détection du fond par échantillonnage navigateur ; décors complexes hors cadre. |
| 15 modes de fusion (`f08.blend`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts` | `StudioComposite.tsx` | `studio-features.test.ts` | — |
| Transparence (`f08.opacity`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts` | — | `studio-features.test.ts` | — |
| Masques géométriques (cercle, ellipse, losange, coins arrondis) (`f08.shape-masks`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts`, `studiolayers.ts` | — | `studio-features.test.ts`, `studio-motion.test.ts` | — |
| Ordre des calques (`f08.layer-order`) | existant qualifié | P1 | `video_studio_edit:order` | `studioops.ts` | — | `studio-motion.test.ts` | — |
| Suivi de sujet (cadrage) (`f08.subject-tracking`) | incomplet | P1 | `video_studio_reframe` | `studioreframe.ts` | — | `studio-reframe.test.ts` | à faire : ui. Sert au recadrage ; pas de suivi d'objet pour y attacher un calque. |
| Masques libres animés (`f08.custom-masks`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Détourage automatique (`f08.matting`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU ou modèle externe |
| Composition 3D (`f08.compose-3d`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 9. Animation et images clés

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Images clés (position, échelle, rotation, opacité) (`f09.keyframes`) | existant qualifié | P1 | `video_studio_edit:keyframe`, `video_studio_edit:delete_keyframe`, `video_studio_edit:move_keyframe` | `studioops.ts`, `studioMotionMath.ts` | `StudioKeyframes.tsx` | `studio-motion.test.ts` | — |
| Accélération et décélération (8 courbes nommées) (`f09.easing`) | existant qualifié | P1 | `video_studio_edit:keyframe` | `studiolayers.ts` | — | `studio-motion.test.ts` | — |
| Animations d'entrée, sortie et boucle (préréglages) (`f09.entry-exit-loop`) | existant à raccorder | P1 | `video_studio_edit:preset` | `studiomotionpresets.ts` | — | `studio-motion.test.ts` | à faire : ui-mobile |
| Courbes de Bézier libres (`f09.bezier`) | incomplet | P1 | — | `studiolayers.ts` | — | — | à faire : ui, bot. Courbes nommées seulement. |
| Position Z (`f09.z-axis`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Trajectoires personnalisées (`f09.motion-paths`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 10. Vitesse et contrôle temporel

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Ralenti, accélération, vitesse personnalisée (×0,25 à ×4) (`f10.speed`) | existant qualifié | P0 | `video_studio_edit:update` | `studioclips.ts`, `studioSpeed.ts` | `StudioClipTools.tsx` | `studio-features.test.ts` | — |
| Conservation de la tonalité (`f10.pitch-keep`) | existant qualifié | P1 | `video_studio_edit:update` | `studioSpeed.ts` | — | `studio-features.test.ts` | — |
| Courbes de vitesse (`f10.speed-curve`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |
| Speed ramping (`f10.speed-ramp`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |
| Remappage temporel (`f10.time-remap`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Interpolation d'images (`f10.frame-interp`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 11. Filtres

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Filtres prédéfinis (looks du film) (`f11.looks-filters`) | existant qualifié | P1 | `video_studio_edit:film` | `studiopresets.ts` | `StudioFilmPanel.tsx` | `studio-presets.test.ts` | 4 looks seulement. |
| Préréglages d'effets par élément (`f11.effect-presets`) | existant à raccorder | P1 | `video_studio_edit:effect_add` | `studioeffects.ts` | — | `studio-motion.test.ts` | à faire : ui-mobile |
| Préréglages personnalisés enregistrables (`f11.custom-presets`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 12. Stickers

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Stickers statiques et animés, GIF (`f12.stickers`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Emojis dans les sous-titres (`f12.emoji-captions`) | existant à raccorder | P1 | `video_studio_edit:captions` | `studiowords.ts` | — | — | à faire : test |
| Mascottes / compagnons dans le studio vidéo (`f12.mascots`) | manquant | P1 | — | — | — | — | Aucun raccordement trouvé dans le code du studio. |

## 13. Dessin

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Formes et tracés animés (7 formes, contour progressif) (`f13.shapes`) | existant à raccorder | P1 | `video_studio_edit:add_layer` | `studiolayers.ts` | `StudioGraphics.tsx` | `studio-motion.test.ts` | à faire : ui-mobile |
| Pinceaux et annotations à main levée (`f13.freehand`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 14. Format

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Formats 9:16, 16:9, 1:1 et plateformes (TikTok, Reels, Shorts, YouTube, carré) (`f14.platforms`) | existant qualifié | P0 | `video_studio_edit:platform` | `studioplatforms.ts` | `StudioExportPreset.tsx` | `studio-reframe.test.ts`, `studio-features.test.ts`, `studio-motion.test.ts` | — |
| 4:5, 21:9 et dimensions libres (`f14.custom-size`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |

## 15. Arrière-plan

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Fonds animés (dégradé, nuages, vagues, grille, points, étoiles, formes) (`f15.background-layers`) | existant qualifié | P1 | `video_studio_edit:add_layer` | `studiolayers.ts` | — | `studio-motion.test.ts` | — |
| Fond flou derrière une image (parallaxe) (`f15.blur-fill`) | existant à raccorder | P1 | `video_studio_edit:update` | `studiopresets.ts` | — | `studio-presets.test.ts` | à faire : export-réel |

## 16. Transformation

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Recadrage par bord (`f16.crop`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts` | `StudioComposite.tsx` | `studio-features.test.ts` | — |
| Miroir et rotation (`f16.mirror-rotate`) | existant qualifié | P1 | `video_studio_edit:update` | `studioclips.ts` | — | `studio-features.test.ts` | — |
| Recadrage intelligent vers un autre format (`f16.reframe`) | existant qualifié | P1 | `video_studio_reframe` | `studioreframe.ts`, `studioreframetools.ts` | — | `studio-reframe.test.ts` | calcul : cpu (analyse du sujet) |
| Zones de sécurité plateforme (`f16.safe-guides`) | existant à raccorder | P1 | — | `studioplatforms.ts` | `StudioSafeGuides.tsx` | — | à faire : bot. Zones de sécurité des plateformes ; celles des encoches iOS/Android sont à vérifier sur appareil. |
| Perspective (`f16.perspective`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 17. Médias IA

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Génération de vidéo (carte graphique, Higgsfield, service) (`f17.generate-video`) | existant à raccorder | P1 | `video_generate` | `tools-media.ts` | — | `ai-video-label.test.ts` | à faire : modèle-réel, timeline. calcul : GPU (Wan2GP) ou service. Le résultat se place ensuite par add_clip. |
| Génération d'image / illustration (`f17.generate-image`) | existant à raccorder | P1 | `image_generate` | `tools-media.ts` | — | — | à faire : modèle-réel, test. calcul : GPU ou service |

## 18. Avatars IA

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Avatar parlant, voix, synchronisation labiale (`f18.talking-avatar`) | matériel incompatible | P2 | — | `consent.ts` | — | — | calcul : GPU ou service. Seul le garde-fou de consentement existe ; aucun moteur. |

## 19. Retouche IA

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Suppression d'objet (`f19.object-removal`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU ou modèle externe |
| Remplacement de fond (`f19.bg-replace`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU ou modèle externe |
| Détourage vidéo (`f19.video-matting`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU ou modèle externe |

## 20. Amélioration vidéo

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Netteté (`f20.sharpen`) | existant qualifié | P1 | `video_studio_edit:effect_add` | `studioeffects.ts` | — | `studio-motion.test.ts` | — |
| Stabilisation (`f20.stabilize`) | matériel incompatible | P2 | — | — | — | — | calcul : cpu lourd ou GPU. Hors adaptation actuelle (docs/STUDIO-VIDEO.md). |
| Réduction du bruit vidéo (`f20.video-denoise`) | matériel incompatible | P2 | — | — | — | — | calcul : cpu lourd ou GPU |
| Agrandissement vidéo (`f20.upscale`) | matériel incompatible | P2 | — | — | — | — | calcul : GPU |

## 21. Motion Design

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Calques animés HyperFrames incrustés à l'export (`f21.hyperframes`) | existant à raccorder | P1 | `video_studio_from_rush` | `studiomotion.ts` | `StudioMotionEditor.tsx` | `studio-motion.test.ts` | à faire : export-réel |
| Techniques d'animation (collage rétro, Améthyste, doodle…) (`f21.techniques`) | existant à raccorder | P1 | `video_workflow` | `studioTechniques.ts`, `studioAmethyst.ts` | — | `studio-workflows.test.ts` | à faire : export-réel |
| Moteur Canvas commun aperçu et export (`f21.canvas-motion`) | existant à raccorder | P1 | — | `studiocanvassource.ts`, `studioMotionMath.ts` | — | `studio-layers.test.ts` | à faire : export-réel. Même code en aperçu et en export (vérifié par lecture, export réel non rejoué ici). |
| Lottie (`f21.lottie`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |
| Three.js dans la timeline vidéo (`f21.three`) | existant à raccorder | P2 | — | `creative-three-tools.ts` | — | — | à faire : timeline. Outils Three.js du studio Création, non raccordés à la timeline vidéo. |
| Calques SVG importés (`f21.svg`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 22. Montage automatique

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Dérushage : suppression des silences et reprises (`f22.rough-cut`) | existant qualifié | P0 | `video_studio_from_rush` | `studioroughcut.ts`, `studioroughanalysis.ts` | `StudioRoughCut.tsx` | `studio-rough-cut.test.ts` | — |
| Film à partir d'un brief (plan, révision, suivi) (`f22.brief-to-film`) | existant qualifié | P0 | `video_studio_plan`, `video_studio_plan_revise`, `video_studio_plan_status` | `studioplan.ts`, `studioplantools.ts` | `StudioPlanBoard.tsx` | `studio-plan.test.ts`, `studio-paid-guard.test.ts` | — |
| Série de films (`f22.series`) | existant qualifié | P1 | `video_studio_series` | `studioseries.ts`, `studioseriestool.ts` | — | `studio-series.test.ts` | — |
| Rythme et zooms automatiques (`f22.pacing`) | existant à raccorder | P0 | — | `studiopacing.ts`, `studioClipZoom.ts` | `StudioPacing.tsx` | `studio-pacing.test.ts` | à faire : bot |
| Plans de coupe automatiques (`f22.cutaways`) | existant qualifié | P1 | `video_studio_cutaways` | `studiocutaways.ts`, `studiocutawaytool.ts` | `StudioCutaways.tsx` | `studio-cutaways.test.ts` | — |
| Vérification du résultat par image fixe (`f22.autopilot-check`) | existant à raccorder | P0 | `video_studio_still` | `studiobottools.ts` | — | — | à faire : test |

## 23. Montage multicaméra

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Synchronisation et changement de caméra (`f23.multicam`) | manquant | P2 | — | — | — | — | Aucune implémentation. |

## 24. Montage par transcription

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Montage en éditant le texte prononcé (`f24.transcript-edit`) | incomplet | P1 | — | `studiowords.ts`, `studioroughcut.ts` | — | — | à faire : ui, bot, test. Les mots sont chronométrés ; la coupe par édition du texte n'est pas câblée. |

## 25. Bibliothèque

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Bibliothèque de médias du projet et du bot (`f25.media-bin`) | existant qualifié | P0 | `video_studio_library`, `video_studio_edit:add_clip` | `studiobottools.ts`, `videostudio.ts` | `StudioMediaBin.tsx` | `studio-motion.test.ts` | — |
| Modèles (41 préréglages) (`f25.templates`) | existant qualifié | P1 | `video_studio_catalog` | `studiomotionpresets.ts` | — | `studio-motion.test.ts` | — |
| Favoris et ressources personnelles classées (`f25.favorites`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 26. Identité de marque

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Couleurs de marque appliquées à tous les préréglages (`f26.brand-colors`) | existant qualifié | P1 | `video_studio_edit:brand` | `studioops.ts` | `BrandKit.tsx` | `studio-motion.test.ts` | — |
| Logos, polices, introductions de marque (`f26.brand-kit`) | incomplet | P1 | — | `BrandKit.tsx` | — | — | à faire : bot, timeline. Kit de marque présent ailleurs ; raccord au studio non constaté. |

## 27. Assistant réalisateur

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Assistant réalisateur (plan, révision, garde-fou de prix) (`f27.director`) | existant qualifié | P0 | `video_studio_plan`, `video_studio_plan_revise` | `studioplantools.ts`, `studiopaidguard.ts` | — | `studio-plan.test.ts`, `studio-paid-guard.test.ts` | — |
| Contrôle avant export (noir, gel, trou, accroche, son) (`f27.quality-check`) | existant qualifié | P0 | `video_studio_check` | `studioquality.ts` | `StudioQualityCheck.tsx` | `studio-motion.test.ts`, `studio-features.test.mjs` | Contrôle de la timeline (couverture, trous, accroche, diaporama, durée, préréglage) lisible par les bots ; noir et gel exigent des images échantillonnées, donc l'éditeur seul. |
| Commandes vocales de montage (`f27.voice-commands`) | manquant | P1 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 28. Gestion des projets

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Versions, brouillon automatique et retour à une version (`f28.versions`) | existant qualifié | P0 | `video_studio_restore` | `studioAutosave.ts`, `videostudio.ts`, `studiobottools.ts` | `StudioKeepVersion.tsx` | `studio-autosave.test.ts`, `studio-motion.test.ts` | — |
| Conflit utilisateur / bot (version périmée refusée) (`f28.stale-guard`) | existant qualifié | P0 | `video_studio_edit` | `studiobottools.ts` | — | `studio-motion.test.ts` | — |
| Annuler / rétablir dans l'éditeur (`f28.undo-redo`) | existant à raccorder | P0 | `video_studio_restore` | `studioTimelineOps.ts` | `StudioTopBar.tsx` | — | à faire : test |
| Commentaires sur le projet (`f28.comments`) | manquant | P2 | — | — | — | — | Aucune implémentation trouvée dans le studio. |

## 29. Export professionnel

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Export MP4 H.264/AAC, file persistante (`f29.mp4-export`) | existant qualifié | P0 | `video_studio_render`, `video_studio_render_status` | `studiomp4.ts`, `studioqueue.ts` | `StudioMp4.tsx` | `studio-jobs.test.ts`, `studio-pipeline-e2e.test.ts` | Export réel rejoué le 13 déc. 2026 (FFmpeg et Chromium réels, TikTok et YouTube, 30 i/s). Pas de vérification sur appareil. |
| Préréglages plateforme (taille, 30 i/s, −14 LUFS) (`f29.platform-presets`) | existant qualifié | P0 | `video_studio_catalog`, `video_studio_edit:platform` | `studioplatforms.ts` | `StudioExportPreset.tsx` | `studio-pipeline-e2e.test.ts`, `studio-motion.test.ts` | — |
| Export multi-formats (`f29.multi-export`) | existant à raccorder | P0 | — | `studiomultiexport.ts` | `StudioMultiExport.tsx` | `studio-jobs.test.ts` | à faire : export-réel, bot |
| Résolution, FPS, débit, codec libres (`f29.custom-encode`) | manquant | P1 | — | — | — | — | Réglages fixes par plateforme. Affiché « Indisponible » avec sa raison dans l'éditeur et listé par video_studio_catalog (studiounavailable.ts). |

## 30. Réseaux sociaux

| Outil | État | Priorité | Commande bot | Moteur | Interface | Tests | Lacunes / remarque |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Déclinaisons par plateforme (`f30.social-variants`) | existant à raccorder | P1 | — | `studiomultiexport.ts` | `StudioMultiExport.tsx` | — | à faire : export-réel, bot |
| Transfert vers Social Studio (`f30.social-handoff`) | existant à raccorder | P1 | — | `social-http.ts` | `SocialStudio.tsx` | `social-studio.test.ts` | à faire : timeline, bot. Publication = action distincte, sous autorisation. |
| Couverture et description générées (`f30.cover-description`) | manquant | P1 | — | — | — | — | Couverture conservée à l'export (test ignoré) ; génération non constatée. |
