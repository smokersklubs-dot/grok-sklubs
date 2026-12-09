# Conversation privée de test avec Qwen (Contabo)

Une copie **privée et neuve** de Sklubot permet au propriétaire d'écrire ses propres questions à Qwen4-35B-A3B. Le modèle tourne sur le VPS Contabo et l'échange peut continuer sur plusieurs tours. Le calcul est entièrement fait sur ce serveur.

Cette copie ne branche pas Qwen sur les bots ni sur les conversations ordinaires de Sklubot : la passerelle refuse le streaming et les outils. Elle complète la sonde fixe `17 + 25` de [CONTABO-FIRST-REPLY.md](CONTABO-FIRST-REPLY.md).

## Ce qui est livré

- `server/src/contabo-chat.ts` vérifie la conversation envoyée par le navigateur :
  - tours alternés, du premier au dernier message de l'utilisateur ;
  - au plus 39 messages, 8 000 caractères par message et 40 000 au total ;
  - aucun caractère de contrôle.

  Il ajoute un court message système fixe, puis envoie l'ensemble à la passerelle privée sans streaming ni outils. La réflexion éventuelle n'est jamais affichée.
- `server/src/contabo-chat-routes.ts` sert trois adresses :
  - `GET /api/qualification/contabo/chat` : la page (script inline autorisé par nonce, textes affichés en `textContent`) ;
  - `GET …/state` : l'état, à savoir prêt, occupé ou indisponible ;
  - `POST …/reply` : une réponse.

  L'accès est réservé à l'opérateur. `CONTABO_PILOT_OPERATOR_ID=server-owner` désigne le premier compte de la copie. Le serveur traite une seule demande à la fois.
- `CONTABO_PILOT_HOST` est le nom de la passerelle sur le réseau interne dédié (`qwen-gateway`), et jamais une URL. `CONTABO_CHAT_TIMEOUT_MS` (900 000 par défaut) et `CONTABO_CHAT_MAX_TOKENS` (2 048 au maximum, réflexion comprise) bornent l'appel.
- `deploy/docker-compose.qwen-test.coolify.yml` décrit la copie gérée par Coolify :
  - base neuve dans le volume `sklubot-qwen-test_data` ;
  - `NO_SCHEDULER=1`, aucune clé de fournisseur, aucun ordinateur de bot, aucun accès Docker, voix coupée ;
  - écoute seulement sur `127.0.0.1:13080` du VPS ;
  - réseau interne `sklubot-qwen-private`, partagé avec la seule passerelle.

## Ce que voit l'utilisateur

- **États** : « Prêt », « Qwen génère la réponse… » avec un compteur de secondes, « Occupé par une autre demande », « Indisponible » et « Erreur ». Chaque erreur a un message clair, et la question reste dans la zone de saisie.
- **Après chaque réponse** : la durée, les tokens générés, la vitesse en tokens/s, et la mention « réponse coupée » si la limite est atteinte.
- **Historique** : la conversation reste dans la page. Recharger la page ou cliquer sur « Nouvelle conversation » la vide, et rien n'est enregistré côté serveur.

## Accès privé

1. Ouvrir le tunnel SSH depuis le PC : `ssh -L 13080:127.0.0.1:13080 root@<VPS>`.
2. Ouvrir `http://localhost:13080`.
3. Créer le premier compte avec le code d'installation privé (`/root/sklubot-qwen-test.setup-code` sur le VPS).
4. Aller sur `http://localhost:13080/api/qualification/contabo/chat`.

N'écrire aucune donnée SKLUBS/MEKOpack dans cette copie.

Pour utiliser Qwen comme modèle des bots dans Sklubot de production (et non plus dans cette seule copie de test), voir [QWEN-PRIVE.md](QWEN-PRIVE.md).

## Raccordement à l'intelligence centrale (D02, 2026-12-08)

SKLUBOT n'est qu'une **application cliente** de SKLUBOT AI OS (dépôt `contabo`).

**Côté intelligence centrale (dépôt `contabo`) :**
- l'orchestrateur, la file de priorités, la mémoire, les outils et la supervision ;
- un seul moteur Qwen, partagé par toutes les applications autorisées.

**Côté SKLUBOT :**
- **Branchement :** quand `CONTABO_ORCHESTRATOR_HOST` est défini, la page de conversation n'appelle plus la passerelle Qwen directement. Chaque tour devient une mission de l'orchestrateur (`server/src/contabo-orchestrator.ts`), avec la clé client `sklubot` de cette application.
- **Modes :**
  - FAST, THINK et DEEP THINK (la conversation est envoyée comme historique) ;
  - WORK (mission planifiée sur le dernier message) ;
  - WORK + CODE : ajoute l'outil `code.python` isolé, et le code livré a réellement été exécuté contre des tests.
- **Ce que l'orchestrateur décide :** la page n'affiche que les modes qu'il autorise pour ce client (`/v1/capabilities`). RESEARCH, AGENT et SUPERVISOR restent annoncés comme prévus, mais refusés tant qu'ils ne sont pas qualifiés.
- **Affichage en direct :** réponse, réflexion du modèle (montrée en direct, jamais stockée), étapes de la mission (file d'attente, code exécuté, diagnostic, pause pour une demande prioritaire) et correction éventuelle.
- **Arrêt :** le bouton « Arrêter » ferme le flux, ce qui annule la mission sur l'orchestrateur (`cancel_on_disconnect=1`). La génération s'arrête, le moteur n'est pas laissé occupé.
- **Sans `CONTABO_ORCHESTRATOR_HOST` :** l'ancien chemin direct vers la passerelle reste disponible, avec FAST, THINK et DEEP THINK seulement.

**Variables Coolify :**
- `CONTABO_ORCHESTRATOR_HOST` (`ai-orchestrator`, nom sur le réseau privé `sklubot-qwen-private`) ;
- `CONTABO_ORCHESTRATOR_PORT` (8000) ;
- `CONTABO_ORCHESTRATOR_TOKEN` (secret `SKLUBOT_ORCHESTRATOR_TOKEN`) ;
- `CONTABO_ORCHESTRATOR_TIMEOUT_MS` (une heure au plus).
