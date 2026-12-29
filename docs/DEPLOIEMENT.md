# Mettre Sklubot en ligne, et l'avoir sur ton téléphone

## 1. Mise en ligne (Coolify ou tout serveur avec Docker)

Il te faut un serveur Linux avec Docker, et un nom de domaine. Compte 2 Go de mémoire par ordinateur de bot
éveillé (4 au maximum par défaut), plus environ 1 Go pour Sklubot lui-même.

**Avec Coolify**

1. Nouveau projet → *Docker Compose* → ce dépôt, branche de ton choix, fichier `docker-compose.coolify.yml`.
2. Dans les variables d'environnement, recopie `.env.coolify.example` et remplis :
   - `SKLUBOT_PUBLIC_URL` : l'adresse publique, par exemple `https://bots.exemple.fr` (exactement celle que tu
     tapes dans le navigateur : les connexions OAuth aux applications reviennent sur
     `<adresse>/api/connectors/oauth/callback`) ;
   - `SKLUBOT_SESSION_SECRET` : le résultat de `openssl rand -hex 32` ;
   - une clé de modèle (`ANTHROPIC_API_KEY`), ou `SKLUBOT_DEMO_MODE=1` pour essayer sans clé ;
   - `SKLUBOT_SETUP_CODE` : un code au hasard (par exemple le résultat de `openssl rand -hex 6`), demandé
     pour créer le premier compte.
3. Associe ton domaine au service `sklubot`, port `3000`. Coolify s'occupe du HTTPS.
4. Déploie. La première fois, la construction de l'image de l'ordinateur des bots prend quelques minutes.
5. Ouvre l'adresse et crée ton compte avec le code `SKLUBOT_SETUP_CODE` : le premier compte créé est le tien,
   les inscriptions se ferment ensuite (le code ne sert plus ensuite).

**Sans Coolify**

```bash
cp .env.coolify.example .env        # puis remplis-le
docker compose -f docker-compose.coolify.yml up -d --build
```

Sklubot écoute alors sur le port 3000 du conteneur ; place un proxy HTTPS (Caddy, Traefik, nginx) devant.

**À savoir**

- Sklubot crée l'ordinateur Linux de chaque bot à travers le service `docker-proxy`, le seul à monter
  `/var/run/docker.sock`. C'est le proxy de Sklubot (`server/src/dockerproxy.ts`, même image que l'application) :
  il lit le contenu de chaque demande et ne laisse créer que des ordinateurs depuis l'image `sklubot-desktop`,
  sans privilège, avec les capacités réduites, sur le réseau des bots, sans dossier de l'hôte ; les autres actions
  ne touchent que les conteneurs étiquetés `sklubot`. Cela reste un accès à Docker : réserve ce serveur à Sklubot.
- L'application tourne sans privilège Linux et sur un système de fichiers en lecture seule (seuls `/data` et
  `/tmp` s'écrivent). Elle envoie une politique de sécurité du contenu (CSP) stricte et limite la taille des
  requêtes (1 Mo pour le JSON, 8 Mo par bloc pour un fichier allant jusqu’à 1 Go, 96 Mo pour l’ancien envoi direct).
- Les ordinateurs des bots sont sur leur propre réseau Docker, `sklubot_bots` (créé par Sklubot, sans trafic entre
  conteneurs). Ils joignent Sklubot par une prise (socket) qui leur est propre, dans `sklubot_data/botlink/`, qui ne
  sert que leurs outils (`/mcp/…`) et le relais d'identifiants (`/egress/…`) : ni le port 3000, ni le courrier, ni le
  proxy Docker, ni la voix, ni les autres ordinateurs. Le port web n'a plus du tout `/mcp/` ni `/egress/`.
- Toutes les données sont dans le volume `sklubot_data` (base, fichiers des bots), plus un volume `sklubot-home-*` par
  ordinateur. **Sauvegarde** : `deploy/backup.sh` en SSH sur le serveur (copie en ligne, archive chiffrée, rotation,
  copie distante), exercice de restauration `deploy/restore-drill.sh`, et une tâche planifiée Coolify en complément :
  voir [SAUVEGARDE.md](SAUVEGARDE.md#coolify).
- Surveillance : `/api/health` (public, rapide) répond `{"ok":true,"status":"ok"|"degraded","code":"…","version":"…","commit":"…","builtAt":"…"}` — `degraded`
  avec un code court (`disk_low`, `docker_unreachable`, `scheduler_stalled`, `queue_stuck`, `backup_old`…) reste en
  HTTP 200 pour que le healthcheck de Coolify ne relance pas le conteneur pour rien ; seuls une base qui n'accepte plus
  d'écriture ou un disque plein donnent `down` (HTTP 503). Le détail (place libre, âge de la dernière sauvegarde et du
  dernier exercice…) est réservé au propriétaire du serveur, connecté : `GET /api/health/deep`. Un moniteur externe
  (Uptime Kuma, etc.) peut surveiller `/api/health` et alerter si `status` n'est pas `ok`.
- **Quelle version tourne** : `version`, `commit` et `builtAt` de `/api/health` (aussi dans Réglages → Docteur). Pour que
  Coolify y mette le commit : *Advanced → Build → Source commit availability* → « Available during build » (sinon
  `"commit":"unknown"`). Vérifier une mise en ligne : `npm run release:check -- https://ton-adresse` et la
  [recette](RECETTE.md).
- Le HTTPS est nécessaire pour le micro (dictée, appel vocal) et pour l'installation sur iPhone.
- **Animations originales en coffre privé** : si elles ne sont pas incluses dans l'image, configure
  `COMPANIONS_R2_BUCKET` (par défaut `sklubot-assets`), `CLOUDFLARE_ACCOUNT_ID` et `CLOUDFLARE_API_TOKEN` dans
  l'environnement d'exécution du service `sklubot`. Les fichiers Compose Coolify et préproduction les transmettent
  uniquement à ce service. Utilise un jeton de lecture limité au bucket existant, jamais une variable de build.
  Un compte ou un jeton vide désactive le secours R2 : la présence du catalogue ne prouve alors pas l'accès aux
  boucles non incluses. La recette doit vérifier leurs véritables réponses `image/webp` et empreintes sur le serveur.
