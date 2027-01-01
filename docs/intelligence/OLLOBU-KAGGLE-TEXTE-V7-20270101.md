# Ollobu — Recette Kaggle texte V7 — 01/01/2027

PR brouillon #489, état source `5daf3e996097eb90f61633d8a3a2b856f67e3330`. Relevé du 01/01/2027, heure de Paris. Aucun lancement, annulation, déploiement, reconfiguration, achat ni transfert de code vers Kaggle pendant ce relevé.

## Sources et intégrité

- [Journal Kaggle V7 exact (391080395)](https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2/log?scriptVersionId=391080395)
- [Sortie Kaggle V7 exacte](https://www.kaggle.com/code/stickersklubs/ollobu-gpu-benchmark-t4x2/output?scriptVersionId=391080395)
- [JSON d'origine affiché dans le fichier de sortie](./evidence/ollobu-transformers-v7-391080395.json) : 47 373 octets ; SHA-256 `53960d54924d6885ec60791c6029825906e87c2a7646a54602ea74999c0c2a7b`.
- [Journal intégral fourni par le téléchargement Kaggle](./evidence/ollobu-transformers-v7-391080395.log) : 61 515 octets ; SHA-256 `2a32b9a94920f8bf06a1bab9c01d5df1590a6bf6b2c37d1b6644b66931cf7f64`.
- Les empreintes et Git blobs ont été vérifiés. JSON parsé; 42 lignes, 29 réussites, 42/42 traces CUDA positives sur les deux cartes, réconciliation des scores et médianes avec les lignes, journal terminal `TOTAL 42 42 29 False`. Les lignes du journal sont parfois dupliquées : ne pas les additionner.
- Notebook privé, Kaggle confirme `Successfully ran in 981.5s`, `GPU T4 x2`, sortie 47.37 kB. Version parent 391058909, protocole `bounded-thinking-v7`, source `489-5daf3e99-lab-transformers-v7`, bridge SHA `00f6a46eb23e8afcb1948c1c6970e29d9e8eb6f2d78910bbc276343ce325c5e2`. PyTorch 2.11.0+cu130, Transformers 5.20.2.
- Les entrées montées affichent QwenLM Qwen3 Transformers 4B V1, 8B V1, DeepSeek R1 0528 Transformers deepseek-r1-0528-qwen3-8b V1. Charges FP16, safetensors locaux et trust_remote_code=False dans le notebook. Les SHA des index ci-dessous identifient les entrées; ils ne constituent pas une vérification indépendante de tous les shards.

## Résultats effectivement mesurés

| Modèle | Réussis/14 | JSON valides/3 | Médiane appel ms* | Médiane tokens/s* | Pic GPU0/GPU1 MiB | Chargement s | Réussis sous 800 ms /14 |
|---|---:|---:|---:|---:|---:|---:|---:|
| Qwen3 4B | 12 | 3 | 475,0 | 12,98 | 4233 / 3490 | 165,00 | 7 |
| Qwen3 8B | 14 | 3 | 765,5 | 12,44 | 7838 / 7838 | 335,94 | 7 |
| DeepSeek R1 0528 Qwen3 8B | 3 | 0 | 955,0 | 12,695 | 7844 / 7843 | 347,33 | 0 |

\* Les deux médianes sont celles du notebook sur les 12 lignes suivant les deux cas initiaux. `ms` mesure la durée totale de l'appel au bridge via stdin/stdout, pas le TTFT ni une latence vocale de production. Les cas sous 800 ms exigent statut de réussite, calculés sur les 14 lignes. JSON vérifié par parsing des réponses `synthetic_final`. Total 29/42 (69,05 %); 6/9 JSON valides. Les 3 modèles exécutent un vrai calcul CUDA avec hits et durées par GPU positifs dans chaque ligne; 42/42, pas de simulation GPU.

| Index SHA-256 | Valeur |
|---|---|
| Qwen3 4B | `6dc0981b8829fead746441f68f38f24c5ca4a3a66351f652c26c6df0efc43ab2` |
| Qwen3 8B | `f9fdbcb91c23971c13ec5d5f2573d2349e8f61f2f049371ec699281748fdb1bc` |
| DeepSeek | `a1719a4728ba274510dcae1d04474bd8a1e55270b8e756b750f92accf47e7557` |

### Défauts reproductibles

- Qwen3 4B : raisonnement 0/2, réponse 75 aux deux essais (422); Qwen3 8B produit 13, validé, en 4784 et 4822 ms. Ne pas traiter 4B comme modèle universel.
- DeepSeek : 3 succès (arithmetic-v1 et les 2 reasoning), 8 rejets 422 et 3 rejets 503. Le modèle a produit des tokens réellement sur CUDA, donc le 503 ne prouve pas une absence de GPU : les trois réponses JSON sont syntaxiquement invalides, avec clés incorrectes et marqueurs de type Ġ. Les sorties code et français présentent Ġ/Ċ et encodage anormal; classification incorrecte et arithmetic répété 177 rejeté. Hypothèse à vérifier sur CPU : compatibilité tokenizer/decoder et formatage, sans substitution arbitraire ni masquage de mauvaises réponses; conserver les réponses exactes. L'assertion de qualité ne doit pas être assouplie.
- Qwen3 8B : 14/14 sur cette petite suite fictive, pas une preuve de qualité générale, ni de latence utile sous 800 ms systématique.
- Le notebook contient un serveur HTTP temporaire loopback et bridge Node du laboratoire, avec jeton éphémère, génération Transformers réelle et fermeture du serveur après les cas. C'est une recette isolée du bridge, pas la qualification des routes de l'application Ollobu complète; `dispatch=false`, `full_pass=false`, `complete=true`. Le résultat `lab_review` propose 4B pour arithmétique, JSON, code, français, classification et 8B pour raisonnement. Ce n'est pas une activation du sélecteur. Aucun changement de fonctionnalité ou de modèle par défaut n'est apporté par ce rapport.

## Quota et économie

Quota gratuit dans le menu Kaggle : **24 h 33 min sur 30 h disponibles**, soit 5 h 27 min consommées au total au moment du relevé. Le journal de V7 indique 981,5 s (16 min 21,5 s), pas les ~7330 s vus précédemment sur l'affichage d'attente. Écart de quota avec le dernier relevé historique 25h23 : 50 minutes, sans attribution certaine à V7. Ne pas confondre temps affiché en attente, durée d'exécution et facturation du quota. Aucun diagnostic de boucle n'est démontré : les poids progressent jusqu'à 100 %, les 42 essais sont terminés et l'export final est réussi. Chargements cumulés : 848,27 s, soit ~86,4 % de la durée affichée. Pour un futur essai autorisé, ne charger que le modèle/cas en échec; préflight CPU, budget et état de session vérifiés; aucun doublon. Le compteur d'événements actifs n'a pas fourni un détail exploitable lors de ce relevé; la V7 est terminée, aucune autre session n'a été modifiée ni annulée.

## Conservation des campagnes précédentes

V3 texte Qwen4 et Muse Glimmer et V5 Wan restent historiques, ne pas relancer. V7 ne qualifie ni Qwen4 ni Muse ni MiniCPM5 exact. Wan V5 : 2 sorties techniques, delta moyen I2V 1,3735 vs V4 9,8623; T2V 5,5414 vs V4 20,7373; durée 1,06 seconde, déformations T2V restantes et stabilité I2V sur un exemple seulement. Ces résultats sont historiques et non remesurés ici. L'état du runtime CUDA exact b13710, MiniCPM5 Q4_K_M et le contrôle global d'arrêt ne sont pas levés par V7. Les 4 cas média et appels de l'application Ollobu restent non qualifiés. Pas d'essai supplémentaire sans preuve de ressources, artefacts et tests ciblés autorisés; pas de duplication Colab. Sélecteur maintenu désactivé. Aucun coût supplémentaire généré par ce relevé.
