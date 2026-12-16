# Social Studio — connecter et publier sur les réseaux

Le Social Studio (`?view=social`) planifie, rédige, fait valider et publie des publications sur les réseaux, **en natif** :
chaque réseau a son module, écrit à partir de sa documentation officielle et appelant **son API officielle** (aucune
extraction de page, aucun client non officiel, aucun code de Postiz ni de n8n). Ce guide dit, réseau par réseau, ce que
le propriétaire doit créer chez le réseau (une « appli développeur », un jeton, un mot de passe d’application…) et où le
saisir dans Sklubot.

Code : `server/src/social-*.ts` (un fichier par famille de réseaux), `web/src/components/SocialStudio.tsx` et
`web/src/components/social/`. Tests : `server/test/social-providers.test.ts`, `social-studio.test.ts`, `social-text.test.ts`, `social-local-policy.test.ts`.

Pour les autres parties de Sklubot : les agents ont les outils `social_status`, `social_draft_create`,
`social_draft_revise`, `social_schedule_propose` et `social_request_approval` (`server/src/social-agent-tools.ts`) ; le
Workflow Studio (nœud « Brouillon social ») appelle `createSocialDraft(ownerId, contenu, "workflow:<id>")` de
`server/src/social-service.ts`. Les deux ne font que des brouillons et des demandes de validation.

## Mode local par défaut : `SOCIAL_REMOTE_NETWORKS`

Sur `main`, la publication vers les réseaux est **fermée par défaut** (`server/src/social-local-policy.ts`, décision du
propriétaire). Tant que la variable d’environnement `SOCIAL_REMOTE_NETWORKS` est vide :

- seuls les brouillons, campagnes, la bibliothèque de médias et le journal locaux fonctionnent ; le Studio affiche
  « Mode local » ;
- la connexion des comptes, les clés d’appli, les adresses de médias externes, la validation (« Valider et programmer »
  comme « Refuser »), la publication et les outils sociaux des agents sont désactivés ; le serveur refuse ces routes
  (`403`, code `social_local_only`) ;
- aucun appel n’est fait à un réseau.

Pour ouvrir des réseaux, le serveur doit lister ceux qui sont autorisés, séparés par des virgules, avec leur identifiant
ci-dessous (par exemple `SOCIAL_REMOTE_NETWORKS=facebook,instagram_login`). Un nom inconnu est ignoré ; un réseau absent
de la liste reste invisible et refusé. Ouvrir la publication est une décision du propriétaire du serveur, pas un réglage
du Studio.

Identifiants : `facebook`, `instagram`, `instagram_login`, `threads`, `linkedin`, `linkedin_page`, `x`, `tiktok`,
`youtube`, `pinterest`, `reddit`, `bluesky`, `mastodon`, `telegram`, `discord`, `google_business`, `wordpress`, `medium`,
`devto`, `nostr` (et `sandbox`, seulement avec `SOCIAL_SANDBOX=1`).

## Ce qui est garanti, quel que soit le réseau

- **Rien ne part sans le propriétaire.** Un agent ou un workflow écrit des brouillons et peut *demander* une validation ;
  seul le propriétaire, connecté, valide (onglet « À valider »). Aucun outil d’agent ne valide ni ne publie.
- **La validation est liée au contenu exact** : texte, titre, lien, premier commentaire, médias et textes alternatifs,
  options, compte et heure forment une empreinte (SHA-256). Toute modification — y compris un glisser-déposer dans le
  calendrier — annule la validation : il faut valider à nouveau.
- **Jamais deux fois la même publication.** Chaque envoi (publication × compte) a une clé d’idempotence. Si le réseau ne
  répond pas (délai dépassé, connexion coupée, serveur arrêté pendant l’envoi), Sklubot **demande d’abord au réseau** si
  la publication existe avant tout nouvel essai ; s’il ne peut pas le savoir, la publication passe « À vérifier » et le
  propriétaire tranche. Mastodon (en-tête `Idempotency-Key`) et Nostr (identifiant d’événement) dédoublonnent d’eux-mêmes.
