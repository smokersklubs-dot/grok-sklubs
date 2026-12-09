---
name: montage-video-mesure
description: Monter les rushes privés avec des repères mesurés, des révisions non destructives et une vérification audio-visuelle.
license: MIT — voir LICENSE.txt
---

> Adaptée de browser-use/video-use (© 2026 Browser Use, MIT). Modifiée pour Sklubot (09/12/2026) : méthode condensée pour le Studio privé et les agents existants.

# Montage vidéo mesuré

Examiner le rush privé : durée, cadence, format, audio et transcription. Utiliser video_studio_from_rush ou le parcours de rush existant du Studio. Partir de repères de mots et de coupes effectivement mesurés. Proposer le retrait des faux départs, tics de langage, redites et silences inutiles ; préserver les silences intentionnels et le sens. Garder l'original intact et la timeline éditable comme référence.

Relire le projet Studio enregistré avant modification. Appliquer les changements ciblés avec video_studio_edit ou les outils de mise à jour existants. Conserver les plans et ressources validés. Contrôler le son autour de chaque coupe ; employer les fondus, niveaux et sous-titres disponibles. Si le montage musical est demandé, utiliser video_studio_audio_rhythm et les pulsations mesurées dans la source. Privilégier les graphismes natifs pour les titres et explications. La source épinglée video-use-source est consultable via video_workflow ; son téléchargement n'installe pas ses dépendances et ne vaut pas accord pour une dépense.

Rendre la version sauvegardée avec video_studio_render. Examiner début, chaque coupe modifiée, milieu et fin ; vérifier lisibilité des sous-titres, continuité audio et format demandé. Mesurer durée, dimensions et cadence du fichier réel avec ffprobe. Consigner ressources préservées, intervalles modifiés, contrôles manquants et fichiers privés livrés. Repartir des mêmes ressources pour les révisions ; une génération externe nécessite une validation explicite de l'opération.
