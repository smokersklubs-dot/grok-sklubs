# Ollobu — préparation du laboratoire GPU privé (30 décembre 2026)

**Correctifs de laboratoire destinés exclusivement à la PR brouillon #489, base 1874e68e5f489e1e9aedd89b3ee9533907590a59 (patch Kaggle initial déjà appliqué).** Aucune fusion ni aucun déploiement. La qualification GPU native reste à faire. Désactivée par défaut. Ne pas installer ni activer en production. Aucun achat, allocation cloud, appel IA externe ni téléchargement automatique.


### Extension mono-GPU (préparation non qualifiée)

Le lanceur accepte maintenant explicitement `--single-gpu INDEX` pour une carte A100 ou Blackwell à forte VRAM. Ce mode est distinct du profil Kaggle deux GPU, qui reste le défaut. Il exige au moins deux fois le seuil indépendant par carte (12/22/26 Gio libres selon le modèle), verrouille un seul UUID CUDA, refuse les configurations insuffisantes avant chargement, exige les mêmes sommes SHA-256 et utilise le serveur loopback authentifié. Aucun téléchargement, allocation, fallback automatique ou activation publique. La recette matérielle et les inférences via les routes natives restent obligatoires ; les tests unitaires ne qualifient pas ce nouveau profil.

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
- Base URL fixe loopback, jeton conservé dans le gestionnaire de secrets, refus redirection, alias exact dans `GET /v1/models`, une tentative de génération, max 512 tokens. Le sélecteur ordinaire ne propose aucun modèle de ce laboratoire : le fournisseur enregistré refuse les tours ordinaires. Le point d'entrée de recette natif est la route dédiée ci-dessous.
- Profil minimal **désactivé par défaut** : nécessite à la fois OLLOBU_GPU_ENABLED=1 et OLLOBU_GPU_ISOLATED_LAB=1. Ce second indicateur est une attestation opérateur, **pas** un pare-feu. Avant tout démarrage, employer un environnement isolé sans egress ni clés payantes, bloquer également les chemins auxiliaires `workmodel.ts`, `modelmodes.ts`, `sidemodel.ts` et mémoire (coordination #487). Les protections de la PR #489 ne garantissent pas seules l'absence de coût global. Ne pas lancer dans la production, ou dans un agent qui ne sait pas désactiver tous ses outils et auxiliaires.
- Les trois modèles sont prévus **séquentiellement** sur deux GPU, et non simultanément. Seuils conservateurs **par carte** : MiniCPM5 6 Gio, Muse 11 Gio, Qwen 13 Gio. Ce sont des garde-fous de préchargement, pas des garanties de compatibilité. VRAM RTX 4060 8 Gio unique : cette configuration à deux cartes n'est pas qualifiée. Pas de GPU gratuit permanent garanti, pas de fusion de VRAM.

### Préparer le worker privé, sans installation ni téléchargement

Le lanceur nécessite des poids GGUF vérifiés localement (tous shards et le brouillon Muse) de la révision indiquée, avec un fichier JSON SHA-256 de confiance, clés exactement identiques à la liste `files` du catalogue. Les sommes doivent provenir d'une source indépendante, pas d'un calcul sur des fichiers non vérifiés. Pas de secrets dans les fichiers de configuration livrés. Le worker exige un build llama.cpp b13710 compatible CUDA, les deux GPU distincts et suffisamment de mémoire libre sur chacun, `--list-devices` exposant CUDA0/CUDA1, puis lance un serveur sur 127.0.0.1 uniquement, avec clé dans un fichier temporaire privé. Aucune allocation ou installation automatique, aucun service permanent. Voir aussi [précontrôle du moteur et arrêt borné](OLLOBU-KAGGLE-ENGINE-PREFLIGHT-20261230.md) : les archives originales épinglées sont obligatoires pour `serve` ; `verify` ne lance aucun exécutable ni GPU.

```bash
python3 scripts/intelligence/ollobu-gpu-launch.py describe --model minicpm5-15b
python3 scripts/intelligence/ollobu-gpu-launch.py plan --model minicpm5-15b --gpus 0,1
# Uniquement dans un futur lab isolé explicitement qualifié, avec egress bloqué :
# Placer OLLOBU_GPU_TOKEN dans le gestionnaire de secrets, ne jamais l'imprimer.
# CPU only, no GPU inventory or executable launched:
# python3 scripts/intelligence/ollobu-gpu-launch.py verify --model minicpm5-15b --weights-dir /path/to/verified/weights --sha256-manifest /path/to/trusted-hashes.json --engine-archive-dir /path/to/pinned/archives
# After independent preflight and operator authorisation only:
# python3 scripts/intelligence/ollobu-gpu-launch.py serve --model minicpm5-15b --gpus 0,1 --weights-dir /path/to/verified/weights --sha256-manifest /path/to/trusted-hashes.json --engine-archive-dir /path/to/pinned/archives --runtime-seconds 900
# python3 scripts/intelligence/ollobu-gpu-launch.py probe --model minicpm5-15b
```

Configuration à examiner (pas à activer maintenant) :
```ini
OLLOBU_GPU_ENABLED=0
OLLOBU_GPU_ISOLATED_LAB=0
OLLOBU_GPU_QUALIFICATION_ENABLED=0
OLLOBU_GPU_MEDIA_LAB=0
OLLOBU_GPU_WAN_LAB=0
OLLOBU_GPU_MODEL=minicpm5-15b
OLLOBU_GPU_PORT=18081
# OLLOBU_GPU_TOKEN fourni uniquement par le gestionnaire de secrets.
```

Le loopback est celui du serveur/conteneur. Ne pas publier de port ni exposer le worker sur Internet. Autoriser seulement la communication loopback au sein d'un futur laboratoire.

## Média : FLUX.2 Klein 4B, puis Wan 2.2 si confirmé

- FLUX.2 Klein 4B : Apache-2.0, deux PNG Kaggle 768×768 réellement générés et inspectés, 29,040 et 28,223 s, 7990,8 et 8777,9 Mio pic GPU0. Profil exact dans le catalogue. Le script `ollobu-media-local.py` est une préparation hors ligne de l'adaptateur Python Diffusers : prompt/image de départ, sortie PNG vérifiée, méta JSON de l'artéfact. Il exige un snapshot local intégral et vérifié par SHA-256, CUDA et 10 Gio de VRAM libre (marge, non garantie), jamais de téléchargement. Il n'est pas un service et n'est pas raccordé à l'UI. Génération réelle du script non testée ici.
- Wan 2.2 TI2V 5B Diffusers : Apache-2.0, v1 validation frames et OOM, zéro MP4. V2 terminé : 0/2, erreur de mélange CPU/CUDA dans condition_embedder.time_proj, pics GPU0 9678,2 Mio (texte) et GPU1 12367,3 Mio (image). Aucun MP4. Une correction expérimentale est disponible dans le worker local, derrière OLLOBU_GPU_WAN_LAB=1 ; zéro nouvelle inférence GPU et aucun MP4 validé. L'accès ordinaire à la vidéo reste désactivé. Ne pas confondre avec WanGP Wan 2.2 14B, LTX ou FLUX.3 : ce ne sont pas les variantes testées par Kaggle. Aucune aliasisation approximative.
- Sources : https://huggingface.co/black-forest-labs/FLUX.2-klein-4B et https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B-Diffusers ; https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2. Licences des cartes à revérifier pour la distribution de l'ensemble de la stack.

```bash
python3 scripts/intelligence/ollobu-media-local.py describe --model flux2-klein-4b
python3 scripts/intelligence/ollobu-media-local.py describe --model wan22-ti2v-5b
# Futur lab seulement, après isolation et validation du snapshot/dépendances :
# python3 scripts/intelligence/ollobu-media-local.py render --model flux2-klein-4b --mode text-to-image --snapshot /verified/flux --sha256-manifest /trusted/hashes.json --prompt 'A blue unbranded paper pouch' --output /existing/lab/output.png
```

## Recette native isolée dans Ollobu

Le serveur monte `/api/qualification/local-gpu/status`, `/api/qualification/local-gpu/text` et `/api/qualification/local-gpu/media` après les contrôles de session, d'origine, de suspension et de vérification email déjà présents. Réservé au propriétaire, désactivé par défaut ; exige `OLLOBU_GPU_QUALIFICATION_ENABLED=1` et les flags d'isolation appropriés. Requêtes POST JSON fixes, par exemple `{"case":"json-v1"}`. Une seule opération simultanée par processus, aucun outil, mémoire, route agent, fournisseur auxiliaire, recherche web ou fallback distant. Ne pas utiliser dans un cluster multi-processus : la synchronisation inter-processus n'est pas implémentée.

- Texte : `arithmetic-v1`, `json-v1`. Requête structurée `response_format: {"type":"json_object"}`, aucune sortie partielle; si le modèle enveloppe néanmoins un objet JSON complet dans une unique clôture Markdown, enlever seulement cette enveloppe et vérifier la syntaxe. Le test vérifie les valeurs attendues (status=ok, count=3) et refuse un objet supplémentaire, un résultat tronqué ou du texte parasite. Les 10/12 historiques ne sont pas modifiés.
- Média : `flux-text`, `flux-edit`, `wan-text`, `wan-image`. Prompts synthétiques fixes. Le worker Python local est démarré sans shell et sans héritage des clés d'API de l'application. Les chemins absolus opérateur `OLLOBU_GPU_MEDIA_PYTHON`, `OLLOBU_GPU_MEDIA_SCRIPT`, `OLLOBU_GPU_FLUX_SNAPSHOT`, `OLLOBU_GPU_FLUX_MANIFEST`, `OLLOBU_GPU_WAN_SNAPSHOT`, `OLLOBU_GPU_WAN_MANIFEST` pointent vers des fichiers locaux approuvés. Pour les deux cas avec image : `OLLOBU_GPU_MEDIA_SOURCE` et `OLLOBU_GPU_MEDIA_SOURCE_SHA256` doivent correspondre à un PNG local approuvé. `OLLOBU_GPU_MEDIA_INDEX` sélectionne une carte visible. Retour d'artéfact borné à 16 Mio, hash vérifié, signature PNG/MP4 vérifiée, base64 JSON et effacement des fichiers temporaires. Pas de stockage permanent, ni intégration Studio ou compagnon, ni inspection visuelle automatique.
- Wan v3 : UMT5 FP32 CPU, embeddings FP16 transférés sur CUDA explicite, transformer et VAE déplacés sur le même GPU, aucun offload Accelerate pour Wan. Vérification du dispositif des poids et des entrées dans le hook `condition_embedder.time_proj` pendant l'inférence. Sortie 448×256, 17 images, 16 fps, 24 étapes, validation de la plage float [0,1], mouvement, conteneur MP4 et mesure VRAM. Cette hypothèse peut encore échouer (notamment OOM : 14 Gio libres exigés avant lancement, non garantis suffisants). Aucun fallback ni retry automatique. Le worker ne doit fonctionner que dans un environnement sans egress ni clés payantes.
- La route ne certifie pas l'utilisation des deux GPU : corréler par PID exact la mémoire et l'activité CUDA pendant chaque génération réelle, conserver les logs et inspecter les médias retournés. Contrôler le GPU réel du worker et l'identité des poids/révisions. Une réponse HTTP valide ne constitue pas une qualification GPU. Aucune voix, vision réceptive, autonomie et aucun outil validés par cette recette.

Preuves historiques : [Ollobu-Kaggle-Media-Resultats-Finaux.zip](https://chatgpt.com/library?file_id=libfile_fde3_f-2c450d1a0f788191aa962c965112b7a2_66126816b5c081919fbe393f02f5c765&account_id=personal). Le CLI Kaggle temporaire a déjà été révoqué à la fin de la campagne ; ne pas le réautoriser.

## Recette et critères d'arrêt

```bash
node --test scripts/intelligence/ollobu-gpu-policy.test.mjs
node --import tsx --test scripts/intelligence/ollobu-gpu-lab-routes.test.mjs
python3 -m unittest discover -s scripts/intelligence -p 'test_ollobu_kaggle_lab.py' -v
```

1. Contrôler la tête de #489 et ne jamais fusionner ni déployer. Ne déclencher une CI distante qu'après preuve de quota gratuit ou d'un runner isolé sans coût additionnel.
2. La recette directe évite les auxiliaires. Vérifier la compilation complète, le caractère réellement gratuit, propriétaire/non-propriétaire, préflight GPU, modèle absent, arrêt worker, aucune requête payante, et concurrence. Le sélecteur général reste bloqué.
3. Rejouer les tests textuels sur le matériel cible et contrôler VRAM, latence à froid/chaud, exactitude JSON strict, puis seulement outils, vision et voix séparément. N'activer aucune action autonome avant recette stricte.
4. Qualifier FLUX par l'adaptateur local et par l'interface d'Ollobu. Vérifier les PNG réels, leur stockage, leur isolement et la remise à l'utilisateur. Wan uniquement en recette isolée et expérimentale ; conserver et examiner deux MP4 réellement générés avant de l'autoriser dans l'application.
5. Contrôler que 0 appel payant a été effectué (captures egress/usage), aucune bascule distante. Ne pas fusionner ni déployer sans nouvel accord. Une fois les tests Kaggle terminés et preuves sauvegardées, révoquer uniquement l'OAuth CLI temporaire.

### Validation technique de ce correctif

21 tests JS politique/JSON, 10 requêtes HTTP de recette Hono avec doubles d'inférence, 17 tests Python hors ligne (48 au total). Vérification syntaxique TypeScript des fichiers modifiés et typecheck ciblé de la nouvelle route, de l'adaptateur média et de la politique JSON. Ce ne sont pas des inférences. Pas de GPU accessible dans l'environnement de travail, pas de compilation intégrale ni de CI distante qualifiée. Les routes ordinaires, le déploiement, et les services permanents restent désactivés.


### Suivi Kaggle v3 — 30 décembre 2026

Deux exécutions privées ont été soumises via l'interface Kaggle du propriétaire, sans achat ni extension de quota. L'interface affichait 03:58 / 30 h et GPU T4 x2. État observé à la soumission : **Queued**, pas de résultat v3 disponible.

- [Texte v3](https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2) : Qwen4 et Muse, mêmes six cas répétés deux fois par modèle ; `response_format: {type: "json_object"}` uniquement pour JSON, validation brute stricte et arrêt `stop` obligatoire. Aucun changement des scores historiques.
- [Média v3](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2) : retrait de l'offload Accelerate, transfert explicite des embeddings et du pipeline sur CUDA0 pour texte-vers-vidéo et CUDA1 pour image-vers-vidéo, contrôle du device du transformer et du hook time_proj, générateur CUDA. Même image de départ et profil 448×256×17 ; risque d'OOM non éliminé. Attendre les deux MP4 et inspecter les résultats avant qualification.
- Revalidation locale de la tête `4e8bc3eb` : 21 tests Node de politique/JSON et 19 tests Python hors ligne réussis (40). La suite native HTTP n'a pas été réexécutée : tsx absent du workspace ; aucun GPU accessible. Les 10 requêtes historiques avec doubles ne sont pas des inférences réelles. Aucun déploiement, aucune fusion, aucun déclenchement CI distant volontaire.

La qualification native Ollobu reste en attente d'un worker GPU isolé accessible et autorisé. Kaggle n'est pas utilisé comme service de production.


## Addendum 30 décembre — recette native élargie et rapprochement ZeroGPU

La route texte du laboratoire privé expose maintenant six cas synthétiques fixes : `arithmetic-v1`, `json-v1`, `coding-v1`, `french-v1`, `classification-v1`, `reasoning-v1`. Les réponses sont évaluées strictement sans exécuter le code produit. Les protections propriétaire, cas fixe, isolation, aucun outil ou fallback et activation désactivée restent inchangées. Ce sont des cas de recette indépendants, non une reproduction exacte des prompts Kaggle. Trois tests unitaires hors ligne des règles (23 assertions lors de la prévalidation) réussis avec Node 24 ; syntaxe TS de la route et syntaxe du test Hono vérifiées. Recette HTTP Hono complète non exécutée ici faute de dépendances locales ; aucune inférence native réalisée. Exécuter `node --test scripts/intelligence/ollobu-gpu-lab-cases.test.mjs` (Node 24), puis la suite HTTP dans un environnement isolé disposant des dépendances installées.

- **Kaggle V3 historique corrigé** : Qwen GGUF 12/12, 39,70 t/s médiane, 1087 ms premier contenu ; Muse GGUF 12/12, 50,52 t/s et 1307,5 ms. Deux répétitions JSON strictes par modèle, quatre conformes. MiniCPM5-15B 12/12 V2, 97,89 t/s, 530,5 ms médiane. Ces chiffres ne certifient ni les routes Ollobu ni un SLA de voix. Les trois profils de laboratoire restent désactivés.
- **Kaggle V4 Wan** : 2/2 MP4 techniques décodables (voir rapport V4). Qualité visuelle non qualifiée ; pas de sélection finale vidéo.
- **ZeroGPU @mexrt** : Qwen FP8 natif 96 Go, pic 55,466 Gio, premier token 38,632 s, réponse tronquée et incorrecte ; correctif Space `044495b015bbbd4c556e972143260c45c5e4df3b` non retesté. Z-Image-Turbo 48 Go : 512×512, 1,989 s hors file, pic 19,895 Gio ; qualité comparative et licence commerciale restant à qualifier. Les variantes FP8 et GGUF ne sont pas assimilées. Les preuves ZeroGPU sont séparées dans le catalogue, sans activation native de Z-Image-Turbo ni ajout d'un endpoint distant.
- Dernier quota observé : 4,3/5 min, coût 0 $. Aucun nouveau GPU consommé lors de cet addendum, aucune fusion, aucun déploiement. Reprendre uniquement dans le quota gratuit disponible, sur identité `@mexrt` vérifiée, et mesurer les cas manquants.