- **Secrets** : clés d’appli et jetons sont chiffrés (AES-256-GCM, clé de données du serveur) dans la base ; le navigateur
  ne les reçoit jamais. Chaque compte n’est visible que par son propriétaire.
- **Limites de débit** par compte (publications par jour, écart minimal) d’après la documentation de chaque réseau.
- **Statistiques** : seulement les chiffres que l’API accorde avec les autorisations demandées ; sinon « Indisponible ».
- **Journal** : chaque création, demande, validation, refus, envoi, nouvel essai, réconciliation et déconnexion est
  journalisé (`GET /api/social/audit`).

## L’adresse de retour (OAuth)

Pour tous les réseaux qui se connectent par leur page de connexion (OAuth 2), déclare dans la console du réseau
l’adresse de retour suivante (elle est aussi affichée dans Social Studio → Comptes → Configurer) :

```
<PUBLIC_URL>/api/social/oauth/callback
```

`PUBLIC_URL` est l’adresse publique de ton Sklubot (variable d’environnement). Elle doit être en `https` en production.

<a id="connexion-en-un-clic"></a>
## Connexion en un clic pour tous les utilisateurs (application de l'éditeur)

C'est la manière des grands outils de planification : **l'éditeur de Sklubot crée une seule fois une application
développeur par réseau**, à son nom, et la règle sur le serveur. Ensuite, chaque utilisateur clique sur
« Se connecter à … », se connecte sur la page officielle du réseau et autorise Sklubot. **Personne n'a de clé à copier.**

1. Sur le portail développeur du réseau (liens dans la section de chaque réseau ci-dessous), crée l'application au nom
   de la société qui vend Sklubot, avec les autorisations indiquées, et déclare l'adresse de retour :
   `https://<ton domaine>/api/social/oauth/callback`.
2. Copie son identifiant et son secret dans les réglages du serveur (Coolify ou fichier `.env` du VPS), avec le préfixe
   `SKLUBOT_` des fichiers `docker-compose.*.yml` :

| Réseau | Réglages (sans le préfixe `SKLUBOT_`) |
|---|---|
| Facebook (Pages) | `SOCIAL_APP_FACEBOOK_CLIENT_ID` · `SOCIAL_APP_FACEBOOK_CLIENT_SECRET` |
| Instagram (via Facebook) | `SOCIAL_APP_INSTAGRAM_CLIENT_ID` · `SOCIAL_APP_INSTAGRAM_CLIENT_SECRET` |
| Instagram (Instagram Login) | `SOCIAL_APP_INSTAGRAM_LOGIN_CLIENT_ID` · `SOCIAL_APP_INSTAGRAM_LOGIN_CLIENT_SECRET` |
| Threads | `SOCIAL_APP_THREADS_CLIENT_ID` · `SOCIAL_APP_THREADS_CLIENT_SECRET` |
| LinkedIn (profil) | `SOCIAL_APP_LINKEDIN_CLIENT_ID` · `SOCIAL_APP_LINKEDIN_CLIENT_SECRET` |
| LinkedIn (page entreprise) | `SOCIAL_APP_LINKEDIN_PAGE_CLIENT_ID` · `SOCIAL_APP_LINKEDIN_PAGE_CLIENT_SECRET` |
| X | `SOCIAL_APP_X_CLIENT_ID` · `SOCIAL_APP_X_CLIENT_SECRET` |
| TikTok | `SOCIAL_APP_TIKTOK_CLIENT_ID` · `SOCIAL_APP_TIKTOK_CLIENT_SECRET` |
| YouTube | `SOCIAL_APP_YOUTUBE_CLIENT_ID` · `SOCIAL_APP_YOUTUBE_CLIENT_SECRET` |
| Pinterest | `SOCIAL_APP_PINTEREST_CLIENT_ID` · `SOCIAL_APP_PINTEREST_CLIENT_SECRET` (· `SOCIAL_APP_PINTEREST_SANDBOX` facultatif) |
| Reddit | `SOCIAL_APP_REDDIT_CLIENT_ID` · `SOCIAL_APP_REDDIT_CLIENT_SECRET` · `SOCIAL_APP_REDDIT_REDDIT_USER` |
| Google Business Profile | `SOCIAL_APP_GOOGLE_BUSINESS_CLIENT_ID` · `SOCIAL_APP_GOOGLE_BUSINESS_CLIENT_SECRET` |

