# 12 — Dusk Bot (DuskBotAI/duskbot) : cahier des charges fonctionnel

- **Source** : dépôt public GitHub `DuskBotAI/duskbot` (README, journal des versions 0.2.0 à 0.2.42, politique de sécurité), site public `dusk.bot` (pages de documentation : accueil, bots, routines, discussions de groupe, mémoire, ordinateur, fichiers et apps, téléphone, confidentialité, conseils, dépannage ; page de licence), et le guide public « Free Grok Bot » qui décrit le produit. Aucun fichier de code lu, dépôt non cloné.
- **Licence de la source** : PolyForm Noncommercial 1.0.0 (usage commercial seulement avec une licence écrite séparée, payante). Rien n'est recopié : ni code, ni commentaire, ni prompt, ni libellé d'interface, ni nom d'outil interne, ni arborescence.
- **Date de lecture** : 2026-12-07.
- **Règle** : comportements observables seulement, reformulés. « (incertain) » signale une déduction non lue clairement. Les chiffres cités sont des valeurs de comportement documentées.

## Bots et discussions

- **DSK-001** On crée un bot en lui donnant un nom, une forme et une couleur (pour le repérer dans la liste), puis sa mission en quelques mots.
- **DSK-002** Le menu d'un bot permet de l'épingler, le renommer, l'archiver (simplement masqué), le dupliquer ou le supprimer ; la suppression emporte ses routines.
- **DSK-003** Chaque bot a son propre modèle, changeable à tout moment sans perdre ses discussions, fichiers ni mémoire.
- **DSK-004** La réponse s'écrit en direct avec une ligne par outil utilisé ; un mode avancé montre chaque appel d'outil avec sa sortie, les différences de fichiers et sa durée.
- **DSK-005** Pendant que le bot travaille, une touche envoie un message qui l'oriente tout de suite, une autre combinaison le met en attente pour après.
- **DSK-006** L'utilisateur peut arrêter un seul appel d'outil en cours ; le bot continue le reste de son travail.
- **DSK-007** Un raccourci clavier arrête le bot aussitôt ; écrire « ça suffit » ou « laisse tomber » arrête aussi son travail.
- **DSK-008** Un bot peut avoir plusieurs discussions ; une commande en ouvre une à côté, une étoile désigne la principale, et quand il n'en reste qu'une le bot revient à une discussion simple.
- **DSK-009** Tout ce que le bot fait de lui-même (routines, relances) arrive dans la discussion principale étoilée.
- **DSK-010** Une commande raccourcit une longue discussion ; la discussion se compacte seule à 80 % du contexte du modèle.
- **DSK-011** Un réglage fait repartir le bot sur une session neuve chaque jour, ou après 6 ou 24 heures sans échange.
- **DSK-012** Le bot cherche dans ses anciennes discussions par sujet et les relit, pour « reprendre ce qu'on avait fait ».
- **DSK-013** Les réponses ordinaires tiennent en un à trois courts messages qui commencent par le résultat ; une question courte reçoit une ou deux phrases ; le bot s'aligne sur la façon d'écrire de l'utilisateur.
- **DSK-014** Le bot signale en quelques secondes qu'il a pris la demande, même quand son modèle met du temps à démarrer.
- **DSK-015** Le bot lit chaque fichier joint avant de répondre et dit lequel il n'a pas pu ouvrir ; une archive .zip jointe est lue en entier.
- **DSK-016** Une réponse coupée par la limite de longueur du modèle reprend seule jusqu'au bout.
- **DSK-017** Quand une réponse échoue, la discussion dit pourquoi en mots simples (modèle absent, demande refusée, discussion trop longue, panne, IA arrêtée).
- **DSK-018** Un nouveau bot salue par une phrase fixe, sans rien dépenser avant le premier message ; chaque bot connaît ses bases (nom, mémoire, ordinateur, routines, apps).
- **DSK-019** Des raccourcis clavier permettent d'aller à un bot ou de chercher partout, de créer un bot, de modifier son dernier message, et d'afficher la liste des raccourcis.
- **DSK-020** Voix : lecture à voix haute d'une réponse, dictée avec les mots affichés pendant qu'on parle, appel vocal qu'on interrompt d'une touche, voix réglable par bot ; la voix intégrée du système sert par défaut, des voix tierces demandent sa propre clé.
- **DSK-021** Le bot pose ses vraies questions sous forme de carte à choix qu'on règle d'un geste.

