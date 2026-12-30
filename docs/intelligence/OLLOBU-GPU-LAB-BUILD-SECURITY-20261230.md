# Ollobu GPU — compilation intégrale, sécurité et HTTP natif — 30 décembre 2026

## Candidat testé
PR brouillon #489, tête `f40991f5dc8ff6e681f769b6ce83ce653706ae4e`, base `63fad3b2bbdd8d404c1f7f9fcaf7cb3510f27339`. Reconstruction isolée depuis l'archive Git locale de la base exacte puis les 29 fichiers modifiés récupérés à la tête épinglée ; les 29 SHA Git de blobs ont été vérifiés. Dépendances copiées depuis une installation locale au lockfile identique (SHA Git `5ecc7827b6a09fec3515cc1c7c0e2eac071cb891`), pas de modification des autres copies. Node v24.24.0, npm 11.21.3. Ce rapport seul ne change pas le code compilé.

| Contrôle | Résultat observé |
|---|---|
| npm run build (Vite web + tsc serveur) | 0, artefacts web/dist/index.html et server/dist/index.js présents |
| npm run typecheck (serveur + web) | 0 |
| Tests Node GPU ciblés | 54/54, 0 échec, 0 ignoré |
| Tests Python GPU | 20/20 |
| npm audit --json --fetch-retries=0 --fetch-timeout=10000 | 0 ; POST registre officiel advisories/bulk HTTP 200 ; 0 vulnérabilité signalée sur 384 dépendances |
| HTTP natif du code serveur compilé | 9/9 (voir ci-dessous) |

L'audit npm n'est pas un audit de sécurité exhaustif, ne couvre pas les dépendances Python des GPU, ni toutes les intégrations auxiliaires et la configuration en service. Avertissement de build : certains chunks web dépassent 500 kB. Aucune CI distante déclenchée et aucun achat.

## HTTP natif compilé
Le module réel `server/dist/routes.js` a été monté via Hono sur 127.0.0.1, port éphémère, avec base SQLite neuve et deux comptes synthétiques via le vrai stockage et les vraies sessions. Environnement nettoyé, sans fichier .env ou clés externes ; aucun worker GPU, aucun service de production. Les neuf requêtes HTTP réelles ont vérifié :
- sans authentification 401 ; désactivé par défaut 404 ; non-propriétaire 403 ;
- statut propriétaire 200 et qualification GPU explicitement fausse ;
- origine intersite 403 ; texte non configuré 503 ; probe non configuré 503 ;
- média désactivé 404 ; cas inconnu 400.
Il s'agit des vraies routes compilées et du vrai middleware de session, sans inférence. Les tests Node loopback SSE utilisent des réponses synthétiques ; pas de validation de la génération native par un modèle.

## Préproduction : accès rétabli, installation non effectuée
Coolify accessible ; shell uniquement dans `ollobu-preprod-app`, diagnostic lecture seule. Version actuellement installée `99f48c58fe290d866445e0e1d6b6f4ae6dcf5867`, build 29/12/2026 11:14:38 UTC. Node v22.23.5 ; 42 Go libres sur overlay 290 Go (86 % utilisé). Limites cgroup 2 GiB et 2 CPU ; aucun /dev/nvidia*, pas de nvidia-smi, pas de Python/ffmpeg détectés. Aucun fichier local-gpu présent sous /app/server. Pas de modification ou redémarrage de ce conteneur ni de la production. Ne pas y télécharger les poids ou lancer de GPU : le worker matériel doit être séparé. L'accès au shell ne signifie pas que le worker GPU est disponible.

## Vidéo
Les deux MP4 archivés V4 ont été redécodés localement (ffprobe / ffmpeg, sortie 0, 17 images, 448x256, H.264, 16 fps). La qualité commerciale reste non validée (déformations, saturation, instabilité de l'objet selon le rapport V4). Aucun upscale ou réencodage ne constitue une preuve de correction du modèle.
Prochaine campagne proposée, non exécutée : comparer le pipeline de référence sur GPU compatible BF16 (A100/Blackwell si réellement disponible dans le quota existant), avec VAE FP32, même entrée/seed/prompts et contrôle de placement, puis évaluer des clips plus longs uniquement si le premier essai est propre. Grille proposée : fidélité produit/couleurs, géométrie, stabilité temporelle, mouvement caméra, netteté et absence d'artefacts ; validation visuelle humaine obligatoire. Ne pas activer Wan sans ces preuves.

Aucun paiement, recharge, fusion, déploiement, changement de configuration permanente ni exposition publique. Le passage au vert complet nécessite le worker GPU isolé, la recette des générations natives et la qualification commerciale.