3. Ajoute le réseau à `SKLUBOT_SOCIAL_REMOTE_NETWORKS` (liste séparée par des virgules), puis redéploie.
4. Dans Social Studio → Comptes, le réseau affiche un seul bouton « Se connecter à … ».

À savoir :
- **Validation des plateformes** : Meta (Facebook, Instagram, Threads), TikTok, YouTube et l'accès « Community
  Management » de LinkedIn demandent un examen de l'application avant l'ouverture au public, souvent plusieurs semaines.
  En attendant, seuls les comptes de test déclarés dans l'application peuvent se connecter.
- **Sans application** : Bluesky, Mastodon, Telegram, Discord, WordPress, Medium, dev.to et Nostr n'en demandent pas ;
  chaque utilisateur les connecte avec son identifiant et un mot de passe d'application ou un jeton.
- Les clés du serveur ne sont jamais envoyées au navigateur. Un utilisateur avancé peut encore utiliser sa propre
  application (option « Avancé ») : elle passe alors avant celle de l'éditeur, pour lui seul.
- Un compte connecté avec l'application de l'éditeur reste lié à elle : si un utilisateur règle ensuite sa propre
  application, il doit reconnecter ce compte.

## Démarche générale

1. Le réseau doit figurer dans `SOCIAL_REMOTE_NETWORKS` (sinon « Configurer » reste désactivé, voir plus haut).
   Social Studio → onglet **Comptes** → réseau → **Configurer**.
2. Si le réseau demande une appli développeur : crée-la chez le réseau (étapes ci-dessous), puis colle son identifiant et
   son secret dans « Les clés de ton appli développeur » → **Enregistrer les clés**.
3. **Se connecter à …** : la page du réseau s’ouvre, tu acceptes les autorisations affichées, tu reviens dans Sklubot.
   Pour les réseaux sans OAuth, remplis les champs (jeton, mot de passe d’application…) → **Connecter** : Sklubot vérifie
   par un vrai appel d’identité avant d’enregistrer quoi que ce soit.
4. Tant qu’un réseau n’a pas ses clés, il affiche **« À configurer »** et son bouton de connexion reste désactivé.

---

<a id="facebook"></a>
## Facebook (Pages)