## Modèles et IA

- **DSK-022** Le bot pense avec l'abonnement déjà payé (une quinzaine de fournisseurs), une clé d'API, un modèle installé sur la machine ou un agent compatible ACP.
- **DSK-023** Un modèle gratuit sert au départ : s'il reste muet 25 secondes, le suivant prend le message ; s'il est épuisé, une carte invite à brancher sa propre IA et, si une clé enregistrée marche, un bouton y bascule le bot et relance.
- **DSK-024** Si l'IA du bot n'a plus de crédit, atteint sa limite ou tombe en panne, la réponse passe à une IA de secours sans note dans la discussion, puis le bot revient à son modèle ; un interrupteur coupe ce secours et l'étiquette du modèle montre toujours celui qui répond vraiment.
- **DSK-025** Plusieurs clés peuvent être enregistrées pour un fournisseur ; on choisit la clé d'un bot dans ses réglages ou en le demandant dans la discussion.
- **DSK-026** Au démarrage, les IA déjà installées sur l'ordinateur sont reconnues, mais aucune n'est connectée sans un appui de l'utilisateur et rien n'est copié d'une autre application.
- **DSK-027** Un annuaire permet de chercher parmi tous les modèles et fournisseurs.

## Autonomie et accords

- **DSK-028** Chaque bot a un niveau d'autonomie parmi quatre : tout demander, accepter seul les modifications de fichiers, laisser l'IA valider les gestes de routine, accès complet ; même en accès complet, les vraies questions et les connexions manquantes remontent.
- **DSK-029** Agir au nom de l'utilisateur (e-mails, publications, paiements) a un réglage à part : demander à chaque fois, ou autoriser un montant par jour.
- **DSK-030** Le niveau d'autonomie du bot chef couvre aussi le travail qu'il confie aux autres bots (incertain sur le détail).
- **DSK-031** Le bot décide seul des petites choses, mais demande avant de supprimer, dépenser ou écrire à d'autres personnes, et avant d'envoyer un message par une app connectée.
- **DSK-032** Une demande d'accord se règle (autoriser ou refuser) depuis l'ordinateur, le téléphone ou pendant un appel vocal.
- **DSK-033** Pour chaque app connectée, on choisit quels bots y ont droit, et pour chacun s'il peut seulement lire ou aussi modifier.
- **DSK-034** Les bots peuvent lire les discussions des autres bots, en lecture seule ; un réglage le coupe.
- **DSK-035** Sur demande, un bot peut modifier les autres bots et les réglages de l'application, et installer une compétence sur un autre bot.

## L'ordinateur du bot

- **DSK-036** Chaque bot a un navigateur et un bureau à lui, séparés de ceux de l'utilisateur ; selon l'endroit, c'est un bureau dans le nuage, un conteneur privé sur un serveur, une machine virtuelle locale, ou (sur choix explicite) l'écran même de l'utilisateur.
- **DSK-037** On regarde le bot travailler en direct ; on peut prendre la main pour une connexion, un captcha ou un code à deux étapes puis la rendre ; seule une personne prend ou rend la main, et le bot ne voit jamais le mot de passe.
- **DSK-038** Un ordinateur de bot inutilisé se met en veille et se réveille quand le bot en a besoin.
- **DSK-039** Un coffre garde les identifiants : le produit les saisit lui-même sans que la valeur atteigne l'IA, les valeurs sont masquées dans les discussions et les journaux, et un gestionnaire de mots de passe tiers peut servir.
- **DSK-040** Une clé collée dans la discussion avec le nom de l'app part au coffre et sert aussitôt ; un lien de serveur MCP collé est connecté ; une clé donnée pour une routine est rangée au coffre et la routine la nomme sans l'afficher.
- **DSK-041** Le bot peut lancer un long travail en arrière-plan.
- **DSK-042** Un bot hébergé ailleurs peut, si on l'autorise, lancer des commandes et lire des fichiers sur l'ordinateur personnel de l'utilisateur.
- **DSK-043** Une page fabriquée par un bot ne peut pas révéler l'adresse IP de celui qui la regarde.

## Routines

