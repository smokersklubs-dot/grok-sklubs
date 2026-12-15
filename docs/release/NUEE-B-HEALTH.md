# Nuée B — pourquoi la production est « running:unhealthy » (15 déc. 2026)

Branche `claude/nuee-b-health`. Production lue uniquement (aucun redémarrage, redéploiement ni modification).

## Constat (lecture seule, API Coolify 4.4.7)

- Production `sklubot` : `status = running:unhealthy`, branche `main`, dernier déploiement `finished` au commit
  `7ced6986f35cba8cc20aa5c4cb04cbbd8f7d3fd3`. `GET https://sklubot.sklubs.fr/api/health` répond `200 {"ok":true}`
  au même commit : le service `sklubot` lui-même répond.
- Préprod `sklubot-preprod` : `running:healthy`, mais elle utilise `docker-compose.preprod.yml`, qui ne contient **que**
  le service `sklubot` (pas de services voix). Elle ne peut donc pas reproduire le défaut.
- Les journaux des conteneurs (`GET /applications/{uuid}/logs`) exigent la permission `read:sensitive` : refusé (403)
  avec le jeton de cette session. L'état conteneur par conteneur n'a donc pas été lu directement.

## Mécanisme Coolify (code source v4.4.7, `app/Services/ContainerStatusAggregator.php`)

Pour une application Docker Compose, Coolify agrège l'état de tous les conteneurs. `running:unhealthy` n'est produit que
si au moins un conteneur est en marche **et** que Docker le déclare `unhealthy` (un conteneur arrêté donnerait
`degraded:unhealthy`, un conteneur sans sonde donnerait `running:unknown`).

## Cause (classée)

1. **Certaine dans le code, très probable en production — OmniVoice en veille.** `docker/omnivoice/Dockerfile` déclare un
   `HEALTHCHECK` qui interroge `http://127.0.0.1:8000/`. OmniVoice est OFF par défaut (`SKLUBOT_OMNIVOICE=0`) : la commande
   du compose fait alors `sleep infinity`, le port 8000 n'est jamais ouvert, la sonde échoue 5 fois et Docker marque le
   conteneur `unhealthy` (~2 min 30 après le démarrage). Ce service est arrivé avec la PR #227, juste avant que la
   production passe `unhealthy`.
