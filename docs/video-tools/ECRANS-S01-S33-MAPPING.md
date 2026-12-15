# Écrans S01–S33 : état réel et raccordement

Inventaire écran → composant → commande → test, établi sur la branche `claude/hopeful-knuth-057w9h` le 13 décembre 2026, à partir du [registre des outils](VIDEO-TOOLS-MASTER.json) et du cahier de la PR #196 (`docs/VIDEO-STUDIO-PRO-SCREEN-SPEC.md`, branche `docs/video-studio-pro-screen-spec`, non fusionné ici). Ce n'est ni une recette ni une preuve de réalisation : les frames haute fidélité de Claude Design n'existent pas encore dans le dépôt, donc aucun écran n'est « conforme à sa maquette ».

Légende de l'état fonctionnel (moteur + commande + test qui existent aujourd'hui, indépendamment du visuel) :
**Raccordé** = interface, commande bot et test existent · **Partiel** = une partie seulement, écart nommé · **Manquant** = aucun moteur : l'écran doit afficher « indisponible » avec sa raison, jamais un faux bouton · **À vérifier** = je n'ai pas de preuve.

| Écran | Prio | État | Composants | Commande bot | Tests | Écart à raccorder |
| --- | --- | --- | --- | --- | --- | --- |
| S01 Accueil projets | P0 | Partiel | `ArtifactPanel`, `VideoStudio` | `video_studio_read`, `video_studio_library` | `studio-navigation` | Pas d'écran liste/grille avec miniature, durée, statut ; renommer et dupliquer à vérifier |
| S02 Nouveau projet | P0 | Partiel | `VideoStudio` (formulaire) | `video_studio_create` | `studio-navigation` | 4:5 absent du moteur (seuls vertical, carré, large) ; pas d'étape « format puis import » |
| S03 Bibliothèque et import | P0 | Partiel | `StudioMediaBin` | `video_studio_library` | `studio-features`, `studio-phone` | Filtre « Dans le projet » raccordé (médias utilisés par le montage). Restent : onglets appareil/bot, sélection numérotée, import reprenable |
| S04 Montage principal | P0 | Raccordé | `StudioEditor`, `StudioTimeline`, `StudioPhoneBar`, `StudioTopBar`, `StudioTransport` | `video_studio_edit` | `studio-phone`, `studio-timeline`, `studio-timeline-edit` | Pistes fantômes faites ; 320 px sans débordement non mesuré |
| S05 Clip sélectionné | P0 | Raccordé | `StudioPhoneBar`, `StudioClipTools` | `split`, `trim`, `move`, `duplicate`, `delete` (ripple) | `studio-timeline-edit`, `studio-phone`, `studio-motion` | — |
| S06 Montage avancé | P1 | Partiel | `StudioTimeline` | `ripple` (delete), `batch` | `studio-timeline-edit` | Roll, slip, slide absents ; lien audio/vidéo incomplet (J/L) |
| S07 Audio bibliothèque | P0 | Raccordé | `StudioLibraryAudio`, `StudioEditor` (voix off, extraire le son) | `add_clip`, `video_studio_library` | `studio-voice-srt`, `studio-timeline-edit` | Préécoute à vérifier ; micro d'un appareil réel non testé |
| S08 Mixage audio | P0 | Partiel | `StudioLevels`, `StudioDucking`, `StudioSoundSettings` | `update`, `video_studio_plan` | `studio-motion`, `studio-pipeline-e2e` | Solo, balance, EQ, compresseur absents (moteur manquant) |
| S09 Texte et titres | P0 | Raccordé | `StudioGraphics`, `StudioPresetPicker`, `StudioShotPanel` | `add_layer`, `preset`, `update` | `studio-presets`, `studio-motion` | Contours et ombres de texte partiels ; polices importables absentes |
| S10 Sous-titres | P0 | Raccordé | `StudioSubtitles`, `StudioWordCaptions` | `captions`, `caption_set`, `captions_import`, `video_studio_from_rush` | `studio-subtitles`, `studio-voice-srt`, `studio-rush-captions` (serveur) | Traduction et intervenants absents |
| S11 Stickers et dessin | P1 | Manquant | — | — | — | Aucun moteur (stickers, GIF, pinceau) |
| S12 Transitions | P0 | Raccordé | `StudioShotPanel` | `update` | `studio-presets`, `studio-motion` | Durée et courbe : incomplet ; aperçu sans valider à vérifier |
| S13 Effets et filtres | P1 | Raccordé | `StudioClipTools`, `StudioGraphics`, `StudioFilmPanel` | `effect_add`, `effect_set`, `film` | `studio-motion`, `studio-features` | Avant/après et réordonnancement à vérifier |
| S14 Ajuster / couleur | P1 | Raccordé | `StudioGradePanel` | `effect_add`/`effect_set` `grade` | `studio-grade`, `studio-grade-ui`, `studio-pipeline-e2e` | Scopes (histogramme, waveform, vectorscope) manquants |
| S15 Superposition / calques | P0 | Raccordé | `StudioComposite`, `StudioClips` | `add_clip`, `order`, `update` | `studio-composite` | Verrouillage de piste à vérifier |
| S16 Masques et incrustation | P1 | Raccordé | `StudioComposite` | `update` | `studio-composite` | Masques libres et détourage auto absents |
| S17 Animation / images clés | P1 | Raccordé | `StudioKeyframes` | `keyframe`, `move_keyframe`, `delete_keyframe` | `studio-motion` | Courbes de Bézier libres : incomplet |
| S18 Vitesse et temps | P0 | Partiel | `StudioClipTools` | `update` (vitesse, tonalité) | `studio-timeline-edit` | Courbe, rampe, inversion, arrêt : moteur manquant, à marquer indisponible |
| S19 Format / fond / transformation | P0 | Partiel | `StudioFilmPanel`, `StudioComposite`, `StudioSafeGuides` | `film`, `platform`, `update` | `studio-features`, `studio-motion` | 4:5 absent ; fond flou partiel |
| S20 Médias IA / avatar | P1 | Partiel | — | `video_generate`, `image_generate` | — | Pas d'écran avec coût et autorisation avant appel ; avatar : matériel requis |
| S21 Assistant réalisateur | P0 | Raccordé | `StudioPlanBoard` | `video_studio_plan`, `plan_revise`, `plan_status` | `studio-plan`, `studio-pacing` (serveur) | Diff avant application à vérifier |
| S22 Dérushage / montage texte | P1 | Partiel | `StudioRoughCut` | `video_studio_from_rush` | `studio-rough-cut` (serveur), `studio-pipeline-e2e` | Montage en éditant le transcript : incomplet |
| S23 Motion design | P1 | Partiel | `StudioMotionEditor`, `StudioCredits` | `preset`, `video_studio_from_rush` | `studio-motion`, `studio-techniques` | Export HyperFrames non rejoué (image Linux et Docker absents ici) |
| S24 Tracking et retouche IA | P2 | Manquant | — | `video_studio_reframe` (cadrage seul) | — | Moteur de retouche absent : indisponible explicite |
| S25 Multicaméra | P2 | Manquant | — | — | — | Moteur absent : indisponible explicite |
| S26 Versions et commentaires | P0 | Partiel | `StudioKeepVersion`, `ArtifactPanel` (liste, aperçu et restauration des versions) | `video_studio_restore` | `studio-autosave`, `studio-motion`, `studio-phone` | Versions : liste, aperçu d'une version et restauration existent déjà. Commentaires absents (aucun moteur) ; comparaison côte à côte absente |
| S27 Export configuration | P0 | Partiel | `StudioMp4`, `StudioExportPreset`, `StudioMultiExport` | `platform`, `video_studio_render` | `studio-pipeline-e2e` | Codec, FPS et débit libres absents (préréglages seulement) |
| S28 Rendu en cours | P0 | Raccordé | `StudioJobProgress` | `video_studio_render_status` | `studio-pipeline-e2e`, `studio-jobs` (serveur) | Annulation et reprise après redémarrage à vérifier côté interface |
| S29 Export terminé / Social | P0 | Partiel | `StudioMp4`, `SocialStudio` | `video_studio_render_status` | `studio-pipeline-e2e`, `social-studio`, `studio-export-done` | Lecture dans l'application raccordée (même vue en ligne que le chat, avec plages d'octets). Partage natif (feuille de partage du téléphone) : non fait, pas de preuve sur appareil réel |
| S30 Erreurs et récupération | P0 | Partiel | `studioAutosave.ts`, `useStudioAutosave`, `StudioKeepVersion` | version périmée refusée | `studio-autosave`, `studio-offline` | Hors connexion raccordé : note visible, montage conservé, enregistrement repris seul au retour du réseau (testé). Restent : relier un média absent, quota |
| S31 Tablette / paysage | P0 | Partiel | `StudioEditor` (`useStudioLayout`) | — | `studio-phone`, `studio-viewports` | Mesuré en Chromium tactile à 768×1024, 844×390 et 320×568 : pas de débordement, parties dans l'écran, boutons ≥ 44 px (barres de clips agrandies au doigt). Pas de preuve sur iPad ou iPhone réels |
| S32 Desktop professionnel | P0 | Raccordé | `StudioEditor`, `StudioSplitter`, `StudioShortcuts`, `StudioMediaBin` | — | `studio-timeline`, `studio-features` | 1280×720 et 1920×1080 non testés systématiquement |
| S33 Couverture et marque | P1 | Partiel | `StudioExportPreset` (couverture), `BrandKit` | `platform`, `brand` | `studio-pipeline-e2e` | Sélecteur de frame et logo : à vérifier ; description générée absente |