- **DSK-044** On demande une fois en langage courant et cela devient une routine ; une carte montre l'horaire et les prochaines exécutions, avec modifier, pause et annuler.
- **DSK-045** Horaires possibles : une seule fois, chaque jour sur des jours choisis, toutes les N minutes dans une plage, ou expression cron ; l'horaire s'affiche en phrase simple avec le fuseau horaire nommé.
- **DSK-046** Une routine peut aussi démarrer sur un événement d'app (e-mail d'un expéditeur, ticket GitHub ; Gmail relevé toutes les 15 minutes environ, les autres aussitôt) ou sur un webhook dont on peut exiger la signature.
- **DSK-047** Sur l'ordinateur personnel, une exécution manquée de moins de 12 heures part une seule fois au réveil, les plus vieilles sont sautées ; branché sur secteur, l'ordinateur reste éveillé l'heure qui précède une routine.
- **DSK-048** Depuis le panneau du bot, on voit les dernières exécutions, on en lance une tout de suite, et relancer un échec crée une nouvelle exécution.
- **DSK-049** Une routine apprend de la discussion (un lien ou une correction donnés une fois servent à la fois suivante) ; après un échec, l'exécution suivante sait pourquoi et essaie autrement.
- **DSK-050** Un travail = une routine : le bot met à jour la routine existante au lieu d'en ajouter, nettoie seul les terminées, cassées ou en double ; une routine ponctuelle quitte la liste une fois passée.
- **DSK-051** Une exécution peut programmer une nouvelle exécution unique plus tard.
- **DSK-052** Une routine peut lire le dernier compte rendu d'une autre, ou démarrer dès que l'autre se termine.
- **DSK-053** Une routine peut n'être qu'un script : elle lance une commande à l'heure dite et publie ce qu'elle affiche, sans tour d'IA.
- **DSK-054** Une routine qui attend un accord envoie une notification qui la nomme.
- **DSK-055** Une surveillance de la journée (« garde un œil sur ma journée ») s'active par défaut dès que des apps sont connectées.
- **DSK-056** Une routine travaille et rend compte dans la discussion où elle a été créée.

## Discussions de groupe

