# Ollobu GPU • contrôle du 30 décembre 2026

Code testé sur la PR brouillon #489, commit de7b14070f1947bcb49999004f2d7805ae35bd81. Copie isolée du précédent candidat, fichiers modifiés serveur et scripts vérifiés par empreinte Git avant le correctif, quatre fichiers du correctif relus sur GitHub. Dépendances locales du même lockfile. Aucun changement sur Contabo, aucun accès payant, aucune fusion.

## Résultats locaux

- Vite web réussi après restauration du répertoire mobile/shared dans la copie de travail. Avertissement de taille des chunks. Aucun fichier web modifié depuis la compilation précédente f40991f5.
- Serveur compilé en mode strict avec node --max-old-space-size=850 --max-semi-space-size=4 node_modules/typescript/bin/tsc -p server/tsconfig.json --diagnostics. Code 0, 2281 fichiers. Les premières tentatives ont été interrompues (137). Les deux artefacts web/dist/index.html et server/dist/index.js existent. Le contrôle tsc web séparé reste interrompu (137) et la commande globale n'a pas terminé en une seule passe.
- 61 tests Node réussis sur scripts/intelligence/ollobu-gpu*.test.mjs avec tsx, 0 échec et 0 ignoré. 34 tests Python test_ollobu_kaggle*.py réussis.
- Audit npm sur 384 dépendances, 0 vulnérabilité signalée. Restent notamment Python/CUDA, configuration déployée et appels auxiliaires.
- 9 requêtes HTTP locales conformes sur les routes compilées avec deux comptes synthétiques. Sans session 401, labo désactivé 404, invité 403, propriétaire 200, origine externe 403, texte et probe sans moteur 503, média désactivé 404, cas inconnu 400. Aucune inférence native.

## Wan 2.2

Le profil expérimental OLLOBU_GPU_WAN_T2V_PROFILE=product-wide est réservé au cas wan-text. Il demande 40 étapes, un plan large fixe, des marges autour du sachet et une rotation limitée. Un rapport qui omet le profil ou annonce un autre nombre d'étapes est refusé. Retour au comportement initial en retirant cette variable. Aucune activation par défaut. Les tests de transmission du profil utilisent un processus synthétique.

Les cinq vues archivées de la V5 texte montrent une base coupée, une silhouette qui rétrécit et un changement de couleur. En image vers vidéo, le sachet reste entier sur l'exemple court. Aucun nouveau rendu. À contrôler avec la même graine sur le prochain essai autorisé, visibilité complète du produit sur les 17 images, stabilité de la teinte et de la géométrie, mouvement sans saut, temps, mémoire et validation visuelle. Ne pas activer le sélecteur avant les résultats réels des cinq modèles et la validation de la sécurité.