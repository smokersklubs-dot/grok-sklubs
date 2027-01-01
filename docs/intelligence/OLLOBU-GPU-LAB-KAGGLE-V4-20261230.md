# Ollobu · Kaggle Wan V4 — 30 décembre 2026

## Verdict mesuré

Les deux campagnes privées sont terminées. Texte V3 reste à 24/24 (Qwen 12/12, Muse 12/12), sans relance : [rapport historique](OLLOBU-GPU-LAB-KAGGLE-V3-20261230.md). Le JSON texte archivé précédemment est la sortie imprimée ; pas de comparaison binaire avec son fichier d'origine.

[Wan V4, notebook privé](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2?scriptVersionId=390523920) : **Successful**, GPU T4 x2, 687,0 s au total (11 min 27 s). Le journal à 676,6 s confirme `wan-text.exit_code=0` et `wan-image.exit_code=0`. Chaque processus termine les 24 étapes de débruitage, sans conflit CPU/GPU. Les deux tests sont réellement exécutés, pas simulés. Les deux GPU sont utilisés **successivement** (pas en parallèle) par Wan ; Qwen/Muse V3 ont déjà qualifié le calcul sur les deux simultanément.

| Mesure | Texte → vidéo (GPU 0) | Image → vidéo (GPU 1) |
|---|---:|---:|
| Test technique | 1/1 | 1/1 |
| Inférence + export, hors chargement (s) | 57,333 | 50,049 |
| Encodage texte (s) | 119,289 | 69,020 |
| Temps depuis démarrage jusqu'au pipeline chargé (s) | 313,490 | 154,626 |
| Pic mémoire allouée PyTorch GPU cible (MiB) | 14194,4 | 14195,8 |
| Taille (octets) | 87205 | 40892 |
| Images finies et dimensions (rapport) | 17 × 448 × 256 × 3, 100 % | 17 × 448 × 256 × 3, 100 % |
| Écart absolu moyen entre images (échelle 0–255) | 20,7373447 | 9,8622866 |
| Fréquence et durée décodée | 16 fps, 1,0625 s | 16 fps, 1,0625 s |

GPU: 2 × Tesla T4 (15360 MiB chacune), pilote 580.178.04, CUDA 13.0 affichés par nvidia-smi. Le texte est encodé FP32 CPU puis les embeddings sont déplacés explicitement sur le GPU ; le transformeur FP16 est placé sur le GPU. L'exécution du hook avant la projection temporelle ne signale plus de conflit de périphérique. Les deux fichiers réellement générés ont été récupérés via le lecteur Kaggle et contrôlés indépendamment avec ffprobe et décodage intégral ffmpeg sans erreur : H.264, yuv420p, 17 images lues chacun, 448×256, 16 fps.

## Preuves archivées

- [wan-text.mp4](kaggle-v4/wan-text.mp4), SHA-256 `42882337924ec7f838b5245a8292cb0c773ab943c4b136f6955cb81cd40d5e83`.
- [wan-image.mp4](kaggle-v4/wan-image.mp4), SHA-256 `abd85ce7a9b996facad94d522776707b6feb4245bc072e68932479ef41b6958c`.
- [wan-text-observed.json](kaggle-v4/wan-text-observed.json) et [wan-image-observed.json](kaggle-v4/wan-image-observed.json) : transcription de toutes les valeurs du lecteur JSON de Kaggle (provenance UI, pas des fichiers originaux téléchargés byte-for-byte).
- [Sorties privées Kaggle V4](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/output?scriptVersionId=390523920), six fichiers dont les deux MP4 ; [journaux](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/log?scriptVersionId=390523920) consultés via l'onglet Logs.

## Limite importante : qualité visuelle

Le test de non-vacuité/mouvement n'est pas une validation commerciale. Inspection visuelle des frames 0, 8 et 16 des deux MP4 décodés : texte→vidéo fortement déformé, couleurs saturées et objets instables ; image→vidéo préserve la pochette dans la première frame, mais artefacts chromatiques et déformations apparaissent ensuite. **Tests d'inférence/encodage réussis, qualité visuelle non qualifiée.** Aucun score métier ni promesse de vidéo commerciale. Un éventuel changement de précision/pipeline/paramètres devra faire l'objet d'une campagne explicitement calibrée ; aucun rerun automatique de la campagne réussie.

## Remédiation privée minimale

Dans l'adaptateur local, le contrôle du module de projection n'exige plus un attribut `weight` inexistant sur un module sans poids ; tous les paramètres et buffers réels restent contrôlés, ainsi que les entrées Tensor du hook. Le contrôle fail-closed et les opt-ins de lab sont conservés. Une régression unitaire pour projection sans paramètre et mauvais périphérique a été ajoutée. **20/20 tests Python hors ligne réussis** et compilation Python OK. Ce sont des tests de code, pas une inférence via Ollobu ; aucun code privé n'a été transféré à Kaggle. Le script local demeure expérimental et ne doit pas être activé par défaut.

## Clôture et quota

Quota GPU affiché après actualisation : 04:25 / 30 h, reste nominal 25 h 35 min, session de brouillon arrêtée. Aucune dépense supplémentaire, aucun achat, aucune API payante, aucune réautorisation OAuth CLI, aucun service permanent, aucune fusion ni aucun déploiement. Aucun worker isolé réellement accessible sans dépense n'a été établi ; les routes Ollobu sont non qualifiées et ne doivent pas être annoncées comme opérationnelles. Budget CI GitHub non vérifiable, commit [skip ci] uniquement. Historique V1/V2/V3 conservé. La campagne Kaggle technique est aboutie ; le suivi s'arrête faute de worker isolé accessible pour la dernière étape.