- **DSK-057** Un groupe réunit plusieurs bots dans un fil ; un réglage dit qui répond (tous, seulement celui qu'on nomme, ou un bot meneur qui distribue) ; nommer un bot avec @ lui confie la demande dans tous les cas.
- **DSK-058** Le groupe a des consignes communes que tous les bots suivent, et un message épinglé en haut.
- **DSK-059** Les bots n'apprennent rien des groupes : seule la discussion directe nourrit leur mémoire.
- **DSK-060** Supprimer un groupe efface ses messages et désactive ses routines, sans toucher aux bots.
- **DSK-061** Un bot porte le rôle de chef d'équipe (badge visible), attribuable à n'importe quel bot.
- **DSK-062** Dans un groupe, chaque bot garde sa propre IA et ses propres permissions.

## Mémoire

- **DSK-063** Les notes du bot sont lisibles, modifiables et supprimables ; chacune dit d'où elle vient et quand ; chaque changement peut être annulé.
- **DSK-064** Une note peut avoir une date de fin ; les vieilles notes s'archivent seules quand la liste s'allonge ; les doublons fusionnent sans perte.
- **DSK-065** Un profil commun (nom, fuseau, façon d'être appelé) vaut pour tous les bots, avec une partie ajoutée par les bots où l'on retire ce qui est faux.
- **DSK-066** Mots de passe et clés sont masqués avant toute note.
- **DSK-067** Dire au bot qu'une information est fausse met la note à jour ; un interrupteur par bot coupe la mémoire.
- **DSK-068** Les notes sont aussi des fichiers texte ouvrables dans n'importe quel éditeur.
- **DSK-069** On importe bots, compétences et mémoires depuis d'autres assistants, ou ce qu'une IA généraliste sait de l'utilisateur, par un simple prompt ou en collant ses notes.

## Apps, fichiers, messageries

- **DSK-070** Des apps se connectent en un clic sur son propre compte, des centaines d'autres via un service tiers, et n'importe quel serveur MCP ; une app connectée en pleine discussion sert dès le message suivant.
- **DSK-071** Gmail personnel se connecte par un mot de passe d'application ; les serveurs MCP déjà réglés dans Claude Code peuvent être repris.
- **DSK-072** Le produit est lui-même un serveur MCP que d'autres outils peuvent appeler.
- **DSK-073** Dans un groupe Telegram, le bot peut lire ce qui a été dit avant qu'on le mentionne.
- **DSK-074** Un bot peut répondre aux SMS reçus sur un numéro Twilio de l'utilisateur.
- **DSK-075** Les fichiers produits (rapports, tableurs, code) s'ouvrent dans la discussion et se téléchargent ; ils sont rangés dans le dossier du bot, et on peut lui confier un dossier de projet.

## Téléphone

- **DSK-076** Le téléphone se relie par code QR ou par un code court à usage unique ; la liste des appareils reliés permet d'en retirer un, ce qui coupe son accès aussitôt.
- **DSK-077** Le téléphone est prévenu d'une réponse, d'une question ou d'une demande d'accord ; la notification porte le nom du bot et pas le texte du message.
- **DSK-078** Depuis le téléphone, on partage un texte, un lien ou une photo vers n'importe quel bot à partir d'une autre app.
- **DSK-079** Relié à l'ordinateur personnel, le téléphone ne marche que si celui-ci est allumé et l'application ouverte ; hébergé, il marche toujours.

## Hébergement, sécurité, données

- **DSK-080** Les bots vivent au choix sur l'ordinateur (gratuit), dans le nuage de l'éditeur (payant), ou sur son propre serveur installé par une ligne unique qui expire en 30 minutes et se relance si elle s'interrompt ; les bots déménagent d'un lieu à l'autre.
- **DSK-081** La liaison avec un serveur distant essaie d'abord une connexion directe, puis un tunnel, puis un relais de l'éditeur, chiffrée de bout en bout pour que le relais ne lise rien.
- **DSK-082** Relier un appareil passe par un code à usage unique de 5 minutes ; les sessions durent 30 jours et se renouvellent ; cinq codes faux bloquent l'adresse 10 minutes.
- **DSK-083** Sur serveur ou dans le nuage, chaque bot tourne dans un bac à sable et chaque bureau de bot dans un conteneur séparé.
- **DSK-084** L'application se met à jour d'elle-même, montre les nouveautés après une mise à jour, et le serveur a une commande de mise à jour.
- **DSK-085** La sauvegarde est un seul fichier protégé par un mot de passe d'au moins 12 caractères ; la restauration remplace tout, les routines arrivent en pause, les connexions et clés ne sont pas incluses.
- **DSK-086** On supprime un bot, tout le contenu local ou son compte ; une adresse dédiée traite les demandes d'accès, de correction ou d'effacement des données.
- **DSK-087** Le produit envoie par défaut des compteurs anonymes, des rapports de plantage et parfois une courte note rédigée par l'IA de l'utilisateur sur le déroulé d'une session, jusqu'à ce qu'on le coupe.
- **DSK-088** Un retour (avec images) s'envoie depuis la barre latérale ; les failles de sécurité se signalent en privé, avec accusé de réception sous 3 jours ouvrés.
- **DSK-089** Sur Mac, les bots s'affichent dans l'encoche de l'écran : qui travaille, ce qui attend l'utilisateur.

## Comparaison avec Sklubot

Lu dans `E:\sklubot-audits-20261207` (branche `claude/audits-openworker-dusk-designmd`, depuis `main` 7a35422) le 07/12/2026, par recherche de mots et lecture des en-têtes de fichiers ; aucun test lancé. « FAIT » = la fonction est trouvée à l'endroit cité, pas relue ligne à ligne. Sklubot descend lui aussi d'OpenMausBot (comme Dusk Bot) : beaucoup de points se recoupent avec `docs/audits/AUDIT-OPENMAUSBOT.md`.

| n° DSK | Statut | Preuve Sklubot | Ce qui manque | Taille |
|---|---|---|---|---|
| 001 | FAIT | `web/src/components/CharacterEditor.tsx` (forme, couleur), création de bot `server/src/routes.ts` | — | — |
| 002 | FAIT | `web/src/components/Sidebar.tsx:43,73` (épingler, ranger, masquer), `web/src/components/DuplicateBotModal.tsx:9`, `server/src/agent/botdelete.ts:48` (corbeille avec routines, restaurable) | Sklubot fait mieux (corbeille). | — |
| 003 | FAIT | `web/src/components/BotSettings.tsx`, `web/src/components/ConversationModelPicker.tsx` | — | — |
| 004 | FAIT | `web/src/components/StepDetail.tsx:20` (durée, arguments, sortie), `Transcript.tsx` | — | — |
| 005 | FAIT | `server/src/agent/steering.ts:13`, `web/src/components/QueuedNotes.tsx:15`, `server/src/agent/sendnow.ts:8` | — | — |
| 006 | MANQUANT | Arrêt du tour entier seulement (`server/src/agent/stopcommand.ts`) | Arrêter un seul outil et laisser le bot continuer. | S |
| 007 | FAIT | `server/src/agent/stopcommand.ts:16` (« stop », « arrête » tapés = bouton Arrêter) | Vérifier « ça suffit » / « laisse tomber ». | S |
| 008 | PARTIEL | `web/src/components/ParallelChat.tsx:17` (seconde discussion du même bot), `ComposerSlash.tsx` | Étoile « discussion principale » non trouvée. | S |
| 009 | DIFFÉRENT | `server/src/agent/routinethread.ts` (fil propre à chaque routine, décision du propriétaire 22/11), option « dans la discussion » `server/src/routinedelivery.ts` | Choix voulu. | — |
| 010 | FAIT | `server/src/agent/compactplus.ts:12` (`/compact`), `server/src/agent/compactlines.ts:31` (seuil 0,8) | — | — |
| 011 | MANQUANT | — | Session neuve chaque jour ou après N heures sans échange. | S |
| 012 | FAIT | `conversation_search` (`server/src/agent/loop.ts:1302`), `server/src/convsearch.ts` | — | — |
| 013 | FAIT | `server/src/shortreplies.ts:6`, `server/src/botstyle.ts` | — | — |
| 014 | PARTIEL | `server/src/enginewarmup.ts` (moteurs chauffés après redémarrage) | Accusé « je m'y mets » en quelques secondes non vérifié. | S |
| 015 | PARTIEL | `server/src/attachmentnotes.ts:6` (RAR/7z listés, HEIC signalé) ; le bot peut décompresser dans son ordinateur | Lecture automatique d'un .zip joint et « je n'ai pas pu ouvrir X » non vérifiés. | S |
| 016 | FAIT | `server/src/agent/loop.ts:922`, `server/src/agent/autocontinue.ts` | — | — |
| 017 | FAIT | `server/src/agent/engine-failure.ts:6`, `server/src/failuretypes.ts` | — | — |
| 018 | FAIT | `web/src/components/BotWelcome.tsx:14`, `server/src/agent/prompt.ts` | — | — |
| 019 | FAIT | `web/src/components/CommandPalette.tsx` (`web/src/App.tsx:16`), `server/src/agent/editmessage.ts` | La palette ⌘K figure pourtant dans A-FAIRE § 4 « Non repris » : à trancher, sans urgence. | — |
| 020 | FAIT | `web/src/components/DetailsPanel.tsx:421` (lecture), `server/src/speechtext.ts`, `server/src/calls.ts`, `web/src/components/BotVoices.tsx`, `RealtimeVoice.tsx` | — | — |
| 021 | FAIT | `ask_user`, `server/src/agent/richquestion.ts` | — | — |
| 022 | FAIT | `server/src/subscriptionconnect.ts`, `server/src/providerkeys.ts`, ACP `server/src/agent/remoteagenttools.ts:8` | — | — |
| 023 | PARTIEL | `server/src/freemodels.ts` (modèles gratuits au départ), `server/src/free-model-relay.ts` | Passage au modèle gratuit suivant après 25 s de silence, bouton « basculer sur ma clé » non vérifiés. | S |
| 024 | FAIT | `server/src/agent/backupmodels.ts:13`, `server/src/agent/sublimit.ts`, `server/src/agent/reliability.ts` | — | — |
| 025 | PARTIEL | Trousseau de clés `server/src/providerkeys.ts`, `server/src/apimodels.ts:16`, `server/src/usagekeys.ts` | Choisir la clé d'un bot en le disant dans la discussion. | S |
| 026 | DIFFÉRENT | Serveur central ; import d'une installation locale seulement sur demande (`server/src/localimport.ts`) | Sans objet. | — |
| 027 | PARTIEL | `server/src/modelpresets.ts`, `web/src/components/ModelOptions.tsx` | Annuaire cherchable de tous les modèles non vérifié. | S |
| 028 | FAIT | 4 niveaux `server/src/shared.ts:61` (careful, balanced, trusted, auto), `server/src/agent/authorize.ts:187` ; nouveau bot « careful » | Sklubot plus prudent par défaut. | — |
| 029 | DIFFÉRENT | Plancher déterministe `server/src/agent/irreversible.ts` (envoyer, payer, supprimer demandent toujours) ; seuils de dépense `server/src/agent/spend.ts:35` | « Montant quotidien envoyé sans demander » non repris : affaiblirait le plancher (A-FAIRE § 4). | — |
| 030 | DIFFÉRENT | Chaque bot garde ses accords ; message d'un collègue qui a lu du contenu extérieur = tour prudent (`server/src/agent/team.ts`) | Choix plus sûr. | — |
| 031 | FAIT | `server/src/agent/irreversible.ts`, `server/src/agent/loop.ts:1356` (envoi par un connecteur demande) | — | — |
| 032 | FAIT | `server/src/agent/approval-wait.ts`, boîte de réception mobile `mobile/src/screens/Inbox.tsx` | Accord pendant un appel vocal non vérifié. | S |
| 033 | PARTIEL | Bots autorisés par app (`server/src/appevents.ts:9`, `connectorbots.ts`), mode « lire et préparer seulement » `server/src/routinedelivery.ts` | Lecture seule / écriture par bot et par app non vérifiée partout. | S |
| 034 | PARTIEL | `conversation_search` portée « everyone » avec accord (`server/src/agent/loop.ts:1302-1303`) | Réglage simple « les bots se lisent entre eux » à vérifier. | S |
| 035 | PARTIEL | `bot_create`, `self_update` (`server/src/agent/authorize.ts:42`), compétences partagées entre collègues (`server/src/agent/prompt.ts:228`) | Un bot qui modifie un autre bot ou lui installe une compétence, sur demande et avec accord. | M |
| 036 | FAIT | Bureau Linux par bot (`server/src/computer.ts`, `docker/desktop`), ordinateur de l'utilisateur (`server/src/desk-cli.ts`, `server/src/agent/mycomputer.ts`) | — | — |
| 037 | FAIT | `server/src/vnc.ts`, `server/src/takeover.ts:61`, `ask_takeover` / `server/src/agent/codebox.ts:21` | — | — |
| 038 | FAIT | `server/src/accountcomputers.ts:11`, `server/src/computerhours.ts` | — | — |
| 039 | FAIT | `vault_type` (`server/src/agent/authorize.ts:44`), `server/src/secretmask.ts`, import 1Password `server/src/vault-import.ts:11` | Remplissage en direct depuis 1Password : import seulement. | — |
| 040 | PARTIEL | Secret collé masqué puis carte « mettre au coffre » `server/src/pastedsecrets.ts:9` | Lien de serveur MCP collé et connecté tout seul non trouvé. | S |
| 041 | FAIT | `server/src/agent/bgtasks.ts`, `server/src/agent/tools.ts:266` | — | — |
| 042 | FAIT | `server/src/desk-cli.ts`, groupe d'outils « mycomputer » (`server/src/agent/authorize.ts:52`) | — | — |
| 043 | PARTIEL | `server/src/pagesorigin.ts`, `web/src/components/PageSafety.tsx` | Non vérifié précisément (chargements externes d'une page). | S |
| 044 | FAIT | Outil routine `server/src/agent/tools.ts:786`, annulation `tools.ts:811`, `web/src/components/RoutineEditor.tsx` | — | — |
| 045 | FAIT | `server/src/routines.ts:44` (une fois), cron et fuseau par routine, `describeCron` (`server/src/cron.ts`) | — | — |
| 046 | FAIT | `server/src/appevents.ts:9`, `server/src/imapwatch.ts`, `server/src/hooktrust.ts`, `server/src/hookroutes.ts` | — | — |
| 047 | DIFFÉRENT | Serveur toujours allumé ; retards et sauts notés `server/src/routineplus.ts` | Sans objet. | — |
| 048 | FAIT | `server/src/agent/turn-request.ts:17`, `server/src/routineplus.ts:110` | — | — |
| 049 | PARTIEL | Nouvel essai qui connaît l'échec (`server/src/scheduler.ts:251`), espacement `server/src/routinepacing.ts`, liens donnés notés (`server/src/agent/linknudge.ts`) | La correction donnée dans la discussion qui change la routine suivante n'est pas vérifiée. | S |
| 050 | PARTIEL | Routine identique refusée (`server/src/agent/tools.ts:783-785`) | Fusion d'une routine « presque pareille » et ménage automatique des routines cassées. | S |
| 051 | FAIT | `server/src/agent/waitlater.ts` (attente bornée qui libère le bot) | — | — |
| 052 | FAIT | `server/src/automations.ts:9` | — | — |
| 053 | FAIT | `server/src/automations.ts` (routine sans IA : script, parcours enregistré), `server/src/flows.ts` | — | — |
| 054 | PARTIEL | `server/src/push.ts`, `server/src/notifyrules.ts` | Nom de la routine dans la notification d'accord non vérifié. | S |
| 055 | PARTIEL | Page « Aujourd'hui » `server/src/today.ts`, relances `server/src/agent/nudges.ts` | Pas activé tout seul quand on branche ses apps. | S |
| 056 | DIFFÉRENT | `server/src/agent/routinethread.ts`, `server/src/routinedelivery.ts` | Voir 009. | — |
| 057 | FAIT | `server/src/agent/roomrouting.ts`, `server/src/agent/team.ts`, `server/src/agent/roommentions.ts`, `web/src/components/RoomRouting.tsx` | — | — |
| 058 | FAIT | `web/src/components/RoomNotes.tsx:24` (épingler), `server/src/agent/roommemory.ts` | — | — |
| 059 | DIFFÉRENT | Mémoire propre au groupe, isolée (`server/src/agent/roommemory.ts`) | Sklubot plus riche. | — |
| 060 | PARTIEL | Corbeille `server/src/bottrash.ts` | Comportement exact à la suppression d'un groupe non vérifié. | S |
| 061 | FAIT | Bot principal `primary` (`server/src/shared.ts:166`), recruteur `server/src/agent/recruit.ts` | — | — |
| 062 | FAIT | `server/src/agent/team.ts` | — | — |
| 063 | FAIT | `web/src/components/MemoryEdit.tsx`, annulation `server/src/agent/memorymarks.ts:54` | — | — |
| 064 | FAIT | Date de fin `server/src/agent/memorymarks.ts:33`, ménage quotidien `server/src/agent/memorytidy.ts`, doublons `server/src/agent/memorysave.ts:39` | — | — |
| 065 | FAIT | `web/src/components/ProfileSection.tsx:16`, `profile_update` | — | — |
| 066 | FAIT | `server/src/agent/sensitive.ts` | — | — |
| 067 | PARTIEL | Conflits de mémoire relus (`server/src/shared.ts:402`), réglage de capture au niveau du compte (`shared.ts:90`), groupe d'outils « memory » par bot (`shared.ts:14`) | Interrupteur mémoire clair sur la fiche du bot. | S |
| 068 | DIFFÉRENT | Notes en base (`server/src/agent/memory.ts`), export (`server/src/memorybulk.ts`) | Choix voulu (serveur central). | — |
| 069 | FAIT | `server/src/grokimport.ts`, `server/src/localimport.ts`, conversations ChatGPT `server/src/portableimportparse.ts:87` | — | — |
| 070 | FAIT | `server/src/catalog.ts`, `server/src/connectors.ts`, `server/src/thirdpartymcp.ts`, outils relus au branchement (`server/src/appevents.ts:9`) | Le passage par Composio est NON REPRIS (A-FAIRE § 4). | — |
| 071 | FAIT | `server/src/clientshared/mailpresets.ts:16`, `server/src/imapwatch.ts`, reprise des MCP de Claude Code `server/src/localimport.ts:16` | — | — |
| 072 | FAIT | `server/src/botmcp.ts` | — | — |
| 073 | FAIT | `server/src/telegram.ts:184`, `server/src/channelgroups.ts` | — | — |
| 074 | NON REPRIS | — | Service téléphonique payant et tiers, même famille que les appels exclus (A-FAIRE § 4). | — |
| 075 | FAIT | `web/src/components/LibraryFiles.tsx`, `server/src/pagefiles.ts`, `server/src/fileaccess.ts` | — | — |
| 076 | FAIT | `server/src/qrsignin.ts:14`, `server/src/newdevice.ts`, `web/src/components/Passkeys.tsx:14` | — | — |
| 077 | DIFFÉRENT | Notification avec aperçu de 300 caractères (`server/src/push.ts:201`), attente réglable 30 s à 10 min (`server/src/notifyrules.ts:13`) | Option « masquer le texte sur l'écran verrouillé ». | S |
| 078 | MANQUANT | Écrans mobiles `mobile/src/screens/` sans réception de partage | Partager une photo, un lien ou un texte d'une autre app vers un bot. | M |
| 079 | DIFFÉRENT | Serveur central toujours joignable | Sans objet. | — |
| 080 | DIFFÉRENT | Un serveur central sur le VPS (`deploy/`, `docker-compose.vps.yml`) | Choix voulu. | — |
| 081 | DIFFÉRENT | HTTPS vers le serveur, Relais vers l'ordinateur de l'utilisateur (`server/src/relay.ts`, `server/src/relayguard.ts`) | Sans objet. | — |
| 082 | FAIT | Limites d'essais `server/src/qrsignin.ts:45,87` | — | — |
| 083 | FAIT | `server/src/browsersandbox.ts` (profil seccomp), conteneur de bureau par bot (`docker/desktop`) | — | — |
| 084 | FAIT | `server/src/serverupdate.ts`, `server/src/announcements.ts` | — | — |
| 085 | DIFFÉRENT | Sauvegarde nocturne chiffrée hors serveur (`server/src/autobackup.ts:6`, `server/src/agecrypt.ts`) | Choix plus solide (sans personne la nuit). | — |
| 086 | FAIT | Suppression du compte (`server/src/privacy.ts:65`), corbeille des bots | — | — |
| 087 | NON REPRIS | — | Statistiques activées par défaut exclues (A-FAIRE § 4) : Sklubot n'envoie rien. | — |
| 088 | PARTIEL | « Signaler cette réponse » `server/src/reports.ts` | Retour libre avec capture depuis la barre latérale. | S |
| 089 | DIFFÉRENT | Application web et mobile, pas d'application Mac native | Sans objet. | — |

### Comptes

| FAIT | PARTIEL | MANQUANT | DIFFÉRENT | NON REPRIS | Total |
|---|---|---|---|---|---|
| 52 | 18 | 3 | 14 | 2 | 89 |

## À faire

Honnêtement : Sklubot couvre déjà presque tout Dusk Bot, et souvent plus prudemment (plancher d'accords, corbeille, mémoire de groupe isolée, sauvegarde chiffrée). Les vraies différences viennent du choix d'un serveur central au lieu d'une application de bureau. Ce qui reste utile pour un propriétaire non développeur d'une PME d'emballages qui travaille avec un associé en Chine, classé par utilité :

1. **DSK-078 — Partager vers un bot depuis le téléphone** (M). Photo d'un BAT, capture WhatsApp d'un client, lien d'un concurrent : un geste « Partager → Sklubot → bot » évite de copier-coller. C'est le manque le plus utile au quotidien.
2. **DSK-077 — Masquer le texte des notifications sur l'écran verrouillé** (S). Les prix, marges et noms de clients ne doivent pas s'afficher sur un téléphone posé sur une table ; une option par compte suffit.
3. **DSK-049 / DSK-050 — Routines qui retiennent les corrections et ne se dédoublent pas** (S). « Le rapport du lundi doit aussi lister les commandes de Charley » doit changer la routine elle-même ; et deux routines presque pareilles doivent être fusionnées plutôt qu'empilées.
4. **DSK-035 — Un bot qui règle un autre bot sur demande, avec accord** (M). Le propriétaire dit au bot principal « donne au bot Compta l'accès à Gmail en lecture » au lieu de chercher le réglage.
5. **DSK-055 — Surveillance de la journée activée en branchant ses apps** (S). La page « Aujourd'hui » existe ; la proposer d'elle-même dès que Gmail ou l'agenda est connecté.

Plus petits, à prendre au passage : DSK-006 (arrêter un seul outil), DSK-011 (session neuve après une longue pause, pour éviter qu'un vieux contexte coûte cher), DSK-025 (choisir sa clé en le disant), DSK-040 (lien MCP collé = connecté), DSK-067 (interrupteur mémoire visible sur la fiche du bot). Les autres PARTIEL sont surtout des vérifications à faire dans le code, pas des fonctions à construire.
