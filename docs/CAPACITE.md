# Capacité : combien de personnes et d'ordinateurs de bots une machine supporte

Mesures faites le 30 novembre 2026 avec la suite de charge `scripts/load/` (`npm run load`). Tout a tourné **sur un
serveur Sklubot de test lancé sur la machine elle-même** (adresse 127.0.0.1, dossier de données temporaire, effacé à la
fin), jamais sur le serveur de production. Aucun modèle payant : le modèle de démonstration (`DEFAULT_MODEL=demo:demo`),
ou un faux modèle local qui imite un vrai (lenteur, réponse mot par mot).

**Mise à jour du même jour, après corrections.** Les huit défauts trouvés ([Problèmes trouvés](#problèmes-trouvés-sous-charge))
ont été corrigés, puis la suite a été relancée sur la même machine (endurance de 15 min avec une routine toutes les
15 minutes par personne, échelle jusqu'à 200 personnes, rafales de 50 et 200 routines) : voir
[Après les corrections](#après-les-corrections). Les tableaux plus bas, sans mention, sont les mesures **d'avant**.

## En bref

**Objectif de lancement : 20 personnes en même temps.** Sur une machine comme celle-ci (4 processeurs, 16 Go de
mémoire), **la réponse est maintenant « oui », routines fréquentes comprises** :

- **20 personnes actives, 4 ordinateurs de bots allumés, une routine toutes les 15 minutes par personne** (le pire cas
  autorisé) : réponse complète en **1,9 s (p50) et 2,1 s (p95)**, aucune erreur, serveur à **6-7 % d'un processeur**,
  boucle du serveur jamais bloquée plus de **0,2 s**, 20 routines parties à l'heure. Avant les corrections, le même
  test donnait 85-92 % de processeur, des blocages de 18 à 62 s et des réponses en 10 à 27 s (p50).
- **Jusqu'à 200 personnes qui discutent en même temps** sans ralentissement visible : réponse complète en 2,0 s pour
  95 % des messages à 200 personnes (7,4 s avant), serveur à 45 % d'un processeur en moyenne, boucle bloquée au plus
  0,1 s. Le coude n'est plus atteint à 200.
- **4 ordinateurs de bots allumés** (le défaut `MAX_DESKTOPS=4`) : 4 à 6 s pour les allumer la première fois, 1 s
  ensuite, 250 à 500 Mo de mémoire chacun avec le navigateur ouvert. Un nouvel ordinateur n'est plus créé quand le
  disque est presque plein (`COMPUTER_DISK_MIN_MB`, 3 Go par défaut) et publier une page n'en crée plus.
- Les routines sont fiables : 200 routines prévues à la même minute partent toutes, aucune deux fois ; elles partent
  maintenant **espacées de 0,15 s** (en 30 s pour 200) et la boucle du serveur reste libre (0,1 s au plus, 16,9 s avant).

**Taille de serveur conseillée pour 20 personnes, sans les voix du serveur** (`SKLUBOT_VOICE_LOCAL=0`) : **4 processeurs
(vCPU), 8 Go de mémoire, disque SSD avec au moins 40 Go libres**, `MAX_DESKTOPS=3`. Avec 16 Go de mémoire, on peut
monter à `MAX_DESKTOPS=8`.

**Avec les voix du serveur, allumées par défaut**, il faut compter en plus (estimations des fichiers Compose, pas une
mesure de cette campagne) : 2 à 3,5 Go pour whisper, Piper et Kokoro, et 1 à 2 Go pour Pocket. 8 Go ne suffisent alors
plus avec des ordinateurs de bots : prévoir **16 Go et `MAX_DESKTOPS=4`**, ou couper Pocket (`SKLUBOT_POCKET=0`) et
Kokoro (`SKLUBOT_KOKORO=0`). Le modèle Qwen privé ([QWEN-PRIVE.md](intelligence/QWEN-PRIVE.md)), s'il tourne sur la même
machine, prend 4 cœurs quand il répond et sa propre mémoire ; une préproduction sur la même machine compte aussi en
entier. Dans les deux cas, lire d'abord la mémoire et le processeur libres dans Coolify, tout allumé. Quand le
processeur manque, le serveur passe d'abord, puis la voix, puis les ordinateurs des bots (`cpu_shares`).

**Depuis D-23, chaque compte a un seul ordinateur éveillé à la fois**
(`MAX_DESKTOPS_PER_ACCOUNT=1`, le compte propriétaire et les opérateurs exemptés par défaut) : la recommandation est donc
**`MAX_DESKTOPS` = le nombre de comptes qui travaillent en même temps, dans la limite de la mémoire** (~1 Go par
ordinateur, plus 2 à 3 Go pour le système et le serveur ; prévoir 1 ou 2 de plus si le propriétaire fait travailler
plusieurs bots à la fois). Le serveur lui-même reste petit (~300 Mo, un seul processeur utilisé) : la mémoire et le
disque servent surtout aux ordinateurs des bots (~200 Mo de disque par bot qui a eu un ordinateur).

## La machine de test

| | |
|---|---|
| Processeur | 4 vCPU Intel Xeon à 2,10 GHz (machine virtuelle KVM), 1 fil par cœur |
| Mémoire | 15,7 Gio, pas de swap |
| Disque | disque virtuel de 252 Go (virtio, annoncé « rotatif »), seulement 5 à 7 Go libres pendant les tests |
| Système | Linux 6.18, Node.js 22.23.4, Docker 29.9.2 |
| Sklubot | code du commit `40b4f2a` (avec des changements en cours d'un autre travail), construit comme en production : `npm run build -w web`, `npm run build -w server`, lancé par `node server/dist/index.js` avec `NODE_ENV=production` |

**Attention :** la machine était **partagée** avec un autre travail (tests avec Chromium, constructions) pendant les
mesures. Cela a causé des à-coups (le disque surtout) : les chiffres sont donc plutôt **pessimistes**. Le générateur de
charge tournait aussi sur la même machine (il a utilisé 1 à 9 % d'un processeur, colonne `loadGenCpu`).

## Comment refaire les mesures

```bash
npm install && npm run build -w web && npm run build -w server
npm run load -- --scenario smoke                  # 1 minute : tout marche sous une petite charge
npm run load -- --scenario ladder                 # 10, 25, 50, 100, 200 personnes (7 min)
npm run load -- --scenario ladder --steps 10,25,50,100,150,200
npm run load -- --scenario ladder --model fake --pages 0   # avec un modèle lent qui écrit mot par mot (5 min)
npm run load -- --scenario ladder --model fake --steps 4   # publier et ouvrir des pages (2 min)
npm run load -- --scenario idle                   # 500 puis 1000 onglets ouverts qui ne font rien (4 min)
npm run load -- --scenario routines               # 50 puis 200 routines à la même minute (13 min)
npm run load -- --scenario desktops               # 2 puis 4 ordinateurs allumés d'un coup, puis un de trop (4 min ; Docker)
npm run load -- --scenario soak --minutes 30 --routines daily  # le test « lancement » : 20 personnes, 4 ordinateurs, routines quotidiennes
npm run load -- --scenario soak --minutes 45      # pareil, une routine toutes les 15 min par personne
npm run load -- --scenario soak --minutes 720 --routines daily   # la version 12 heures
```

Chaque lancement écrit `results.json`, `summary.md`, la courbe seconde par seconde du serveur (`series-*.json`) et son
journal dans un dossier de résultats (affiché au début ; `--out <dossier>` pour le choisir). Options utiles :
`--step-sec 60` (durée d'une marche), `--think-min 3 --think-max 8` (secondes entre deux actions d'une personne),
`--ttft 800 --tps 40 --tokens 120` (le faux modèle : attente avant le premier mot, mots par seconde, longueur),
`--people 20 --desktops 4 --max 4` (endurance : personnes, ordinateurs allumés, `MAX_DESKTOPS`),
`--node-args "--cpu-prof --cpu-prof-dir=/tmp/prof"` (profil du serveur), `--keep` (garder les données du serveur).

Ce que fait la suite :

- Elle **démarre elle-même** un serveur sur 127.0.0.1, dans un dossier temporaire, et refuse d'envoyer une requête
  ailleurs qu'en local. Elle ne touche jamais `data/sklubot.db`.
- Elle refuse de démarrer s'il reste moins de 2 Go libres sur le disque (`--min-free-gb`), et **supprime à la fin les
  ordinateurs de bots (conteneurs et volumes) créés pendant le test**, et seulement ceux-là.
- Chaque personne simulée a son compte, sa session, sa propre adresse (`X-Forwarded-For`, lue parce que le serveur de
  test a `TRUST_PROXY=1`, comme derrière le proxy de production), et le **même canal d'événements que l'application
  web** (`GET /api/events`, `web/src/events.ts`). Une « discussion » = envoyer un message puis attendre la réponse
  complète sur ce canal.
- Réglages propres au test : `OPEN_SIGNUP=1`, `EMAIL_VERIFICATION=0`, `SIGNUP_GLOBAL=100000` (sinon le serveur refuse
  plus de 30 inscriptions en 15 minutes), un `SESSION_SECRET` jetable. Le faux modèle passe par le fournisseur
  « OpenAI-compatible » du serveur (`OPENAI_BASE_URL` local, une clé bidon qu'il ignore : ce n'est pas une vraie clé).
- Le temps de réponse du serveur est mesuré de l'intérieur aussi : `scripts/load/lib/probe.mjs` est chargé dans le
  serveur de test seulement (`node --import`) et note le retard de sa boucle d'événements chaque seconde
  (`monitorEventLoopDelay`, documentation Node.js `perf_hooks`).

## Les mesures

Lexique des colonnes : **p50** = la moitié des cas sont plus rapides ; **p95** = 95 cas sur 100 sont plus rapides ;
**p99** = 99 sur 100. Temps en millisecondes (ms), sauf mention.

- `firstText` : du clic « envoyer » aux premiers mots du bot à l'écran. Il contient **1,5 s d'attente voulue** : le
  serveur attend un éventuel deuxième message avant de lancer le tour (`CHAT_BURST_MS`, `server/src/agent/chatburst.ts`).
- `chatDone` : du clic « envoyer » à la fin de la réponse (le bot redevient libre).
- `sseLag` : délai entre l'écriture d'un message par le serveur et son arrivée dans l'onglet.
- `cpuAvg` / `cpuMax` : processeur utilisé par le serveur (100 % = un processeur entier). `rssMax` : sa mémoire (Mo).
- `lagP99` / `lagMax` : retard de la boucle d'événements du serveur (ms). Pendant ce retard, **personne** n'est servi.
- `errorPct` : requêtes en erreur. `sqliteBusy` : lignes « database is locked » dans le journal. `fdsMax` : fichiers et
  connexions ouverts par le serveur.

### Personnes actives en même temps (échelle, modèle de démonstration)

Chaque personne, toutes les 3 à 8 secondes : écrit au bot et attend sa réponse (50 %), envoie un fichier de 50 Ko à
1 Mo puis le retélécharge (15 %), rouvre la discussion (15 %), recharge son compte (20 %). Chaque marche dure 60 s, sur
le même serveur. Deuxième série (la plus propre, 7 min en tout) :

| personnes | réponses | actions/s | firstText p50 | firstText p95 | chatDone p50 | chatDone p95 | chatDone p99 | sseLag p95 | envoi fichier p95 | téléchargement p95 | ouvrir discussion p95 | erreurs % | CPU moy. % | CPU max % | mémoire max (Mo) | retard boucle p99 | retard boucle max | fichiers ouverts | SQLite occupé |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 51 | 3,7 | 1581 | 1651 | 1997 | 2066 | 2135 | 9 | 21 | 19 | 28 | 0 | 5 | 25 | 248 | 38 | 100 | 46 | 0 |
| 25 | 108 | 8,6 | 1580 | 1638 | 2001 | 2136 | 2271 | 16 | 20 | 14 | 11 | 0 | 10 | 48 | 233 | 40 | 309 | 58 | 0 |
| 50 | 213 | 16,7 | 1589 | 1941 | 2035 | 2377 | 3542 | 12 | 38 | 147 | 37 | 0 | 17 | 75 | 243 | 75 | 1271 | 90 | 0 |
| 100 | 443 | 34,4 | 1614 | 1800 | 2162 | 2526 | 2678 | 13 | 101 | 262 | 45 | 0 | 31 | 58 | 257 | 176 | 308 | 141 | 0 |
| 150 | 661 | 49,7 | 1657 | 1933 | 2357 | 3260 | 3675 | 11 | 138 | 681 | 97 | 0 | 39 | 81 | 327 | 229 | 315 | 207 | 0 |
| 200 | 739 | 52,8 | 2183 | 2825 | 5609 | 7354 | 7789 | 31 | 1054 | 3034 | 457 | 0,03 | 46 | 76 | 299 | 580 | 613 | 294 | 0 |

Première série (mêmes réglages, sans la marche 150, 6 min) — la machine était alors très chargée par l'autre travail :

| personnes | chatDone p50 | chatDone p95 | chatDone p99 | envoi fichier p95 | CPU moy. % | retard boucle max | erreurs % |
|---|---|---|---|---|---|---|---|
| 10 | 1980 | 2021 | 2126 | 16 | 5 | 104 | 0 |
| 25 | 2035 | 3302 | 4110 | 134 | 10 | 665 | 0 |
| 50 | 2043 | **30482** | 31561 | 10010 | 12 | **4891** | 0 |
| 100 | 2092 | 2369 | 2532 | 49 | 27 | 215 | 0 |
| 200 | 5833 | 16485 | 20065 | 5402 | 38 | 1663 | 0 |

À 50 personnes, la première série a eu des blocages de **2 à 5 secondes** alors que le serveur n'utilisait que 3 à 13 %
d'un processeur : il attendait le disque (voir [problème 2](#problèmes-trouvés-sous-charge)). La même marche a été
propre dans la deuxième série. C'est le signe que **le disque, pas le processeur, limite en premier**.

**Le coude** (là où ça se dégrade nettement) : **entre 150 et 200 personnes actives** sur cette machine (la réponse
complète passe de 3,3 s à 7,4 s pour 95 % des messages ; envois de fichiers à 1 s, téléchargements à 3 s). Aucune
erreur réelle : une seule requête sur ~3 000 coupée à 200 personnes (une connexion réutilisée au moment où le serveur la
fermait ; un navigateur derrière le proxy la renvoie tout seul).

Création des 200 comptes (pendant la deuxième série, 10 à la fois) : inscription p50 281 ms / p95 879 ms, connexion
p50 236 ms / p95 475 ms.

### Avec un modèle lent qui écrit mot par mot (faux modèle)

Faux modèle local : 0,8 s (± 30 %) avant le premier mot, puis 120 mots à 40 mots/s (3 s), comme un vrai modèle rapide.
Mêmes actions qu'au-dessus (sans pages). 5 min en tout.

| personnes | réponses | firstText p50 | firstText p95 | chatDone p50 | chatDone p95 | chatDone p99 | sseLag p95 | CPU moy. % | mémoire max (Mo) | retard boucle max | erreurs % |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 38 | 2376 | 2622 | 5435 | 5708 | 5787 | 5 | 9 | 263 | 128 | 0 |
| 25 | 81 | 2449 | 2668 | 5548 | 5744 | 5837 | 12 | 15 | 262 | 378 | 0,23 |
| 50 | 185 | 2448 | 2641 | 5544 | 5750 | 5879 | 7 | 23 | 287 | 310 | 0 |
| 100 | 370 | 2552 | 2944 | 5714 | 6098 | 6298 | 14 | 39 | 331 | 360 | 0 |

Jusqu'à 100 personnes, le serveur n'ajoute presque rien au temps du modèle (0,4 s au p95 entre 10 et 100 personnes).
Jusqu'à 36 réponses étaient en cours d'écriture en même temps. L'erreur à 25 personnes : une connexion réutilisée coupée
(« socket hang up », même cause que ci-dessus).

### Publier et ouvrir une page

4 personnes demandent chacune à leur bot de publier une page (faux modèle : recherche de l'outil, puis `page_publish`,
puis une phrase), puis des visiteurs sans compte ouvrent la page.

| action | nombre | p50 | p95 |
|---|---|---|---|
| publier une page (de la demande à la fin du tour) | 4 | 20 438 ms | 21 294 ms |
| ouvrir la page publiée (visiteur sans compte) | 2 | 2 ms | 6 ms |

Publier prend ~20 s parce que **la vérification automatique de la page s'exécute dans l'ordinateur Linux du bot**, qui
est créé ou réveillé pour l'occasion. Seul, avec un ordinateur déjà prêt, un tour de publication prend ~12 s, dont ~8 s de vérification. Ouvrir une page
publiée ne coûte presque rien. Voir [problème 3](#problèmes-trouvés-sous-charge) : à 100 personnes qui publient, ces
ordinateurs ont rempli le disque.

### Onglets ouverts qui ne font rien

Onglets ouverts sur le canal d'événements, répartis sur 200 comptes (5 onglets par compte à 1 000), pendant que 10
personnes discutent. 4 min en tout.

| situation | ouverture p50 | ouverture p95 | ouverts en | toujours ouverts après 60 s | mémoire par onglet | fichiers ouverts | chatDone p95 des 10 actifs | CPU moy. % | mémoire max (Mo) | retard boucle max |
|---|---|---|---|---|---|---|---|---|---|---|
| 0 onglet inactif | – | – | – | – | – | 56 | 2273 | 6 | 223 | 444 |
| 500 onglets | 111 | 202 | 0,6 s | 500 | ~33 Ko | 525 | 2184 | 7 | 250 | 134 |
| 1 000 onglets | 154 | 232 | 0,8 s | 1 000 | ~18 Ko | 1 025 | 2305 | 5 | 291 | 210 |

1 000 onglets inactifs ne gênent pas : ~20 à 35 Ko et **un descripteur de fichier chacun**. Le système doit donc
autoriser assez de fichiers ouverts (`ulimit -n` : 20 000 sur cette machine ; Docker donne en général beaucoup plus). Le
serveur envoie un « ping » toutes les 20 s à chaque onglet : aucune connexion n'est tombée.

### Routines qui partent toutes à la même minute

Chaque routine est créée comme le ferait une personne (« Crée une routine tous les jours… » dans la discussion ; le
modèle de démonstration appelle `routine_create`), puis son horaire est réglé sur une même minute
(`PUT /api/routines/:id`), une routine quotidienne. Une routine par bot ; 4 bots par compte. 50 puis 150 : 13 min ;
200 seules (`--burst 200`) : 5 min.

| routines | ont tourné | manquées | lancées 2 fois | départ après l'heure p50 | p95 | max | durée p50 | durée p95 | dernière finie après | CPU moy. % | CPU max % | mémoire max | retard boucle max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 50 | 50 | 0 | 0 | 14,7 s | 17,1 s | 17,3 s | 12,1 s | 17,9 s | 31 s | 57 | 105 | 250 Mo | 3,4 s |
| 150 | 144 | 6 (horaire pas enregistré, voir note) | 0 | 16,2 s | 20,9 s | 21,4 s | 40,4 s | 52,5 s | 64 s | 68 | 117 | 276 Mo | **11,6 s** |
| 200 | 200 | 0 | 0 | 10,4 s | 17,4 s | 18,4 s | 51,2 s | 65,9 s | 70 s | 83 | 111 | 274 Mo | **16,9 s** |

Note sur la ligne 150 : la marche devait compter 200 routines, mais les 50 de la marche précédente avaient tourné
4 minutes plus tôt, et le serveur refuse, comme prévu, de relancer une routine moins de 15 minutes après la précédente
(`routinefloor.ts`). 6 des 150 nouvelles n'ont pas eu leur horaire enregistré (connexion coupée pendant le réglage, côté
test). La suite a été corrigée (de nouvelles routines à chaque marche, connexion coupée réessayée), puis la marche 200 a
été refaite seule (dernière ligne).

Aucune routine n'est partie deux fois, aucune n'a été oubliée. Elles partent 10 à 18 s après l'heure (le planificateur
fait le tour toutes les 15 s). Mais pendant une rafale de 150 à 200, **la boucle du serveur s'arrête jusqu'à 12 à 17 s** :
pendant ce temps, toutes les personnes connectées attendent. Pendant la mise en place (création de 200 routines en
parallèle), régler un horaire a pris jusqu'à 8 s (p95). Une grande partie de ce coût vient du calcul du
[problème 1](#problèmes-trouvés-sous-charge).

### Ordinateurs des bots

Allumer K ordinateurs d'un coup (bouton « allumer », `POST /api/bots/:id/desktop/wake`), avec `MAX_DESKTOPS=4` et
l'image `sklubot-desktop`. « froid » = l'ordinateur est créé ; « tiède » = il dormait et repart ; « navigateur ouvert » =
le bot ouvre une page dans son navigateur (le temps est alors celui du tour de discussion entier). 4 min en tout.

| ordinateurs | cas | réussis | prêt en p50 | prêt en max | tous prêts en | mémoire par ordinateur | processeur par ordinateur au repos |
|---|---|---|---|---|---|---|---|
| 2 | froid | 2 | 3,7 s | 3,9 s | 3,9 s | 49 Mo | 0,1 % |
| 2 | tiède | 2 | 0,7 s | 0,8 s | 0,8 s | 47 Mo | 0,1 % |
| 2 | navigateur ouvert | 2 | 6,4 s | 6,4 s | – | 245 Mo | 0,1 % |
| 4 | froid | 4 | 5,6 s | 5,9 s | 5,9 s | 48 Mo | 0,1 % |
| 4 | tiède | 4 | 1,2 s | 1,3 s | 1,3 s | 46 Mo | 0,1 % |
| 4 | navigateur ouvert | 4 | 6,8 s | 7,7 s | – | 244 Mo | 0,1 % |

Un premier essai avec `MAX_DESKTOPS=2` sur une machine plus chargée : 7,8 s à froid, 1,0 s à tiède.

Le navigateur de test n'a pas pu charger la page (le réseau de cette machine passe par un proxy dont le certificat
n'est pas reconnu : `ERR_CERT_AUTHORITY_INVALID`), donc 245 Mo est un **minimum**. D'autres ordinateurs de bots qui
tournaient sur la même machine avec de vraies pages ouvertes utilisaient **340 à 480 Mo et ~8 % d'un processeur** chacun.
Chaque ordinateur est limité à 2 Go de mémoire et 2 processeurs (`DESKTOP_MEMORY`, `DESKTOP_CPUS`). Sur le disque,
chaque ordinateur garde un volume « maison » de **140 à 250 Mo** (plus ce que le bot y installe), même endormi.

**Quand il n'y a plus de place** (les 4 ordinateurs occupés par une commande longue, une 5ᵉ personne en a besoin) :

- le serveur attend qu'une place se libère pendant `COMPUTER_WAIT_SEC` (90 s par défaut, 30 s pendant le test), sans
  rien bloquer d'autre ;
- puis la personne voit dans la discussion : « Ça n'a pas marché : Tool error: All 4 computers are busy right now, and
  a busy computer is never put to sleep. Try again in a few minutes, or raise MAX_DESKTOPS on the server. » (le tour a
  duré 33 s) ;
- le bouton « allumer » répond une erreur 502 avec le même texte après 30 s ;
- le serveur continue de tourner normalement ; un ordinateur libre mais allumé est mis en veille pour faire de la
  place (le moins récemment utilisé).

**Une part par compte (D-23, corrigé le 30/11/2026).** Avant, ces places étaient communes à tous les comptes : un compte
dont les 4 bots travaillaient faisait attendre l'ordinateur d'un autre compte jusqu'à 90 s, puis « tous les ordinateurs
sont occupés ». Maintenant un compte garde au plus `MAX_DESKTOPS_PER_ACCOUNT` ordinateurs éveillés (1 par défaut ; les
bots qui partagent un ordinateur comptent pour un) ; un autre compte a donc le sien tout de suite tant que
`MAX_DESKTOPS` couvre les comptes actifs. Dans un même compte, le 2ᵉ bot prend l'ordinateur s'il est inactif (mis en
veille, dossier personnel gardé) ; s'il travaille (une commande, un tour Claude Code ou Codex, une tâche en cours), le
bot attend son tour dans l'ordre d'arrivée, dit dans sa discussion lequel s'en sert, puis, après `COMPUTER_WAIT_SEC`,
affiche une carte dans la langue de la personne (attendre : il repart tout seul dès que c'est libre ; arrêter l'autre
tâche ; Continuer plus tard). Le compte propriétaire et les opérateurs : `MAX_DESKTOPS_PER_ACCOUNT_OPERATOR`
(= `MAX_DESKTOPS`, exemptés par défaut ; 1 pour les traiter comme les autres). En mode hébergé, la limite de l'offre
s'applique aussi et la plus stricte l'emporte. Preuves : `server/test/account-computers.test.ts` (faux Docker, 10
tests) et `server/test/account-computers-docker.test.ts` (vrai Docker).

**Tout le serveur occupé (21/12/2026).** Passé `COMPUTER_WAIT_SEC`, la carte ne demande plus de revenir plus tard : le
bot repart tout seul quand une place se libère, dans l'ordre d'arrivée et un bot par place. Cette attente est gardée en
mémoire : après un redémarrage du serveur, il faut appuyer sur Continuer. Preuve : `server/test/computer-lending.test.ts`.

**Les clients d'abord (30/11/2026, décisions du propriétaire « Je garde les 4, mais si un client a besoin, je partage »
et « 1 pour tous »).** Exempté, le propriétaire peut occuper les 4 places. Quand elles sont prises et qu'un client a
besoin d'un ordinateur : un ordinateur inactif du propriétaire s'endort tout de suite pour lui ; s'ils travaillent
tous (une commande, une tâche en cours même entre deux appels), rien n'est interrompu : le client passe premier dans la
file et prend le 2ᵉ…Nᵉ ordinateur du propriétaire dès la fin de sa tâche, avant la demande suivante du propriétaire ;
le propriétaire en garde toujours au moins un. Plus généralement, un ordinateur dont un bot a une tâche en cours n'est
plus jamais endormi pour faire de la place. En mode hébergé, chaque client a 1 ordinateur allumé à la fois quelle que
soit l'offre. Le calcul de capacité ne change pas : `MAX_DESKTOPS` = les comptes clients actifs en même temps + 1 pour
le propriétaire. Preuves : `server/test/computer-lending.test.ts` (5 tests) et `server/test/plans-one-computer.test.ts`
(3 tests).

### Endurance (soak)

**Le test « lancement » : 20 personnes actives en même temps** (une action toutes les 3 à 8 s : discuter, fichiers,
rouvrir la discussion), **dont 4 dont le bot travaille sur son ordinateur** (ordinateur allumé, une page ouverte dans
son navigateur toutes les 4 minutes) et **une routine par personne**. Deux essais, qui ne diffèrent que par l'horaire
des routines. Une ligne par tranche de 5 minutes.

**A. Routines quotidiennes** (chacune à une minute différente, réparties sur les 25 premières minutes) — 30 min (31 min
en tout) :

| minute | réponses | chatDone p50 | chatDone p95 | firstText p95 | tour « ouvrir une page » p95 | erreurs | ordinateurs allumés | leur mémoire (Mo) | mémoire libre machine (Mo) | CPU moy. % | mémoire serveur (Mo) | tas JS (Mo) | fichiers ouverts | base (Mo) | WAL (Mo) | retard boucle max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 5 | 447 | 2067 | 2338 | 1803 | 12 728 | 0 | 4 | 1 297 | 13 734 | 16 | 253 | 85 | 47 | 4,4 | 4,0 | 791 |
| 10 | 462 | 2088 | 2353 | 1873 | 8 942 | 0 | 4 | 1 304 | 13 713 | 18 | 254 | 79 | 49 | 5,5 | 4,0 | 1 118 |
| 15 | 454 | 2085 | 2349 | 1812 | 8 849 | 0 | 4 | 1 306 | 13 737 | 18 | 258 | 89 | 47 | 6,6 | 4,0 | 744 |
| 20 | 444 | 2072 | 2331 | 1797 | 9 466 | 0 | 4 | 1 310 | 13 739 | 16 | 258 | 85 | 48 | 7,7 | 4,0 | 809 |
| 25 | 475 | 2072 | 2296 | 1788 | 9 101 | 0 | 4 | 1 321 | 13 730 | 16 | 269 | 87 | 47 | 8,8 | 4,0 | 746 |
| 30 | 407 | 2055 | 2286 | 1787 | 8 611 | 0 | 4 | 1 317 | 13 723 | 15 | 264 | 78 | 51 | 9,8 | 4,0 | 687 |

**Résultat : ça marche.** Réponse complète en 2,1 s (p50) et 2,3 s (p95), aucune erreur, le serveur à 15-18 % d'un
processeur, 4 ordinateurs allumés qui prennent 1,3 Go ensemble, 20 routines parties à l'heure. Les blocages de la boucle
(0,7 à 1,1 s, au plus une fois par tranche) viennent des départs de routines et du disque.

**B. Une routine toutes les 15 minutes par personne** — 45 min (47 min en tout) :

| minute | réponses | chatDone p50 | chatDone p95 | firstText p95 | erreurs | CPU moy. % | mémoire serveur (Mo) | fichiers ouverts | base (Mo) | retard boucle max |
|---|---|---|---|---|---|---|---|---|---|---|
| 5 | 169 | 14 122 | 36 759 | 21 196 | 27 | 87 | 249 | 55 | 3,7 | 19 059 |
| 10 | 92 | 20 071 | 158 000 | 77 298 | 7 | 91 | 253 | 64 | 4,1 | 22 599 |
| 15 | 205 | 14 041 | 34 562 | 25 247 | 11 | 85 | 255 | 71 | 4,6 | 17 717 |
| 20 | 184 | 12 030 | 32 253 | 24 064 | 18 | 86 | 255 | 60 | 5,0 | 18 002 |
| 25 | 111 | 17 172 | 150 560 | 126 331 | 15 | 92 | 256 | 60 | 5,4 | 20 804 |
| 30 | 198 | 10 289 | 32 744 | 23 154 | 22 | 86 | 256 | 61 | 5,9 | 20 435 |
| 35 | 200 | 12 273 | 31 798 | 22 977 | 10 | 86 | 257 | 61 | 6,4 | 17 918 |
| 40 | 107 | 26 740 | 122 928 | 55 182 | 5 | 92 | 258 | 54 | 6,7 | 62 344 |
| 45 | 168 | 16 279 | 32 547 | 25 196 | 12 | 86 | 259 | 66 | 7,2 | 18 371 |

**Résultat (avant les corrections) : inutilisable**, à cause du [problème 1](#problèmes-trouvés-sous-charge) : le serveur passe ~15 s par
minute à recalculer le coût prévu des 20 routines. Les erreurs sont des connexions coupées pendant ces blocages (envois
de fichiers surtout). Une réponse n'est jamais arrivée en 3 minutes.

**Fuites** (pente calculée après les 5 premières minutes) :

| | A (30 min) | B (45 min) |
|---|---|---|
| mémoire du serveur | 254 → 264 Mo (+35 Mo/h) | 253 → 259 Mo (+15 Mo/h) |
| tas JavaScript | +9 Mo/h | +7 Mo/h |
| fichiers ouverts | stable (−1,6/h) | stable (+0,6/h) |
| base + WAL | +13 Mo/h | +5 Mo/h |
| routines parties | 20 sur 20 | 60 sur 60 |

Pas de fuite de fichiers ouverts. La mémoire monte un peu (+4 % en 30 min) : trop court pour conclure (l'objectif de la
feuille de route est ± 10 % sur 12 h). La base grossit de ~13 Mo par heure avec 20 personnes actives (≈ 300 Mo par
jour d'activité continue) ; le WAL reste à 4 Mo. **L'endurance de 12 heures reste à faire** :
`npm run load -- --scenario soak --minutes 720 --routines daily` (environ 12 h 05 ; compter ~150 Mo de disque pour la
base, et 4 ordinateurs de bots). Depuis la correction du problème 1, elle peut aussi tourner avec
`--routines every15` (le pire cas autorisé).

## Après les corrections

Mêmes commandes, même machine (toujours partagée avec un autre travail), code de cette branche construit comme en
production. Le disque n'avait que ~3,5 Go libres : l'endurance a tourné avec `--server-env COMPUTER_DISK_MIN_MB=1500`
pour que ses 4 ordinateurs puissent être créés (avec le défaut de 3 Go, le garde-fou les aurait refusés, comme prévu).

**Endurance, une routine toutes les 15 minutes par personne** (20 personnes, 4 ordinateurs, 15 min) —
`npm run load -- --scenario soak --minutes 15 --routines every15` :

| minute | réponses | chatDone p50 | chatDone p95 | firstText p95 | tour « ouvrir une page » p95 | erreurs | ordinateurs allumés | leur mémoire (Mo) | CPU moy. % | mémoire serveur (Mo) | fichiers ouverts | base (Mo) | WAL (Mo) | retard boucle max |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 5 | 467 | 1913 | 2117 | 1715 | 13 457 | 0 | 4 | 1 300 | 7 | 300 | 46 | 4,4 | 4,0 | 97 |
| 10 | 463 | 1910 | 2111 | 1705 | 8 316 | 0 | 4 | 1 304 | 6 | 299 | 46 | 5,6 | 4,0 | 44 |
| 15 | 482 | 1914 | 2137 | 1734 | 8 393 | 0 | 4 | 1 350 | 7 | 322 | 48 | 6,7 | 4,0 | 193 |

20 routines sur 20 parties, aucune erreur, SQLite jamais occupé. Avant / après sur le même test (essai B plus haut) :

| | avant | après |
|---|---|---|
| CPU du serveur (moyenne) | 85-92 % | 6-7 % |
| retard de la boucle, max par tranche | 17,7 à 62,3 s | 0,04 à 0,19 s |
| réponse complète p50 / p95 | 10,3-26,7 s / 31,8-158 s | 1,9 s / 2,1 s |
| erreurs par tranche de 5 min | 5 à 27 | 0 |
| réponses par tranche de 5 min | 92 à 205 | 463 à 482 |

**Échelle** (modèle de démonstration, 60 s par marche) — `npm run load -- --scenario ladder` :

| personnes | réponses | chatDone p50 | chatDone p95 | chatDone p99 | envoi fichier p95 | téléchargement p95 | erreurs % | CPU moy. % | mémoire max (Mo) | retard boucle max | avant : chatDone p95 / retard max |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 10 | 49 | 1905 | 1922 | 1961 | 13 | 30 | 0 | 6 | 300 | 50 | 2066 / 100 |
| 25 | 129 | 1909 | 1940 | 1964 | 17 | 32 | 0 | 10 | 291 | 71 | 2136 / 309 |
| 50 | 236 | 1907 | 1935 | 1952 | 14 | 19 | 0 | 14 | 297 | 50 | 2377 / 1271 |
| 100 | 468 | 1920 | 1951 | 2001 | 10 | 24 | 0 | 27 | 308 | 110 | 2526 / 308 |
| 200 | 961 | 1948 | 2001 | 2020 | 19 | 39 | 0 | 45 | 338 | 92 | 7354 / 613 |

Le coude n'est plus atteint à 200 personnes (961 réponses en 60 s, contre 739 avant). Création des 200 comptes :
inscription p50 96 ms / p95 163 ms (281 / 879 avant), connexion p50 98 ms / p95 143 ms (236 / 475 avant) — le mot de
passe est maintenant vérifié hors du fil principal.

**Rafales de routines** (une par bot, toutes à la même minute) — `npm run load -- --scenario routines --burst 50,200` :

| routines | ont tourné | manquées | lancées 2 fois | départ après l'heure p50 | p95 | max | CPU moy. % | CPU max % | retard boucle max | avant : retard max |
|---|---|---|---|---|---|---|---|---|---|---|
| 50 | 50 | 0 | 0 | 11,9 s | 15,5 s | 15,8 s | 8 | 27 | 0,04 s | 3,4 s |
| 200 | 200 | 0 | 0 | 23,6 s | 37,4 s | 38,9 s | 16 | 54 | 0,10 s | 16,9 s |

Les départs d'une même minute sont maintenant espacés de 0,15 s (`ROUTINE_START_GAP_MS`) : la dernière des 200 part
~39 s après l'heure (18 s avant), mais personne n'attend le serveur pendant ce temps. Avec 0 ms, on retrouve les
départs groupés d'avant.

**Écritures SQLite** (faux modèle qui écrit mot par mot, 25 personnes, 60 s, compteur branché sur `node:sqlite`) :
~3 600 écritures hors transaction et ~1 260 transactions pour 108 réponses et la mise en place des comptes. Le texte
d'une réponse en cours est déjà regroupé (une mise à jour toutes les 120 ms au plus, ~6 par réponse, pas une par mot) :
ce qui coûtait, c'était la confirmation disque (fsync) de **chaque** écriture. Avec `synchronous = NORMAL`, SQLite ne
confirme plus qu'aux points de contrôle du WAL.

## Ce qui limite en premier

Après les corrections :

1. **Le processeur**, au-delà de ~200 personnes actives : 45 % en moyenne à 200, sans retard notable. Le serveur
   n'utilise qu'**un seul processeur** pour tout (un seul processus Node) : avoir 8 processeurs au lieu de 4 n'aide que
   pour les ordinateurs des bots et le reste de la machine.
2. **La mémoire des ordinateurs de bots** : 250 à 500 Mo chacun en usage normal, jusqu'à 2 Go chacun au maximum. Le
   serveur lui-même reste petit : 230 à 340 Mo, même à 200 personnes ou 1 000 onglets.
3. **Le disque des ordinateurs de bots** : 140 à 250 Mo par bot qui a eu un ordinateur un jour. Publier une page n'en
   crée plus, et aucun nouvel ordinateur n'est créé sous `COMPUTER_DISK_MIN_MB` (3 Go) : le bot montre une carte.
4. **Le disque (écritures SQLite)**, sur un disque lent ou partagé : moins sensible depuis `synchronous = NORMAL`
   (plus de confirmation disque à chaque écriture), mais un disque rapide et pas partagé reste conseillé.

Avant les corrections, dans l'ordre : le calcul du coût prévu des routines fréquentes (~0,9 s par routine toutes les
15 minutes, chaque minute — [problème 1](#problèmes-trouvés-sous-charge)), puis les confirmations disque (6 120 fsync
en 100 s à 50 personnes, jusqu'à 0,7 s chacune — problème 2), puis le processeur au-delà de ~150 personnes.

La base SQLite elle-même n'a jamais été « occupée » (`database is locked` : 0 fois dans tous les tests) : un seul
processus écrit.

## Réglages à changer

| Réglage | Valeur conseillée | Pourquoi |
|---|---|---|
| `MAX_DESKTOPS` | le nombre de comptes qui travaillent en même temps, dans la limite de la mémoire : au plus 3 pour 8 Go et 8 pour 16 Go sans les voix du serveur, 4 pour 16 Go avec elles | compter ~1 Go par ordinateur allumé (500 Mo en usage, marge jusqu'à 2 Go) et 2 à 3 Go pour le système et le serveur ; depuis D-23 chaque compte n'en éveille qu'un à la fois |
| `MAX_DESKTOPS_PER_ACCOUNT` | 1 (défaut, décision du propriétaire) | ordinateurs éveillés en même temps par compte ; un compte ne peut plus prendre toutes les places |
| `MAX_DESKTOPS_PER_ACCOUNT_OPERATOR` | = `MAX_DESKTOPS` (défaut : exemptés) ou 1 | la même limite pour le compte propriétaire et les opérateurs ; leurs ordinateurs en plus du 1er sont prêtés à un client qui en a besoin (inactif : tout de suite ; occupé : à la fin de sa tâche) |
| `DESKTOP_MEMORY` | `2g` (défaut) ; `1g` si beaucoup d'ordinateurs sur peu de mémoire | limite haute de chaque ordinateur |
| `COMPUTER_WAIT_SEC` | 90 (défaut) | assez pour qu'une commande courte libère une place ; plus long = la personne attend plus avant le message |
| `DESKTOP_IDLE_MIN` | 20 (défaut), 10 si les places manquent | un ordinateur inutilisé s'endort plus vite et libère sa place |
| `DISK_FREE_MIN_MB` | au moins 5 000 avec des ordinateurs de bots | l'alerte disque arrive plus tôt : un ordinateur inactif est mis en veille, puis le conteneur arrêté d'un ordinateur endormi depuis `DISK_PRUNE_ASLEEP_DAYS` jours (7) est retiré — jamais son volume maison ni sa bibliothèque |
| `COMPUTER_DISK_MIN_MB` | 3072 (défaut) | sous cet espace libre, aucun **nouvel** ordinateur n'est créé (carte « disque presque plein » avec Continuer) ; un ordinateur existant se rallume tant qu'il reste plus de `DISK_FREE_MIN_MB` |
| `COMPUTER_HOME_FREE_MB` | 2048 (défaut), mode hébergé | ce que chaque ordinateur peut garder sur son propre disque avant de compter dans le stockage de l'offre ; au-delà du stockage, les ordinateurs du compte sont éteints, même occupés, et ne se rallument qu'une fois de la place faite. C'est une surveillance (mesure toutes les 5 minutes, ou aussitôt que la place baisse vite), pas une limite du système : pour une vraie barrière, mettre les volumes des ordinateurs sur une partition séparée avec quotas |
| `PAGE_CHECK_CONCURRENCY` | 2 (défaut) | vérifications de page qui doivent réveiller un ordinateur endormi, en même temps ; les autres attendent leur tour (au-delà de 20 en attente : vérification du code seul) |
| `ROUTINE_START_GAP_MS` | 150 (défaut) | écart entre les départs de routines prévues à la même minute ; 0 = toutes en même temps |
| Disque | SSD local, pas partagé, sauvegardes hors des heures de pointe | les écritures de la base sont le premier frein |
| Limite de fichiers ouverts (`ulimit -n`) | au moins 10 000 | 1 fichier par onglet ouvert |
| `CHAT_BURST_MS` | 1500 (défaut) | 1,5 s d'attente voulue avant chaque réponse ; 500 rend le bot plus vif, au prix de moins de messages regroupés |

## Problèmes trouvés sous charge

Tous ces points ont été **corrigés** le même jour (voir [Après les corrections](#après-les-corrections)) ; chaque point dit
d'abord ce qui a été mesuré, puis la correction.

1. **Les routines fréquentes bloquent tout le serveur, chaque minute.** `routines.allEnabled()`
   (`server/src/routines.ts:136`) transforme chaque routine avec `toRoutine`, qui calcule `projectedMonthlyUsd`
   (`projected`, `server/src/routines.ts:92`), donc `runsPerMonth` (`server/src/routines.ts:73`) : il appelle
   `nextRun` (`server/src/cron.ts`) jusqu'à 3 000 fois, et `nextRun` avance minute par minute avec
   `Intl.DateTimeFormat.formatToParts`. Mesuré sur cette machine pour un mois : `*/15 * * * *` 905 ms, `7 * * * *`
   876 ms, `0 9 * * *` 33 ms, `0 9 * * 1-5` 26 ms. Or `syncSlackSockets` (`server/src/native/triggers.ts:247`) appelle
   `allEnabled()` **toutes les 60 s** (`server/src/scheduler.ts:352`), même sans aucun compte Slack, et
   `routines.byId` (appelé par le planificateur à chaque départ) refait le même calcul. Profil CPU du serveur pendant
   l'endurance (15 s échantillonnées, via l'inspecteur Node) : **14,9 s sur 15,2 s** dans
   `allEnabled → toRoutine → projected → runsPerMonth → nextRun`. Effet : 20 routines toutes les 15 minutes =
   processeur du serveur à 85-92 % en continu, blocages de 18 à 62 s, réponses en 10 à 27 s au lieu de 2 s. Pistes :
   ne pas calculer le coût prévu dans `toRoutine` (seulement pour l'écran qui l'affiche), le garder en cache par
   horaire, ou compter les exécutions par la formule de l'horaire au lieu de les essayer une par une.
   **Corrigé** : `nextRun` saute directement à la minute suivante qui convient (et lit le décalage horaire une fois par
   heure), avec exactement les mêmes réponses qu'avant, changements d'heure compris (`server/test/cron-fast.test.ts`
   compare l'ancien et le nouveau calcul sur plus de 8 000 cas) ; le compte sur 30 jours est gardé une heure par
   horaire et fuseau ; la synchronisation Slack lit seulement les comptes des routines Slack, sans rien calculer.
   `*/15 * * * *` sur un mois : 905 ms → 3 à 6 ms (premier calcul de l'heure), puis lu en mémoire.
2. **Le serveur attend le disque sur son fil principal, à chaque écriture.** `server/src/db.ts:12` met la base en mode
   WAL sans changer `synchronous` (donc `FULL` : une confirmation disque, fsync, à chaque écriture validée). Mesure
   (`strace -T` sur le fil principal, 50 personnes, ~100 s) : **6 120 fsync, 20 s d'attente cumulée (20 % du temps),
   jusqu'à 0,70 s pour un seul**. Effet vu dans la première série : réponse complète p95 de 30 s à 50 personnes, boucle
   du serveur bloquée jusqu'à 4,9 s, avec un processeur à 3-13 %. Pistes : `PRAGMA synchronous = NORMAL` (sûr en mode
   WAL contre la corruption, peut perdre les dernières écritures en cas de coupure de courant : sqlite.org/pragma.html
   et sqlite.org/wal.html), et moins d'écritures par réponse (aujourd'hui une mise à jour de la ligne à chaque morceau de
   texte reçu).
   **Corrigé** : `PRAGMA synchronous = NORMAL` (`server/src/db.ts`). Le texte en cours était déjà regroupé toutes les
   120 ms (~6 mises à jour par réponse) : ce rythme est gardé.
3. **Publier une page crée un ordinateur Linux pour le bot, et rien ne vérifie la place disque avant d'en créer un.**
   La vérification de page (`server/src/pagecheck.ts:161`, `screen.pageCheck`) tourne dans l'ordinateur du bot. Pendant
   la marche « 100 personnes, faux modèle » d'un premier essai, chaque personne publiait une page : **33 ordinateurs
   et leurs volumes créés en 4,5 minutes, ~6,5 Go, le disque est passé de 5,7 Go libres à 0** (le programme de test
   s'est arrêté sur `ENOSPC`). La surveillance du disque (`server/src/diskwatch.ts`) ne fait que mettre en veille un
   ordinateur inutilisé, ce qui ne libère pas de disque, et la création d'un ordinateur (`server/src/linux.ts`, `wake`)
   ne regarde pas la place libre. Les publications attendent aussi une place parmi `MAX_DESKTOPS` (20 s pour 4 en même
   temps). La suite de test supprime maintenant les ordinateurs qu'elle a créés.
   **Corrigé** : (a) aucun nouvel ordinateur (conteneur + volume) sous `COMPUTER_DISK_MIN_MB` (3 Go) : le bot montre une
   carte traduite avec Continuer (`server/src/computerguard.ts`) ; (b) la vérification d'une page ne crée jamais
   d'ordinateur pour un bot qui n'en a pas (le code de la page est vérifié, le rapport dit pourquoi il n'y a pas d'image),
   et celles qui doivent réveiller un ordinateur endormi passent par une file de 2 à la fois ; (c) la surveillance du
   disque, quand il n'y a plus d'ordinateur inactif à endormir, retire le conteneur arrêté des ordinateurs endormis
   depuis 7 jours (jamais leur volume maison ni leur bibliothèque).
4. **Deux programmes `docker` lancés à chaque tour de discussion, même pour un bot qui n'a jamais eu d'ordinateur.**
   Les instantanés de début et de fin de tour (`server/src/snapshots.ts:148` et `:202`) demandent à Docker si
   l'ordinateur tourne (`docker inspect`, `server/src/linux.ts:309`). Vu pendant l'échelle : des dizaines de
   `docker inspect` en même temps, sur des bots sans ordinateur. À 200 personnes, ~15 lancements par seconde. Piste :
   répondre « éteint » sans lancer Docker quand le serveur ne connaît aucun ordinateur pour ce bot.
   **Corrigé** : après la liste des ordinateurs faite au démarrage, un bot sans ordinateur est « éteint » sans appeler
   Docker ; pour les autres, la réponse de Docker est gardée 5 s (`powerOfQuick`, `server/src/linux.ts`).
5. **Inscription et connexion bloquent tout le serveur ~50 ms chacune.** Le mot de passe est vérifié avec `scryptSync`
   (`server/src/auth.ts:12` et `:19`) sur le fil principal : 48,5 ms par appel sur cette machine. 20 connexions par
   seconde suffisent à occuper le serveur entier. Piste : `crypto.scrypt` (version asynchrone).
   **Corrigé** : inscription, connexion, changement et réinitialisation du mot de passe utilisent `crypto.scrypt`
   (mêmes paramètres, mêmes empreintes : les anciens mots de passe restent valides).
6. **Une rafale de routines bloque le serveur plusieurs secondes.** 200 routines quotidiennes à la même minute : boucle
   bloquée jusqu'à 16,9 s (11,6 s pour 150, 3,4 s pour 50). Toutes les routines ont tourné et aucune deux fois, mais
   tout le monde attend pendant ce temps. Une partie vient du problème 1 (chaque départ relit la routine), le reste des
   tours lancés ensemble. Piste : étaler les départs d'une même minute (comme le rattrapage après redémarrage, déjà
   espacé de 30 s).
   **Corrigé** : avec le problème 1 réglé, les départs d'une même minute sont espacés de 0,15 s (`ROUTINE_START_GAP_MS`) ;
   chaque routine réserve toujours son horaire au départ (jamais deux fois) et une routine encore en attente à l'arrêt du
   serveur est rattrapée au redémarrage (jamais perdue). 200 à la même minute : boucle bloquée au plus 0,1 s.
7. **Message « plus de place » en anglais dans une réponse en français**, et sans bouton pour réessayer. Pour un
   compte en français, la personne lit « Ça n'a pas marché : Tool error: All 4 computers are busy right now… ». La carte
   avec un bouton « continuer » (`reason: "busy"`) n'apparaît pas dans ce cas (outil `shell_run`).
   **Corrigé** : quand un outil ne peut pas avoir d'ordinateur (tous occupés, ou disque presque plein), le tour s'arrête
   et la personne voit une seule carte dans sa langue (7 langues) avec Continuer (`server/src/agent/computerblock.ts`) ;
   la ligne de l'étape le dit aussi en quelques mots traduits.
8. **Une routine due moins de 15 minutes après sa dernière exécution est sautée sans trace** dans son historique (vu en
   test : une routine reprogrammée 4 minutes après avoir tourné). C'est voulu (`routinefloor.ts`), mais la personne ne
   voit rien dans « exécutions ».
   **Corrigé** : l'horaire laissé de côté est inscrit « sautée : moins de 15 minutes après l'exécution prévue
   précédente » dans l'historique (traduit dans les 7 langues), sans appel au modèle.
9. **Connexions réutilisées coupées** : 1 requête sur ~3 000 à 200 personnes (`ECONNRESET` / `socket hang up`) quand
   le client réutilise une connexion que le serveur ferme (délai de 5 s de Node). La suite réessaie ces requêtes.
   **Corrigé (21/12/2026)** : le serveur garde une connexion inactive 100 s, plus longtemps que le relais placé devant
   (90 s pour `cloudflared`) ; c'est donc le relais qui la ferme. Preuve : `server/test/keep-alive.test.ts`.

Aucun plantage du serveur, aucune erreur « database is locked », aucune fuite de descripteurs pendant les tests
courts ; pour la mémoire sur la durée, voir [Endurance](#endurance-soak).

## Ce qui n'a PAS été mesuré

- **La vraie lenteur des modèles** : le modèle de démonstration répond en ~0,5 s, le faux modèle en ~3 s. Un vrai
  modèle met souvent 5 à 60 s et appelle des outils ; le serveur ne fait qu'attendre pendant ce temps, donc cela change
  peu sa charge, mais beaucoup le temps vu par la personne. Les limites et pannes des fournisseurs ne sont pas testées.
- **Le vrai réseau** : tout passait par 127.0.0.1, sans proxy (Caddy/Traefik), sans HTTPS, sans téléphones lents.
- **Plusieurs serveurs** : Sklubot tourne en un seul processus par dossier de données ; rien n'a été réparti.
- **Le travail réel dans les ordinateurs de bots** (navigation sur de vrais sites, installations, vidéo) : seulement
  allumage, commande `sleep` et un navigateur sur une page d'erreur.
- **Les abonnements (Claude Code, Codex) lancés dans les ordinateurs**, la voix, les e-mails, Telegram, les connecteurs.
- **Une vraie endurance de 12 heures** : seulement 45 minutes ici (commande pour la version 12 h ci-dessus).
- **Une machine calme** : un autre travail tournait en même temps, surtout sur le disque.
