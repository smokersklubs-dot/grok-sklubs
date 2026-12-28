# Qwen (serveur privé) dans Sklubot

Le Qwen auto-hébergé du propriétaire (service **qwen4-pilote** : moteur llama.cpp + conteneur **sklubot-qwen-gateway**, dépôt `smokersklubs-dot/contabo`) est un modèle comme les autres dans Sklubot. Un bot peut être réglé sur **« Qwen (serveur privé) »**. Chaque message coûte **0 €** et les données restent sur le serveur.

Code : `server/src/qwen-private.ts`. Tests : `server/test/qwen-private.test.ts` (passerelle simulée, aucun appel réel).

## Ce qui tourne réellement

| Élément | Valeur (dépôt contabo, `config/model-selection.json` et `compose.coolify.yaml`) |
|---|---|
| Modèle | `Qwen/Qwen4-35B-A3B` |
| Quantification | `UD-Q3_K_XL` (`unsloth/Qwen4-35B-A3B-GGUF`) |
| Nom servi par llama.cpp | `qwen4-35b-a3b` |
| Contexte | 8 192 jetons |
| Réponse maximale | 2 048 jetons (`MAX_TOKENS` de la passerelle), réflexion comprise |
| Requêtes simultanées | 1 (la passerelle répond 429 « occupé » sinon) |
| Adresse interne | `qwen-gateway:8000`, réseau Docker interne `sklubot-qwen-private` |
| Clé | `Authorization: Bearer <GATEWAY_TOKEN>`, au moins 32 caractères ; seul `/healthz` répond sans clé |

## Mise en route

Qwen est **trouvé tout seul** : Sklubot cherche la passerelle à `qwen-gateway:8000`. Deux conditions sont nécessaires :

1. **Le réseau.** L'application Sklubot doit être sur le réseau `sklubot-qwen-private`. C'est fait dans `docker-compose.coolify.yml` (ligne `- qwen-private` du service `sklubot` et réseau externe `qwen-private` en bas du fichier), car qwen4-pilote tourne sur le serveur de production. Une installation sans ce réseau doit retirer ces deux blocs, sinon elle ne démarre pas.
2. **La clé.** La passerelle refuse tout appel sans sa clé. Ce point est imposé par `gateway/server.py`. Renseigne `QWEN_GATEWAY_TOKEN` sur l'application Sklubot avec **la même valeur** que `GATEWAY_TOKEN` du service qwen4-pilote. Dans Coolify, copie-la depuis les variables privées de qwen4-pilote vers celles de sklubot. Ne la colle jamais dans Git ni dans un message.

Variables facultatives :

| Variable | Rôle | Défaut |
|---|---|---|
| `QWEN_GATEWAY_HOST` | autre nom de la passerelle ; `off` l'éteint | `qwen-gateway` |
| `QWEN_GATEWAY_PORT` | autre port | `8000` |
| `QWEN_GATEWAY_MAX_TOKENS` | plafond de réponse (≤ `MAX_TOKENS` de la passerelle) | `2048` |
| `QWEN_GATEWAY_CONTEXT` | contexte du moteur | `8192` |
| `QWEN_PRIVATE_FOR_CUSTOMERS` | `1` : aussi pour les autres comptes | `0` |

## Par l'intelligence centrale (D02)