- API : Graph API **v27.0** (épinglée, novembre 2026). Documentation : <https://developers.facebook.com/docs/pages-api/posts>.
- À créer : une appli sur <https://developers.facebook.com/apps> (type « Entreprise »), produit **Facebook Login**.
  1. Dans « Facebook Login → Paramètres », ajoute l’adresse de retour ci-dessus dans « URI de redirection OAuth valides ».
  2. Demande les autorisations `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `pages_manage_engagement`.
  3. Copie l’**ID de l’appli** et la **clé secrète** dans Sklubot.
- En mode développement, seuls les rôles de l’appli (administrateurs, testeurs) peuvent publier. Pour tout le monde :
  vérification de l’entreprise et **examen de l’appli** par Meta.
- Possible : texte, lien, une photo, plusieurs photos, vidéo, premier commentaire, suppression, réactions/commentaires/partages.

<a id="instagram"></a>
## Instagram (Business, via Facebook)

- API : Graph API v27.0, publication par conteneurs (`/media` puis `/media_publish`).
  Documentation : <https://developers.facebook.com/docs/instagram-platform/content-publishing>.
- Il faut un **compte Instagram professionnel relié à une Page Facebook**. Même appli Meta que Facebook, avec en plus les
  autorisations `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights`, `instagram_manage_comments`.
- Image JPEG ou vidéo obligatoire (Reels, carrousel jusqu’à 10). 2 200 caractères. Les médias sont **tirés par URL** par
  Instagram : ton Sklubot doit être joignable en `https` publiquement (les médias de la bibliothèque y sont servis par
  une adresse non devinable).
- Limite : 100 publications par 24 h et par compte. Suppression d’un post : non proposée par l’API ici.

<a id="instagram-login"></a>
## Instagram (Instagram Login)

- API : `graph.instagram.com` v27.0. Documentation :
  <https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login>.
- Pour un compte professionnel **sans** Page Facebook. Dans l’appli Meta, ajoute le produit **Instagram** → « API avec
  Instagram Login », déclare l’adresse de retour, autorisations `instagram_business_basic`,
  `instagram_business_content_publish`, `instagram_business_manage_insights`, `instagram_business_manage_comments`.
- Le jeton longue durée (60 jours) est renouvelé automatiquement avant expiration.

<a id="threads"></a>
## Threads

- API : Threads API v1.0. Documentation : <https://developers.facebook.com/docs/threads/posts>.
- Appli Meta avec le cas d’usage **« Accéder à l’API Threads »** ; adresse de retour ; autorisations `threads_basic`,
  `threads_content_publish`, `threads_manage_insights`, `threads_manage_replies`, `threads_delete`.
- 500 caractères, images/vidéos/carrousel (20), réponse en guise de premier commentaire, suppression, statistiques.

<a id="linkedin"></a>
## LinkedIn (profil)

- API : Posts API versionnée, en-tête `Linkedin-Version: 202611`.
  Documentation : <https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api>.
- À créer : une appli sur <https://www.linkedin.com/developers/apps> (une Page LinkedIn doit lui être associée), produits
  **Share on LinkedIn** et **Sign In with LinkedIn using OpenID Connect**. Onglet « Auth » : ajoute l’adresse de retour ;
  copie **Client ID** et **Client Secret**.
- Autorisations : `openid`, `profile`, `w_member_social`. 3 000 caractères, images, vidéo, plusieurs images, lien.
- Statistiques d’un profil : **indisponibles** (l’autorisation `r_member_social` est réservée par LinkedIn).

<a id="linkedin-page"></a>
## LinkedIn (page entreprise)

- Même appli, avec le produit **Community Management API** (demande validée par LinkedIn).
- Autorisations : `w_organization_social`, `r_organization_social`, `rw_organization_admin`. Tu dois être administrateur
  de la page. Statistiques (j’aime, commentaires) disponibles.

<a id="x"></a>
## X

- API : X API v2 (`POST /2/tweets`, téléversement de médias v2). Documentation :
  <https://docs.x.com/x-api/posts/creation-of-a-post>.
- À créer : un projet et une appli sur <https://developer.x.com>. « User authentication settings » : OAuth 2.0 activé,
  type **Web App (confidential client)**, adresse de retour ; copie **Client ID** et **Client Secret**.
- Autorisations : `tweet.read`, `tweet.write`, `users.read`, `media.write`, `offline.access` — avec **PKCE**.
- 280 caractères pondérés (une URL compte 23), 4 médias, réponse en guise de premier commentaire, suppression,
  statistiques publiques. Le volume dépend de ton abonnement à l’API X (palier gratuit très limité).

<a id="tiktok"></a>
## TikTok

- API : Content Posting API v2 (Direct Post). Documentation :
  <https://developers.tiktok.com/doc/content-posting-api-reference-direct-post>.
- À créer : une appli sur <https://developers.tiktok.com>, produits **Login Kit** et **Content Posting API** (« Direct
  Post » activé), adresse de retour ; copie **Client key** et **Client secret**.
- Autorisations : `user.info.basic`, `video.publish`, `video.list`.
- **Avant l’audit de TikTok, toute publication est forcée en privé (`SELF_ONLY`)** par TikTok. La visibilité choisie doit
  être l’une de celles que TikTok propose pour le compte (vérifiée avant l’envoi). Les carrousels photo sont tirés par URL :
  le domaine doit être vérifié chez TikTok.

<a id="youtube"></a>
## YouTube (vidéos et Shorts)

- API : YouTube Data API v3, téléversement reprenable. Documentation :
  <https://developers.google.com/youtube/v3/docs/videos/insert>.
- À créer : un projet sur <https://console.cloud.google.com>, active **YouTube Data API v3**, écran de consentement OAuth,
  identifiant **Client OAuth « Application Web »** avec l’adresse de retour ; copie l’ID client et le secret.
- Autorisations : `youtube.upload`, `youtube.readonly` — avec **PKCE**.
- Un Short est une vidéo verticale de 3 minutes au plus. Titre obligatoire (100 caractères). Programmation native
  (`publishAt`). Tant que l’appli n’est pas vérifiée par Google, seuls ses utilisateurs de test se connectent et les
  vidéos envoyées par une appli non auditée restent privées. Chaque envoi consomme du quota (10 000 unités par jour par défaut).

<a id="pinterest"></a>
## Pinterest

- API : Pinterest API v5. Documentation : <https://developers.pinterest.com/docs/api/v5/pins-create>.
- À créer : une appli sur <https://developers.pinterest.com/apps>, adresse de retour ; copie **App ID** et **App secret**.
  Autorisations : `user_accounts:read`, `boards:read`, `pins:read`, `pins:write`.
- En **accès d’essai** (« Trial »), écris `yes` dans « Accès d’essai » : les épingles vont dans le bac à sable de
  Pinterest. L’accès standard se demande à Pinterest. L’option « Tableau Pinterest (id) » est obligatoire (les tableaux
  trouvés à la connexion sont listés dans le compositeur).

<a id="reddit"></a>
## Reddit

- API : Reddit API (OAuth2, `oauth.reddit.com`). Documentation : <https://www.reddit.com/dev/api/#POST_api_submit>.
- À créer : une appli de type **web app** sur <https://www.reddit.com/prefs/apps>, adresse de retour ; copie l’identifiant
  (sous le nom de l’appli) et le secret ; donne aussi ton pseudo Reddit (en-tête User-Agent exigé par Reddit).
- Autorisations : `identity`, `submit`, `read`, `edit`, `history`. Titre obligatoire (300), subreddit obligatoire. Texte ou
  lien (les images ne passent pas par l’API publique ici). Respecte les règles de chaque subreddit.

<a id="bluesky"></a>
## Bluesky

- API : AT Protocol (`com.atproto.repo.createRecord`, `uploadBlob`). Documentation : <https://docs.bsky.app/docs/advanced-guides/posts>.
- Pas d’appli à créer : dans Bluesky, **Réglages → Confidentialité et sécurité → Mots de passe d’application** → crée-en un.
  Dans Sklubot : ton identifiant (`nom.bsky.social`) et ce mot de passe d’application (jamais ton mot de passe principal).
- 300 caractères (graphèmes), 4 images (1 Mo chacune) ou une vidéo, liens et mots-dièse cliquables, réponse en premier
  commentaire, suppression, statistiques publiques.

<a id="mastodon"></a>
## Mastodon (n’importe quelle instance)

- API : `POST /api/v1/statuses`, `POST /api/v2/media`. Documentation : <https://docs.joinmastodon.org/methods/statuses/#create>.
- Sur ton instance : **Préférences → Développement → Nouvelle application**, autorisations `read`, `write:statuses`,
  `write:media` → copie le **jeton d’accès**. Dans Sklubot : l’adresse de l’instance (`https://…`) et ce jeton.
