# Reprise d'accès Kaggle — 30 décembre 2026

Contrôle en lecture seule sur le compte Sticker Sklubs. Accès Chrome rétabli. Tête PR brouillon #489 contrôlée : `6802c6a8811e8b68740f818ea84c858df0ea82a5`. Aucun GPU alloué, aucune soumission, aucune réexécution des versions terminées, aucun code privé transmis, aucune dépense ni fusion ni déploiement.

## Preuves directes V3

Notebook privé [texte, sortie](https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2/output), version 3/3, runtime affiché 14m 19s GPU T4 x2, journal de run réussi (858.8 s). Le fichier de sortie `ollobu-benchmark.json` (40.9 kB), visualisé directement dans l'explorateur Kaggle, indique :

| Valeur | Qwen 4 | Muse Glimmer |
|---|---:|---:|
| status | complete | complete |
| passed / total | 12 / 12 | 12 / 12 |
| median_tokens_per_second | 39.69684971828771 | 50.51714519179849 |
| median_first_content_ms | 1087 | 1307.5 |
| download_seconds | 158.06 | 80.44 |
| load_seconds | 264.11 | 135.64 |
| gpu_qualified | true | true |
| gpu_compute_proven | true | true |
| gpu_utilization_samples | 116 | 37 |

Deux Tesla T4 de 15360 MiB, `cuda_smoke: pass`, `llama_cuda_devices: CUDA0, CUDA1`, engine `llama.cpp b13710`, context 8192. Les données du fichier affiché corroborent les mesures archivées ; pas de nouveau calcul ni de hachage du JSON original par ce passage. Les archives CUDA d'origine étaient téléchargées sous `/tmp/ollobu_benchmark`, non dans `/kaggle/working`. Les fichiers de sortie visibles sont le JSON et les deux logs serveur.

Notebook [vidéo, sortie](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2/output) : les deux MP4 sont toujours listés. Les preuves historiques V4/V5 restent inchangées (V5 : delta moyen I2V 1.3735 contre 9.8623 ; T2V 5.5414 contre 20.7373, déformations restantes, 1.06 s). Pas de nouvelle analyse d'images ni d'inférence vidéo durant ce passage.

Quota affiché par le menu de compte : **25h 22m disponibles sur 30h**, identique au dernier contrôle. 4h38 consommées historiquement ; aucune consommation constatée pendant cette lecture seule. La cause de la part de consommation non expliquée dans le rapport historique reste non établie.

## Recherche des fichiers Kaggle

Recherche sur le catalogue Kaggle seulement. Aucun notebook tiers ouvert ; aucune exécution.

- Recherche exacte `MiniCPM5-15B-A2.5B-Q4_K_M` : 2 résultats, tous deux de type notebook, aucun dataset ou modèle exact retourné.
- [Runpack MiniCPM5 V8](https://www.kaggle.com/datasets/yousufkamal2322/minicpm5-15b-v8-runpack), V2 53.21 MB : adaptateur/configuration/cache, pas de GGUF complet.
- [MiniCPM5 APEX + DSpark](https://www.kaggle.com/datasets/piibnc/minicpm5-15b-a2p5b-apex-quality-dspark), V1 13.53 GB : `MiniCPM5-15B-A2.5B-APEX-I-QUALITY.gguf` et drafts DSpark, quantification différente.
- Recherche `b13710` : 4 résultats, aucun dataset retourné ; le modèle nommé SecondLook 4B mentionne le build sans constituer une archive de moteur.
- Recherche `llama.cpp cuda 12.8` puis filtre Datasets : 15 résultats. Candidats détaillés :
  - [Binaires officiels précompilés republiés](https://www.kaggle.com/datasets/nanbingjun/llama-cpp-cuda-binaries), V1 814.63 MB : archives **b12674**, pas b13710.
  - [Runtime T4x2 NCCL DFlash2/MTP](https://www.kaggle.com/datasets/maminde/llama-cpp-t4x2-cuda-nccl-dflash2-mtp), V2 1.34 GB, **b11156**, SHA256SUMS du paquet tiers.
  - [Build CUDA](https://www.kaggle.com/datasets/alexandreev/llama-server-cuda-build-kaggle), V8 266.47 MB, **b12065** (commit ee17f293b638295651c6ff4752a4dce102c6b8e4).
- [Paquet aoririi connu](https://www.kaggle.com/datasets/aoririi/muse15-q6kl-dsh-offline-20k) : toujours V1, 27.9 GB. Dossiers décompressés b13710, manifeste, poids Q6_K_L et draft Q4_K ; pas d'archives CUDA originales à la racine. Le problème d'alias vides et l'absence de provenance indépendante des binaires subsistent. Les hashes d'archives historiques cités dans le manifeste ne prouvent pas les fichiers extraits, et ne justifient pas leur exécution.

Aucun nouvel artefact exact et authentifié trouvé. Ce contrôle de métadonnées n'est pas une validation cryptographique des poids, ni un préflight CPU réussi. Le lancement GPU reste refusé ; pas de worker isolé Ollobu accessible et qualifié, pas d'activation du sélecteur. Préserver les mesures historiques et n'engager une nouvelle campagne que si le moteur, les fichiers de poids et le quota ainsi que la recette réelle sont vérifiables. Les seules sources de fichiers de calcul considérées ici sont Kaggle.