## Décision du propriétaire sur les quatre manques de moteur (13 décembre 2026)

« Indisponible partout » : 4:5 (S02, S19), mixage avancé (S08), courbes de vitesse (S18) et export libre (S27) n'ont pas de moteur et n'en reçoivent pas. L'éditeur les affiche en texte simple avec leur raison (`StudioUnavailable`, jamais un bouton), dans la feuille Film, les réglages de son, le panneau d'un clip et le formulaire de nouveau projet ; `video_studio_catalog` les liste sous `unavailable` pour les bots. Source unique : `server/src/studiounavailable.ts`. Test : `studio-phone` (iPhone 13 émulé et bureau) et `studio-motion`.

## Raccordements faits le 14 décembre 2026

Sans nouveau moteur ni nouvelle fonctionnalité du périmètre : S30 (reprise hors connexion), S31 (mesures aux trois tailles, barres de clips à 44 px au doigt), S29 (lecture de l'export terminé), S03 (filtre « Dans le projet »). S26 : les versions étaient déjà raccordées, le tableau est corrigé.

**Pas raccordé, et pourquoi :**
- S01 (accueil projets avec miniature, durée, statut) : c'est un écran nouveau, dont les frames Claude Design ne sont pas dans le dépôt ; je n'invente pas sa conception.
- S30 « relier un média absent » : demande un sélecteur de remplacement qui n'existe pas encore.
- S26 commentaires, S29 partage natif : aucun moteur, ou aucune preuve sur appareil réel.

## Lecture

- **P0 raccordés :** S04, S05, S07, S09, S10, S12, S15, S21, S28, S32. Ils attendent la direction artistique, pas un moteur.
- **P0 partiels, avec un écart de moteur nommé :** S02 et S19 (4:5), S08 (solo, balance, égaliseur, compresseur), S18 (courbes de vitesse), S27 (codec, FPS, débit libres). Les raccorder, c'est soit ajouter ce moteur (hors du « sans nouvelle fonctionnalité » du cahier), soit afficher l'état « indisponible » avec sa raison. **Décision prise : indisponible partout** (voir ci-dessus).
- **P0 partiels côté interface seulement :** S01, S03, S26, S29, S30, S31. Les moteurs existent ; il manque l'écran ou la preuve.
- **Manquants, à afficher comme indisponibles :** S11, S24, S25 et les parties de S06, S08, S18, S20 sans moteur (G08 : aucun bouton sans commande ni état indisponible).

## Ce qui bloque la suite

1. Les frames Claude Design (33 écrans et variantes) ne sont pas dans le dépôt : aucune adaptation visuelle fidèle n'est possible avant.
2. La PR #196 n'a que le cahier et la planche filaire. Le travail de cette branche (registre, étalonnage, pistes fantômes, voix off, SRT, `platform`, contrôle qualité) n'est dans aucune PR ; il est poussé sur sa branche seulement.
3. Preuves physiques (iPhone, Android, Safari, Chrome, shells natifs) : aucune ; seule l'émulation Playwright existe.
