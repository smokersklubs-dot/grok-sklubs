# Audit complet : magpie comparé à Sklubot

Date : 30/11/2026. Dépôt lu : `yetone/magpie` (Go), commit `aad6a3e` du 30/11/2026 (copie locale, lue sans rien exécuter : ni script, ni test, ni binaire).
Sklubot lu dans `/home/user/grok-sklubs` en lecture seule. Aucun code produit n'a été modifié.

magpie est une **passerelle locale** (`127.0.0.1:3425`) installée sur l'ordinateur d'une personne. Elle met en commun tous ses accès à l'IA (abonnements grand public, « coding plans » vendus comme une clé, clés payées à l'usage, modèles locaux) et les offre à **n'importe quel agent** (Claude Code, Codex, Gemini CLI, Cursor, Zed… plus de 90). Elle choisit le modèle par agent, bascule de compte ou de fournisseur quand un quota est épuisé, masque les secrets avant l'envoi et les remet dans la réponse, et accepte des greffons.

Sklubot n'est pas une passerelle pour les agents des autres : c'est une équipe de bots hébergée, avec ses propres modèles. Beaucoup de lignes sont donc « DIFFÉRENT » ou « NON REPRIS » par nature. Les idées utiles sont surtout du côté **fournisseurs, bascule, quotas et masquage**.

## Comptes

| Statut | Nombre |
|---|---|
| FAIT | 37 |
| PARTIEL | 10 |
| MANQUANT | 4 |
| DIFFÉRENT | 11 |
| NON REPRIS | 21 |
| **Total des lignes du tableau** | **83** |

Comptes mis à jour le 01/12/2026 : lignes 26, 34, 36, 44, 62, 74 (groupes, bascules, jauges, `<think>`, images : 30/11) et 1, 40, 48, 49, 52, 53, 54 (préréglages, prix, masquage : 01/12) passées à FAIT ; ligne 28 reste PARTIEL.

