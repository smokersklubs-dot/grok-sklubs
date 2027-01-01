# Ollobu · Kaggle Wan V5 — 30 décembre 2026

## Verdict : campagne technique terminée ; amélioration visuelle nette, mais pas de qualification commerciale générale

[Notebook privé V5 — Wan stability 40 steps dual T4](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/versions/5), version 390604222, état **Successful** ; runtime Kaggle 722,0 s (12 min 02 s). Le journal et la sortie imprimée confirment les deux processus `exit_code: 0` et deux débruitages complets 40/40. V5 est déjà terminée : aucune relance. La campagne texte V3 et les résultats antérieurs V4 sont conservés sans modification.

### Inférences réellement mesurées

| Mesure | Texte → vidéo (GPU 0) | Image → vidéo (GPU 1) |
|---|---:|---:|
| Test technique | 1/1 | 1/1 |
| Inférence + export hors chargement (s) | 72,869 | 62,199 |
| Encodage texte (s) | 119,101 | 68,804 |
| Temps depuis démarrage jusqu'au pipeline chargé (s) | 310,766 | 153,355 |
| Pic mémoire allouée PyTorch GPU cible (MiB) | 14 194,4 | 14 195,8 |
| Taille MP4 (octets) | 29 483 | 11 832 |
| Frames / dimensions / fréquence | 17 / 448×256 / 16 fps | 17 / 448×256 / 16 fps |
| Pixels finis | 100 % | 100 % |
| Durée MP4 décodée (s) | 1,0625 | 1,0625 |
| Écart absolu moyen entre images brutes (0–255) | 5,5413566 | 1,3735172 |
| Écart maximum entre images brutes successives | 12,2613144 | 2,4358432 |
| Saut moyen de la moyenne RGB globale (champ mean_luma_jump du notebook) | 2,1044956 | 0,3345004 |

Les deux Tesla T4 (15 360 MiB chacune, pilote 580.178.04, CUDA 13.0) sont vues dans nvidia-smi. Allocation réelle successive et distincte, GPU0 pour texte, GPU1 pour image ; il ne s'agit pas d'une inférence vidéo sur deux cartes en parallèle. Texte encodé FP32 CPU puis embeddings déplacés, transformeur FP16 CUDA, aucun conflit de périphérique signalé. Les MP4 originaux téléchargés sont H.264 ; ffprobe et décodage intégral ffmpeg confirment 17 frames chacun. Les PNG originaux de revue font 2240×256 (5 images, indices 0, 4, 8, 12, 16).

### Comparaison V4 → V5

| Mesure | Texte V4 | Texte V5 | Image V4 | Image V5 |
|---|---:|---:|---:|---:|
| Étapes de débruitage | 24 | 40 | 24 | 40 |
| Temps rendu+export (s) | 57,333 | 72,869 | 50,049 | 62,199 |
| Écart absolu moyen brut | 20,7373 | 5,5414 | 9,8623 | 1,3735 |
| Écart absolu moyen RGB décodé (indépendant) | 20,4638 | 5,4724 | 9,9855 | 1,4816 |
| Écart maximum RGB décodé | 39,3144 | 12,1267 | 20,9279 | 2,5045 |
| Écart RGB décodé première/dernière image | 89,3525 | 43,2318 | 43,3119 | 9,8493 |

Baisse du delta brut moyen de 73,3 % en T2V et 86,1 % en I2V. Ces deltas mesurent la variation de pixels, et ne sont pas un score de fidélité ou de qualité. V5 change également le prompt/guidance et le nombre d'étapes ; ce n'est pas une ablation isolant l'effet des 40 étapes.

