# Canaux : parler à tes bots depuis Slack, Discord, Telegram, une boîte mail, le téléphone, les SMS ou WhatsApp

Réglages du bot → **Canaux** (seul le propriétaire du bot voit cet onglet). Telegram garde son propre onglet.

## Qui peut parler à ton bot

Toi d'abord : tu relies **ton** compte Slack, Discord ou Telegram avec un code affiché dans Sklubot. Tes messages sont les tiens, comme dans l'appli, et tu peux répondre aux demandes d'accord avec les boutons ✅ / ❌ (jamais pour un paiement, le coffre ou ton ordinateur : ceux-là se valident dans l'appli).

Quelqu'un d'autre écrit au bot ?

1. Il reçoit un **code de 8 caractères**, valable **1 heure**. Rien n'arrive au bot.
2. Il te donne ce code. Dans « Canaux », tu vois sa demande avec le même code : **Accepter** ou **Refuser**.
3. Une fois accepté, il parle au bot **comme un membre d'un espace partagé** : jamais avec tes droits. Toute action que le bot voudrait faire pour lui te demande d'abord. Ses fichiers sont refusés, un secret qu'il colle est masqué. Sa conversation est dans un fil du bot à son nom, et la réponse du bot lui revient directement.

Au plus 3 demandes attendent par canal. « Refuser » bloque la personne (elle ne reçoit plus rien) ; « Retirer » enlève quelqu'un d'accepté (il devra redemander) ; « Débloquer » efface un blocage. Tu peux aussi ajouter quelqu'un directement par son identifiant.

## Slack

Il te faut une appli Slack à toi, en **Socket Mode** (pas besoin d'adresse publique) :
- jeton d'application `xapp-…` avec `connections:write` ;
- jeton du bot `xoxb-…` avec `chat:write`, `im:history`, `im:write`, `users:read`, `reactions:write`, `files:read`, `files:write` ;
- événements `message.im` et `app_mention`, messages autorisés dans App Home.

Colle les deux jetons, puis envoie le code de liaison au bot en message privé. Dans un salon, il ne répond qu'une fois le salon activé (voir « Groupes » plus bas) ; pour qu'il réponde aussi dans un fil sans @, ou à chaque message, ajoute les événements `message.channels` (et `message.groups` pour un salon privé) avec `channels:history` (et `groups:history`), et `channels:read` pour afficher le nom du salon. Commandes : `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide`.

## Discord

Crée une application sur le portail des développeurs Discord, onglet **Bot** → **Reset Token**, colle le jeton. Ajoute le bot à un de tes serveurs avec le lien affiché (pour écrire à un bot en privé, il faut partager un serveur avec lui), puis envoie-lui le code en message privé. Dans un salon de serveur, il ne répond qu'une fois le salon activé (voir « Groupes »). Pour « à chaque message », active **Message Content Intent** dans l'onglet Bot ; sans lui, le bot lit quand même les messages qui le mentionnent, et l'écran Canaux te le signale.

## Groupes (salons Slack, salons de serveur Discord, groupes Telegram)

Ajoute le bot dans un groupe, puis appelle-le avec @. Rien ne lui parvient tant que tu n'as pas décidé :
- le groupe apparaît dans **Réglages du bot → Canaux → Groupes** (« appelé il y a … ») et le groupe lit une seule fois « le propriétaire doit activer le groupe » ;
- **Activer** : le bot répond dans ce groupe ; **Refuser** : il s'y tait ; **Oublier** efface un groupe refusé. Au plus 10 groupes attendent par service.

Pour chaque groupe actif, deux réglages :
- **Quand répondre** : « quand on l'appelle » (@, ou réponse à un de ses messages — par défaut) ou « à chaque message » ;
- **Pour qui** : « toi et les personnes acceptées » (la liste « Qui peut parler à ce bot » du même service — par défaut) ou « tout le monde dans ce groupe ». Quelqu'un d'autre qui l'appelle est invité, une fois par heure, à demander l'accès en message privé.

Règles qui ne changent pas :
- dans un groupe, ce que dit chacun, **toi compris**, compte comme le message d'un membre : chaque action te demande ton accord, **toujours en privé** (dans l'appli ou tes messages privés), **jamais dans le groupe** ; un bouton pressé dans un groupe ne répond à aucun accord ;
- le groupe a son propre fil dans la discussion du bot, et la réponse revient dans le groupe (en réponse au message qui l'a appelé ; dans le fil sur Slack) ;
- au plus 30 messages par minute par groupe et 8 par personne ; les fichiers ne sont pas pris dans un groupe (envoie-les en privé) ; un secret collé est masqué ;
- **Telegram** : en mode privé (par défaut), un bot ne reçoit que les commandes qui lui sont adressées et les réponses à ses messages. Pour qu'il réponde à @, ou à chaque message, désactive le mode privé avec `/setprivacy` chez BotFather (ou fais du bot un admin), puis ajoute-le de nouveau au groupe (https://core.telegram.org/bots/features#privacy-mode).

## Graphiques, tableaux et formulaires

Le bot peut montrer dans la discussion des chiffres clés, un tableau, un graphique en barres ou en courbe, une barre de progression ou un petit formulaire (outil `show_view`). L'appli les dessine elle-même à partir de données vérifiées : jamais de code ni de page venant du bot. La réponse à un formulaire arrive au bot comme ton message suivant. Sur le téléphone et sur Slack, Discord et Telegram, la même chose arrive en texte (« Voir en texte » dans l'appli).

