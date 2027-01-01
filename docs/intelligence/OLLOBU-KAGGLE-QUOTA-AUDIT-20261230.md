# Ollobu — contrôle du quota Kaggle — 30 décembre 2026

Périmètre autorisé : les deux notebooks privés `stickersklubs/ollobu-gpu-benchmark-t4x2` et `stickersklubs/ollobu-media-benchmark-t4x2`. Contrôle sans lancement de session, sans téléchargement de modèle, sans achat. Les brouillons des deux éditeurs indiquent **Draft Session off (run a cell to start)**. Les versions finales V3 texte et V5 média sont déjà terminées.

## Rapprochement du temps

Le menu du compte Kaggle indiquait **25 h 22 min disponibles sur 30 h**, soit **4 h 38 min consommées** (affichage éditeur : 04:37/30 h ; précision d'une minute limitée). Les durées des versions enregistrées sont des durées murales affichées, pas un grand livre de facturation GPU.

| Notebook | V1 | V2 | V3 | V4 | V5 | Total |
|---|---:|---:|---:|---:|---:|---:|
| Texte | 20:16 | 13:56 | 14:18 | — | — | 48:30 |
| Média | 17:23 | 09:33 | 00:53 | 11:26 | 12:02 | 51:17 |
| Ensemble | | | | | | 1:39:47 |

Écart arithmétique avec le compteur du compte : environ 2 h 57–58 min. Il ne prouve ni que ces heures sont perdues ni qu'elles sont attribuables à ces versions. Ne pas doubler arbitrairement la durée parce que deux T4 sont visibles. Une notification de fin d'un autre notebook est visible au niveau du compte, mais ni son exécution ni sa durée n'ont été consultées ; attribution impossible dans le périmètre actuel. L'absence de session active ailleurs sur le compte n'a pas été vérifiée. Le menu du compte et les éditeurs des deux notebooks constituent le contrôle direct ; aucun journal de facturation exhaustif n'a été obtenu.

V5 : compte précédemment observé à 04:25, puis 04:37 ; variation 12 min cohérente avec ses 12:02 de temps mural. L'inférence et l'export des deux vidéos représentent 72,869 + 62,199 = 135,068 s ; le reste du temps mural inclut notamment chargement, encodage, préparation et arrêt. Il ne s'agit pas de 12 min de débruitage seul. La V3 texte et V5 vidéo finales totalisent environ 26 min 20 s de temps mural ; les versions précédentes ont fourni des diagnostics, des échecs et des résultats historiques. Ne pas les relancer.

## Qualification

- Qwen V3 et Muse V3 : 12/12 chacun, 39,69685 et 50,51715 tokens/s médianes ; les preuves précédentes restent inchangées.
- Wan V5 : GPU0 T2V puis GPU1 I2V, 2/2 succès techniques ; amélioration des écarts bruts entre images de 73,3 % et 86,1 % respectivement. T2V non conforme visuellement (objet déformé et coupé), I2V stable sur l'exemple court seulement.
- Ollobu natif : 503 texte sans worker isolé accessible, médias non activés 404 ; aucune inférence native qualifiée, donc sélection automatique non activée.
- Aucun nouveau GPU consommé lors de cet audit.

## Prévention des prochaines pertes

Ajout de `scripts/intelligence/ollobu-kaggle-quota-guard.py`, précontrôle **hors ligne**, sans API ni soumission ; 10 tests unitaires CPU réels réussis. Il vérifie une observation récente (< ou égale à 5 minutes), le quota, les deux derniers états, l'absence de brouillon actif, et refuse toute nouvelle version hors suite stricte de la dernière, toute session active ou inconnue, tout doublon, ou toute proposition non explicitement autorisée/limitée à un défaut démontré. Politique conservatrice proposée : une seule campagne ciblée, limite d'arrêt supportée de 15 minutes et une heure de réserve minimum. Le contrôle exige aussi la confirmation de l'absence de jobs GPU actifs sur le compte ; ce dernier point n'est pas démontré aujourd'hui, donc pas de nouvelle autorisation de lancement.

Le contrôle s'exécute avant toute décision manuelle : `python scripts/intelligence/ollobu-kaggle-quota-guard.py snapshot.json proposal.json`. Les données sont fournies par l'opérateur, pas interrogées ni authentifiées par le script. Il ne réserve pas de quota, n'active pas un GPU et n'impose pas de limite à Kaggle lui-même ; l'arrêt réel doit être vérifié par un moyen supporté avant tout futur lancement. La politique n'est ni installée ni déployée sur Kaggle. Aucun code privé à envoyer.

Prochaine campagne éventuelle : uniquement le cas T2V visuellement non conforme, avec contrôles CPU et critères objectivement documentés auparavant, pas de réexécution des versions terminées. N'entreprendre un test des routes natives que si un worker isolé authentiquement accessible et gratuit existe effectivement, sans transformer Kaggle en service permanent. La levée du solde non expliqué nécessite l'historique de sessions/quota du compte au-delà des deux notebooks autorisés. Budget GitHub non certifié : publication [skip ci] uniquement, sans fusion ni déploiement.