Inspection des deux PNG V5 et des frames 0, 4, 8, 12, 16 décodées V4/V5 :
- **Texte → vidéo :** bien plus cohérent que les artefacts multicolores de V4, mais la pochette est coupée en bas, rétrécit fortement jusqu'à devenir presque de profil, devient turquoise par endroits et le décor reste déformé. Échec de la stabilité stricte / cadrage / rendu commercial ; ne pas activer automatiquement.
- **Image → vidéo :** la fermeture et la silhouette de la pochette bleu marine restent reconnaissables, contours et position assez stables, couleurs proches de la référence tout au long des frames inspectées. V4 présentait des déformations et halos saturés après l'image 0. V5 conserve un léger déplacement et une ombre/reflet au bas de l'image, petits résidus sur fond clair ; mouvement faible, clip de 1,06 seconde à 448×256. **Faisabilité visuelle sur ce seul exemple**, pas validation d'un usage commercial général, d'une durée longue ou d'une haute résolution.

### Preuves

- [Wan texte MP4 original](kaggle-v5/wan-text.mp4), SHA-256 `ce2a98c2d3cde6899df78720266260a79ee0566c6efe39bef0dca439918c6371`
- [Wan image MP4 original](kaggle-v5/wan-image.mp4), SHA-256 `cf42d7e4f320de03048857507b32a0139a8a9118213e1ceedae0243961330316`
- [Montage PNG texte original](kaggle-v5/wan-text-review.png), SHA-256 `6cc689fb4334900412f78ec4e6f48ccf086cf107d9f5490cb17a83d486072dd7`
- [Montage PNG image original](kaggle-v5/wan-image-review.png), SHA-256 `223390552ab5f5d0836a2d1274f7c1e37888286e2007ce5aabb5c469bd95fb6b`
- [Mesures JSON texte observées](kaggle-v5/wan-text-observed.json), [image observées](kaggle-v5/wan-image-observed.json) : transcription de l'interface JSON Kaggle, pas revendiquées octet pour octet comme les originaux.
- [Mesures indépendantes de décodage V4/V5](kaggle-v5/decoded-metrics.json) : MAE RGB 8 bits (moyenne sur pixels, canaux et paires consécutives), max des MAE par paire, saut moyen de moyenne globale, MAE première/dernière, SHA-256 et ffprobe.
- [Transcription des 387 lignes (en-tête inclus) affichées dans la table de journaux](kaggle-v5/log-observed.txt), concaténation des cellules dans l’ordre rendu (pas l’export brut). [Journaux Kaggle affichés](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/log?scriptVersionId=390604222), [sorties Kaggle](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/output?scriptVersionId=390604222). Avertissements de dépendances/dépréciations, pas de défaillance de worker.

### Qwen / Muse, routes et quota

[Preuve texte V3](OLLOBU-GPU-LAB-KAGGLE-V3-20261230.md) : 24/24 (12/12 Qwen et 12/12 Muse), médianes de débit 39,69685 et 50,51715 tokens/s, JSON sémantiquement conformes sur les deux répétitions de chaque modèle ; activité positive sur les deux GPU simultanément. [JSON texte imprimé brut conservé](ollobu-kaggle-text-v3-20261230.json), téléchargement direct original non vérifié. V3 n'a pas été relancée.

Quota gratuit Kaggle affiché après actualisation de l'éditeur V5, session brouillon off : **04:37 / 30 h**, reste nominal 25 h 23 min. Pas d'achat, pas d'API payante, pas de service permanent, pas de réautorisation OAuth CLI, pas de fusion/déploiement. Aucun code privé envoyé à Kaggle. Budget Actions non vérifié, commit [skip ci] exclusivement.

[Smoke préproduction historique](OLLOBU-LOCAL-PREPROD-SMOKE-20261230.md) : routes HTTP réellement exercées, texte sans worker 503, média non activé 404 ; aucune inférence native Ollobu. Aucun worker GPU isolé réellement accessible sans dépense n'est démontré. Le sélecteur intelligent ne doit pas être activé sur la seule foi de cette campagne. La recette Kaggle V3/V5 est terminée ; la qualification des routes est bloquée par l'absence de worker conforme et le suivi de ces versions s'arrête. La qualité T2V reste à travailler dans une éventuelle campagne distincte autorisée, sans relancer les campagnes terminées.