## Une boîte mail existante (IMAP)

Choisis ton **fournisseur** (Gmail, Outlook.com, iCloud, Yahoo, Free, GMX, Fastmail, Zoho) : le serveur et le port se remplissent seuls, d'après la page d'aide officielle de chacun (lien sous la liste) — ou choisis « Autre » et tape-les. Serveur IMAP (port 993, connexion chiffrée), identifiant, mot de passe (un **mot de passe d'application** si ton fournisseur en propose). Le bot relève la boîte toutes les quelques minutes, **en lecture seule** : rien n'est marqué comme lu, déplacé ni supprimé. Il commence au dernier message : l'historique n'est jamais relu.

- Les e-mails des **expéditeurs autorisés** arrivent dans la discussion du bot (une carte), comme sur l'adresse du bot.
- Les autres sont **retenus** : « Accepter cet expéditeur » l'ajoute à la liste et relâche ses e-mails.
- Un e-mail est toujours un contenu extérieur : il ne donne jamais d'ordre au bot, même s'il prétend venir de toi.
- Répondre passe par l'adresse du bot et ton relais SMTP (Réglages → E-mail), et te demande toujours d'abord.

## Sécurité

Les jetons et le mot de passe sont gardés chiffrés (clé de données du serveur), jamais réaffichés, jamais écrits dans un journal. Seules les API officielles sont utilisées (docs.slack.dev, discord.com/developers, RFC 3501).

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

## Téléphone, SMS et WhatsApp (09/12/2026)

Réglages → **Téléphonie** (détails, mise en route et droit : [TELEPHONIE.md](TELEPHONIE.md)). Par ton propre compte Twilio (appels, SMS) et l'API officielle WhatsApp Business Cloud de Meta, jamais par les autorisations du téléphone ni par un client WhatsApp non officiel.

- **SMS** et **WhatsApp** suivent les règles ci-dessus : une personne inconnue reçoit un code d'accès, tu l'acceptes dans Réglages du bot → Canaux (les listes affichent « SMS » / « WhatsApp »), puis elle parle au bot dans un fil à son nom. STOP coupe tout de suite.
- **Toi sur WhatsApp** : tes messages sont les tiens, notes vocales transcrites, accords avec les boutons « ✅ Oui » / « ❌ Non » (jamais paiement, coffre, ordinateur). Réponses du bot dans les 24 h de ton dernier message ; après, par ton modèle approuvé.
- **Toi par SMS** : seulement si tu l'actives (un numéro d'expéditeur peut être usurpé) ; commandes `!etat`, `!taches`, `!stop`, `!usage`, `!memoire`, `!aide`. Jamais d'accord par SMS.
- **Appels** : le bot répond sur son numéro avec sa voix (un fil par appel, résumé dans la carte d'appel), appelle quelqu'un avec ton accord à chaque fois, et peut t'appeler pour un accord (« oui » / « non » ou 1 / 2).