2. **Même défaut latent — Pocket TTS** si `SKLUBOT_POCKET=0` ou `SKLUBOT_VOICE_LOCAL=0` (même sonde d'image, même veille).
   Pocket est actif par défaut : probablement sain en production, non vérifié faute de journaux.
3. Écartés : `sklubot` (sonde `curl` présente dans l'image, `/api/health` répond 200), `whisper`, `piper`, `kokoro`
   (aucune sonde dans leurs images ni dans le compose ; vérifié dans leurs Dockerfile).

## Correction (`docker-compose.coolify.yml`)

`omnivoice` et `pocket` reçoivent un `healthcheck` explicite : en veille (mêmes conditions que leur commande), la sonde
répond sain ; en marche, c'est exactement la sonde de l'image. Aucun autre changement, aucune nouvelle dépendance.

## Preuve (reproduction locale, Docker 29.9.3)

Image minimale `python:3.12-slim` + la ligne `HEALTHCHECK` copiée de `docker/omnivoice/Dockerfile`, et la commande /
le healthcheck lus dans `docker-compose.coolify.yml` :

| Conteneur | Configuration | État Docker observé |
| --- | --- | --- |
| `avant` | veille, sonde de l'image (compose actuel de `main`) | `running:unhealthy`, 5 échecs, `Connection refused` sur 127.0.0.1:8000 |
| `apres` | veille, healthcheck corrigé | `running:healthy`, 0 échec |
| `apres_actif_sans_serveur` | OMNIVOICE=1 mais aucun serveur | `running:unhealthy` : une vraie panne reste détectée |

Observé à 20:20 UTC, 2 min 40 après le démarrage. Selon l'agrégateur de Coolify, `avant` suffit à rendre toute
l'application `running:unhealthy` ; avec `apres`, l'état redevient `running:healthy` si les autres sondes sont saines.
`docker compose -f docker-compose.coolify.yml config` valide le fichier modifié.

La préprod ne peut pas prouver ce correctif : son compose n'a pas les services voix, et y monter
`docker-compose.coolify.yml` partagerait les volumes et réseaux à nom fixe de la production (`sklubot_data`,
`sklubot_net`, …). Ce n'est pas fait.

## Ce qui reste au propriétaire

- La correction ne prend effet en production qu'au prochain déploiement de `main` après fusion (non fait ici).
- Après ce déploiement, Coolify doit afficher `running:healthy` (ou `running:unknown` tant qu'un service sans sonde
  démarre). Pour vérifier soi-même : Coolify → projet → `sklubot` → onglet **Logs**, choisir le conteneur `omnivoice` :
  il doit afficher « OmniVoice en veille. » ; dans un terminal du serveur, `docker ps --filter name=omnivoice` doit
  montrer `(healthy)`.
- Pour laisser un agent lire les journaux la prochaine fois : Coolify → **Keys & Tokens** → **API tokens**, créer un
  jeton avec la permission `read:sensitive` (lecture seule), puis le remplacer dans l'environnement Claude.

## Préprod rebranchée sur `main` (accord du propriétaire, 15 déc. 2026)

- `PATCH /applications/tbm7tskjzwmvm2ktkbom5vuz` `{"git_branch":"main"}` → 200 ; `POST /deploy?uuid=…` → déploiement
  `ynb50da7m6tgkojwmtth9tjn` au commit `4d3fe861b9632de1dff6db565fdb86f04ea2111b` (tête de `main` à ce moment),
  statut `finished` à 20:39 UTC.
- État Coolify relu à 20:41:24 UTC (rafraîchi après le déploiement) : branche `main`, `running:healthy`.
- Limite : la préprod utilise `docker-compose.preprod.yml` (service `sklubot` seul) ; ce résultat ne valide pas le
  correctif des services voix, qui ne s'appliquera qu'au compose de production.

### Correction (21:23 UTC)

Le relevé `running:healthy` de 20:41 n'est pas une preuve fiable : un autre déploiement de la préprod
(`ufzez5mdmspriw9t57s2wjxa`, lancé à 20:36 par la session coordinatrice) tournait en même temps que le mien et ne s'est
terminé qu'à 21:20. À 21:23, après d'autres déploiements, la préprod est `restarting:unknown` (boucle de redémarrages),
au commit `4d3fe861`. Selon la session coordinatrice, la même boucle se produit avec l'ancienne branche, donc la cause
viendrait de l'environnement ; ce n'est pas vérifié ici. La préprod n'est donc **pas** qualifiée saine sur `main`.

## Résultat en production (lecture seule, 22:59 UTC)

- La production a été redéployée par la session coordinatrice (et non par cette session) au commit `652060b1`, qui contient le correctif (fusion `a6d87169`). Le déploiement s'est terminé à 22:23 UTC.
- 36 minutes plus tard, Coolify indiquait `running:unknown`, et non plus `running:unhealthy`. `last_online_at` valait 22:54:41 et `https://sklubot.sklubs.fr/api/health` répondait 200.
- `unknown` veut dire qu'aucun conteneur n'est en échec de sonde, mais qu'au moins un service n'a pas de sonde de santé (par exemple whisper, piper ou kokoro, qui n'ont pas de HEALTHCHECK). Pour afficher « healthy », il faudrait ajouter une sonde à chacun de ces services. C'est un changement distinct, qui n'a pas été fait.

## Sondes ajoutées pour passer de « unknown » à « healthy » (23:20 UTC)

Coolify 4.4.7 (`ContainerStatusAggregator`) affiche `running:unknown` dès qu'un conteneur en marche n'a pas de sonde de santé. Les services lancés une seule fois (`restart: "no"` : desktop-image, whisper-model) sont exclus automatiquement. Quatre services en marche n'avaient pas de sonde. Une sonde leur est ajoutée dans `docker-compose.coolify.yml` :

| Service | Sonde | En veille |
|---|---|---|
| docker-proxy | `node` → `GET /_ping` (port 2375), seule route que le proxy transmet telle quelle | pas de veille |
| whisper | `curl` → `GET /health` (port 8080) | `SKLUBOT_VOICE_LOCAL=0` → sain |
| piper | `python3` → `GET /voices` (port 5000) | `SKLUBOT_VOICE_LOCAL=0` → sain |
| kokoro | `python` → `GET /health` (port 8880, sans clé) | `SKLUBOT_VOICE_LOCAL=0` ou `SKLUBOT_KOKORO=0` → sain |

Les outils et les routes ont été vérifiés dans les images épinglées : whisper.cpp `sha256:203ed2a3…` contient `curl` et la route `/health` ; pour kokoro-fastapi-cpu v0.10.0, la route `/health` est définie hors des routes protégées dans `api/src/main.py`. Les sondes ont été exécutées en local par le moteur de santé de Docker :

- whisper actif : healthy ; whisper en veille : healthy ; whisper actif sans serveur : **unhealthy** (une vraie panne reste visible) ;
- kokoro actif : healthy, environ 12 s après le démarrage ; kokoro en veille : healthy ;
- piper : la commande de sonde renvoie 0 sur un serveur piper-tts 1.8.0 lancé en local. L'image `docker/piper` n'a pas pu être construite ici, car le proxy du bac à sable bloquait `pip`. Le paquet a donc été installé dans `python:3.12.12-slim-bookworm`, la même base que l'image ;
- docker-proxy : `server/src/dockerproxy.ts` lancé avec Node 22 : sonde à 0 quand il tourne, à 1 quand il est arrêté.

`docker compose config` valide le fichier. Rien n'a été déployé : le résultat en production reste à constater après la fusion et le redéploiement.