Sklubot n'est qu'une application cliente de SKLUBOT AI OS (dépôt `contabo`). Quand `SKLUBOT_CONTABO_ORCHESTRATOR_HOST`
(`ai-orchestrator`) et `CONTABO_ORCHESTRATOR_TOKEN` (la clé client `sklubot` de l'orchestrateur) sont définis, chaque
réponse « Qwen (serveur privé) » d'un bot devient une mission de l'orchestrateur central, et non plus un appel direct à
la passerelle :

- **Une seule file** : les bots, la page de chat privé et les autres applications (API compatible OpenAI, MCP) attendent
  dans la même file à priorités, devant le même moteur Qwen. Les demandes interactives passent avant les tâches de fond.
- **Droits et budget de l'application** fixés côté orchestrateur (`CLIENT_POLICIES`) : modes permis, missions en attente,
  plafond de tokens sur 24 heures. Un budget épuisé fait passer le bot à son modèle de secours.
- **Consigne du bot** : son prompt système est transmis comme `instructions` de l'application. L'orchestrateur le place
  après ses propres règles, sans jamais les remplacer.
- **Réflexion légère → FAST, réflexion poussée → THINK**, en flux ; arrêter le tour ferme le flux, ce qui annule la mission.
- Ce qui ne change pas : qui peut l'utiliser, le coût de 0 €, les outils en protocole texte (ci-dessous), l'absence d'images,, le repli
  immédiat sur le modèle de secours.
- Des réglages de l'orchestrateur invalides ne retombent jamais en silence sur la passerelle directe : le modèle est
  alors indiqué comme indisponible.

## Qui peut l'utiliser

Par défaut, Qwen est réservé au **propriétaire de l'instance** (le premier compte), aux **opérateurs** qu'il a nommés et à leurs bots. Les autres comptes, et donc les clients payants en mode hébergé, ne le voient pas.

`QWEN_PRIVATE_FOR_CUSTOMERS=1` l'ouvre à eux, mais c'est désactivé par défaut. Le serveur ne traite qu'une réponse à la fois, sur 4 cœurs, à quelques jetons par seconde : un client qui l'occupe fait attendre le propriétaire et ses bots. Une offre « apporte ta clé » (byok) ne l'a jamais. Il n'est jamais déduit du budget d'un client (`hosted.ts operatorPaid`).

Qwen n'est jamais un choix implicite : ni modèle par défaut du serveur, ni « premier modèle disponible ». Il ne répond qu'à un bot réglé sur lui.

## Ce que voit l'utilisateur

Dans le choix du cerveau d'un bot et dans les listes de modèles, l'entrée **« Qwen (serveur privé) · qwen4-35b-a3b »** apparaît dans « Autres modèles par API » avec une ligne d'état :

| État | Ce qui est affiché |
|---|---|
| Prêt | « 0 € par message · sur ton propre serveur » |
| Occupé | « Occupé par une autre réponse : ton message attendra son tour. » (choix possible) |
| Ne répond pas | « Indisponible : le serveur Qwen ne répond pas. Tes bots utilisent leur modèle de secours en attendant. » (grisé) |
| Trouvé, clé absente | « Indisponible : … Renseigne QWEN_GATEWAY_TOKEN … » (grisé) |
| Clé refusée | « Indisponible : le serveur Qwen a refusé la clé … » (grisé) |

L'état est vérifié au plus toutes les 20 s, en 4 s au maximum. Rien n'est affiché sur un serveur où Qwen n'est ni configuré ni trouvé.

## Jamais d'impasse

- **Passerelle injoignable** (arrêtée, réseau absent, moteur en chargement) : l'appel échoue tout de suite, sans nouvel essai sur Qwen. Le tour passe aux modèles de secours habituels : ceux du bot, du compte, `FALLBACK_MODELS`, ou le relais gratuit s'il est activé (`agent/reliability.ts`). Un modèle de secours externe reçoit alors la conversation. Pour l'éviter, choisis des modèles de secours privés ou coupe le relais gratuit.
- **Passerelle occupée** (429) : nouvel essai après 5 s, selon les règles des limites de débit.
- **Clé refusée** : passage au modèle de secours, avec un message qui nomme `QWEN_GATEWAY_TOKEN`.

## Limites assumées

- **Outils en protocole texte.** La passerelle et l'orchestrateur refusent les outils natifs (champ `tools`, rôle `tool`) : ils n'acceptent que des messages texte. Les outils du bot sont donc déclarés en JSON dans le prompt système (`server/src/qwen-tools.ts`, même jeu central + catalogue `tool_search` que les fournisseurs compatibles OpenAI), le modèle appelle avec des blocs `<tool_call>{"name": …, "arguments": {…}}</tool_call>` en fin de réponse, et le résultat lui revient en message `<tool_response>`. La boucle d'agent juge et exécute chaque appel comme pour les autres modèles (autorisations, approbations, validation des arguments). Un bloc cité en exemple, illisible ou coupé par la limite de sortie n'est jamais exécuté ; le protocole brut n'apparaît pas dans le chat. Limite assumée : rien ne force le modèle à appeler un outil ni à écrire un JSON parfait — un modèle qui ignore le protocole répond en texte, comme avant. Les images restent remplacées par une mention.
- **Outils natifs (à faire, dépôt contabo).** Le vrai `tool_calls` compatible OpenAI demande, côté passerelle (`gateway/server.py`) : accepter `tools`/`tool_choice` bornés, les messages `assistant.tool_calls` et le rôle `tool`, relayer les deltas `tool_calls` en flux ; côté moteur llama.cpp : gabarit de chat avec outils (`--jinja`) vérifié par modèle servi ; côté orchestrateur : transmettre les outils dans la mission et remonter les appels. Sklubot sait déjà émettre et lire ce format (`server/src/llm/openai-compat.ts`) : le jour où la passerelle l'accepte, le protocole texte pourra être retiré.
- **Petit contexte.** L'historique est coupé pour tenir dans 8 192 jetons : on garde l'instruction du bot (début) et les messages les plus récents. Le résumé automatique de Sklubot n'est pas déclenché, car il compte les outils et résumerait à chaque tour sur ce CPU.
- **Réflexion.** Elle est activée pour un effort « élevé » ou plus ; sinon on utilise le mode rapide (`enable_thinking: false`). Elle compte dans les 2 048 jetons.
- **Contrôle de santé.** Il lit la liste authentifiée des modèles, sans générer de réponse.

## Coût réel et coût équivalent

Chaque appel, à tous les modèles, enregistre sur sa ligne d'usage : les jetons d'entrée et de sortie, les jetons de réflexion (`reasoning_tokens`, estimés pour Qwen selon la part de caractères), la durée (`duration_ms`) et le **coût équivalent** (`equiv_usd`). Le coût équivalent est ce que le même travail aurait coûté au prix public de l'API du même modèle, ou du plus proche (`server/src/equivcost.ts`).

La page Usage affiche :

- le coût réel ;
- le coût équivalent ;
- les jetons de réflexion et le temps des modèles ;
- la colonne « Équivalent » par bot ;
- le total « Économisé grâce aux modèles gratuits / privés ».

Le fichier CSV contient aussi ces colonnes.

Origine des prix, dans cet ordre :

1. prix de référence propres aux modèles gratuits ici (tableau ci-dessous) ;
2. prix officiels intégrés (`usage.ts`), y compris pour le modèle d'un abonnement Claude Code / Codex ;
3. tarifs publics de `public-model-rates.ts` ;
4. catalogue OpenRouter déjà en mémoire.

Un modèle sans prix public connu n'a pas d'équivalent : il n'est jamais deviné. Ces jetons sont signalés à part.

| Modèle utilisé | Base de l'équivalent | Entrée / sortie / cache ($ par million de jetons) | Source (lue le 08/12/2026) |
|---|---|---|---|
| `qwen4-35b-a3b` (Qwen privé) | qwen4-35b-a3b, Alibaba Cloud Model Studio, International | 0,06 / 0,36 / 0,003 | https://www.alibabacloud.com/help/en/model-studio/model-pricing (0,06 / 0,36, réflexion comptée en sortie) ; cache : https://openrouter.ai/qwen/qwen4-35b-a3b |
| Claude Code (abonnement) | modèle Claude du même nom, sinon Sonnet 5.5 (approché) | prix officiels intégrés | https://platform.claude.com/docs/en/about-claude/pricing |
| Codex (abonnement) | gpt-5 / gpt-5-mini / gpt-5-nano | prix officiels intégrés | https://developers.openai.com/api/docs/pricing |
| NVIDIA Build gratuits (MiniMax, GLM, Kimi) | tarif direct du même modèle | `public-model-rates.ts` | pages citées dans ce fichier |
| `…:free` d'OpenRouter | même modèle payant sur OpenRouter | catalogue OpenRouter | https://openrouter.ai/api/v1/models |
| `kilo-auto/free`, `openrouter/free`, modèles locaux inconnus | aucun : le modèle réellement servi n'est pas connu | — | — |

L'équivalent Qwen est marqué **approché**. Le prix public est celui du service en pleine précision du fournisseur, alors que le serveur fait tourner une quantification 3 bits des mêmes poids. Les autres régions de Model Studio affichent 0,057 / 0,339 $.

**Électricité / CPU : pas estimés.** Le serveur ne mesure pas sa consommation électrique, et le VPS est partagé avec d'autres services. Un chiffre en kWh ou en € serait inventé. Seul le temps de calcul réel (durée des appels) est enregistré et affiché.

## Le chat privé de test

Les routes de qualification et le chat privé de la copie de test ([CONTABO-FIRST-REPLY.md](CONTABO-FIRST-REPLY.md), [CONTABO-PRIVATE-CHAT.md](CONTABO-PRIVATE-CHAT.md)) restent derrière `CONTABO_PILOT_ENABLED=1` et ses propres variables. Ils sont éteints en production sans ces variables.