- **Voix du serveur, active par défaut** : les services `whisper` (voix → texte, whisper.cpp, modèle `base`) et `piper`
  (texte → voix, voix françaises et anglaise gratuites, licences CC BY / CC BY-SA, une voix différente par bot :
  [VOIX.md](VOIX.md)) démarrent avec Sklubot, sans profil, sur le
  réseau interne `sklubot_voice` seulement (ni publiés, ni joignables par les ordinateurs des bots) : la dictée et les
  appels marchent sur tous les navigateurs, iPhone compris. Compte ≈ 0,5 à 1,4 Go de RAM de plus selon le nombre de voix utilisées (plafonds
  `WHISPER_MEM_LIMIT` 1 Go, `PIPER_MEM_LIMIT` 1200 Mo). Le premier déploiement télécharge le modèle (142 Mo, service
  `whisper-model`, qui s'arrête ensuite : « Exited (0) » est normal). Dans Coolify, ne donne **pas** de domaine à
  `whisper`, `piper`, `kokoro` ni `whisper-model`. **Kokoro** (voix gratuites de meilleure qualité, ≈ 1 à 1,5 Go de RAM, plafond
  `KOKORO_MEM_LIMIT` 2 Go) tourne aussi par défaut ; `SKLUBOT_KOKORO=0` le met en veille (les bots parlent alors avec Piper). Pour les couper : `SKLUBOT_VOICE_LOCAL=0`, puis redéploie. Détails, licences
  et réglages : [INSTALLATION-VPS.md](INSTALLATION-VPS.md#voix-du-serveur-active-par-défaut-gratuite).
- **E-mails du serveur** (« Mot de passe oublié ? », confirmation d'un changement d'adresse) : à régler par le
  propriétaire dans Réglages → Compte → E-mails du serveur, ou par les variables `SKLUBOT_SMTP_HOST`,
  `SKLUBOT_SMTP_PORT`, `SKLUBOT_SMTP_TLS` (`tls`, `starttls` ou `none`), `SKLUBOT_SMTP_USER`, `SKLUBOT_SMTP_PASS`,
  `SKLUBOT_SMTP_FROM` (elles l'emportent sur la page). Le propriétaire qui a perdu l'accès, sur son téléphone, passe
  aussi par « Mot de passe oublié ? ». Sans e-mails du serveur, seule la commande reste : Coolify → service `sklubot`
  → *Terminal* → `node server/dist/reset-password.js ton@email.fr`. Il n'y a volontairement pas d'autre porte de secours.

### Lancement avec des comptes gratuits : modèles gratuits d'OpenRouter

Décision du propriétaire (30/11/2026) : on lance avec des **comptes gratuits**. Une nouvelle personne commence sur
l'offre « Gratuit » ; ses bots réfléchissent avec les **modèles gratuits d'OpenRouter**, sans rien payer. Pour aller
plus loin, elle se connecte avec son propre compte OpenRouter (gratuit) et, si elle veut, y achète du crédit elle-même.

**1. La clé du serveur.** Dans les variables d'environnement du service `sklubot` (Coolify → *Environment Variables*,
ou `.env`) : `OPENROUTER_API_KEY=sk-or-…`, une clé du compte OpenRouter **de l'opérateur**
(https://openrouter.ai/settings/keys), puis redéploie. Elle ne sert **qu'aux modèles gratuits** : le routeur
`openrouter/free` (qui « ne se replie que sur d'autres modèles gratuits »), ou la liste `FREE_MODELS` si tu en mets
une (uniquement des noms en `:free`, par exemple `google/gemma-4-31b-it:free,nvidia/nemotron-3-ultra-550b-a55b:free` ;
tout autre nom est ignoré). Jamais un modèle payant, même en secours. Elle ne sert qu'aux comptes de l'offre gratuite
qui n'ont pas connecté leur propre OpenRouter (en auto-hébergé sans mode hébergé : à tous les comptes, quand ils n'ont
pas d'autre modèle). Elle n'est jamais montrée ni écrite dans un journal. Code : `server/src/freemodels.ts`.

Le modèle gratuit **sans clé** (Kilo) est **éteint par défaut**, image de production comprise, parce que ce service peut
garder et réutiliser les messages. `SKLUBOT_FREELLMAPI_ENABLED=1` l'allume (Coolify ou `.env`, puis redéploie) ; avec les
fichiers compose du dépôt, c'est ce nom-là qui compte, pas `FREELLMAPI_ENABLED`. Éteint, les clés gratuites Gemini ou
OpenRouter reliées par la carte FreeLLMAPI ne répondent plus non plus : prévois un autre modèle pour ces comptes.

**2. Une seule réserve pour tout le monde.** OpenRouter compte les requêtes gratuites **par compte OpenRouter**, pas par
clé (« créer d'autres comptes ou clés ne change pas les limites ») : tous les comptes Sklubot qui passent par la clé du
serveur se partagent **une seule réserve** : 20 requêtes par minute, et **50 par jour** tant que le compte OpenRouter de
l'opérateur n'a pas acheté 10 crédits, **1 000 par jour** ensuite
(https://openrouter.ai/docs/api-reference/limits). **Achète au moins 10 crédits une fois** sur ce compte
(https://openrouter.ai/settings/credits) : la réserve passe de 50 à 1 000 requêtes par jour (les crédits ne sont pas
dépensés par les modèles gratuits). Pour que ce soit juste :
- chaque compte a **sa part du jour** : `FREE_DAILY_REQUESTS_PER_ACCOUNT` (30 appels au modèle par défaut ; un message
  avec des outils en fait souvent plusieurs ; `0` coupe les modèles gratuits du serveur) ;
- le serveur lit ce qui reste dans la réserve (`GET /api/v1/key`, champ `free_model_daily_requests`) toutes les
  10 minutes (`FREE_POOL_REFRESH_MS`) et s'arrête avant qu'OpenRouter ne refuse ;
- une réponse 429 (trop de requêtes) est réessayée deux fois en attendant de plus en plus (`FREE_RETRIES`,
  `FREE_BACKOFF_MS`).
Quand la part ou la réserve est utilisée, le bot affiche une carte claire : « Ta part gratuite du jour est utilisée.
Reviens demain, ou connecte ton propre compte OpenRouter (gratuit) pour continuer », avec le bouton
« Se connecter avec OpenRouter ». Jamais d'impasse, jamais de modèle payant à la place.

**3. « Se connecter avec OpenRouter ».** Réglages → Modèles (et « Mes comptes IA », l'accueil, la carte de la part
gratuite) : un bouton ouvre la page d'OpenRouter (OAuth PKCE, https://openrouter.ai/docs/guides/overview/auth/oauth) ;
la personne s'y connecte, et OpenRouter donne au serveur une clé **de son propre compte** (étiquette « Sklubot »),
chiffrée sur le serveur, jamais envoyée au navigateur. Ses bots utilisent alors **ses** requêtes gratuites à elle, et
**son** crédit pour les modèles payants si elle en achète. Il faut une adresse **https** dans `PUBLIC_URL` (le retour
se fait sur `PUBLIC_URL/api/openrouter/oauth/callback`). « Se déconnecter » oublie la clé ici et donne le lien de la clé
sur openrouter.ai pour l'annuler aussi là-bas. Code : `server/src/openrouteroauth.ts`.

**4. Confidentialité.** Sur le compte OpenRouter de l'opérateur, Réglages → *Privacy*
(https://openrouter.ai/settings/privacy) : choisis si les fournisseurs qui peuvent garder les données (et entraîner
dessus) sont permis, **séparément pour les modèles gratuits et payants**. Beaucoup de points d'accès gratuits demandent
de l'autoriser : si tu l'interdis, une partie des modèles gratuits peut ne plus répondre. On peut aussi l'imposer par
requête : `FREE_DATA_COLLECTION=deny` (ou `allow`) et `FREE_ZDR=1` (conservation zéro) ajoutent les champs documentés
`provider.data_collection` / `provider.zdr` aux requêtes faites avec la clé du serveur
(https://openrouter.ai/docs/guides/routing/provider-selection.md). Ne l'active qu'après l'essai réel ci-dessous, qui
dit si ça marche. Dis-le dans ta politique de confidentialité : les messages envoyés aux modèles gratuits passent par
OpenRouter et ses fournisseurs.

Chaque compte doit d'abord **donner son accord** : tant qu'il ne l'a pas fait, rien ne part vers un service gratuit
externe (OpenRouter avec la clé du serveur, ou Kilo quand `FREELLMAPI_ENABLED=1`), ni comme secours automatique d'un
autre modèle, ni faute d'autre modèle. Le bot garde le message et affiche une carte : connecter une clé ou un compte,
ou accepter le service gratuit en sachant qu'il peut garder et réutiliser les messages. L'accord se donne service par
service, par son nom : accepter OpenRouter n'ouvre pas Kilo. Il est daté, écrit dans l'activité du compte, et se retire
dans Réglages → Modèles. Les comptes créés avant ce changement doivent eux aussi le donner. Code :
`server/src/freeservice.ts`.

**5. L'essai réel (à faire une fois la clé posée).** `OPENROUTER_API_KEY=sk-or-… node scripts/release/openrouter-free-check.mjs`
liste les modèles gratuits qui savent utiliser des outils, fait un petit tour de bot avec un outil sur `openrouter/free`
et sur 3 modèles `:free`, et écrit PASS/FAIL, la durée et le modèle qui a répondu. Sans clé, il écrit « NO KEY — NOT
RUN » et ne compte **pas** comme réussi.

**Honnêtement** : les modèles gratuits ne sont pas garantis pour toujours (OpenRouter peut les changer ou les retirer),
ils sont partagés et limités, et leur qualité varie (certains se trompent dans l'usage des outils : le serveur répare
les arguments mal formés, et n'envoie pas un tour avec outils à un modèle gratuit qui ne sait pas s'en servir).

### « Mon service » : ton propre service d'IA (facultatif)

Un emplacement pour brancher ton propre service d'IA, s'il parle le format compatible OpenAI (`POST {adresse}/chat/completions`,
et si possible `GET {adresse}/models` pour la liste des modèles).

- **Pour ton compte** : Réglages → Modèles → « Mon service ». Tu tapes l'adresse (https), la clé et le nom des modèles
  (ou « Récupérer la liste des modèles »), puis « Tester la connexion », qui dit « La connexion fonctionne » ou l'erreur
  exacte du service. La clé est chiffrée sur le serveur et n'est jamais renvoyée au navigateur. Une adresse sur un réseau
  privé ou local est refusée (sauf `ALLOW_PRIVATE_FETCH=1`, pour des essais sur la même machine).
- **Pour tous les comptes du serveur** : `MONSERVICE_BASE_URL`, `MONSERVICE_API_KEY` et `MONSERVICE_MODELS` (liste
  séparée par des virgules) dans les variables d'environnement, puis redéploie. Un compte qui a réglé son propre
  « Mon service » utilise le sien.
- Tant que rien n'est réglé, « Mon service » n'apparaît nulle part et aucun bot ne peut s'en servir. Une fois réglé, ses
  modèles s'appellent `monservice:<modèle>` (par exemple dans `DEFAULT_MODEL`) et apparaissent dans le choix du modèle
  de chaque bot. Code : `server/src/monservice.ts`, `server/src/monserviceroutes.ts`.

### Fournisseurs prêts à l'emploi (Réglages → Modèles)

Une tuile par fournisseur compatible OpenAI : « Ajouter » remplit l'adresse, « Créer une clé » ouvre la page de clés du
fournisseur, tu colles la clé puis « Tester ». Chaque adresse est lue sur la documentation officielle (source et date
dans `server/src/modelpresets.ts`, test `server/test/provider-presets.test.ts`) : OpenAI, xAI, Mistral, Groq, Together,
Fireworks, Gemini, Cerebras, Kimi (Moonshot), Z.AI (GLM), SambaNova, NVIDIA Build, Cloudflare, DeepSeek, OpenRouter, Ollama et
LM Studio (en local), et depuis le 09/12/2026 :

| Fournisseur | Adresse | Clé (nom donné par sa doc) | Modèles proposés (tapés à la main, le premier pré-rempli) | Où lu |
|---|---|---|---|---|
| Perplexity | `https://api.perplexity.ai` (sans `/v1`) | `PERPLEXITY_API_KEY`, [console](https://console.perplexity.ai/project/keys) | `sonar`, `sonar-pro`, `sonar-reasoning-pro`, `sonar-deep-research` | [docs.perplexity.ai](https://docs.perplexity.ai/docs/sonar/openai-compatibility) |
| Qwen (Alibaba Model Studio, région Singapour) | `https://dashscope-intl.aliyuncs.com/compatible-mode/v1` | `DASHSCOPE_API_KEY`, [console](https://modelstudio.console.alibabacloud.com/model/settings/api-key) | `qwen-plus`, `qwen-max`, `qwen-flash` | [alibabacloud.com](https://www.alibabacloud.com/help/en/model-studio/compatibility-of-openai-with-dashscope) |
| MiniMax (international) | `https://api.minimax.io/v1` | `MINIMAX_API_KEY`, [console](https://platform.minimax.io/user-center/basic-information/interface-key) | `MiniMax-M4`, `MiniMax-M3.1-Flash`, `MiniMax-M3` | [platform.minimax.io](https://platform.minimax.io/docs/api-reference/text-openai-api) |

**À vérifier** (lu le 09/12/2026, ces fournisseurs changent vite) :

- Aucun des trois ne documente de liste des modèles (`GET /models`) : le nom du modèle se tape, les noms ci-dessus ne sont
  que des suggestions. Vérifie-les sur la page des modèles du fournisseur avant de t'en servir.
- Perplexity annonce la fin du « Sonar Chat Completions » au 27/09/2026 : les appels continuent, reformulés vers son
  « Agent API ». Si un modèle `sonar…` est refusé, regarde sa page des modèles.
- Qwen : Alibaba recommande maintenant une adresse propre à ton espace de travail
  (`https://{WorkspaceId}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1`) ; l'ancienne adresse ci-dessus « reste
  utilisable » selon sa doc. Une clé ne marche que dans sa région (Singapour ici ; Pékin : `dashscope.aliyuncs.com`, à
  taper toi-même). Tu peux remplacer l'adresse après avoir ajouté la tuile.
- MiniMax : pour la Chine, l'adresse est `https://api.minimaxi.com/v1` (à taper toi-même).

### Pages des bots sur leur propre adresse (facultatif, recommandé)

Les pages et les créations de l'atelier que les bots publient (`/p/…`) sont du code écrit par un bot. Elles tournent
déjà dans un bac à sable (sans cookie, sans stockage, sans accès à l'appli). Sur **une autre adresse** que l'appli, une
page ne peut plus rien toucher de l'appli même si un proxy retirait cette protection, et une page publique ne peut plus
imiter l'écran de connexion sous l'adresse de Sklubot. Le cookie de connexion n'y est jamais envoyé (il est lié à
l'adresse exacte de l'appli).

1. Choisis un second nom, par exemple `pages.exemple.fr`, et fais-le pointer vers le même serveur (DNS : même
   enregistrement que `bots.exemple.fr`).
2. Ajoute la variable `SKLUBOT_PAGES_ORIGIN=https://pages.exemple.fr` (Coolify : variables d'environnement ; sans
   Coolify : le fichier `.env`). Elle doit être une adresse sans chemin, différente de `SKLUBOT_PUBLIC_URL` ; sinon
   Sklubot refuse de démarrer et dit pourquoi.
3. Sers ce second nom par le même service :
   - **Coolify** : dans le service `sklubot`, champ *Domains*, mets les deux adresses séparées par une virgule :
     `https://bots.exemple.fr,https://pages.exemple.fr` (port 3000). Coolify fait le HTTPS des deux.
   - **Caddy** (`docker-compose.vps.yml`, `deploy/Caddyfile`) : `SKLUBOT_SITE_ADDRESS="bots.exemple.fr, pages.exemple.fr"`.
     Un même bloc Caddy accepte plusieurs adresses ([adresses de site](https://caddyserver.com/docs/caddyfile/concepts#addresses)) ;
     Caddy garde l'en-tête `Host`, c'est lui qui dit à Sklubot laquelle des deux on visite.
4. Redéploie.

Ce qui change : les liens des pages commencent par `https://pages.exemple.fr/p/…` ; un ancien lien
`https://bots.exemple.fr/p/…` redirige tout seul ; une page privée passe d'abord par l'appli (pour reconnaître son
propriétaire), qui l'envoie à son adresse signée sur `pages.exemple.fr`. Sur `pages.exemple.fr` il n'y a que les pages
et les bibliothèques de Sklubot (`/runtime/…`) : ni l'appli, ni `/api`. Sans la variable, tout reste comme avant.

#### Préproduction Ollobu : domaines et animations privées

Dans le service `sklubot-preprod` (volume `sklubot_preprod_data_v2`, jamais `sklubot_data`), configure
`SKLUBOT_PUBLIC_URL=https://preprod.ollobu.com`. Autorise explicitement l'ancien hôte vérifié avec
`SKLUBOT_HOST_ALLOWLIST` (noms d'hôtes seuls, pas de joker). Conserve les anciennes routes tant que la recette
n'a pas réussi. L'alias ne garantit pas la continuité d'une session ou d'un flux OAuth : les cookies sont liés à
l'hôte ; l'URI Google de préproduction est `https://preprod.ollobu.com/api/auth/google/callback`, avec sa paire
d'identifiants dédiée.

L'origine de pages, facultative, est commandée **uniquement** par `SKLUBOT_PREPROD_PAGES_ORIGIN`, à laisser vide
avant la configuration de son DNS, HTTPS et routage vers ce même service. Utilise un hôte HTTPS distinct de
l'application et de celui des pages de production. Vérifie que seuls `/p/…` et `/runtime/…` répondent sur
cet hôte (l'accueil et `/api/health` doivent renvoyer 404).

Pour le secours R2 des animations, utilise uniquement le compte/bucket des animations vérifiés et un jeton de
lecture limité à ce bucket, distinct de la destination de sauvegarde. Si les ZIP sont sous clés plates, place
le reçu d'intégrité complet produit à partir des originaux vérifiés dans un sous-dossier privé du volume de
cette instance (par exemple `/data/.private/fin03-flat-proof.json`, dossier mode 0700, fichier régulier mode 0600
sans lien symbolique et lisible par l'utilisateur du service). Fournis ce chemin à `COMPANIONS_R2_FLAT_PROOF_FILE`.
Ne mets ni reçu ni jeton dans Git, le build ou les fichiers publics. Le chargeur refuse un reçu absent/invalide
et vérifie les plages de ZIP à l'aide des empreintes des blocs ; l'inventaire des objets seul n'est pas une preuve.

**Adresses signées** (pages privées, aperçus de versions) : elles durent maintenant **2 heures** (au plus 2 h 15 ;
avant : 12 h). Chacune se révoque à part dans Réglages → Pages → *Adresses signées* ; « Nouveau lien » les arrête
toutes.

### Clé de données (facultative, recommandée) et rotation

Les secrets que Sklubot garde dans sa base (coffre, jetons des connexions et des applis, clés de la sauvegarde
automatique, clés des voix, graines de double authentification…) sont scellés en AES-256-GCM. Sans réglage, la clé
est dérivée de `SKLUBOT_SESSION_SECRET` (identifiant `s0`) : rien à faire, tout continue de marcher. Mais alors,
changer `SKLUBOT_SESSION_SECRET` rendrait ces secrets illisibles. Une **clé de données dédiée** sépare les deux.

1. Génère une clé : `openssl rand -base64 32`.
2. Ajoute-la avec un identifiant court de ton choix (lettres, chiffres, `-`, `_`) :
   - VPS : dans `/opt/sklubot/.env`, `SKLUBOT_DATA_KEYS=k1:<la clé>` ;
   - Coolify : variable `SKLUBOT_DATA_KEYS` avec la même valeur ;
   puis redémarre Sklubot. Les **nouveaux** secrets sont scellés avec `k1` ; les anciens restent lisibles (avec
   `SESSION_SECRET`). Une clé mal écrite empêche le démarrage, avec la raison dans le journal.
3. Rechiffre tout de suite les anciens secrets sous `k1` (essai à blanc d'abord, rien n'est modifié) :
   ```bash
   docker compose exec sklubot node server/dist/rotatekey.js --dry-run   # Coolify : « Terminal » du conteneur Sklubot
   docker compose exec sklubot node server/dist/rotatekey.js
   ```
   Le rapport liste chaque emplacement (table et colonne), combien de valeurs étaient sous quelle clé, combien ont
   été rechiffrées, et celles qu'aucune clé n'ouvre (laissées telles quelles). Tout se fait en une seule transaction :
   tout ou rien. Le Cerveau peut rester allumé.

**Changer de clé plus tard (rotation).** Ajoute la nouvelle clé **en tête** et garde l'ancienne derrière :
`SKLUBOT_DATA_KEYS=k2:<nouvelle>,k1:<ancienne>`, redémarre, lance `rotatekey.js` (comme au 3). Quand le rapport dit
« illisibles : 0 », tu peux retirer `k1` : `SKLUBOT_DATA_KEYS=k2:<nouvelle>`. Garde l'ancienne clé avec tes anciennes
sauvegardes : elles en ont encore besoin. Le propriétaire du serveur peut aussi voir l'état sans SSH :
`GET /api/admin/data-key` (essai à blanc) et `POST /api/admin/data-key/rotate` avec `{"dryRun": false}`.

Format : `SKLUBOT_DATA_KEYS="id:clé,id:clé"` (la plus récente d'abord ; clé de 32 octets en base64 ou 64 caractères
hexadécimaux). `DATA_KEY=<clé>` seule marche aussi (identifiant tiré de l'empreinte de la clé). L'identifiant `s0`
est réservé à la clé dérivée de `SESSION_SECRET`. Une valeur scellée commence par `v2:<id>:` ; une valeur sans ce
préfixe date d'avant et s'ouvre avec la clé `s0`. La sauvegarde chiffrée emporte `DATA_KEYS` (docs/SAUVEGARDE.md).

### Un seul serveur par dossier de données

Au démarrage, Sklubot pose un verrou dans son dossier de données (`DATA_DIR/server.lock`). Si un deuxième serveur
est lancé par erreur sur le même dossier (deux conteneurs sur le même volume, un `npm run dev` oublié…), il refuse de
démarrer avec un message clair : « Un autre serveur Sklubot utilise déjà ce dossier de données… », le numéro du
processus et la machine. Arrête l'autre serveur, ou choisis un autre dossier avec `DATA_DIR`.

Après un arrêt brutal (coupure, `kill -9`, conteneur relancé), le verrou laissé derrière est repris tout seul : le
processus n'existe plus (vérifié avec son heure de démarrage sous Linux), ou, sur un disque partagé entre machines,
il ne donne plus signe de vie depuis 1 minute (le serveur réécrit le verrou toutes les 10 s). Rien à faire à la main.
Si un serveur découvre que son verrou a été repris par un autre, il s'arrête : deux serveurs ne tournent jamais
ensemble sur les mêmes données (`server/src/datalock.ts`).

### Comptes : double authentification et sessions

- **Double authentification** (Réglages → Compte) : chacun peut l'activer avec une appli comme Google Authenticator,
  Aegis ou 1Password (codes TOTP, RFC 6238, 6 chiffres, 30 s). Le QR code est dessiné dans la page, la graine est
  scellée avec la clé de données, 10 codes de secours (chacun une fois) sont affichés une seule fois et gardés hachés.
- Elle s'applique à **toutes** les entrées : mot de passe, « Continuer avec Google » (Google prouve qui tu es, pas que
  tu as le téléphone : le code est demandé aussi), lien de connexion imprimé par le serveur, appli mobile, et la
  réinitialisation du mot de passe par e-mail (le nouveau mot de passe est enregistré, mais la connexion demande
  encore le code ou un code de secours : une boîte mail seule ne suffit pas).
- Deuxième étape limitée : 5 minutes, 5 essais par connexion, 10 codes faux par compte par quart d'heure, 30 essais
  par adresse ; un même code ne sert qu'une fois.
- Téléphone **et** codes de secours perdus : le propriétaire du serveur la retire en ligne de commande :
  `docker compose exec sklubot node server/dist/reset-password.js <e-mail> --disable-2fa`.
- **Sessions** : Réglages → Compte → « Se déconnecter de tous les appareils » (celui-ci reste connecté). En mode
  hébergé, un opérateur peut déconnecter un compte partout : `POST /api/admin/customers/<id>/sessions/revoke`
  (inscrit au journal d'administration). Les sessions durent 30 jours ; les sessions expirées, les connexions en
  attente du code et les liens de connexion périmés sont effacés au démarrage puis toutes les heures.

### Mise à jour depuis une version précédente (Coolify)

Rien à faire à la main : redéploie comme d'habitude. Au démarrage, la nouvelle version met la base à jour par
migrations numérotées (`PRAGMA user_version`) après en avoir fait une copie à côté d'elle
(`sklubot.db.pre-vX-to-vY-….bak`, les 3 dernières gardées) ; une base plus récente que le code est refusée sans être
touchée (revenir en arrière = restaurer la sauvegarde d'avant la mise à jour). Au premier usage de chaque ordinateur de bot, Sklubot le
refait sur le nouveau réseau (son dossier personnel — fichiers, connexions, navigateur — et sa bibliothèque sont
gardés ; ce qui avait été installé hors de `/root` est à réinstaller, comme lors d'un changement de dossier d'équipe).
Le réseau `sklubot_bots` est créé tout seul. Si quelque chose ne va pas, `SKLUBOT_BOT_LINK=network` (et
`SKLUBOT_PROXY_NETWORKS=sklubot_bots,sklubot_net`) remet l'ancienne façon le temps de regarder.

### Mise à jour : bac à sable du navigateur des bots (L48, 2026-11-22)

Le navigateur des ordinateurs des bots tourne désormais avec un utilisateur à part et son propre bac à sable
(docs/SECURITE.md, « Navigateur des bots »). Il faut **reconstruire les deux images** : celle de l'ordinateur
(`sklubot-desktop`, qui crée l'utilisateur `browser`) et celle de l'application (qui contient le profil seccomp
`docker/desktop/seccomp-chromium.json`, lu par le serveur et par son proxy Docker).

- **VPS** : `bash deploy/update.sh` (il fait `docker compose -f docker-compose.vps.yml up -d --build`, qui reconstruit
  aussi `desktop-image`). À la main : `docker compose -f docker-compose.vps.yml build desktop-image sklubot docker-proxy`
  puis `docker compose -f docker-compose.vps.yml up -d`.
- **Coolify** : redéploie (le service `desktop-image` est reconstruit avec le reste).
- **Sans Docker Compose** : `npm run computer:build`, puis redémarre le serveur.

Ensuite rien à faire : chaque ordinateur fait avec l'ancienne image est **refait tout seul** la prochaine fois qu'il ne
sert pas (dossier personnel, connexions et bibliothèque gardés ; paquets Debian remis par `sklubot-install`). Tant
qu'il ne l'est pas, il marche comme avant. Réglages → Autorisations → Sécurité dit où on en est : « Bac à sable du
navigateur : actif », ou combien d'ordinateurs sont encore sur l'ancienne image, ou s'il a fallu démarrer un navigateur
sans bac à sable (hôte qui interdit les espaces de noms utilisateur : sur Ubuntu 23.10 ou plus récent, vérifie que
`sysctl kernel.apparmor_restrict_unprivileged_userns` ne bloque pas les conteneurs ; le navigateur reste alors utilisable,
sans bac à sable mais pas en root). Pour vérifier un ordinateur : `docker exec sklubot-<bot> cat /tmp/sklubot-browser-sandbox`
doit répondre `on`.

### Isoler les ordinateurs des bots du serveur (pare-feu de l'hôte)

**Obligatoire dès que des inconnus peuvent avoir un compte** (inscriptions ouvertes ou mode hébergé), recommandé
partout ailleurs. Les ordinateurs des bots sont séparés entre eux par Sklubot, mais leur accès au serveur lui-même et à
son réseau privé se ferme sur la machine : ni Coolify ni Sklubot ne peuvent toucher à son pare-feu, et **un déploiement
Coolify ne le pose donc jamais**. `deploy/install.sh` (VPS sans Coolify) le propose pendant l'installation.

Les règles coupent l'hôte, les adresses internes du fournisseur (`169.254.0.0/16`) et les réseaux privés ; Internet et le
DNS restent ouverts. Sur un réseau privé, le port 53 ne s'ouvre que vers les serveurs DNS de la machine (`/etc/resolv.conf`,
ou ceux de `systemd-resolved`, et le réglage `dns` de Docker), lus quand les règles sont posées. Relance donc la commande
`persist` si ces serveurs changent ; sur une machine déjà protégée, recopie d'abord la dernière version du script. En SSH
sur la machine, une fois :

```bash
# Un dossier qui reste : le service posé par « persist » relit le script à cet endroit à chaque démarrage.
sudo mkdir -p /opt/sklubot-firewall/deploy      # puis copies-y deploy/bots-firewall.sh de ce dépôt
cd /opt/sklubot-firewall
ip link show sklubot-bots                       # l'interface visée par les règles doit exister (réseau sklubot_bots)
sudo bash deploy/bots-firewall.sh persist       # pose les règles et les remet à chaque démarrage (service systemd)
sudo bash deploy/bots-firewall.sh status        # les affiche ;  … off  pour les retirer
```

**Vérifier.** Réglages → **Docteur** (propriétaire du serveur) regarde l'effet depuis un ordinateur de bot allumé :
« Les ordinateurs des bots n'atteignent pas le serveur » si rien ne répond, « Le pare-feu des ordinateurs des bots n'est
pas en place » sinon (critique quand les inscriptions sont ouvertes ou en mode hébergé), « pas vérifié » quand aucun
ordinateur n'est allumé, ou quand un autre pare-feu de la machine empêche de conclure. Ce contrôle ne bloque rien. Il
reste un indice ; la preuve est `status`, sur le serveur.

**Effet de bord** : un programme de l'ordinateur d'un bot qui joignait une machine de ton réseau privé ou de Tailscale
(`100.64.0.0/10`) n'y arrive plus. **En attendant de pouvoir le poser** sur un serveur ouvert :
`SKLUBOT_FREE_COMPUTERS_MAX=0` (pas d'ordinateur pour l'offre Gratuite) ou `SKLUBOT_OPEN_SIGNUP=0`, puis redéploie.

### Taille maximale des envois au niveau du proxy (tâche 13)

L'application refuse déjà elle-même les corps trop gros (`server/src/hardening.ts`, `BODY_LIMITS` : 1 Mio, soit 1 048 576 octets, par défaut,
plus pour les envois de fichiers ; réponse 413). Le proxy peut refuser **avant** que la requête n'atteigne Sklubot.
La valeur du proxy doit être **la plus grande limite de l'application**, sinon des envois légitimes cassent :

| Limite | Valeur | Source |
| --- | --- | --- |
| Plus gros corps accepté par Sklubot | 97 000 000 octets (envoi direct de 96 Mo + 1 Mo d'enveloppe) | `MAX_UPLOAD_BODY`, `server/src/uploadlimits.ts` |
| Fichiers jusqu'à 1 Go | envoyés en blocs de 8 Mo, donc sous la limite | `PART_BYTES`, même fichier |
| Caddy (`docker-compose.vps.yml`) | `request_body { max_size 97MB }` (97 000 000 octets) | `deploy/Caddyfile`, déjà en place |
| Traefik (Coolify) | `buffering.maxRequestBodyBytes=97000000` | à poser à la main, voir ci-dessous |

Le test `server/test/proxy-body-limit.test.ts` vérifie que le Caddyfile, ce tableau et les étiquettes ci-dessous restent égaux à `MAX_UPLOAD_BODY`.
Si cette constante change, change les deux.

**Derrière un tunnel Cloudflare (`cloudflared`), sans Traefik.** Constat du 16 décembre 2026, en lecture seule via
l'API Coolify : sur le serveur SKLUBS, le proxy de Coolify est désactivé et Sklubot est servi par un service
`cloudflared`. Il n'y a donc pas d'étiquettes Traefik à poser ; la limite côté proxy est celle de Cloudflare.
Source : [erreur 413 Cloudflare](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/4xx-client-error/error-413/).

- **Plafond selon l'offre Cloudflare :** 100 Mo en Free et Pro, 200 Mo en Business, jusqu'à 5 Go en Enterprise. Au-delà,
  la réponse est un 413. Les 97 000 000 octets de l'application passent donc sous ce plafond, même en Free.
- **Réglage :** la « Maximum Upload Size » se change dans la page Network de la zone, pour toute la zone et non par nom
  d'hôte. La documentation ne dit pas si les offres Free ou Pro peuvent la baisser.
- **Règle WAF :** une règle de pare-feu sur la taille du corps (`http.request.body.size`) demande l'offre Enterprise.
- **Délai :** Cloudflare coupe une écriture vers l'origine au bout de 30 s, sans réglage possible (erreur 524). Un envoi
  direct de 96 Mo sur une connexion lente peut atteindre ce délai ; les envois par blocs de 8 Mo l'évitent.
- **Non vérifié :** la documentation ne dit pas explicitement que le trafic d'un tunnel suit la même limite, même si un
  nom d'hôte de tunnel est un enregistrement « proxied ». Fais l'essai `curl` ci-dessous sur la préprod pour le prouver.

**Essai réel sur la préprod (16 décembre 2026, 12:10 UTC).** Adresse `https://sklubot-preprod.sklubs.fr`, image
construite à 12:05 UTC. Trois envois fictifs (des zéros), sans compte, en `POST` sur `/api/bots/x/uploads`, depuis
l'extérieur, à travers Cloudflare (en-têtes `server: cloudflare` et `cf-ray` présents) :

| Corps annoncé | Réponse | Qui répond |
| --- | --- | --- |
| 96 000 000 octets | 401 `{"error":"Please sign in."}` | Sklubot : passe la limite de taille, refusé faute de session |
| 98 000 000 octets | 413 `{"error":"Upload or import request too large."}` | Sklubot (`limitBodies`, en-tête `Content-Length`) |
| 101 000 000 octets | 413, même JSON | Sklubot, et non Cloudflare |

- **Conclusion.** La limite qui protège réellement la préprod est celle de l'application (97 000 000 octets). Elle
  répond dès la lecture de l'en-tête, après seulement 23 à 26 Mo transmis. Cloudflare transmet donc la requête sans la
  refuser d'après sa taille annoncée, même au-delà de 100 Mo. Le pare-feu applicatif tient : rien à régler côté proxy.
- **Non testé.** Un envoi sans `Content-Length` (encodage « chunked ») au-delà de 100 Mo. C'est le seul cas où
  Cloudflare pourrait couper avant l'application ; il n'a pas été essayé.

**Coolify passe par Traefik, pas par Caddy.** (cas d'un serveur où le proxy de Coolify est actif) Traefik n'a qu'un moyen de limiter la taille : le middleware
« buffering » ([documentation Traefik v3](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/buffering/)).
Deux pièges, relevés dans cette documentation :

1. **Ne pas mettre 30 Mo** (valeur citée ici auparavant) : les envois directs de 96 Mo seraient refusés par le proxy.
2. **Toujours mettre `disableResponseBuffer=true`.** Par défaut ce middleware met aussi **toute la réponse** en tampon
   avant de la transmettre, ce qui « est incompatible avec les réponses en flux comme les Server-Sent Events ». Sklubot
   en sert (par exemple l'API compatible OpenAI, `server/src/botopenai.ts`). Avec ce réglage, la limite sur les envois
   reste appliquée. Les WebSockets ne sont pas touchés.
3. **Vérifier d'abord la version de Traefik de Coolify.** L'option `disableResponseBuffer` n'existe que dans les
   versions récentes de Traefik v3, et la version minimale n'a pas été établie ici. Sur une version qui ne la connaît
   pas, l'étiquette peut rendre le middleware invalide, et avec lui le routeur, ce qui couperait le service. Fais
   l'essai d'abord sur la préprod, et compare avec la page de documentation de la version installée.

Étiquettes à ajouter au service `sklubot` (le nom `sklubot-body` est libre) :

```yaml
labels:
  - traefik.http.middlewares.sklubot-body.buffering.maxRequestBodyBytes=97000000
  - traefik.http.middlewares.sklubot-body.buffering.disableResponseBuffer=true
  - traefik.http.routers.<routeur>.middlewares=sklubot-body
```

- `<routeur>` est le nom du routeur que Coolify a généré pour ce service : il se lit dans les étiquettes affichées par
  Coolify pour le service. Si Coolify place déjà des middlewares sur ce routeur, garde-les et ajoute
  `sklubot-body` à la liste, séparé par une virgule. Ces points dépendent de la version de Coolify et **n'ont pas été
  vérifiés** sur la production.
- Au-delà de `memRequestBodyBytes` (1 Mo par défaut), Traefik écrit le corps sur son disque le temps de le lire.
- Un envoi trop gros reçoit alors un **413** de Traefik, sans être transmis à Sklubot.

Vérification après réglage (préprod, avec un fichier fictif) :

```bash
head -c 98000000 /dev/zero > /tmp/trop-gros.bin
curl -s -i -X POST --data-binary @/tmp/trop-gros.bin https://<préprod>/api/bots/x/uploads | head -n 20
```

Les deux couches répondent `413` ; c'est le corps qui dit laquelle a refusé. S'il contient le JSON de l'application
(`"Upload or import request too large."`), Traefik a laissé passer et le réglage n'est pas actif. Sinon, c'est Traefik
qui a refusé. Ensuite, vérifie qu'une conversation affiche toujours ses réponses au fil de l'eau.

### Mémoire : limites par conteneur, échange et arrêt préventif (L95)

- Chaque service qui tourne en continu a un plafond de mémoire dans `docker-compose.vps.yml` et `docker-compose.coolify.yml` : Sklubot `SKLUBOT_MEM_LIMIT` (3 Go par défaut), le proxy Docker `SKLUBOT_PROXY_MEM_LIMIT` (192 Mo), Caddy `CADDY_MEM_LIMIT` (256 Mo), les voix comme avant (`WHISPER_MEM_LIMIT`, `PIPER_MEM_LIMIT`, `KOKORO_MEM_LIMIT`). Les ordinateurs des bots ont le leur (`DESKTOP_MEMORY`, 2 Go, sans swap en plus). Le plafond ne gêne pas un usage normal : il empêche seulement un service d'emporter toute la machine. À changer dans `.env` (ou les variables de Coolify).
- Sur un VPS installé avec `deploy/install.sh`, le fichier d'échange et **earlyoom** sont posés tout seuls (`deploy/memory-guard.sh`, voir INSTALLATION-VPS.md). **Sous Coolify** ou sur un serveur installé autrement, fais-le une fois : `sudo bash deploy/memory-guard.sh` (fichier d'échange de 2 à 4 Go s'il n'y en a pas, `vm.swappiness=10`, earlyoom qui arrête d'abord les navigateurs des bots, jamais en priorité Sklubot, Caddy, SSH ni Docker). Vérifie avec `free -h` et `journalctl -u earlyoom`.
- Chrome en root : le navigateur des bots ne tourne jamais en root (`open-browser.sh` le lance sous un compte à part, avec son propre bac à sable) ; s'il refuse de démarrer, `docker/desktop/open-browser.sh` le relance sans bac à sable et Réglages → Sécurité le dit (L48).
- Pas fait ici : un plafond « heures d'ordinateur » séparé, l'arrêt automatique des conteneurs sans bot (voir A-FAIRE L95).

### Serveur figé : il est relancé tout seul

Docker relance un conteneur qui s'est arrêté, pas un conteneur « unhealthy ». Un gardien surveille donc le serveur de l'intérieur (`server/src/freezeguard.ts`) : s'il ne répond plus du tout pendant `SKLUBOT_FREEZE_RESTART_SEC` secondes (180 par défaut, `0` : jamais ; un nombre sous 5, comme `1` pour « allumé », vaut 180), il l'arrête et Docker le relance ; le journal le dit (`[freeze guard]`). Un serveur seulement chargé, qui démarre, met à jour ses données, attend en mode sûr ou s'arrête proprement n'est jamais touché. Il lui faut `init: true` sur le service (déjà dans les fichiers Compose d'ici ; avec `docker run` : `--init`) : sans cela, ou sans délai réglé, le journal dit au démarrage que le gardien est éteint. Les conversations coupées par l'arrêt ne reprennent qu'une fois le gardien en place.

### Mises à jour automatiques (option, éteinte par défaut — L168)

Pour un Sklubot installé chez toi (VPS) seulement. `deploy/auto-update.sh` ne fait **rien** tant que tu ne l'as pas allumé, et n'installe que des versions **signées** :

1. Mets dans `.env` : `SKLUBOT_AUTO_UPDATE=1` et, si tu veux, `SKLUBOT_UPDATE_WINDOW=03:00-05:00` (le créneau calme, heure du serveur).
2. Dis qui a le droit de signer une version : le fichier `deploy/allowed_signers` (format « allowed signers » de `ssh-keygen`), ou bien `SKLUBOT_UPDATE_GNUPGHOME=<dossier>`, un trousseau GnuPG qui ne contient que les clés publiques autorisées. Sans signataire : rien n'est installé.
3. Installe le minuteur : `sudo bash deploy/auto-update.sh install` (essai toutes les heures, rien hors du créneau). `bash deploy/auto-update.sh status` dit ce qui s'est passé ; `sudo bash deploy/auto-update.sh remove` l'enlève.

À chaque essai : la plus récente étiquette `v*` **signée par un signataire autorisé** (`git verify-tag`) et plus récente que la version qui tourne (jamais de retour en arrière par ce chemin) → **sauvegarde complète d'abord** (`deploy/backup.sh` ; si elle échoue, rien ne change) → passage à cette version, reconstruction → vérification de santé (`/api/health`, 6 essais sur 3 minutes) → si la santé ne répond pas : **retour automatique** à la version d'avant ; si elle ne répond toujours pas, la sauvegarde faite juste avant est remise (`deploy/restore.sh`). Journal : `/var/log/sklubot-auto-update.log`, état : `auto-update-status.json`.

**Depuis l'interface** (29/11/2026) : Réglages → Compte → « Mise à jour du serveur » (propriétaire seulement) montre la version en service, la branche `main` et le dernier essai (le script copie son état dans le dossier de données de l'appli). Quand le script est installé et allumé, « Mettre à jour maintenant » dépose une demande ; un petit minuteur (`sklubot-update-request.timer`, toutes les 2 minutes, installé par `auto-update.sh install`) la voit et fait **un** essai tout de suite, hors du créneau, avec les mêmes garanties (version signée, sauvegarde, santé, retour arrière). Sinon la page affiche les commandes. En mode hébergé, c'est l'opérateur qui met à jour.

**Mode hébergé** (`SKLUBOT_HOSTED_MODE=1`) : jamais de mise à jour sans l'opérateur. Le script dit seulement « version disponible » ; l'opérateur l'applique lui-même avec `deploy/update.sh`. Sous Coolify, les mises à jour restent celles de Coolify (ce script ne s'en occupe pas).

### Ordinateurs partagés entre les bots

Dans les réglages d'un bot (section Ordinateur), « Ordinateur : le sien / partagé ». Les bots réglés sur
« partagé » utilisent les ordinateurs partagés du compte (un au départ, jusqu'à `SKLUBOT_MAX_SHARED_COMPUTERS`,
3 par défaut, ajoutés dans Réglages → Ordinateur) : mêmes fichiers personnels, même navigateur, mêmes connexions
Claude / ChatGPT. Un seul bot à la fois s'en sert ; un autre attend qu'il se libère (puis un message clair « occupé »).
Chaque bot garde sa bibliothèque à `~/files` (toutes celles des bots partageant l'ordinateur y sont montées sous
`~/libraries/`, donc lisibles entre eux). Un ordinateur partagé n'appartient qu'à un compte.

### Un ordinateur éveillé par compte

| Variable | Défaut | Effet |
|---|---|---|
| `SKLUBOT_MAX_DESKTOPS` | 4 | ordinateurs de bots éveillés en même temps sur tout le serveur |
| `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT` | 1 | ordinateurs éveillés en même temps par compte, en plus de la limite du serveur ; des bots qui partagent un ordinateur comptent pour un |
| `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT_OPERATOR` | = `SKLUBOT_MAX_DESKTOPS` | la même chose pour le compte propriétaire et les opérateurs (exemptés par défaut ; `1` pour les traiter comme les autres) |

Quand un deuxième bot d'un compte a besoin d'un ordinateur : celui du compte s'endort s'il est inactif (dossier
personnel gardé) ; s'il travaille, le bot attend son tour (`COMPUTER_WAIT_SEC`), dit lequel s'en sert, puis affiche une
carte (attendre : il repart tout seul dès que c'est libre ; arrêter l'autre tâche ; continuer plus tard). En mode
hébergé, la limite « ordinateurs éveillés » de l'offre s'applique aussi : la plus stricte des deux l'emporte (une offre
qui en permet 3 n'en donne donc qu'un tant que `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT=1`). Décision « 1 pour tous » : une
offre ne donne de toute façon jamais plus d'**1 ordinateur allumé à la fois** à un client (le champ de l'offre est
plafonné à 1 ; 0 = sans ordinateur).

**Les clients d'abord sur les ordinateurs en plus du propriétaire.** Le propriétaire et les opérateurs peuvent garder
jusqu'à `SKLUBOT_MAX_DESKTOPS_PER_ACCOUNT_OPERATOR` ordinateurs, mais quand `SKLUBOT_MAX_DESKTOPS` est atteint et qu'un
client a besoin du sien : un ordinateur **inactif** du propriétaire s'endort tout de suite pour lui (dossier personnel
gardé) ; s'ils **travaillent** tous, rien n'est interrompu : le client passe premier dans la file (avant la demande
suivante du propriétaire) et reçoit le 2ᵉ…Nᵉ ordinateur du propriétaire dès que sa tâche se termine ; passé
`COMPUTER_WAIT_SEC`, sa carte dit qu'un ordinateur lui sera prêté et repart toute seule. Le propriétaire garde toujours
au moins un ordinateur et voit dans la discussion du bot concerné une ligne courte « Un de tes ordinateurs a été prêté
à un client… » (aucune donnée du client).

## Métriques pour un outil de surveillance (L184)

`GET /api/metrics` donne les chiffres du serveur au format Prometheus (bots, groupes, applis, messages, jetons, coût
estimé, accords en attente, passages des routines) : des nombres seulement, aucun nom ni texte. Fermé par défaut :
mets `METRICS_TOKEN` (32 caractères ou plus) dans l'environnement du serveur, et fais lire la page avec l'en-tête
`Authorization: Bearer <METRICS_TOKEN>`. Les chiffres de ton compte sont aussi dans Réglages → Usage → « Métriques ».

## Télécharger les applications : la page `/telecharger`

Ton serveur a une page publique **Télécharger Sklubot** : `https://ton-adresse/telecharger` (lien en bas de la page de
connexion et dans **Réglages › Général › Applications Sklubot**). Elle repère le système du visiteur pour mettre le bon
bouton en avant et liste :

- l'**application Android** : l'appli native (`mobile/`, variante standard `sklubot-android-<version>.apk`) dès qu'une
  version GitHub la contient ; sinon l'appli web à installer sur l'écran d'accueil. L'ancien lien `/download/sklubot.apk`
  renvoie (redirection 302) vers l'appli native quand elle existe, sinon vers `/telecharger` (`server/src/apkdownload.ts`).
  L'ancienne « appli web Android » (`android/`) a été retirée le 17/12/2026 ;
- l'**application pour ordinateur** Windows, macOS, Linux (avec le Relais intégré) : les fichiers déposés dans
  `web/public/download/` sous le nom `Sklubot-<version>-<os>.<ext>` (par exemple `Sklubot-1.0.0-linux.AppImage`,
  `Sklubot-1.0.0-win.exe`, `Sklubot-1.0.0-mac.dmg`), la version la plus récente de chaque type ; à défaut, un lien vers la
  [page des versions GitHub](https://github.com/smokersklubs-dot/grok-sklubs/releases) ;
- les étapes pour l'**iPhone et l'iPad** (écran d'accueil, pas d'application native).

La liste vient de `GET /api/downloads` (public, aucune donnée personnelle) ; rien n'est inventé : une plateforme sans fichier le dit, et la commande d'installation Linux en une ligne n'apparaît que si le serveur en déclare une (`install`). La page suit la DA de la page d'accueil (`web/src/components/DownloadPage.tsx`, sections dans `web/src/components/download/`, styles `lx-*.css`, `download.css`, `dlx.css`). Les mêmes fichiers d'ordinateur sont aussi
proposés dans **Réglages › Ordinateurs** pour installer le Relais.

Les fichiers pour ordinateur pèsent 100 à 160 Mo : GitHub refuse tout fichier de plus de 100 Mo dans un dépôt, donc
**ne les commite pas** (`.gitignore` les exclut). Deux façons de les servir :

1. les attacher à une Release GitHub (workflow `.github/workflows/desktop.yml`, tag `desktop-vX.Y.Z`) : la page
   `/telecharger` renvoie alors vers GitHub ;
2. les copier sur le serveur, dans le dossier servi : avec Docker, `docker cp Sklubot-1.0.0-linux.AppImage
   <conteneur>:/app/web/dist/download/` (dossier `web/dist/download/` de l'image ; à refaire après chaque mise à jour de
   l'image), ou les déposer dans `web/public/download/` avant de construire l'image.

## Sklubot sur ordinateur (Windows, macOS, Linux)

L'application **Sklubot** pour ordinateur (dossier `companion/`) affiche ton Sklubot dans sa propre fenêtre, avec
notifications, icône dans la barre et nombre de non-lus, et contient le **Relais** (tes bots pilotent ton ordinateur,
avec ton accord). Au premier lancement, elle demande l'adresse du serveur (`https://…` obligatoire). Rien à configurer
côté serveur : elle passe par la même adresse que le navigateur. Installation, premier lancement sous Windows
(SmartScreen) et macOS (Gatekeeper) : [`companion/LISEZMOI.md`](../companion/LISEZMOI.md).

### Ce que la CI construit et vérifie (`.github/workflows/desktop.yml`)

Déclenché par un tag `desktop-vX.Y.Z` (qui doit être égal à `version` dans `companion/package.json`) ou à la main.

| Étape | Bloquante ? | Ce qu'elle prouve |
|---|---|---|
| `test-linux` : types, tests unitaires, bout en bout sous écran virtuel (Xvfb) en mode dev **et** sur l'appli empaquetée | oui | le Relais, l'appairage, les accords, les fichiers et la fenêtre marchent sous Linux |
| `build` Linux (`.AppImage`, `.deb`), Windows (`.exe` NSIS, `.zip`), macOS (`.dmg`, `.zip`, universel Intel + Apple Silicon) | oui, les 3 | chaque paquet se construit sur son propre système |
| Essai de démarrage de l'appli empaquetée sur chaque système (`companion/test/smoke-start.js`) | oui, les 3 | l'exécutable se lance, Chromium prépare son profil, l'appli tourne encore 15 s plus tard sans plantage de page (sous Linux, lancée avec `--no-sandbox` comme les tests de bout en bout : le dossier non installé n'a pas l'aide `chrome-sandbox` que le `.deb` installe) |
| `release` : Release GitHub avec les fichiers et `SHA256SUMS.txt` | — | n'a lieu **que si les 3 constructions et leurs essais réussissent** : jamais de version publiée avec un système manquant |

Ce que la CI ne prouve pas sous Windows et macOS : l'appairage, le Relais et l'aspect de la fenêtre (ils ne sont testés
de bout en bout que sous Linux) ; à vérifier à la main ([RECETTE.md](RECETTE.md)).

**Signature : les fichiers publiés ne sont pas signés** tant que les secrets ci-dessous ne sont pas créés (état au
30/11/2026, aucun n'existe). Conséquence : SmartScreen (Windows) et Gatekeeper (macOS) avertissent au premier lancement
([`companion/LISEZMOI.md`](../companion/LISEZMOI.md) explique quoi faire) ; sous macOS, l'appli n'est pas notarisée
(electron-builder saute la notarisation sans identifiants Apple, sans échouer).

**Mises à jour : pas d'installation automatique.** L'appli regarde, 15 s après son démarrage puis via le menu, s'il
existe une version plus récente parmi les Releases `desktop-v*` de GitHub et propose un lien de téléchargement ;
l'utilisateur installe lui-même la nouvelle version. (Pas d'electron-updater, `"publish": []` dans
`companion/package.json`.)

**Action du propriétaire pour signer** (facultatif ; secrets du dépôt, Settings → Secrets and variables → Actions) :

- macOS : `CSC_LINK` (certificat « Developer ID Application » `.p12` en base64), `CSC_KEY_PASSWORD`, et pour la
  notarisation `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
  ([electron-builder](https://www.electron.build/docs/notarization)) ;
- Windows : `WIN_CSC_LINK` (certificat `.pfx` en base64), `WIN_CSC_KEY_PASSWORD`
  ([electron-builder](https://www.electron.build/docs/code-signing)).

## 2. iPhone et iPad

1. Ouvre l'adresse de ton Sklubot dans **Safari**.
2. Touche **Partager**, puis **Sur l'écran d'accueil**.
3. Sklubot apparaît comme une application et s'ouvre en plein écran.

## 3. Android

Le test automatique sur téléphone virtuel (`.github/workflows/android.yml`) tourne en mode démo, sans son et avec la
clé de débogage : micro, voix, notifications et l'APK signé se vérifient à la main ([RECETTE.md](RECETTE.md#limites-du-test-android-githubworkflowsandroidyml)).

L'appli Android est **l'appli native** (`mobile/`, celle que la CI teste : dictée, appel vocal ; contrôle du téléphone
dans la variante « complet », voir `mobile/README.md`). Elle est proposée dès qu'une version GitHub contient sa
variante standard (`sklubot-android-<version>.apk`) ; sinon `/telecharger` propose l'appli web à installer sur l'écran
d'accueil. L'ancienne « appli web Android » (`android/`, une fenêtre sur Sklubot, paquet `fr.sklubot.android`) a été
retirée le 17/12/2026 ; ceux qui l'ont encore peuvent la désinstaller et installer l'appli native.

1. Sur le téléphone, ouvre Sklubot dans le navigateur → **Réglages → Général → Sur ton téléphone →
   Télécharger l'APK** : la page `https://ton-adresse/telecharger` s'ouvre et propose le bon fichier (l'ancien lien
   `https://ton-adresse/download/sklubot.apk` y renvoie).
2. Ouvre le fichier et autorise l'installation depuis cette source.
3. Au premier lancement, saisis l'adresse de ton Sklubot.

### Laisser tes bots utiliser ton téléphone (facultatif)

L'application Android, dans sa variante « complet » (`fr.sklubot.app.complet`, `mobile/README.md`), peut aussi relier **ton téléphone** à Sklubot, comme un ordinateur avec Sklubot Relais : tes bots
peuvent alors le regarder et s'en servir pour toi, avec ton accord sur le téléphone.

1. Installe la variante « complet », puis ouvre-la une fois pour choisir ton serveur. **Le relais exige
   une adresse en `https`.**
2. Appui long sur l'icône → **Contrôle du téléphone** (ou dans Sklubot : Réglages → Ordinateurs → **Relier ce téléphone**).
3. **Active le service d'accessibilité** : bouton « Ouvrir les réglages d'accessibilité », choisis « Sklubot — contrôle du
   téléphone » et active-le. Sur Android 13 et plus récent, si l'interrupteur est grisé (« Paramètre restreint ») :
   infos de l'appli → ⋮ en haut à droite → **Autoriser les paramètres restreints**, puis recommence (c'est normal pour une
   appli installée depuis un fichier).
4. Autorise les notifications (Android 13+) : le bouton **Stop** est dans la notification.
5. Touche **Allumer le relais** : un code de 8 caractères s'affiche. Tape-le dans Sklubot → Réglages → **Ordinateurs**.
   Le téléphone apparaît dans la liste (« Téléphone · Android »).
6. Facultatif : **Choisir les applis bloquées** (tes applis de banque, de paiement…). Android ne peut pas savoir
   lesquelles c'est : coche-les toi-même.

**Ce que les bots peuvent faire** : captures d'écran (Android 11 ou plus récent), lire le texte à l'écran, appuyer,
appuyer longuement, glisser et faire défiler, écrire dans le champ où tu es, Retour, Accueil, Applis récentes,
notifications, ouvrir une appli ou une adresse web.

**Ce qu'ils ne peuvent pas faire** : lancer des commandes, agir sans ton « oui » sur le téléphone (Autoriser cette fois /
Toujours autoriser ce bot / Refuser ; sans réponse en 60 s, c'est refusé), voir ou toucher les applis que tu as bloquées,
agir sur l'écran de verrouillage, appuyer ou écrire dans Sklubot lui-même, changer les réglages du relais. Pas de vue en
direct : Sklubot montre la dernière capture prise par un bot.

**Stop à tout moment** : le bandeau rouge en haut de l'écran, la notification, ou la vignette « Stop Sklubot » des réglages
rapides (à ajouter une fois en modifiant les réglages rapides). Stop verrouille le relais jusqu'à ce que tu touches
« Réautoriser le contrôle » dans l'appli. L'appli garde un journal de ce que les bots ont fait.

Il faut Android 7 au minimum pour l'application, **Android 11** pour que les bots voient l'écran. Le relais tourne dans un
service de premier plan (notification permanente) tant que tu le laisses allumé ; « Éteindre le relais » le coupe.

**iPhone : impossible.** iOS n'autorise aucune application à voir l'écran ni à appuyer à ta place dans les autres
applications.

### Recompiler l'APK

L'APK se construit depuis `mobile/` (Expo) : étapes et signature dans `mobile/README.md`, ou par le workflow
`.github/workflows/android.yml` ci-dessous.

### Publier l'appli Android depuis GitHub (action du propriétaire)

Le workflow `.github/workflows/android.yml` a deux tâches :

- `emulator` (à chaque changement de `mobile/` ou `server/`) : APK signé avec la **clé de débogage**, installé sur un
  téléphone virtuel, en mode démo. Il sert à vérifier, **pas à distribuer**.
- `release` : APK « complet » et AAB « store » **signés avec ta vraie clé**, après que `emulator` a réussi. Il ne tourne
  que sur un tag `android-vX.Y.Z` (égal à `VERSION` dans `mobile/app.config.ts`) ou à la main (Actions → android → Run
  workflow → cocher « release »). **Sans les secrets, il échoue avec un message qui les nomme** : il ne retombe jamais
  sur la clé de débogage et ne saute jamais en silence. Les fichiers signés sont dans l'artefact `android-release`.

Aujourd'hui (30/11/2026) ces secrets n'existent pas : aucune version signée n'est produite par GitHub. Pour l'activer :

1. **Reprends la clé existante** `sklubot-release.jks` (celle de `mobile/keystore.properties` sur ta machine) : c'est
   elle qui permet aux téléphones déjà équipés de recevoir la mise à jour. N'en crée une nouvelle que si l'appli n'a
   jamais été distribuée ; par exemple
   `keytool -genkeypair -v -storetype PKCS12 -keystore sklubot-release.jks -alias sklubot -keyalg RSA -keysize 2048 -validity 10000`
   ([React Native, « Generating an upload key »](https://reactnative.dev/docs/signed-apk-android#generating-an-upload-key)).
2. Crée les 4 secrets du dépôt (Settings → Secrets and variables → Actions → New repository secret), par exemple avec
   `gh` ([gh secret set](https://cli.github.com/manual/gh_secret_set)) :

   ```bash
   base64 -w0 sklubot-release.jks | gh secret set ANDROID_KEYSTORE_BASE64   # macOS : base64 -i sklubot-release.jks | …
   gh secret set ANDROID_KEYSTORE_PASSWORD     # demande la valeur (storePassword)
   gh secret set ANDROID_KEY_ALIAS             # keyAlias, par exemple sklubot
   gh secret set ANDROID_KEY_PASSWORD          # keyPassword
   ```

   (Fichier binaire en base64 : [documentation GitHub](https://docs.github.com/en/actions/security-for-github-actions/security-guides/using-secrets-in-github-actions#storing-base64-binary-blobs-as-secrets).)
3. Lance un essai à la main (Run workflow, « release » coché), puis vérifie l'empreinte du certificat dans
   `apksigner.txt` de l'artefact : elle doit être celle de ta clé.
4. Pour une version : augmente `VERSION` et `VERSION_CODE` dans `mobile/app.config.ts`, commite, puis
   `git tag android-v1.2.0 && git push --tags`.

Autre voie possible, non branchée ici : les profils EAS de `mobile/eas.json` (construction sur les serveurs d'Expo,
compte Expo et `EXPO_TOKEN` nécessaires, voir [BOUTIQUES.md](BOUTIQUES.md)).

## Protection de la branche main (action du propriétaire)

État lu le 30/11/2026 (`gh api repos/smokersklubs-dot/grok-sklubs/branches/main/protection`) : **« Branch not
protected »**, aucune règle (ruleset) non plus. Une CI rouge n'empêche donc pas aujourd'hui de fusionner dans `main`.

À régler dans Settings → Branches → Add branch protection rule → `main` :

- **Require a pull request before merging** ;
- **Require status checks to pass before merging**, avec **Require branches to be up to date before merging**, et ces
  vérifications obligatoires (nom de la tâche, affiché « workflow / tâche » dans GitHub) :

  | Vérification à exiger | Workflow | Ce qu'elle couvre |
  |---|---|---|
  | `server` | `ci` | types, contrôles des docs et des langues, constructions, tests web avec navigateur, tests serveur avec Docker |
  | `web-browser` | `ci` | galerie à 4 largeurs et audit d'accessibilité |
  | `mobile` | `ci` | types et tests de l'appli mobile |

- **Ne mets pas `emulator` (workflow `android`) en vérification obligatoire** tant qu'il garde son filtre `paths` : une
  PR qui ne touche ni `mobile/` ni `server/` ne le lance pas, et une vérification obligatoire non lancée reste « en
  attente » et bloque la fusion ([documentation GitHub](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-protected-branches/troubleshooting-required-status-checks#handling-skipped-but-required-checks)).
  Il reste visible et rouge sur les PR concernées. Les tâches `release` (android) et `test-linux`, `build`, `release`
  (desktop) ne tournent que sur un tag ou à la main : elles ne doivent pas être obligatoires non plus.

La même règle en une commande, par l'API REST
([Update branch protection](https://docs.github.com/en/rest/branches/branch-protection#update-branch-protection) ;
`app_id` omis : GitHub retient l'appli qui a fourni ces vérifications, ici GitHub Actions) :

```bash
gh api -X PUT repos/smokersklubs-dot/grok-sklubs/branches/main/protection --input - <<'JSON'
{
  "required_status_checks": {
    "strict": true,
    "checks": [{ "context": "server" }, { "context": "web-browser" }, { "context": "mobile" }]
  },
  "enforce_admins": false,
  "required_pull_request_reviews": { "required_approving_review_count": 0 },
  "restrictions": null
}
JSON
```

`"enforce_admins": true` applique aussi la règle à toi (administrateur) : plus sûr, mais tu ne pourras plus pousser
directement sur `main`.

## Un abonnement ChatGPT pour les bots du propriétaire

Sur une installation personnelle avec `BOT_LINK=socket`, le propriétaire peut autoriser son propre forfait une fois. Sous le répertoire de données du serveur, créer `personal-chatgpt` avec les droits `0700`. Dans ce répertoire, le fichier `owner` doit contenir l’identifiant du compte Sklubot du propriétaire, sur une seule ligne. Le serveur lit ce réglage à la demande.

Dans **Réglages → Modèles → ChatGPT pour mes bots**, choisir **Continuer avec ChatGPT**. Le bureau Linux choisi affiche la demande d’OpenAI. Le propriétaire vérifie le compte et les permissions. Après autorisation, les bots configurés avec un modèle ChatGPT utilisent le forfait personnel. Chacun conserve sa bibliothèque, son historique et son bureau. Le bouton **Déconnecter l’abonnement partagé** révoque cet accès.

Le serveur conserve l’autorisation de cette installation dans son répertoire privé. Chaque bot n’accède qu’au service de génération, sur son propre socket et pendant son tour. Une installation destinée à des clients doit appliquer les conditions du fournisseur avant de proposer l’intégration à ces clients. Les abonnements Claude utilisent le client officiel Claude Code sur le bureau du bot. [Parcours OpenAI pour les installations personnelles](https://developers.openai.com/siwc/token-sharing-open-source) · [Conditions de Claude Code](https://code.claude.com/docs/en/legal-and-compliance)
