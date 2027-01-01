# Kaggle Ollobu — V3 — preuve de mesure du 30 décembre 2026

Périmètre : deux notebooks privés, branche brouillon PR #489, aucun déploiement, aucune fusion, aucun achat, aucune API payante. Les résultats historiques sont conservés sans modification.

## Texte V3 — inférence réelle validée

- [Notebook texte V3](https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2?scriptVersionId=390494640), état terminé, durée 14 min 19 s (journal : 858,8 s).
- 2 Tesla T4 de 15 360 MiB chacune, CUDA smoke OK, CUDA0/CUDA1 présents dans llama.cpp b13710. Mesures GPU par processus et activité simultanée ci-dessous.
- 24/24 essais de la suite définie dans le notebook (six cas, deux répétitions par modèle) ; ce n'est pas une qualification exhaustive d'intelligence, de voix ou des routes Ollobu.

| Mesure | Qwen4 35B-A3B | Muse Glimmer 1.5 30B |
|---|---:|---:|
| Cas réussis | 12/12 | 12/12 |
| Débit médian (tokens/s) | 39,69685 | 50,51715 |
| Médiane premier contenu (ms) | 1087 | 1307,5 |
| Premier contenu inférieur à 800 ms | 4/12 | 0/12 |
| Premier contenu à froid (ms) | 105735 | 22631 |
| VRAM processus par GPU (MiB) | 11010 + 12038 | 8594 + 9354 |
| Pics d'utilisation échantillonnés GPU0/GPU1 | 47% / 47% | 56% / 100% |
| Échantillons d'activité positive sur les deux GPU | 16 | 15 |

### Correction du JSON
Les deux répétitions Qwen JSON sont sémantiquement exactement conformes au résultat attendu, sans enveloppe ; leurs premiers contenus sont à 1287/1017 ms, débits 34,32/34,84 tokens/s. Les deux répétitions Muse JSON sont également conformes, à 913/811 ms et 90,24/93,66 tokens/s. Les quatre sorties ont finish_reason=stop. V2 Qwen, 10/12, est un historique distinct.

### Preuve brute

- [JSON archivé de la sortie imprimée V3](./ollobu-kaggle-text-v3-20261230.json), 40 901 octets (avec fin de ligne), SHA-256 `96ff32d00662721b14847ea0678a6c7e45a7fc4cdc04bce806315aba5a5c52df`.
- Provenance : sortie JSON exacte affichée via print(json.dumps(report, indent=2, ensure_ascii=False)) dans le rendu du notebook terminé, récupérée et analysée avec JSON.parse/json.loads. L'onglet Output montre aussi ollobu-benchmark.json (40,9 kB), qwen4-server.log et glimmer-server.log. Le téléchargement direct a expiré ; aucune égalité octet à octet avec le fichier téléchargeable n'est donc revendiquée.
- Aucun test de route Ollobu, aucun service permanent ; pas de worker isolé accessible gratuitement démontré à ce stade.

## Médias V3 — échec confirmé

- [Notebook médias V3](https://www.kaggle.com/code/stickersklubs/ollobu-media-benchmark-t4x2?scriptVersionId=390493915), durée affichée 54 s, accélérateur T4 x2. Le notebook enveloppe affiche un statut de réussite, mais les deux processus Wan retournent 1 : `IndentationError: unindent does not match any outer indentation level` ligne 29, `device=torch.device(f"cuda:{gpu}")`.
- Wan : 0/2 MP4 ; aucune inférence vidéo réelle V3, aucun score vidéo ni correction CPU/GPU démontrée.
- Correction minimale dans le notebook média uniquement : alignement de l'indentation du script de worker, contrôle de device par paramètres au lieu d'accès inconditionnel à module.weight pour les projections potentiellement sans paramètre, et préflight compile(worker_src, ...). Le worker et la cellule complète compilent localement ; cela prouve uniquement la syntaxe, pas l'inférence. Image et paramètres existants conservés. Aucun code privé du dépôt transmis à Kaggle.
- V4 soumise une seule fois : « V4 Wan syntax preflight dual T4 ». État observé : Queued, un seul job actif. Aucun rerun de la V3 texte. Résultat V4 à vérifier avant toute conclusion.

## Quota
Quota GPU gratuit affiché par Kaggle : 04:14 / 30 h, reste nominal 25 h 46 min au moment de la soumission V4. Aucun budget GitHub Actions vérifié : publication exclusivement avec [skip ci], pas de déclenchement CI demandé. Aucun paiement, achat ou réautorisation OAuth CLI.

## Recette restante
Vérifier V4, journaux de chaque worker, MP4 décodables, dimensions/durée/frames, activité des deux GPU et quota. Ne qualifier les routes Ollobu que sur un worker isolé réellement accessible sans dépense.
