---
name: Atelier vidéo GitHub
description: Préparer et vérifier une vidéo avec les ateliers GitHub intégrés sur le bureau du bot.
---

Pour un Reel ou un Short à partir d’un sujet, écris le texte, crée le montage vertical puis appelle video_studio_render. L’atelier moneyprinter fournit aussi le dépôt amont complet. Pour une démo de produit à partir de captures, choisis `shotcraft`. Pour une animation de marque ou des titres animés en HTML, choisis `bang-motion`. Avec une chanson et des paroles synchronisées, utilise `paint-mv`. Pour un tableau blanc illustré, choisis `hand-drawn`. Pour un collage éditorial, `vox` utilise des services Atlas Cloud payants. Pour une explication technique à usage non commercial, regarde `anything2explainer`. Pour examiner et améliorer une animation Remotion existante, utilise `remotion`.

Appelle `video_workflow` avec cet identifiant. Ouvre le fichier indiqué pour connaître les entrées, dépendances et exemples de cette version. Travaille sur une copie dans la bibliothèque du bot. Vérifie la licence des éléments réutilisés et présente tout coût avant de lancer un service payant. Pour livrer un MP4, effectue le rendu, contrôle la durée et les dimensions avec ffprobe et regarde des images du début, du milieu et de la fin. Donne le lien du fichier produit et précise si la livraison est un storyboard, un aperçu HTML ou un film.

## Méthode de montage

1. Découpe le brief en plans. Associe à chaque plan une action, son rush, son point d’entrée et son emplacement dans la séquence. Commence par un court passage représentatif. Pour un raccord de mouvement, regarde le geste de part et d’autre de la coupe.
2. Monte l’image et le son sur des pistes distinctes. Si la coupe doit suivre la musique, place-la sur un temps mesuré et écoute le passage. Tu peux faire entrer une voix avant le changement d’image ou la laisser finir sur le plan suivant. Garde la voix provisoire identifiée jusqu’à son remplacement.
3. Vérifie le cadrage dans le format de destination. Place et synchronise les sous-titres sur la parole réellement conservée après les coupes. Écoute les voix avec la musique et ajuste le niveau aux endroits où les mots deviennent difficiles à comprendre.
4. Après une correction de couleur, de texte ou de mouvement, compare la même image avant et après au même timecode. Vérifie le fichier effectivement référencé par la timeline et la version du rendu. Un fichier en cache peut masquer la correction.
5. Contrôle le MP4 livré. Sonde sa durée, ses dimensions, sa cadence et les pistes attendues, décode-le jusqu’à la fin, puis écoute les raccords et inspecte l’image. Livre la version éditable, le film et le bilan des vérifications effectuées.
