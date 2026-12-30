# Ollobu — préparation du laboratoire GPU privé (30 décembre 2026)

**Proposition de patch hors ligne, basée sur la PR brouillon #489, tête 7c7be2d16ccb5a3fd0753895575e67d83633143c.** Non appliquée au dépôt distant, non fusionnée et non déployée. Désactivée par défaut. Ne pas installer ni activer en production. Aucun achat, allocation cloud, appel IA externe ni téléchargement automatique.

## Choix issus des 60 essais textuels Kaggle T4×2

| Identifiant natif | Résultat basique | Débit médian t/s | Première sortie médiane | Proposition de rôle |
|---|---:|---:|---:|---|
| ollobu-gpu:minicpm5-15b | 12/12 | 97,89 | 531 ms | conversation rapide |
| ollobu-gpu:muse-glimmer-30b | 12/12 | 50,37 | 1 307 ms | assistant texte généraliste |
| ollobu-gpu:qwen4-35b-a3b | 10/12 | 53,23 | 950 ms | évaluation raisonnement/code, JSON strict à corriger |

Le catalogue `scripts/intelligence/ollobu-kaggle-models.json` épingle les **variantes réellement testées**, révisions et fichiers, et contient les preuves disponibles et les paramètres de lancement llama.cpp b13710. Il s'agit d'une présélection Apache-2.0, pas d'une qualification commerciale ou de production complète. Sources des licences : cartes Hugging Face des trois dépôts; conserver les notices, vérifier les licences de toutes les dépendances avant distribution. Ne pas utiliser Mistral Nano dans Ollobu sans qualification de sa licence commerciale MaaS. Matilda Quokka est trop lent sur cette configuration. GPT-OSS-120B n'a pas été testé dans cette campagne.

La version 1 ne qualifiait pas le GPU. Les deux notebooks texte v2 ont terminé, 60 inférences et 58 réussites, calcul CUDA PyTorch, CUDA0/CUDA1 visibles par llama.cpp et mémoire significative sur les deux cartes. Qwen et Muse disposent en plus de preuves PID et d'activité GPU échantillonnées; les trois autres de prétests et instantanés VRAM. Les 10/12 de Qwen correspondent à deux réponses JSON sémantiquement correctes mais enveloppées dans Markdown. Le code est testé seulement de façon basique. Voix, vision, outils et autonomie non qualifiés. L'objectif 95 % des premières réponses sous 800 ms n'est pas atteint. Les résultats incluent les longs démarrages à froid.

Sources d'exécution privées : https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2 et https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-extended ; archive de preuve dans Library : [Ollobu-Kaggle-60-Tests-CUDA.zip](https://chatgpt.com/library?file_id=libfile_fde3_f-fbcf02e096848191a767876b90f54112_66126816b5c081919fbe393f02f5c765&account_id=personal). Ne pas traiter Kaggle comme un serveur d'inférence permanent.

## Raccordement texte préparé

