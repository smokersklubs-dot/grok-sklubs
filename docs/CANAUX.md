# Canaux : parler à tes bots depuis Slack, Discord, Matrix, Signal, Telegram ou une boîte mail

Réglages du bot → **Canaux** (seul le propriétaire du bot voit cet onglet). Telegram garde son propre onglet.

## Qui peut parler à ton bot

Toi d'abord : tu relies **ton** compte Slack, Discord, Matrix, Signal ou Telegram avec un code affiché dans Sklubot. Tes messages sont les tiens, comme dans l'appli, et tu peux répondre aux demandes d'accord avec les boutons ✅ / ❌ (sur Matrix et Signal, qui n'ont pas de boutons : en répondant « oui » ou « non ») (jamais pour un paiement, le coffre ou ton ordinateur : ceux-là se valident dans l'appli).

Quelqu'un d'autre écrit au bot ?

1. Il reçoit un **code de 8 caractères**, valable **1 heure**. Rien n'arrive au bot.
2. Il te donne ce code. Dans « Canaux », tu vois sa demande avec le même code : **Accepter** ou **Refuser**.
3. Une fois accepté, il parle au bot **comme un membre d'un espace partagé** : jamais avec tes droits. Toute action que le bot voudrait faire pour lui te demande d'abord. Ses fichiers sont refusés, un secret qu'il colle est masqué. Sa conversation est dans un fil du bot à son nom, et la réponse du bot lui revient directement.

Dans ce fil, le bot **ne travaille pas avec tes affaires**. C'est le fil qui compte, pas la façon dont le travail a commencé : c'est pareil après « Continuer », un accord, un redémarrage, ou si tu écris toi-même dans ce fil. La même règle vaut pour les **groupes** et pour les **appels téléphoniques** :
- il garde ce que tu as écrit pour lui (consignes, règles, style, marque, faits validés) et le web public ; il n'a ni commandes, ni écran, ni fichiers, ni souvenirs, ni routines, ni aides, et ton profil et ton e-mail ne lui sont pas donnés ;
- chaque usage d'une de tes applis (lire ton agenda compris) t'est demandé, une fois par usage ;
- une réponse privée est relue avant de partir : si elle cite un secret, une valeur du coffre, une ligne de sa mémoire, des mots d'une autre conversation ou ton adresse, la personne lit que le bot vérifie avec toi, et tu choisis dans l'appli (version expurgée, telle quelle, modifiée, ou rien) ;
- un fichier du bot ne part jamais dans ce fil : envoie-le toi-même.

Les personnes d'un **espace d'équipe** avec qui tu partages le bot ne sont pas concernées : leur travail ne change pas.

Au plus 3 demandes attendent par canal. « Refuser » bloque la personne (elle ne reçoit plus rien) ; « Retirer » enlève quelqu'un d'accepté (il devra redemander) ; « Débloquer » efface un blocage. Tu peux aussi ajouter quelqu'un directement par son identifiant.

## Slack

Il te faut une appli Slack à toi, en **Socket Mode** (pas besoin d'adresse publique) :
- jeton d'application `xapp-…` avec `connections:write` ;
- jeton du bot `xoxb-…` avec `chat:write`, `im:history`, `im:write`, `users:read`, `reactions:write`, `files:read`, `files:write` ;
- événements `message.im` et `app_mention`, messages autorisés dans App Home.

Colle les deux jetons, puis envoie le code de liaison au bot en message privé. Dans un salon, il ne répond qu'une fois le salon activé (voir « Groupes » plus bas) ; pour qu'il réponde aussi dans un fil sans @, ou à chaque message, ajoute les événements `message.channels` (et `message.groups` pour un salon privé) avec `channels:history` (et `groups:history`), et `channels:read` pour afficher le nom du salon. Commandes : `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide`.

## Discord

Crée une application sur le portail des développeurs Discord, onglet **Bot** → **Reset Token**, colle le jeton. Ajoute le bot à un de tes serveurs avec le lien affiché (pour écrire à un bot en privé, il faut partager un serveur avec lui), puis envoie-lui le code en message privé. Dans un salon de serveur, il ne répond qu'une fois le salon activé (voir « Groupes »). Pour « à chaque message », active **Message Content Intent** dans l'onglet Bot ; sans lui, le bot lit quand même les messages qui le mentionnent, et l'écran Canaux te le signale.

## Matrix

Matrix est un réseau de discussion ouvert : tu y parles au bot depuis **Element** (ou toute autre appli Matrix), sur le serveur de ton choix.

1. **Crée un compte pour le bot.** Va sur https://app.element.io (ou l'appli Element de ton serveur), choisis **Créer un compte**, puis le serveur d'accueil (matrix.org, ou le tien si tu en as un) et un nom, par exemple `mon-bot`. Utilise un compte séparé du tien : c'est le bot qui parlera avec.
2. **Copie son jeton d'accès.** Toujours connecté avec le compte du bot dans Element : **Paramètres** → **Aide et à propos** → **Avancé** → **Jeton d'accès** (clique pour l'afficher, puis copie-le). Ensuite, **ferme l'onglet sans te déconnecter** : se déconnecter annule le jeton.
3. **Colle-le dans Sklubot.** Réglages du bot → **Canaux** → **Matrix** : l'adresse du serveur d'accueil (par exemple `https://matrix.org`) et le jeton, puis **Connecter**. Sklubot vérifie le jeton et le garde chiffré.
4. **Relie ton propre compte.** Depuis **ton** compte Matrix, crée un salon **sans chiffrement** (dans Element : **+** → **Nouveau salon**, et désactive « Activer le chiffrement de bout en bout »), invite le bot (`@mon-bot:matrix.org`), puis envoie-lui le code de liaison affiché dans Sklubot. Le bot rejoint tout seul ce salon.

**Salons sans chiffrement seulement.** Le bot ne sait pas lire les messages chiffrés de bout en bout. Les messages privés « Démarrer une discussion » d'Element sont chiffrés par défaut : utilise un salon créé sans chiffrement. Si un message chiffré arrive quand même, le bot répond une fois dans ce salon pour expliquer quoi faire. Le chiffrement d'un salon ne se retire pas : crée-en un nouveau.

Ensuite, tout marche comme sur Discord :
- les **demandes d'accord** arrivent dans ton salon avec le bot : réponds **« oui »** ou **« non »** (en réponse au message s'il y en a plusieurs). Jamais pour un paiement, le coffre ou ton ordinateur : ceux-là se valident dans l'appli. Seul ton compte relié peut répondre ;
- tes fichiers vont dans la bibliothèque du bot (20 Mo au plus) et ses fichiers te reviennent ; une longue réponse arrive en plusieurs messages ; « … est en train d'écrire » pendant qu'il travaille ; commandes `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide` ;
- quelqu'un d'autre qui invite le bot dans un salon à deux et lui écrit reçoit un **code d'accès** (voir plus haut). Pour l'ajouter à la main, son identifiant Matrix complet : `@nom:serveur` ;
- un salon à **plus de deux personnes** est un **groupe** (voir « Groupes ») : si quelqu'un d'autre que toi y invite le bot, le salon attend dans « Groupes », et le bot ne le rejoint qu'une fois le groupe activé. Si c'est toi qui l'invites, il rejoint tout de suite, mais n'y répond qu'une fois le groupe activé. Il répond quand on le mentionne ou qu'on répond à un de ses messages ; « à chaque message » ne demande aucun réglage de plus.

Seule l'API officielle Matrix Client-Server est utilisée (https://spec.matrix.org/latest/client-server-api/), sans clé ni service tiers.

## Signal

Signal n'a pas d'API pour les bots. Sklubot passe donc par un petit service à part, **signal-cli REST API** (https://github.com/bbernhard/signal-cli-rest-api), que tu fais tourner toi-même à côté de Sklubot. C'est lui qui parle au réseau Signal et qui s'occupe du chiffrement ; Sklubot lui parle seulement par son adresse web.

**Ce qu'il te faut :**
- un **numéro de téléphone réservé au bot** (une carte SIM ou un numéro virtuel qui reçoit les SMS). **Attention :** une fois enregistré dans le service, ce numéro devient celui du bot. Il ne sert plus pour ton propre Signal : n'utilise jamais ton numéro personnel ;
- le service **signal-cli REST API** qui tourne sur le même serveur que Sklubot.

**Étapes :**
1. **Lance le service.** Avec Coolify : **+ Nouveau** → **Docker Image**, image `bbernhard/signal-cli-rest-api`, variable d'environnement `MODE=json-rpc` (le plus rapide ; `native` marche aussi), un **volume persistant** sur `/home/.local/share/signal-cli` (sinon le numéro est perdu à chaque mise à jour), et place-le dans **le même réseau** que Sklubot. **Ne lui donne pas de domaine public** : ce service n'a pas de mot de passe, et quiconque le joint peut écrire au nom du bot. Avec Docker Compose, c'est la même chose : un service `signal-api` sans `ports:` publics, sur le réseau de Sklubot.
2. **Enregistre le numéro du bot dans le service** (une seule fois), en suivant le guide du service (https://github.com/bbernhard/signal-cli-rest-api/blob/master/doc/EXAMPLES.md) : enregistrement avec le code reçu par SMS (Signal demande parfois un captcha, expliqué dans ce guide), ou liaison comme appareil.
3. **Colle-le dans Sklubot.** Réglages du bot → **Canaux** → **Signal** : l'adresse du service (par exemple `http://signal-api:8080`, le nom du service dans le réseau Docker) et le numéro du bot au format international (`+33…`), puis **Connecter**. Sklubot vérifie que le service répond et que le numéro y est bien enregistré.
4. **Relie ton propre compte.** Depuis **ton** Signal, envoie au numéro du bot le code de liaison affiché dans Sklubot.

**Adresse privée :** l'adresse `http://signal-api:8080` est sur le réseau privé du serveur, que Sklubot refuse d'habitude. Elle n'est acceptée que si le bot appartient au **propriétaire du serveur** (ou à un opérateur), et seulement pour cette adresse-là. Les autres comptes doivent donner une adresse publique en `https://` (protégée par leurs soins).

Ensuite, tout marche comme sur Matrix :
- les **demandes d'accord** arrivent dans ta conversation avec le bot : réponds **« oui »** ou **« non »** (en citant le message s'il y en a plusieurs). Jamais pour un paiement, le coffre ou ton ordinateur : ceux-là se valident dans l'appli. Seul ton compte relié peut répondre ;
- tes fichiers vont dans la bibliothèque du bot (20 Mo au plus) et ses fichiers te reviennent ; une longue réponse arrive en plusieurs messages (2 000 caractères au plus chacun) ; « … est en train d'écrire » pendant qu'il travaille ; commandes `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide` ;
- quelqu'un d'autre qui écrit au numéro du bot reçoit un **code d'accès** (voir plus haut). Pour l'ajouter à la main : son numéro au format international. Si la personne cache son numéro sur Signal, attends plutôt sa demande ;
- un **groupe Signal** où quelqu'un ajoute le bot attend dans « Groupes » (voir plus bas) : le bot ne le rejoint qu'une fois le groupe activé (si c'est toi qui l'ajoutes, il le rejoint dès qu'il voit l'invitation ; sinon, active-le dans « Groupes »). Il répond quand on le mentionne (@) ou qu'on cite un de ses messages ; « à chaque message » ne demande aucun réglage de plus.

Sklubot n'utilise que les adresses documentées du service (https://bbernhard.github.io/signal-cli-rest-api/). signal-cli reste un programme séparé : aucun de son code n'est dans Sklubot.

## Groupes (salons Slack, salons de serveur Discord, groupes Telegram, salons Matrix, groupes Signal)

Ajoute le bot dans un groupe, puis appelle-le avec @. Rien ne lui parvient tant que tu n'as pas décidé :
- le groupe apparaît dans **Réglages du bot → Canaux → Groupes** (« appelé il y a … ») et le groupe lit une seule fois « le propriétaire doit activer le groupe » ;
- **Activer** : le bot répond dans ce groupe ; **Refuser** : il s'y tait ; **Oublier** efface un groupe refusé. Au plus 10 groupes attendent par service.

Pour chaque groupe actif, deux réglages :
- **Quand répondre** : « quand on l'appelle » (@, ou réponse à un de ses messages — par défaut) ou « à chaque message » ;
- **Pour qui** : « toi et les personnes acceptées » (la liste « Qui peut parler à ce bot » du même service — par défaut) ou « tout le monde dans ce groupe ». Quelqu'un d'autre qui l'appelle est invité, une fois par heure, à demander l'accès en message privé.

Règles qui ne changent pas :
- dans un groupe, ce que dit chacun, **toi compris**, compte comme le message d'un membre : chaque action te demande ton accord, **toujours en privé** (dans l'appli ou tes messages privés), **jamais dans le groupe** ; un bouton pressé dans un groupe ne répond à aucun accord ;
- le bot n'y a ni commandes, ni fichiers, ni souvenirs, comme avec une personne acceptée (voir plus haut) ;
- le groupe a son propre fil dans la discussion du bot, et la réponse revient dans le groupe (en réponse au message qui l'a appelé ; dans le fil sur Slack) ;
- au plus 30 messages par minute par groupe et 8 par personne ; les fichiers ne sont pas pris dans un groupe (envoie-les en privé) ; un secret collé est masqué ;
- **Telegram** : en mode privé (par défaut), un bot ne reçoit que les commandes qui lui sont adressées et les réponses à ses messages. Pour qu'il réponde à @, ou à chaque message, désactive le mode privé avec `/setprivacy` chez BotFather (ou fais du bot un admin), puis ajoute-le de nouveau au groupe (https://core.telegram.org/bots/features#privacy-mode).

### Un bot passe la main à un autre bot dans un fil, ou appelle un groupe de personnes (Slack, Discord — 09/12/2026)

Quand plusieurs de **tes** bots sont activés dans le même salon Slack ou salon de serveur Discord (chacun avec son app Slack ou son bot Discord, chacun activé dans **Groupes**), un bot qui répond là peut passer la demande à un autre de ces bots :
- le passage s'affiche dans le fil : « Léa passe la main à @Marc : … », après la même vérification d'audience que tout message dans un groupe (si elle retient le message, rien n'est passé : tu choisis quoi poster) ;
- Marc ne lit pas le message de Léa sur Slack ou Discord (les messages écrits par un bot restent ignorés) : c'est Sklubot qui lui transmet la demande, avec qui a demandé quoi et la note de Léa ; Marc répond dans le même fil (sur Discord, en réponse au même message) ;
- la demande reste celle de la personne : Marc la reçoit comme le message d'un membre (chaque action te demande ton accord, en privé), et seulement si cette personne a le droit de lui parler dans ce salon (son réglage **Pour qui**) ;
- pas de boucle : au plus 3 passages à la suite, jamais vers un bot qui a déjà eu la demande (il faut qu'une personne réécrive dans le fil), au plus 6 passages en 10 minutes par salon. Ces règles se décident sur ce que Sklubot a enregistré, jamais sur un texte que n'importe qui pourrait écrire.

Sous chaque groupe Slack ou Discord actif, **Relais entre bots, personnes à appeler** montre les derniers relais (qui a demandé quoi, à qui, et la réponse) et la liste des **personnes à appeler** : un nom (« Compta ») et des identifiants. Le bot peut alors appeler ce groupe dans le fil (outil `channel_mention`, au plus 5 fois en 10 minutes par salon), par exemple pour demander une décision :
- **Slack** : un groupe d'utilisateurs (identifiant `S…`, mentionné `<!subteam^S…>`) ou quelques personnes (`U…`). Sklubot ne demande pas l'autorisation `usergroups:read` : il ne lit pas la liste des groupes, tu colles l'identifiant (https://docs.slack.dev/messaging/formatting-message-text#mentioning-groups) ;
- **Discord** : un rôle (`<@&…>`) ou quelques personnes. Le message ne prévient que ces personnes ou ce rôle (`allowed_mentions`) ; un rôle ne prévient ses membres que s'il autorise les mentions par tout le monde, ou si le bot a la permission « Mentionner @everyone » (https://discord.com/developers/docs/resources/message#allowed-mentions-object).

Pas encore fait : un passage retenu par la vérification d'audience n'est pas relancé quand tu postes le message ; Telegram, Matrix et Signal n'ont pas de passage entre bots.

## Graphiques, tableaux et formulaires

Le bot peut montrer dans la discussion des chiffres clés, un tableau, un graphique en barres ou en courbe, une barre de progression ou un petit formulaire (outil `show_view`). L'appli les dessine elle-même à partir de données vérifiées : jamais de code ni de page venant du bot. La réponse à un formulaire arrive au bot comme ton message suivant. Sur le téléphone et sur Slack, Discord et Telegram, la même chose arrive en texte (« Voir en texte » dans l'appli).

## Une boîte mail existante (IMAP)

Choisis ton **fournisseur** (Gmail, Outlook.com, iCloud, Yahoo, Free, GMX, Fastmail, Zoho) : le serveur et le port se remplissent seuls, d'après la page d'aide officielle de chacun (lien sous la liste) — ou choisis « Autre » et tape-les. Serveur IMAP (port 993, connexion chiffrée), identifiant, mot de passe (un **mot de passe d'application** si ton fournisseur en propose). Le bot relève la boîte toutes les quelques minutes, **en lecture seule** : rien n'est marqué comme lu, déplacé ni supprimé. Il commence au dernier message : l'historique n'est jamais relu.

- Les e-mails des **expéditeurs autorisés** arrivent dans la discussion du bot (une carte), comme sur l'adresse du bot.
- Les autres sont **retenus** : « Accepter cet expéditeur » l'ajoute à la liste et relâche ses e-mails.
- Un e-mail est toujours un contenu extérieur : il ne donne jamais d'ordre au bot, même s'il prétend venir de toi.
- Répondre passe par l'adresse du bot et ton relais SMTP (Réglages → E-mail), et te demande toujours d'abord.

## Sécurité

Les jetons et le mot de passe sont gardés chiffrés (clé de données du serveur), jamais réaffichés, jamais écrits dans un journal. Seules les API officielles sont utilisées (docs.slack.dev, discord.com/developers, spec.matrix.org, RFC 3501, et l'API documentée du service signal-cli REST API). Le jeton d'accès Matrix est gardé comme celui de Discord. Le service Signal n'a pas de secret : il doit rester sur le réseau privé du serveur.

## Telegram : envoi vérifié et lien vers la carte (23/11/2026)

Chaque message envoyé sur Telegram est vérifié. Si Telegram demande d'attendre ou ne répond pas, Sklubot réessaie (3 essais). Si ça échoue quand même (par exemple si tu as bloqué le bot), un avis apparaît dans la discussion web : rien n'est perdu, la réponse y est. Quand le bot attend ta réponse, le message Telegram finit par « Ouvrir la carte : … » pour aller tout de suite à la bonne discussion dans l'appli.

## Mise en forme, réponse en direct, signes d'état, « Renvoyer » (29/11/2026)

- **Mise en forme** : une réponse écrite en Markdown arrive mise en forme. Sur Telegram, le gras, l'italique, les titres, les listes, les liens, le code et les citations passent en HTML (`parse_mode` « HTML » de l'API Bot) ; si Telegram refuse la mise en forme, le même texte part en clair, sans les `**` ni les `#` : la réponse n'est jamais perdue. Sur Slack, le Markdown devient le format de Slack (*gras*, _italique_, `<lien|texte>`). Discord lit déjà le Markdown tel quel.
- **Images** : une image écrite dans la réponse (`![légende](https://…)`) part comme une vraie image (photo sur Telegram, bloc image sur Slack, image intégrée sur Discord). Seules les adresses publiques sont envoyées ainsi ; une image de la bibliothèque du bot reste une pièce jointe.
- **Réponse en direct sur Telegram** : quand tu écris au bot depuis Telegram, sa réponse s'affiche pendant qu'il l'écrit, dans un seul message mis à jour au plus toutes les 1,5 seconde, puis ce message devient la réponse finale mise en forme. Une réponse courte arrive d'un bloc, comme avant.
- **Sujets de forum** : dans un super-groupe Telegram en mode forum, le bot répond dans le sujet où on l'a appelé.
- **Contacts et positions** : un contact ou une position partagés sur Telegram arrivent au bot comme un message (« 📇 Contact partagé : … », « 📍 Position partagée : … » avec un lien vers la carte).
- **Signes d'état** sur ton message (Telegram, Slack, Discord) : 👀 dès qu'il est reçu, puis 👌 / ✅ fini, 💔 / ❌ raté, 😴 / ⏹ arrêté. Une question ou un accord en attente laisse 👀.
- **« Renvoyer »** : si une réponse ne part pas (après les essais automatiques), un avis dans la discussion de l'appli garde les morceaux non livrés avec le bouton « Renvoyer » ; il renvoie exactement ceux-là, dans la même conversation. Un deuxième échec vers la même conversation s'ajoute au même avis.
- **Slack « Tester la connexion »** (Réglages du bot → Canaux → Slack) : vérifie les deux jetons et dit en clair quelle autorisation manque (par exemple `reactions:write`, pour les signes d'état) et où l'ajouter.

## Téléphone, SMS et WhatsApp Business (17/12/2026)

Deux cartes de plus dans Réglages du bot → **Canaux** (détails, mise en route et droit : [TELEPHONIE.md](TELEPHONIE.md)), par ton propre compte Twilio (appels, SMS) et l'API officielle WhatsApp Business Cloud de Meta — jamais par les autorisations du téléphone. La carte « WhatsApp » (appareil relié par QR) ne change pas.

- **SMS et appels (Twilio)** : le numéro du bot. Les SMS suivent les règles ci-dessus : une personne inconnue reçoit un code d'accès, tu l'acceptes ici (les listes affichent « SMS »), puis elle parle au bot dans un fil à son nom. STOP coupe tout de suite. Ton mobile se relie avec le code ; tes SMS ne comptent comme toi que si tu l'actives (Réglages → Téléphonie). Jamais d'accord par SMS.
- **Appels** : le bot répond sur son numéro avec sa voix (un fil par appel, résumé dans la carte d'appel), appelle quelqu'un avec ton accord à chaque fois, et peut t'appeler pour un accord (« oui » / « non » ou 1 / 2).
- **WhatsApp Business (API officielle)** : Callback URL et Verify token propres au bot ; ton WhatsApp se relie avec le code ; accords avec les boutons « ✅ Oui » / « ❌ Non » (jamais paiement, coffre, ordinateur) ; réponses du bot dans les 24 h du dernier message de la personne, et pour toi après, par ton modèle approuvé.