- La limite de caractères de l’instance est lue à la connexion. Programmation native possible. Sans doublon par
  construction (`Idempotency-Key`).

<a id="telegram"></a>
## Telegram (chaîne)

- API : Telegram Bot API. Documentation : <https://core.telegram.org/bots/api#sendmessage>.
- Réutilise le **bot Telegram déjà relié à un de tes agents** (son jeton reste chiffré et n’est pas recopié) ou donne un
  jeton de bot (@BotFather). Ajoute ce bot comme **administrateur de la chaîne** avec le droit de publier. Dans Sklubot :
  `@ma_chaine` (ou l’identifiant `-100…`) et le bot.
- 4 096 caractères (1 024 en légende de média), album jusqu’à 10 médias, suppression. Statistiques : indisponibles
  (l’API des bots ne donne pas les vues d’une chaîne).

<a id="discord"></a>
## Discord (webhook)

- API : webhooks Discord. Documentation : <https://discord.com/developers/docs/resources/webhook#execute-webhook>.
- Dans le salon : **Paramètres du salon → Intégrations → Webhooks → Nouveau webhook → Copier l’URL**. Seules les adresses
  `https://discord.com/api/webhooks/…` sont acceptées. Les mentions (@everyone…) sont désactivées.

<a id="google-business"></a>
## Google Business Profile