Lecture rapide : Sklubot a déjà l'essentiel pour vendre des comptes gratuits sur OpenRouter (modèles `:free` seulement, part quotidienne par compte, liste de secours gratuite, crédit OpenRouter surveillé, plusieurs clés par fournisseur avec bascule, santé des modèles). Ce qui manque et vaut le coup : **une vraie liste de préréglages de fournisseurs**, **des groupes de modèles nommés avec un ordre et une règle** (« le moins cher d'abord », « gratuit d'abord »), **une jauge de quota par clé**, **un masquage réversible des secrets juste avant l'appel au modèle** (aujourd'hui le masquage coupe et ne rend jamais la valeur, et seulement à certains endroits), et **une table de prix mise à jour toute seule**.

---

## 1. Licence

**MIT**, « Copyright (c) 2026 yetone » (`LICENSE` de magpie). On peut copier, modifier et vendre, en gardant la notice et le texte MIT dans `THIRD_PARTY_NOTICES.md` (décision du propriétaire du 22/11/2026, A-FAIRE § 5). magpie a son propre fichier `THIRD_PARTY_NOTICES` pour ses dépendances : à relire avant de reprendre du code qui en dépend.

À ne pas reprendre : le nom « magpie », son logo, ses captures, ses liens partenaires (`usemagpie.ai/go/…`), et ses **statistiques d'usage activées par défaut** (un compteur quotidien qui envoie agents, fournisseurs et modèles utilisés) : Sklubot n'envoie rien (A-FAIRE § 4). Préférence : écrire notre code, en TypeScript, à partir des idées.

## 2. Conditions d'utilisation des fournisseurs (plancher de sécurité)

Le cœur de magpie, c'est « Claude Code sur ton ChatGPT Pro, Codex sur ton Claude Max » : utiliser un **abonnement grand public** dans l'agent d'un autre éditeur, au travers d'une passerelle non officielle, et basculer entre plusieurs comptes d'abonnement. Pour Sklubot, produit commercial qui sert d'autres personnes, c'est exclu :

- **Claude (Free, Pro, Max, Ultra)** : la page officielle « Legal and compliance » de Claude Code (https://code.claude.com/docs/en/legal-and-compliance, lue le 30/11/2026) dit : « Anthropic does not permit third-party developers to offer Claude.ai login into their own applications, or to route requests through Free, Pro, Max, or Ultra plan credentials on behalf of their users. Moreover, developers may not collect, store, or intermediate Claude.ai credentials or session tokens ». Elle ajoute que les limites des abonnements « assume ordinary, individual usage ». En revanche elle **autorise** qu'un utilisateur se connecte lui-même, par le flux d'Anthropic, au binaire Claude Code **non modifié** hébergé par une plateforme, à condition que la plateforme ait accepté les Commercial Terms et ne paie ni ne revende l'usage à la place de l'utilisateur. C'est exactement ce que fait Sklubot (`subscriptionconnect.ts` : `claude auth login` dans l'ordinateur du bot, mot de passe tapé sur la page d'Anthropic ; `hosted.ts` `subscriptionEnginesFor` : coupé par défaut en mode hébergé).
- **ChatGPT Plus/Pro (Codex), GitHub Copilot, Gemini Code Assist / Antigravity, Grok (SuperGrok)** : aucune page officielle trouvée qui autorise d'utiliser ces abonnements dans l'agent d'un autre éditeur ou par une passerelle tierce. Faute de preuve, on les traite comme interdits : **NON REPRIS**.
- **Plusieurs comptes d'abonnement avec bascule** (décision § 5 n° 5 restée ouverte) : la page d'Anthropic ci-dessus et « usage ordinaire et individuel » vont contre ; `providerkeys.ts` l'exclut déjà par écrit. Recommandation : **trancher « non »** pour les abonnements, « oui » pour les clés API (déjà fait).
- **Avis au propriétaire** : la même page demande, pour « preinstalling or running Claude Code in your products or services (e.g. in hosted sandboxes…) », d'**accepter les Commercial Terms of Service** d'Anthropic. À vérifier côté entreprise si le mode hébergé ouvre un jour les abonnements.

---

## 3. Tableau complet des fonctions

Colonnes : # · Zone · Fonction de magpie · Statut · Preuve dans Sklubot · Ce qui manque (ou pourquoi non repris) · Utilité pour un propriétaire non développeur qui vend des comptes gratuits + OpenRouter (Haute / Moyenne / Basse, seulement pour PARTIEL et MANQUANT) · Taille (S moins d'un jour, M quelques jours, L une semaine ou plus).
Les chemins Sklubot partent de `server/src/` sauf mention. Les chemins magpie partent de la racine du dépôt magpie.

### 3.1 Fournisseurs et clés

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 1 | Fournisseurs | Liste de préréglages (≈ 35 : Anthropic, OpenAI, Gemini, Vertex, Bedrock, DeepSeek, Kimi, GLM, MiniMax, Qwen, Mistral, Groq, xAI, OpenRouter, Together, Fireworks, SiliconFlow, NVIDIA NIM, Ollama…) : on choisit, on colle la clé | FAIT (01/12) : `modelpresets.ts` — 12 préréglages vérifiés (OpenAI, xAI, Mistral, Groq, Together, Fireworks, Gemini, Cerebras, Kimi, Z.AI, Ollama et LM Studio en local) + DeepSeek et OpenRouter ; « Créer une clé », « Tester », source et date ; ni modèle ni prix écrits à la main ; écartés faute de preuve : DashScope (adresse par espace de travail), NVIDIA, Perplexity ; ajoutés le 09/12 : Perplexity, Qwen (DashScope, ancienne adresse sans espace de travail) et MiniMax, noms de modèles suggérés, à vérifier (`docs/DEPLOIEMENT.md`) | `apimodels.ts` `PRESETS` = DeepSeek et OpenRouter seulement ; « Mon service » (`monservice.ts`) pour toute adresse compatible OpenAI | Une liste de 10 à 15 préréglages vérifiés (adresse, format, modèles, page de prix, lien « obtenir une clé »), chacun cité depuis la doc officielle. Le client non développeur ne sait pas ce qu'est une « base URL ». | Haute | M |
| 2 | Fournisseurs | Tout service compatible OpenAI ou Anthropic par son adresse | FAIT | `apimodels.ts` (OpenAI), `monservice.ts` ; sortie gardée par `net.ts` | Adresse au format Anthropic seulement par le moteur intégré, pas par l'utilisateur. | — | — |
| 3 | Fournisseurs | Liste des modèles lue chez le fournisseur, noms et niveaux de réflexion complétés par models.dev | PARTIEL | `apimodels.ts` (GET `{base}/models`), `openrouter.ts` (catalogue public, relu toutes les 6 h, fenêtre, prix, images, `:free`) | Pas de complément des fiches (fenêtre, images, outils) pour les fournisseurs autres qu'OpenRouter. | Moyenne | S |
| 4 | Fournisseurs | Plusieurs clés par fournisseur, ordre, poids, bascule quand une clé est refusée ou à sec | FAIT | `providerkeys.ts` (clés nommées, choix par bot, repos 1 min / 1 h ou Retry-After, journal par nom de clé), test `wave6-open.test.ts` | Pas de poids ni de « tour à tour » (voir § 3.3). | — | — |
| 5 | Fournisseurs | Clé testée à l'ajout, clé sans crédit refusée | FAIT | `apimodels.ts` « Tester », `providercredit.ts` (OpenRouter `/key`, DeepSeek `/user/balance`), test `model-prefs-credit.test.ts` | — | — | — |
| 6 | Fournisseurs | « Se connecter » chez un fournisseur sans copier de clé | FAIT | `openrouteroauth.ts` (OAuth PKCE d'OpenRouter, la clé ne passe jamais par le navigateur) | — | — | — |
| 7 | Fournisseurs | Liens « Add to magpie » : le site d'un fournisseur envoie sa configuration en un clic | MANQUANT | — | Un lien `…/settings/models/add?preset=…` pré-rempli suffirait pour nos propres pages d'aide ; ouvrir à des sites tiers n'est pas souhaitable (hameçonnage de clés). | Basse | S |
| 8 | Fournisseurs | Import depuis CC Switch, Claude Code, Codex, Alma | NON REPRIS | — | Lit des fichiers de configuration et des connexions sur l'ordinateur de la personne ; Sklubot est hébergé. | — | — |
| 9 | Fournisseurs | Un proxy réseau par clé ou par compte | NON REPRIS | — | Sert surtout à contourner des restrictions de région ; risque de conditions d'utilisation. | — | — |
| 10 | Fournisseurs | Modèles locaux (Ollama, LM Studio) | DIFFÉRENT | `net.ts` refuse les adresses privées sauf `ALLOW_PRIVATE_FETCH` (auto-hébergé) ; « Mon service » accepte alors une adresse locale | Volontaire pour le serveur hébergé (pas d'accès au réseau interne). Rien à faire. | — | — |
| 11 | Fournisseurs | Modèles cachés ou désactivés par l'utilisateur | FAIT | Sélecteur et favoris, modèle retiré grisé (A-FAIRE L150) | — | — | — |
| 12 | Fournisseurs | Clés gardées hors disque en clair | FAIT | Clés scellées (`auth.ts` seal), rotation (`datakeyrotate.ts`, `rotatekey.ts`), jamais renvoyées au navigateur | — | — | — |

### 3.2 Abonnements grand public

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 13 | Abonnements | Claude : la passerelle pilote le vrai `claude` local et sert ses réponses à **d'autres agents** (pont MCP des outils) | NON REPRIS | — | « route requests through … plan credentials on behalf of their users » interdit (page Anthropic citée § 2). | — | — |
| 14 | Abonnements | Claude Code sur son propre abonnement, connecté par la personne, dans son ordinateur de bot | DIFFÉRENT | `subscriptionconnect.ts`, `agent/engine.ts`, `hosted.ts` `subscriptionEnginesFor` (coupé par défaut en hébergé) | Notre façon est celle que la page d'Anthropic autorise (binaire non modifié, flux d'Anthropic). À garder. | — | — |
| 15 | Abonnements | Codex / ChatGPT Plus-Pro offert à tous les autres agents | NON REPRIS | Sklubot : Codex seulement dans l'ordinateur du bot de la personne connectée | Pas de doc officielle d'OpenAI autorisant l'usage par une passerelle tierce. | — | — |
| 16 | Abonnements | GitHub Copilot, Gemini Code Assist, Antigravity, Grok (SuperGrok) comme fournisseurs | NON REPRIS | — | Abonnements grand public, aucune autorisation officielle trouvée. | — | — |
| 17 | Abonnements | Greffons d'authentification OpenCode / paquets pi depuis npm (ex. `opencode-gemini-auth`) | NON REPRIS | — | Clients non officiels d'abonnements, code tiers chargé à chaud (A-FAIRE § 4). | — | — |
| 18 | Abonnements | Découverte automatique des connexions : lit les fichiers de Claude Code, Codex et le trousseau | NON REPRIS | — | « may not collect, store, or intermediate Claude.ai credentials » ; et Sklubot ne lit pas l'ordinateur de l'utilisateur. | — | — |
| 19 | Abonnements | Plusieurs comptes par abonnement avec bascule | NON REPRIS | `providerkeys.ts` l'exclut par écrit | Usage « ordinaire et individuel » ; décision § 5 n° 5 à fermer par « non ». | — | — |
| 20 | Abonnements | « Daily warm-up » : démarre exprès la fenêtre de 5 h de chaque compte Claude / ChatGPT à heure fixe | NON REPRIS | `enginewarmup.ts` ne lance que `--version` (aucun jeton, aucun usage) | Jouer avec les fenêtres de quota va contre l'esprit « usage ordinaire ». | — | — |
| 21 | Abonnements | Réclamer automatiquement les crédits de « check-in » quotidiens des fournisseurs | NON REPRIS | — | Automatisation d'un geste prévu pour une personne ; conditions des services. | — | — |
| 22 | Abonnements | Attendre la fin de la limite d'un abonnement, reprendre tout seul | FAIT | `agent/sublimit.ts` (heure donnée par l'outil lui-même), `agent/quotaprobe.ts` (essai toutes les 2 min) | — | — | — |
| 23 | Abonnements | Fenêtres de quota d'un abonnement affichées | FAIT | `usage.ts` (`subscription_usage`), `sublimitview.ts` | — | — | — |

### 3.3 Bascule et groupes de routage

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 24 | Bascule | Bascule vers la clé suivante du même fournisseur quand un quota est atteint, sans que l'agent voie l'erreur | FAIT | `providerkeys.ts` | — | — | — |
| 25 | Bascule | Modèles de secours dans l'ordre, sur d'autres fournisseurs | FAIT | `agent/reliability.ts` `modelChain`, `agent/backupmodels.ts` (secours vérifiés : outils, images, clé), `agent/failures.ts` | — | — | — |
| 26 | Bascule | Groupe de routage **nommé** (`group/daily-coding`) choisi comme un seul modèle, réutilisable par plusieurs bots, groupes dans des groupes | FAIT (30/11) : `modelgroups.ts` | Liste de secours par bot ou par compte (`modelChain`), modes nommés (`agent/modelmodes.ts`) | Un objet « groupe » nommé que le propriétaire crée une fois (ex. « Gratuit solide » = 3 modèles `:free` dans l'ordre) et choisit dans le sélecteur de chaque bot ou de chaque offre. | Haute | M |
| 27 | Bascule | Règle d'un groupe : `order` (le premier tant qu'il répond) | FAIT | `modelChain` | — | — | — |
| 28 | Bascule | Règles `rotate` (tour à tour), `usage` (le moins utilisé), « par poids », « le moins cher d'abord », « gratuit d'abord puis le moins cher », « le plus rapide d'abord » | PARTIEL (30/11 : `rotate` fait, « le moins utilisé » non) | `agent/modelmodes.ts` : « Rapide » = le moins cher, « Gratuit » = un modèle à 0 | Ces règles appliquées à un groupe (et pas seulement un choix unique), pour répartir la charge des comptes gratuits sur plusieurs modèles `:free` et éviter qu'un seul sature. | Haute | M |
| 29 | Bascule | Règles `smart` / `pace` : l'abonnement qui se renouvelle le plus tôt, ou celui qui a le plus de semaine restante | NON REPRIS | — | N'ont de sens que pour plusieurs abonnements mis en commun (§ 2). | — | — |
| 30 | Bascule | **Seulement des modèles gratuits pour les comptes gratuits**, sans jamais tomber sur un payant | FAIT | `freemodels.ts` (`openrouter/free` ou liste `:free`, paramètre `models` de secours d'OpenRouter, carte « free » au lieu d'un payant), test `openrouter-free.test.ts` | — | — | — |
| 31 | Bascule | Une conversation reste sur le compte qui l'a commencée tant que le cache de prompt vaut le coup (« affinité ») | PARTIEL | `providerkeys.ts` : la clé choisie du bot passe en premier ; `llm/cachelayout.ts` | Après une bascule, rien ne fait revenir la conversation sur sa clé d'origine ; pas de règle « rester tant que le cache est chaud ». Gain d'argent réel seulement sur les modèles payants. | Moyenne | S |
| 32 | Bascule | Nouvel essai unique sur la même clé pour une erreur passagère (503, 529, 408) avant de basculer | FAIT | `agent/reliability.ts` (essais avec attente croissante), `agent/failures.ts` `classifyFailure` | — | — | — |
| 33 | Bascule | Routage « par intention » : un petit modèle lit chaque tour et choisit fort ou bon marché | DIFFÉRENT | `agent/modelmodes.ts` « Auto » : par mots, longueur et fichiers, **sans appel de modèle** | Notre façon ne coûte rien ; un petit modèle ajouterait un appel par tour. Garder. | — | — |
| 34 | Bascule | Vue « Routage » en direct : chaque décision expliquée | FAIT (30/11) : `modelswitches.ts` | Journal du compte (bascule par nom de clé), ligne « servi par / essayé » (`providers.ts`) | Une ligne lisible dans le chat ou la page Usage : « Réponse de X (Y était à sec) ». Rassure le client gratuit. | Moyenne | S |
| 35 | Bascule | Groupe réservé à certains comptes ou à certaines clés de passerelle | PARTIEL | Fournisseurs prêtés par l'opérateur en hébergé (`hosted.ts` `lentProviderIds`), plans | Lier un groupe à une offre (gratuit / payant) pour que l'opérateur change d'un coup les modèles de tous les comptes gratuits. | Haute | S |

### 3.4 Quotas, usage et coûts

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 36 | Quotas | Solde et quota **de chaque clé** (`magpie quota`) | FAIT (30/11) : `keyquota.ts` | `providercredit.ts` (OpenRouter `limit_remaining`, DeepSeek), `freemodels.ts` (réserve gratuite du serveur `free_model_daily_requests.remaining`) | Une jauge par clé dans Réglages → Modèles (crédit restant, requêtes gratuites du jour), « inconnu » distinct de 0 %. Les données sont déjà lues : il manque surtout l'affichage par clé. | Haute | S |
| 37 | Quotas | Rappel avant le renouvellement d'une fenêtre encore peu utilisée | NON REPRIS | — | Pousse à consommer l'abonnement ; inutile pour des clés API. | — | — |
| 38 | Quotas | Alerte avant que le crédit OpenRouter soit à sec | FAIT | `providercredit.ts` | — | — | — |
| 39 | Coûts | Jetons, cache lu / écrit, réflexion, coût au prix catalogue, prix personnalisé par modèle | FAIT | `usage.ts` (prix intégrés, `model_prices`, `usage.cost` d'OpenRouter prioritaire), `UsageChart.tsx` | — | — | — |
| 40 | Coûts | Table de prix **mise à jour toute seule** (models.dev) | FAIT (01/12) : `pricerefresh.ts` — prix xAI relus toutes les 6 h depuis `GET /v1/models` (doc officielle) ; Anthropic et OpenAI n'ont pas de prix lisible par machine (vérifié) : table intégrée avec « lu le », avertissement au-delà de `PRICE_STALE_DAYS` (45 j), ancien prix montré quand il change ; models.dev non utilisé | Prix OpenRouter relus toutes les 6 h (`openrouter.ts`) ; table intégrée figée pour Anthropic, OpenAI, xAI (`usage.ts` `BUILTIN`) | Relire les prix depuis une source officielle ou models.dev (MIT ? à vérifier) avec date de lecture, et prévenir quand un prix intégré a changé. | Moyenne | M |
| 41 | Coûts | Plafonds par clé de passerelle (jour, semaine, mois ; jetons ou argent), refus si le limiteur ne répond pas | FAIT | `usagecaps.ts` (compte et bot, jour et mois, argent ou jetons ; opérateur en hébergé), `agent/spend.ts`, `agent/budgetstore.ts` | Pas de plafond « semaine ». | — | — |
| 42 | Coûts | Sessions avec leur coût et leur titre | FAIT | Page Usage, `roomusage.ts`, `RoomUsage.tsx` | — | — | — |
| 43 | Coûts | Remplissage de la fenêtre de contexte par requête, part venue du cache | PARTIEL | Taille de fenêtre affichée au choix du modèle (`AiAccounts.tsx`) ; A-FAIRE OpenClaw n° 28 « Vue ce qui est dans le contexte » | Jauge « contexte plein à x % » dans le chat. | Basse | S |
| 44 | Coûts | Factures par compte et par clé amont | FAIT (30/11) : `usagekeys.ts` | Usage par compte et par bot (`usage.ts`) | Colonne « clé » dans l'usage (laquelle des clés d'un fournisseur a payé). | Moyenne | S |
| 45 | Coûts | Export OTLP vers un outil d'observabilité | MANQUANT | — | Public développeur. | Basse | M |

### 3.5 Masquage des secrets

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 46 | Masquage | Valeurs du coffre jamais envoyées au modèle ; le bot les utilise par leur nom | DIFFÉRENT | `store.ts` `redactSecrets`, outils `vault_type`, `password_generate` (`agent/tools.ts`) | Plus sûr que magpie pour ce qui est dans le coffre. À garder. | — | — |
| 47 | Masquage | Secret collé dans le chat coupé avant tout stockage ou appel au modèle | FAIT | `pastedsecrets.ts` (« [secret masqué] », carte « mettre au coffre / oublier »), `secretformats.ts`, test `security-lot1.test.ts` | — | — | — |
| 48 | Masquage | Masquage **au dernier moment**, sur toute la requête qui part (y compris fichiers et résultats d'outils lus par le bot) | FAIT (01/12) : `secretmask.ts`, branché dans `llm/index.ts` | `maskSecrets` (`shared.ts`) appliqué à certains résultats : pages (`agent/tools-browserplus.ts`), écran (`agent/mycomputer.ts`, `agent/mywindows.ts`), console (`agent/tools-elements.ts`), passations (`agent/handoffscrub.ts`) | Une seule couche dans `llm/index.ts` avant chaque appel, qui couvre aussi un `.env` ou un journal lu par le bot dans son ordinateur (aujourd'hui seuls quelques outils masquent). | Haute | M |
| 49 | Masquage | **Remise de la vraie valeur** dans la réponse (texte et arguments d'outils), même jeton pour une même valeur (cache et signatures gardés) | FAIT (01/12) : `secretmask.ts` — «secret_N» stable, remis dans les arguments d'outils et le texte (flux compris) ; valeurs du coffre jamais remises | Le masquage de Sklubot coupe sans retour (« [secret] ») | Jeton stable `{{SECRET_xxxx}}` par valeur et par conversation, gardé en mémoire seulement, remplacé dans les arguments d'outils avant exécution. Attention : l'outil doit rester soumis aux accords (une commande avec la vraie clé reste une action). | Haute | M |
| 50 | Masquage | Données personnelles (e-mails, cartes et numéros d'identité à somme de contrôle, IBAN, IP publique, MAC) | PARTIEL | `secretformats.ts` (clés, jetons), `agent/anonymise.ts` (e-mails, IBAN, cartes) pour les compétences seulement, `agent/sensitive.ts` pour la mémoire | Option « masquer aussi e-mails, IBAN, cartes » sur l'appel au modèle, avec vérification de la somme de contrôle (Luhn, IBAN) pour éviter les faux positifs ; e-mails d'exemple (`example.com`) laissés. | Moyenne | S |
| 51 | Masquage | Petit modèle local (1,6 Go) pour les noms, adresses, mots de passe | NON REPRIS | — | Lourd pour un serveur hébergé multi-comptes ; rejoint la décision § 5 n° 6 (modèle local). | — | — |
| 52 | Masquage | Modes Masquer / Prévenir / Bloquer, mots et motifs à soi, liste « ne jamais masquer » | FAIT (01/12) : « Ne jamais masquer » / « Bloquer » une valeur (empreinte), bloquer un genre, e-mails en option (`secretmaskstore.ts`) | — | Pour un client, « Bloquer » (refuser l'envoi) et « ne jamais masquer » (une clé dont on veut parler au bot) suffisent. | Moyenne | S |
| 53 | Masquage | Si le masquage est activé mais tombe en panne, la requête n'est pas envoyée (503) | FAIT (01/12) : échec fermé, carte d'erreur dans la discussion | — | À reprendre avec la ligne 48 : échec fermé. | Haute | S |
| 54 | Masquage | Page « ce qui a été masqué » (genre, longueur, premiers caractères ; jamais la valeur) et bouton « Essayer » | FAIT (01/12) : Réglages → « Masquage des secrets » (`SecretMasking.tsx`) : genre, bot, quand ; « Essayer » | — | Preuve visible pour le client (« 12 secrets gardés chez toi cette semaine »), argument de vente. | Moyenne | S |
| 55 | Masquage | Journaux et archives nettoyés des secrets | FAIT | Valeurs jamais écrites au journal (`pastedsecrets.ts`), `failures.ts` masque la tâche, `portableimportparse.ts` refuse un secret | — | — | — |

### 3.6 Greffons et intergiciels

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 56 | Greffons | Greffons de fournisseur (Bun, depuis npm) qui se connectent, listent leurs modèles et font les appels, dans le processus de la passerelle | NON REPRIS | — | Code tiers chargé à chaud dans le serveur hébergé = risque entre comptes (A-FAIRE § 4). | — | — |
| 57 | Greffons | Greffons d'outils offerts aux agents par MCP | DIFFÉRENT | `plugins.ts` (`sklubot-plugin/1`, serveur MCP qui tourne **seulement dans l'ordinateur du bot**, version exacte, permissions déclarées) | Notre modèle est isolé ; à garder. | — | — |
| 58 | Greffons | Intergiciel de passerelle (`onRequest`, `onEvent`, `onResponse`) en JavaScript utilisateur | NON REPRIS | — | Même raison que la ligne 56. | — | — |
| 59 | Greffons | `model-map` : un nom de modèle court envoyé sous un autre nom | PARTIEL | Modes nommés (`agent/modelmodes.ts`) | Couvert par les groupes nommés (ligne 26). | Basse | S |
| 60 | Greffons | `system-prompt` : consigne ajoutée à chaque requête de certains agents ou modèles | DIFFÉRENT | Consignes de bot, d'équipe et de projet (`agent/prompt.ts`, `agent/teamrules.ts`) | — | — | — |
| 61 | Greffons | `word-guard` : mots interdits refusés ou masqués à l'entrée et à la sortie | MANQUANT | — | Pour un opérateur qui revend : refuser certains mots dans les comptes gratuits (abus). Peu prioritaire face à la modération des fournisseurs. | Basse | S |
| 62 | Greffons | `think-tags` : retirer `<think>…</think>` des réponses | FAIT (30/11) : `llm/thinktags.ts` | `llm/openai-compat.ts` gère `reasoning_content` (DeepSeek) | Vérifier que les modèles `:free` qui écrivent `<think>` dans le texte (certains modèles ouverts) ne l'affichent pas au client. | Moyenne | S |
| 63 | Greffons | `param-override` : changer des champs de requête sous condition | NON REPRIS | — | Outil d'intégrateur, source de pannes difficiles à comprendre pour un non-développeur. | — | — |
| 64 | Greffons | Marché communautaire de greffons | NON REPRIS | — | Non audités (même règle que les catalogues de Spec Kit, A-FAIRE § 4). | — | — |

### 3.7 Passerelle et agents

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 65 | Passerelle | Une adresse locale qui parle OpenAI Chat, Responses, Anthropic Messages et Gemini, et traduit entre eux (flux, outils, réflexion) | DIFFÉRENT | `llm/anthropic.ts`, `llm/openai-compat.ts` : Sklubot appelle les fournisseurs lui-même | Sklubot n'est pas une passerelle pour d'autres agents. | — | — |
| 66 | Passerelle | API compatible OpenAI pour d'autres outils | DIFFÉRENT | `botopenai.ts` : un **bot** derrière `/api/v1/chat/completions`, pas un modèle brut | Volontaire : on ne revend pas un accès brut aux modèles. | — | — |
| 67 | Passerelle | Clés de passerelle nommées par client, avec plafonds | PARTIEL | Clés du Bot API (`botapi.ts`, permissions), plafonds par bot (`usagecaps.ts`) | Plafond propre à une clé d'API (aujourd'hui il suit le bot). | Basse | S |
| 68 | Passerelle | Clés de courte durée, échange d'un jeton OIDC | MANQUANT | — | Pour entreprises seulement. | Basse | M |
| 69 | Agents | Choisir un modèle par agent en réécrivant sa configuration (plus de 90 agents) | DIFFÉRENT | Modèle par bot, par routine, par travail de fond (`agent/workmodel.ts`), sélecteur par conversation | Sklubot n'écrit pas dans les fichiers d'autres logiciels. | — | — |
| 70 | Agents | Profils : enregistrer tous les choix sous un nom et tout rebasculer d'un coup | PARTIEL | Préréglages par projet (`projectpresets.ts`, `ProjectModelPreset.tsx`) | « Profil » au niveau du compte (ex. « Économie » : tous les bots sur le groupe gratuit). | Moyenne | S |
| 71 | Agents | Mise à jour des agents installés, version affichée | NON REPRIS | — | Sur l'ordinateur de la personne ; Sklubot gère l'image de ses bots lui-même. | — | — |
| 72 | Agents | Agents dans WSL, Termux | NON REPRIS | — | Plateformes de bureau ; hors sujet. | — | — |

### 3.8 Outils offerts aux agents

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 73 | Outils | Recherche web pour un modèle qui ne sait pas chercher : celle du fournisseur, sinon des API dans l'ordre choisi | PARTIEL | `nativesearch.ts` (recherche du fournisseur : DeepSeek, OpenAI, xAI), `search.ts` | Plusieurs clés d'une API de recherche à tour de rôle, une API en panne demandée en dernier ; ordre réglable. Utile si les comptes gratuits partagent une clé de recherche. | Moyenne | S |
| 74 | Outils | Image (génération, lecture) pour tout agent, image refusée par un modèle décrite par un autre | FAIT (30/11) : `freemodels.ts` `readsImages` | `agent/tools-media.ts`, `llm/imagetext.ts`, `agent/imageocr.ts` | Vérifier qu'un modèle `:free` sans vision reçoit bien une description de l'image (au lieu d'une erreur). | Moyenne | S |
| 75 | Outils | Bibliothèque : consignes, serveurs MCP, compétences écrites une fois pour tous les agents | DIFFÉRENT | Compétences et connecteurs de Sklubot (`skillcatalog.ts`, `catalog.ts`) | — | — | — |
| 76 | Outils | Mémoire partagée par tous les agents | FAIT | `agent/memory.ts` et suivants | — | — | — |
| 77 | Outils | Pages (« artifacts ») faites pour l'utilisateur, en bac à sable | FAIT | `agent/reactartifact-tools.ts`, `artifact-export.ts` | — | — | — |
| 78 | Outils | Vidéo avec un abonnement Grok | NON REPRIS | — | Abonnement grand public (§ 2). | — | — |

### 3.9 Santé, partage, sauvegarde

| # | Zone | Fonction magpie | Statut | Preuve Sklubot | Ce qui manque / pourquoi | Utilité | Taille |
|---|---|---|---|---|---|---|---|
| 79 | Santé | « Quick check » : chaque fournisseur ou API de recherche testé d'un coup | FAIT | `modelhealth.ts` (au choix, au démarrage, « à reconnecter »), `health.ts` (clés et connecteurs), `connectorhealth.ts` | Un seul bouton « tout tester » côté fournisseurs de modèles : à vérifier dans l'interface. | — | — |
| 80 | Partage | Partage sur le réseau local, magpie distant, Docker | DIFFÉRENT | Sklubot est un serveur central (Docker, mode hébergé) | — | — | — |
| 81 | Sauvegarde | Sauvegarde chiffrée, synchro WebDAV / S3 / GitHub | FAIT | `autobackup.ts` (age + S3), `agecrypt.ts`, `backupcheck.ts` | Pas de WebDAV (inutile). | — | — |
| 82 | Mises à jour | L'application se met à jour toute seule | FAIT | `serverupdate.ts` (décision § 5 n° 14 pour l'auto-hébergé) | — | — | — |
| 83 | Confidentialité | Statistiques d'usage envoyées par défaut, liens partenaires comptés | NON REPRIS | Sklubot n'envoie rien | A-FAIRE § 4. | — | — |

---

## 4. Idées qui valent le coup pour Sklubot

1. **Préréglages de fournisseurs** (ligne 1) : le client choisit « Groq », « Mistral », « Together »… colle sa clé, et c'est tout. Chaque préréglage cité depuis la doc officielle (adresse, modèles, prix), comme `apimodels.ts` le fait déjà pour DeepSeek.
2. **Groupes de modèles nommés avec une règle** (lignes 26, 28, 35) : « Gratuit solide » = plusieurs modèles `:free` en `order` ou `rotate`, lié à l'offre gratuite. L'opérateur change le groupe une fois, tous les comptes gratuits suivent. Le paramètre `models` d'OpenRouter sert déjà de repli dans `freemodels.ts` : le groupe en serait la version visible et réglable.
3. **Jauge par clé** (lignes 36, 44) : crédit restant, requêtes gratuites du jour, quelle clé a payé quoi.
4. **Masquage réversible au dernier moment** (lignes 48, 49, 53, 54) : une couche unique avant l'appel au modèle, jeton stable par valeur, remise dans les arguments d'outils, échec fermé, page de preuve. Les motifs existent déjà (`shared.ts`, `secretformats.ts`).
5. **Table de prix à jour** (ligne 40).
6. **Ligne « qui a répondu »** dans le chat après une bascule (ligne 34).
7. **Affinité de cache** après bascule (ligne 31), pour les modèles payants.
8. **Profils de compte** (ligne 70) et nettoyage `<think>` des modèles ouverts (ligne 62).

## 5. À faire (classé par valeur)

1. **FAIT le 30/11** (`modelgroups.ts`, `model-groups.test.ts`) — **Groupes de modèles nommés** (`order`, `rotate`, « gratuit d'abord », « le moins cher d'abord »), choisis dans le sélecteur d'un bot, et **liés à une offre** en mode hébergé. Lignes 26, 28, 35. **M**
2. **FAIT le 01/12** (`modelpresets.ts`, `provider-presets.test.ts`) — **Préréglages de fournisseurs** : 10 à 15 entrées vérifiées sur la doc officielle de chaque fournisseur, avec lien « obtenir une clé » et test à l'ajout. Ligne 1. **M**
3. **FAIT le 30/11** (`keyquota.ts`, `usagekeys.ts`) — **Jauge de quota par clé** dans Réglages → Modèles et colonne « clé » dans l'usage. Lignes 36, 44. **S**
4. **FAIT le 01/12** (`secretmask.ts`, `secret-masking.test.ts`) — **Masquage au dernier moment, réversible, à échec fermé**, dans `llm/index.ts` ; jetons gardés en mémoire seulement ; les accords s'appliquent toujours à l'outil qui reçoit la vraie valeur. Lignes 48, 49, 53. **M**
5. **FAIT le 01/12** (`secretmaskroutes.ts`, `SecretMasking.tsx`) — **Page « masqué cette semaine » + « Essayer » + « ne jamais masquer » / « Bloquer »**. Lignes 52, 54. **S**
6. **FAIT le 01/12** (`pricerefresh.ts`, `price-refresh.test.ts` ; xAI seulement : Anthropic, OpenAI et DeepSeek n'ont pas de prix lisible par machine) — **Table de prix mise à jour** avec date de lecture et avis au propriétaire quand un prix intégré change. Ligne 40. **M**
7. **FAIT le 30/11** (`modelswitches.ts`) — **« Réponse de X (Y était à sec) »** visible dans le chat et sur la page Usage. Ligne 34. **S**
8. **FAIT le 30/11** (vérifié par test : les deux défauts étaient réels ; `llm/thinktags.ts`, `freemodels.ts` `readsImages`) — **Nettoyage `<think>`** des réponses de modèles ouverts et **description d'image** pour un modèle `:free` sans vision : à vérifier par un test, puis corriger si besoin. Lignes 62, 74. **S**
9. Affinité de cache après bascule (ligne 31), profils de compte (ligne 70), données personnelles avec somme de contrôle (ligne 50), plusieurs clés d'API de recherche (ligne 73). **S chacun**
10. Fermer la décision § 5 n° 5 : **non** aux comptes d'abonnement multiples (page Anthropic citée § 2). **—**

## 6. Non repris (résumé)

| Ce qui est exclu | Pourquoi |
|---|---|
| Abonnements grand public offerts à d'autres agents (Claude, ChatGPT/Codex, Copilot, Gemini, Antigravity, Grok), comptes d'abonnement multiples, règles `smart` / `pace`, « warm-up » des fenêtres, rappel de fenêtre inutilisée, vidéo Grok | Conditions d'utilisation : Anthropic l'interdit par écrit (§ 2) ; aucune autorisation officielle trouvée pour les autres. |
| Lecture des connexions des agents (fichiers, trousseau), import CC Switch / Claude Code / Codex | Interdit d'« intermédier » des identifiants Claude.ai ; Sklubot ne lit pas l'ordinateur de l'utilisateur. |
| Greffons de fournisseur, intergiciels JavaScript, `param-override`, marché communautaire, greffons d'authentification OpenCode / pi | Code tiers chargé à chaud dans un serveur multi-comptes (A-FAIRE § 4) ; clients non officiels. |
| Crédits de « check-in » réclamés automatiquement, proxy par clé | Contournement de règles des services. |
| Petit modèle local de masquage | Lourd ; dépend de la décision § 5 n° 6. |
| Statistiques d'usage par défaut, liens partenaires | Sklubot n'envoie rien. |
| Mise à jour des agents, WSL, Termux | Logiciel de bureau ; hors sujet. |

## 7. Non vérifié

- **Aucun code magpie exécuté**, aucun test lancé (consigne). Lu : `README.md`, `docs/subsystems/README.md`, les titres et extraits de `providers-accounts.md`, `gateway-routing.md`, `claude-subscription-bridge.md`, `gateway-middleware.md`, `plugin-runtime.md`, `provider-plugins.md`, les en-têtes de `plugins/*` (budget, rotation, groups, redact, warmups) et la liste des paquets `internal/`. **Non lu ligne à ligne** : `internal/gateway` et `internal/provider` (des centaines de fichiers chacun), `internal/masking`, `internal/pii`.
- Conditions d'utilisation : seule la page d'Anthropic a été lue (citée § 2). Pour OpenAI, GitHub, Google et xAI, l'absence d'autorisation est une **absence de preuve trouvée**, pas une lecture de leurs conditions : à confirmer si un jour on veut l'un d'eux.
- Licence de models.dev (ligne 40) : non vérifiée.
- Côté Sklubot, lu dans le code mais **pas essayé en vrai** : la jauge « inconnu ≠ 0 % », le bouton « tout tester » des modèles, le traitement de `<think>` dans le texte, la description d'image pour un modèle sans vision. D'autres agents modifiaient l'arbre pendant l'audit (fichiers mobiles et `docs/release`), sans rapport avec les fichiers cités.
- Lot du 01/12 (préréglages, prix, masquage) : essayé avec de **faux** fournisseurs seulement. Aucun préréglage n'a été appelé avec une vraie clé (adresses et pages de clés lues sur la doc officielle le 30/11/2026, citées dans `server/src/modelpresets.ts`). La relecture des prix xAI n'a pas été faite avec une vraie clé `XAI_API_KEY`. Le masquage ne voit que ce qui part par `llm/index.ts` : les moteurs par abonnement (Claude Code, Codex dans l'ordinateur du bot) n'y passent pas, et les contenus privés du fournisseur (réflexion signée) sont renvoyés tels quels.