- Fournisseur natif existant `ollobu-gpu`, un seul modèle exact par lancement et choix **manuel**, pas de routage automatique. Liste remplacée dans ce patch candidat par ces trois modèles.
- Propriétaire authentifié, refus si identité absente ou différente, si vision, outils, résultats d'outils ou recherche web. Un modèle qui émet quand même un appel d'outil est refusé. Ne jamais interpréter le JSON de Qwen comme une action autorisée sans recette future.
- Base URL fixe loopback, jeton conservé dans le gestionnaire de secrets, refus redirection, alias exact dans `GET /v1/models`, une tentative de génération, max 512 tokens. Le sélecteur native peut proposer le modèle seulement quand le profil de laboratoire est explicitement activé.
- Profil minimal **désactivé par défaut** : nécessite à la fois OLLOBU_GPU_ENABLED=1 et OLLOBU_GPU_ISOLATED_LAB=1. Ce second indicateur est une attestation opérateur, **pas** un pare-feu. Avant tout démarrage, employer un environnement isolé sans egress ni clés payantes, bloquer également les chemins auxiliaires `workmodel.ts`, `modelmodes.ts`, `sidemodel.ts` et mémoire (coordination #487). Les protections de la PR #489 ne garantissent pas seules l'absence de coût global. Ne pas lancer dans la production, ou dans un agent qui ne sait pas désactiver tous ses outils et auxiliaires.
- Les trois modèles sont prévus **séquentiellement** sur deux GPU, et non simultanément. Seuils conservateurs **par carte** : MiniCPM5 6 Gio, Muse 11 Gio, Qwen 13 Gio. Ce sont des garde-fous de préchargement, pas des garanties de compatibilité. VRAM RTX 4060 8 Gio unique : cette configuration à deux cartes n'est pas qualifiée. Pas de GPU gratuit permanent garanti, pas de fusion de VRAM.

### Préparer le worker privé, sans installation ni téléchargement

Le lanceur nécessite des poids GGUF vérifiés localement (tous shards et le brouillon Muse) de la révision indiquée, avec un fichier JSON SHA-256 de confiance, clés exactement identiques à la liste `files` du catalogue. Les sommes doivent provenir d'une source indépendante, pas d'un calcul sur des fichiers non vérifiés. Pas de secrets dans les fichiers de configuration livrés. Le worker exige un build llama.cpp b13710 compatible CUDA, les deux GPU distincts et suffisamment de mémoire libre sur chacun, `--list-devices` exposant CUDA0/CUDA1, puis lance un serveur sur 127.0.0.1 uniquement, avec clé dans un fichier temporaire privé. Aucune allocation ou installation automatique, aucun service permanent.

```bash
python3 scripts/intelligence/ollobu-gpu-launch.py describe --model minicpm5-15b
python3 scripts/intelligence/ollobu-gpu-launch.py plan --model minicpm5-15b --gpus 0,1
# Uniquement dans un futur lab isolé explicitement qualifié, avec egress bloqué :
# Placer OLLOBU_GPU_TOKEN dans le gestionnaire de secrets, ne jamais l'imprimer.
# python3 scripts/intelligence/ollobu-gpu-launch.py serve --model minicpm5-15b --gpus 0,1 --weights-dir /path/to/verified/weights --sha256-manifest /path/to/trusted-hashes.json
# python3 scripts/intelligence/ollobu-gpu-launch.py probe --model minicpm5-15b
```

Configuration à examiner (pas à activer maintenant) :
```ini
OLLOBU_GPU_ENABLED=0
OLLOBU_GPU_ISOLATED_LAB=0
OLLOBU_GPU_MODEL=minicpm5-15b
OLLOBU_GPU_PORT=18081
# OLLOBU_GPU_TOKEN fourni uniquement par le gestionnaire de secrets.
```

Le loopback est celui du serveur/conteneur. Ne pas publier de port ni exposer le worker sur Internet. Autoriser seulement la communication loopback au sein d'un futur laboratoire.

## Média : FLUX.2 Klein 4B, puis Wan 2.2 si confirmé

- FLUX.2 Klein 4B : Apache-2.0, deux PNG Kaggle 768×768 réellement générés et inspectés, 29,040 et 28,223 s, 7990,8 et 8777,9 Mio pic GPU0. Profil exact dans le catalogue. Le script `ollobu-media-local.py` est une préparation hors ligne de l'adaptateur Python Diffusers : prompt/image de départ, sortie PNG vérifiée, méta JSON de l'artéfact. Il exige un snapshot local intégral et vérifié par SHA-256, CUDA et 10 Gio de VRAM libre (marge, non garantie), jamais de téléchargement. Il n'est pas un service et n'est pas raccordé à l'UI. Génération réelle du script non testée ici.
- Wan 2.2 TI2V 5B Diffusers : Apache-2.0, v1 validation frames et OOM, zéro MP4. V2 terminé : 0/2, erreur de mélange CPU/CUDA dans condition_embedder.time_proj, pics GPU0 9678,2 Mio (texte) et GPU1 12367,3 Mio (image). Aucun MP4. Le worker refuse **toute** génération de vidéo. Aucun nouvel essai soumis. Ne pas confondre avec WanGP Wan 2.2 14B, LTX ou FLUX.3 : ce ne sont pas les variantes testées par Kaggle. Aucune aliasisation approximative.
- Sources : https://huggingface.co/black-forest-labs/FLUX.2-klein-4B et https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers ; https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2. Licences des cartes à revérifier pour la distribution de l'ensemble de la stack.

```bash
python3 scripts/intelligence/ollobu-media-local.py describe --model flux2-klein-4b
python3 scripts/intelligence/ollobu-media-local.py describe --model wan22-ti2v-5b
# Futur lab seulement, après isolation et validation du snapshot/dépendances :
# python3 scripts/intelligence/ollobu-media-local.py render --model flux2-klein-4b --mode text-to-image --snapshot /verified/flux --sha256-manifest /trusted/hashes.json --prompt 'A blue unbranded paper pouch' --output /existing/lab/output.png
```

Pour l'intégration média native, raccorder ultérieurement un adaptateur local à la route d'artefacts de l'agent/studio, avec autorisation propriétaire, validation du type PNG/MP4, artifact ID, taille, hash et durée, et arrêt/reprise sans double soumission. Ne pas modifier le catalogue WanGP existant pour pointer vers des modèles qui ne sont pas équivalents. Le chemin explicitement local doit toujours refuser de substituer un fournisseur payant; échec visible si le worker est indisponible. Maintenir Wan désactivé : les deux essais v2 ont échoué. Les pics VRAM ne valident pas la génération. Une éventuelle campagne ultérieure doit d’abord corriger et tester le placement CPU/CUDA avec des versions logicielles épinglées; cette hypothèse n’a pas été testée. Preuves détaillées : [Ollobu-Kaggle-Media-Resultats-Finaux.zip](https://chatgpt.com/library?file_id=libfile_fde3_f-2c450d1a0f788191aa962c965112b7a2_66126816b5c081919fbe393f02f5c765&account_id=personal).

## Recette et critères d'arrêt

```bash
node --test scripts/intelligence/ollobu-gpu-policy.test.mjs
python3 -m unittest discover -s scripts/intelligence -p 'test_ollobu_kaggle_lab.py' -v
```

1. Appliquer le patch localement sur la tête vérifiée de #489 uniquement après contrôle des conflits. Ne pas pousser: les workflows distants peuvent déclencher des exécutions.
2. Une fois la compilation complète et le routage auxiliaire vérifiés, qualifier un lab sans egress ni crédits, avec propriétaire/non-propriétaire, modèle absent, arrêt worker, aucune requête payante, charge 1→N.
3. Rejouer les tests textuels sur le matériel cible et contrôler VRAM, latence à froid/chaud, exactitude JSON strict, puis seulement outils, vision et voix séparément. N'activer aucune action autonome avant recette stricte.
4. Qualifier FLUX par l'adaptateur local et par l'interface d'Ollobu. Vérifier les PNG réels, leur stockage, leur isolement et la remise à l'utilisateur. Vidéo uniquement après de nouveaux MP4 validés dans une campagne distinctement autorisée.
5. Contrôler que 0 appel payant a été effectué (captures egress/usage), aucune bascule distante. Ne pas fusionner ni déployer sans nouvel accord. Une fois les tests Kaggle terminés et preuves sauvegardées, révoquer uniquement l'OAuth CLI temporaire.