- API : Business Profile (`mybusiness.googleapis.com/v4 …/localPosts`, comptes et établissements en v1). Documentation :
  <https://developers.google.com/my-business/content/prereqs>.
- Projet Google Cloud (le même que YouTube peut servir), **demande d’accès aux API Business Profile** (formulaire Google ;
  sans accès, les appels sont refusés), active les API « My Business Account Management » et « Business Information »,
  client OAuth Web avec l’adresse de retour. Autorisation : `business.manage`.
- 1 500 caractères, une photo, bouton « En savoir plus » vers le lien. Statistiques par post : indisponibles.

<a id="wordpress"></a>
## WordPress

- API : WordPress REST API `wp/v2`. Documentation : <https://developer.wordpress.org/rest-api/reference/posts/#create-a-post>.
- Dans WordPress : **Profil → Mots de passe d’application** → nom « Sklubot » → copie le mot de passe. Le site doit être en
  `https`. Dans Sklubot : l’adresse du site, ton identifiant, ce mot de passe.
- Titre obligatoire ; la première image devient l’image mise en avant ; programmation native (`future`).

<a id="medium"></a>
## Medium

- API : Medium API v1 (ancienne). Medium **n’émet plus de jetons d’intégration** et n’accepte plus de nouvelles
  intégrations : seul un jeton créé avant cette fermeture fonctionne. **Bloqué** sans un tel jeton. Pas de suppression ni
  de statistiques par l’API.

<a id="devto"></a>
## dev.to

- API : Forem API v1. Documentation : <https://developers.forem.com/api/v1#tag/articles/operation/createArticle>.
- Sur dev.to : **Settings → Extensions → DEV Community API Keys** → génère une clé. Titre obligatoire, 4 étiquettes au plus,
  statistiques (vues, réactions, commentaires).

<a id="nostr"></a>
## Nostr

- Protocole : NIP-01 (notes), NIP-09 (suppression), NIP-19 (clés). Signature BIP-340 calculée par Sklubot (vérifiée sur les
  vecteurs de test officiels).
- Donne ta **clé privée** (`nsec1…`, gardée chiffrée sur le serveur) et tes relais `wss://…`. Les médias sont des liens
  dans la note. Sans doublon par construction (même contenu et même heure = même événement).

<a id="sandbox"></a>
## Bac à sable local

Un réseau simulé dans le serveur, seulement quand `SOCIAL_SANDBOX=1` : pour le développement, le test de bout en bout et
les démonstrations. Il ne touche aucun réseau et se présente comme tel partout. Il sait simuler un délai dépassé avant ou
après réception, une limite de débit et un refus.

---

## État sur `main`

| Élément | État |
|---|---|
| 21 modules réseaux + bac à sable (Postiz retiré le 16/12/2026) | codé ; tests hors ligne sur réponses enregistrées (`social-providers.test.ts`) |
| OAuth (PKCE pour X et Google), validation liée au contenu, idempotence et réconciliation, isolation des comptes | codé ; tests hors ligne |
| Publication par défaut | **fermée** (mode local, `SOCIAL_REMOTE_NETWORKS` vide) |
| Publication sur un vrai réseau | **non qualifiée** : aucune appli développeur ni compte de test fourni ; voir chaque section pour ce qu’il faut créer |
