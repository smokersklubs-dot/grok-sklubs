# 11 — OpenBot (nightly-labs/openbot) : cahier des charges fonctionnel

- **Source** : dépôt public GitHub `nightly-labs/openbot` (README, journal des versions 0.28 à 0.85 soit octobre à décembre 2026, politique de sécurité, politique de confidentialité, documentation d'architecture et d'exploitation, noms des scénarios de test comme indices).
- **Licence de la source** : PolyForm Noncommercial 1.0.0. Rien n'est recopié : ni code, ni commentaire, ni prompt, ni libellé d'interface, ni nom d'outil interne, ni arborescence.
- **Date de lecture** : 2026-12-07.
- **Règle** : comportements observables seulement, reformulés. « (incertain) » signale une déduction non lue clairement. Les chiffres cités sont des valeurs de comportement documentées.

## Agents et fournisseurs

- **OBT-001** L'utilisateur crée ou modifie un agent en le décrivant en langage naturel, sur ordinateur comme sur mobile ; le produit propose instructions, avatar et sections, que l'utilisateur relit avant d'enregistrer.
- **OBT-002** Chaque agent possède un dossier de travail persistant qui lui est propre et reçoit en plus un dossier commun à tous les agents de la machine.
- **OBT-003** Chaque agent s'appuie sur une session indépendante d'un fournisseur au choix : Codex, Claude Code, Grok, OpenCode, Gemini, Cursor, Cline, Kimi, Devin, GitHub Copilot, Mistral, Hermes, ainsi que Pi, DeepSeek, OpenRouter et Inception.
- **OBT-004** L'utilisateur peut ajouter un point d'accès compatible OpenAI ou un agent ACP personnalisé ; le produit détecte les serveurs de modèles locaux (Ollama, LM Studio) et les agents déjà installés, et sait lister les modèles d'un point d'accès.
- **OBT-005** Le produit peut télécharger lui-même l'outil en ligne de commande d'un fournisseur, vérifie les mises à jour au démarrage puis toutes les heures, et propose une mise à jour groupée, sans toucher à l'installation système de l'utilisateur.
- **OBT-006** Le produit réutilise la connexion déjà ouverte dans l'outil du fournisseur et ne copie pas ses identifiants dans son propre stockage.
- **OBT-007** Un fournisseur peut avoir plusieurs comptes ; un compte s'ajoute par connexion navigateur, par clé d'API ou par code, et la connexion Gemini d'un serveur distant se termine depuis n'importe quel appareil via un lien.
- **OBT-008** L'administrateur peut donner à un fournisseur des variables d'environnement (clés, adresse de base) dont les valeurs peuvent être masquées.
- **OBT-009** Chaque agent garde ses propres réglages : modèle, effort de raisonnement, vitesse (standard, rapide, ultra-rapide selon le modèle), voix, apparence, couleur de discussion, niveau de notification.
- **OBT-010** Activer le mode rapide d'un agent Claude demande une confirmation de prix.
- **OBT-011** Un agent fonctionne soit en accès complet à la machine, soit limité à son dossier de travail ; dans ce second cas ses processus sont confinés et les dossiers de compétences sont protégés en écriture.
- **OBT-012** Sur demande dans la discussion, un agent peut accorder à lui-même ou à un autre agent des dossiers supplémentaires de l'ordinateur ; l'utilisateur approuve.
- **OBT-013** Un agent peut supprimer d'autres agents à la demande ; une seule carte nommant les agents concernés doit être approuvée, même en accès complet.
- **OBT-014** L'utilisateur importe des agents depuis une archive exportée d'un autre produit (Grok Bot) ou depuis les profils Hermes : nom, instructions, avatar, compétences, routines et mémoires, sans l'historique.
- **OBT-015** Un agent peut être publié comme modèle accessible par lien public, contenant instructions, compétences et routines mais ni fichiers ni mémoires.
- **OBT-016** Chaque agent dispose d'une mémoire persistante gérée par le produit, désactivable pour ne laisser qu'une application de mémoire tierce.
- **OBT-017** Une revue de mémoire en arrière-plan enregistre après les tours ce que l'agent a appris ; le mobile montre ce qui a été enregistré, modifié ou oublié à chaque tour.
- **OBT-018** Un agent peut rattacher une mémoire à un site web ; elle lui est présentée quand il rouvre une page de ce site.
- **OBT-019** L'administrateur fixe le nombre maximal d'agents d'un serveur (1 à 500, 100 par défaut).
- **OBT-020** Les agents de tout fournisseur peuvent générer et retoucher des images et des vidéos payées en crédits, et réutiliser le résultat à l'étape suivante.
- **OBT-021** Les fournisseurs sans recherche web native reçoivent un outil de recherche web fourni par le produit.
- **OBT-022** Un agent peut dessiner des graphiques (courbes, barres, secteurs, Gantt, etc.) et produire des pages visuelles affichées dans la réponse ou dans le panneau latéral.
- **OBT-023** L'utilisateur peut « enseigner une tâche » en l'exécutant lui-même dans l'onglet de navigateur de l'agent pendant que le produit enregistre la démonstration.

## Files d'attente et tours

- **OBT-024** Chaque agent traite ses messages dans une file premier entré, premier sorti, conservée sur disque et reprise après un arrêt brutal.
- **OBT-025** L'utilisateur peut mettre la file en pause, la reprendre, annuler, supprimer ou réordonner un message en attente.
- **OBT-026** Un message envoyé pendant que l'agent travaille soit attend la fin du tour, soit est injecté dans le tour en cours, selon un réglage par défaut et selon que le fournisseur sait le faire.
- **OBT-027** Une touche du clavier dans le champ de saisie envoie directement le message dans le tour en cours.
- **OBT-028** Pour un fournisseur qui ne sait pas intégrer un message en cours de tour, un bouton interrompt l'agent et envoie le message immédiatement.
- **OBT-029** Modifier un message en attente pose une retenue : la file ne se vide plus automatiquement, seul l'auteur de la modification peut l'enregistrer, et la retenue n'a pas de délai d'expiration et survit au redémarrage.
- **OBT-030** Un message en attente peut être déplacé vers un nouveau fil pour s'exécuter en parallèle.
- **OBT-031** Plusieurs messages qui attendent ensemble peuvent démarrer un seul tour, dont la réponse vaut pour chacun.
- **OBT-032** L'administrateur limite le nombre de tours simultanés du serveur (1 à 128 ou illimité ; par défaut 2, 8 ou 16 selon la mémoire d'un serveur sans écran).
- **OBT-033** L'administrateur limite le nombre de fils qu'un même agent exécute en parallèle (1 à 64, 4 par défaut) ; un agent personnalisé ne mène qu'un tour à la fois.
- **OBT-034** Un message retenu affiche la raison : limite de fils, agent en redémarrage, limite d'usage, serveur occupé, agent occupé.
- **OBT-035** Quand la mémoire libre est basse, les nouveaux tours attendent puis repartent seuls ; les messages d'une personne passent avant les autres.
- **OBT-036** Le bouton d'arrêt interrompt le tour en cours sans supprimer l'agent ni sa discussion.
- **OBT-037** Quand un agent s'arrête avant la fin d'une demande, une ligne le signale avec un bouton qui lui demande de reprendre là où il s'est arrêté.
- **OBT-038** Quand le fournisseur est saturé, la discussion montre les nouvelles tentatives et leur durée ; à l'abandon, une carte propose de relancer le même tour ou de le relancer sur un autre modèle sans retaper le message.
- **OBT-039** Un changement de fournisseur ou de compte demandé pendant que l'agent travaille est mis de côté, bloque le démarrage de nouveaux tours et s'applique avant le message suivant.
- **OBT-040** Au redémarrage, les tâches en file repartent et un tour interrompu est marqué comme tel.
- **OBT-041** Une question posée par l'agent expire à la fin du tour ou après une dizaine de minutes ; elle peut aussi se détacher, le tour continuant et la réponse tardive arrivant ensuite comme nouveau message.
- **OBT-042** Les agents de tous les fournisseurs peuvent poser une question à choix multiples.
- **OBT-043** Un agent peut suspendre une demande en ouvrant une attente d'événement (20 au plus) ; les attentes ouvertes s'affichent au-dessus du champ de saisie avec une annulation.

## Contexte et compaction

- **OBT-044** Le produit surveille le remplissage du contexte de chaque agent et compacte automatiquement avant que la fenêtre du modèle ne soit épuisée (vers 80 % pour Codex).
- **OBT-045** L'utilisateur peut déclencher une compaction immédiate d'une discussion ou d'un fil ; elle est refusée pendant un tour, quand un message attend ou quand le fournisseur ne sait pas compacter.
- **OBT-046** Pour Claude, l'administrateur choisit la taille à partir de laquelle les discussions sont compactées (de 100 000 à 1 000 000 de jetons).
- **OBT-047** Une discussion inactive de 200 000 jetons ou plus (Claude, Pi) se compacte d'elle-même avant l'expiration du cache de prompt d'une heure ; un interrupteur le désactive.
- **OBT-048** Pour un fournisseur qui signale son remplissage sans offrir de compaction, le produit ferme la session et en ouvre une nouvelle sur le même fil avec une passation.
- **OBT-049** « Nouvelle discussion » fait oublier la conversation à l'agent : les anciens messages restent visibles au-dessus d'un séparateur, et instructions, mémoires, dossier et navigateur ne changent pas.
- **OBT-050** Lors d'un remplacement de session (changement de fournisseur, rotation), la nouvelle session reçoit une passation bornée (environ 32 000 caractères) privilégiant les messages récents, sans résumé produit par un modèle.
- **OBT-051** L'agent dispose d'une recherche et d'une lecture de son propre historique (discussion principale et fils, ouverts ou archivés) qui ne consomment aucun appel de modèle.
- **OBT-052** L'utilisateur peut effacer tout l'historique d'un agent ou d'un salon (messages et fichiers).
- **OBT-053** Une session sans tour en cours est déchargée pour libérer ses processus puis reprise au tour suivant (quelques minutes après le dernier tour pour Codex).
- **OBT-054** « Bifurquer d'ici » crée un fil contenant la copie de la conversation jusqu'à un tour terminé ; le premier tour de la copie est prévenu que les fichiers n'ont pas été remis en arrière.
- **OBT-055** Chaque tour d'un salon reçoit un paquet autonome : la consigne en cours, un résumé du salon et les messages récents.
- **OBT-056** Le rapport d'usage affiche le taux de réutilisation du cache de prompt, global, par modèle et par agent.

## Quotas, limites et bascule de modèle

- **OBT-057** Des anneaux et barres montrent l'usage de chaque fenêtre du forfait (par exemple 5 heures et hebdomadaire) avec un repère indiquant le rythme d'une consommation régulière jusqu'à la remise à zéro.
- **OBT-058** Quand le forfait refuse un tour, la file de tous les agents sur ce compte et ce modèle est retenue jusqu'à la remise à zéro.
- **OBT-059** Une carte de limite d'usage propose d'envoyer le message retenu à un autre modèle connecté ou d'attendre.
- **OBT-060** Chaque agent a une liste ordonnée de modèles de secours (8 au plus), chacun avec son propre effort de raisonnement.
- **OBT-061** En mode automatique, l'agent passe au premier modèle de secours disponible quand sa limite est atteinte et revient à son modèle d'origine quand la retenue se termine ; un choix manuel de modèle annule ce retour.
- **OBT-062** Une erreur du fournisseur (et pas seulement une limite d'usage) peut aussi faire basculer l'agent sur un modèle de secours ; l'état de l'agent précise la cause.
- **OBT-063** L'utilisateur peut regrouper les comptes d'un fournisseur en réserve : soit les agents remplissent un compte jusqu'à l'approche de sa limite (85 % d'une fenêtre courte, 95 % d'une longue) avant de passer au suivant, soit ils sont répartis sur les comptes ayant le plus de marge.
- **OBT-064** Quand Codex accorde au compte un crédit de remise à zéro, l'utilisateur peut le dépenser depuis les réglages ; les agents retenus repartent aussitôt.
- **OBT-065** Quand un forfait ChatGPT dispose de crédits, les tours continuent après épuisement de la fenêtre au lieu d'être retenus.
- **OBT-066** Le sélecteur de modèle affiche une pastille de limite, avec l'heure de remise à zéro, quand une fenêtre épuisée bloque tous les modèles d'un fournisseur.
- **OBT-067** Chaque routine choisit quoi faire à la limite d'usage : attendre la remise à zéro ou sauter l'exécution, alors notée comme annulée.
- **OBT-068** Les messages et exécutions envoyés par scripts locaux sont plafonnés par agent et par heure (30 par défaut, réglable jusqu'à 1 000).
- **OBT-069** L'utilisateur achète des crédits prépayés pour son compte ou pour un serveur, et le propriétaire les déplace de l'un à l'autre.
- **OBT-070** Chaque compte reçoit une fois des crédits de bienvenue ; une licence payante ajoute des crédits chaque mois ; un code peut être échangé contre des crédits.
- **OBT-071** Une génération dont le coût dépasse un seuil (50 crédits par défaut, réglable) demande une approbation ; la carte montre modèle, prix et prompt et permet de changer de modèle.
- **OBT-072** Quand les crédits manquent ou que leur usage par les agents est désactivé, l'agent attend et pose la question dans la discussion.
- **OBT-073** Un rapport d'usage ventile la consommation par modèle et par agent, sur l'ordinateur local comme sur un serveur rejoint.

## Discussions, fils et salons

- **OBT-074** Chaque agent a un fil principal et des fils secondaires affichés en onglets ; l'utilisateur en ouvre un par un bouton d'ajout.
- **OBT-075** Un fil secondaire a sa propre conversation, sa file, sa progression et son résultat, mais partage l'identité, le dossier et les réglages de l'agent.
- **OBT-076** Un fil peut être renommé, archivé (réouvert dès qu'on y écrit) ou supprimé avec annulation pendant quelques secondes ; le fil principal ne peut être ni archivé ni supprimé.
- **OBT-077** Un agent peut répartir un travail en plusieurs tâches parallèles (8 ouvertes au plus) dont les résultats reviennent au fil principal, où il les combine.
- **OBT-078** Une page des tâches liste celles de tous les agents du serveur et ouvre une tâche à côté de la liste ; une tâche qui attend une personne remonte dans la rubrique des éléments à traiter.
- **OBT-079** Un salon réunit plusieurs agents autour d'un objectif, avec un agent responsable désigné et un historique commun ; tout membre humain du serveur peut le lire et l'utiliser.
- **OBT-080** Dans un salon, la demande va d'abord au destinataire explicitement nommé ou concerné par la réponse ; sinon le modèle du responsable choisit les membres dont le domaine est touché, et une demande floue va au seul responsable.
- **OBT-081** Chaque membre sélectionné reçoit sa propre tâche pour la même demande et répond sans voir les réponses des autres à cette demande ; un message qui mentionne un membre obtient toujours une réponse.
- **OBT-082** Un salon offre les commandes arrêter, reprendre, réattribuer, archiver et restaurer ; archiver arrête le travail et conserve les données.
- **OBT-083** Un salon peut avoir une image ou une icône, ses propres mémoires et routines, jusqu'à 8 dossiers de l'ordinateur partagés entre ses agents, et un réglage désignant qui peut y utiliser le navigateur.
- **OBT-084** L'utilisateur et les agents peuvent épingler un message, y réagir, y répondre en le citant et citer un extrait d'une page produite par un agent.
- **OBT-085** Taper un arobase suivi de quelques caractères retrouve les fils d'un agent par leur nom ou par le contenu de leurs messages.
- **OBT-086** La barre latérale propose dossiers, onglets (tout, non lus, dossiers choisis), filtres (agents, salons, non lus, en cours), tri par activité récente et un groupe des discussions non lues placé sous les éléments à traiter.
- **OBT-087** Une discussion peut être marquée lue ou non lue ; le compteur d'un agent ne compte que son fil principal, les fils secondaires non lus étant signalés par une pastille sans nombre.
- **OBT-088** Une recherche globale couvre messages, fichiers et routines et ne compte pas les contenus des agents fermés au membre.
- **OBT-089** Un message accepte jusqu'à 10 fichiers, 100 Mo par fichier et 250 Mo au total, y compris audio et vidéo, transmis tels quels à l'agent.
- **OBT-090** Une bibliothèque rassemble les images et fichiers de toutes les discussions du serveur, avec dossiers par agent, trois vues, favoris, sélection multiple, annulation des déplacements et un groupe pour les fichiers d'agents supprimés.
- **OBT-091** L'utilisateur peut dicter un message, tenir une conversation vocale (appui pour parler, délai de silence réglable) et faire lire les réponses à voix haute.
- **OBT-092** Un tableau de bord reçoit des cartes (graphiques, chiffres, notes) posées par les agents, déplaçables et redimensionnables ; un agent peut en rafraîchir une à intervalle régulier.

## Messages entre agents et fichiers

- **OBT-093** Les agents s'envoient des messages, des réponses, des réactions, des images et des fichiers par un transfert géré.
- **OBT-094** Avant de refuser une tâche hors de son profil, un agent consulte la liste de ses coéquipiers et délègue à celui dont le rôle correspond ; dans un salon, uniquement à un membre du salon.
- **OBT-095** Un travail délégué exige une réponse au demandeur ; si l'agent n'en envoie pas, le produit transmet lui-même sa réponse finale comme résultat.
- **OBT-096** Un tour déclenché par le message d'un coéquipier s'affiche et compte comme non lu, mais ne produit ni notification ni son.
- **OBT-097** Seul le tour qui répond finalement à la personne à l'origine de la chaîne de délégation déclenche la notification.
- **OBT-098** Une simple mise à jour d'un coéquipier qui n'attend pas de réponse peut se terminer sans rien afficher.
- **OBT-099** Dans un tour lancé par un membre, l'agent ne voit et ne joint que les agents que ce membre a le droit d'utiliser, et cette restriction suit toute la chaîne de délégation.
- **OBT-100** Les agents partagent des tables de données : tous lisent et écrivent les lignes, seul l'agent propriétaire modifie ou supprime la table, et l'utilisateur peut supprimer n'importe laquelle.
- **OBT-101** Cliquer un lien de fichier ou de dossier dans une discussion l'ouvre dans un onglet du panneau latéral ; ce que la personne peut ouvrir ne dépend pas du niveau d'accès de l'agent.
- **OBT-102** Un agent peut ranger un fichier joint dans un dossier de la bibliothèque et réorganiser ses dossiers à la demande.
- **OBT-103** Un serveur s'exporte en « modèles » (agents et réglages) ou en « tout » (historique, fichiers, salons, workflows, routines, compétences) et s'importe ailleurs, y compris depuis le client web, sans limite de taille.

## Navigateur intégré et extension

- **OBT-104** Un navigateur intégré et persistant est ouvert, inspecté et piloté par les agents ; chaque onglet appartient à un agent et à un fil.
- **OBT-105** Rien ne ferme un onglet à la fin d'un tour : l'agent décide de sa fermeture, ce qui permet au tour suivant de reprendre la page.
- **OBT-106** Chaque agent utilise un profil de navigateur : partagé, propre à l'agent, ou un profil nommé commun à plusieurs agents pour partager des connexions ; un agent peut réaffecter des profils sur demande.
- **OBT-107** Une page de connexion destinée à une autre personne s'ouvre dans une session privée effacée à la fermeture.
- **OBT-108** L'utilisateur peut prendre la main sur un onglet ; pendant ce temps aucun outil d'agent n'y touche.
- **OBT-109** Devant une page de connexion, l'agent demande une prise de contrôle et attend ; dans une routine, il signale la connexion requise au lieu d'attendre.
- **OBT-110** Un mot de passe est saisi via une carte sécurisée : l'agent ne le voit jamais, et pendant la saisie capture, inspection, enregistrement et saisie à distance sont bloqués.
- **OBT-111** Un coffre conserve identifiants, cartes, coordonnées et clés d'API ; l'administrateur choisit quels agents utilisent chaque élément, et un agent peut demander l'ajout d'un élément manquant.
- **OBT-112** Un identifiant du coffre peut porter un code de validation en deux étapes que l'agent saisit sans jamais voir la clé.
- **OBT-113** Le produit remplit aussi depuis des gestionnaires de mots de passe tiers (1Password, Bitwarden, Proton Pass).
- **OBT-114** Quand une page ou un agent demande la position géographique, une carte propose de bloquer, d'autoriser une fois ou d'autoriser toujours ; rien n'est envoyé avant la réponse.
- **OBT-115** En vue plein écran, l'utilisateur clique des éléments de page, y attache des notes et les envoie ensemble à l'agent.
- **OBT-116** Avec l'option d'apprentissage activée (désactivée par défaut), l'agent apprend de la navigation faite par l'utilisateur quand celui-ci pilote son navigateur.
- **OBT-117** Les agents peuvent « regarder » une vidéo en ligne : titre, auteur, compteurs, images fixes et transcription quand la reconnaissance vocale est disponible.
- **OBT-118** Un client web reproduit l'interface de l'ordinateur (barres, discussions, salons, bibliothèque, workflows, réglages du serveur) et invite d'abord à l'application mobile sur téléphone.
- **OBT-119** Une extension Chrome ouvre le produit dans le panneau latéral du navigateur : agents épinglés, discussions, salons, dossiers, réglages d'agent, dictée, collage d'images.
- **OBT-120** Depuis l'extension, l'agent peut lire et utiliser les onglets Chrome ouverts de l'utilisateur.
- **OBT-121** L'extension se connecte sans code e-mail : elle affiche un nombre, et l'utilisateur touche ce même nombre parmi trois dans une application déjà connectée ; un mauvais choix bloque la demande, qui expire en cinq minutes.
- **OBT-122** Les demandes de connexion de l'extension peuvent être refusées et mises en veille (1 h, 8 h, 24 h ou jusqu'à réactivation) et sont plafonnées par heure.

## Pilotage de l'ordinateur

- **OBT-123** Une fonction optionnelle permet aux agents de piloter le bureau (captures, lecture d'accessibilité, souris, clavier) sur macOS, Windows et Linux, avec un pilote livré dans l'application et offert à tous les fournisseurs.
- **OBT-124** Seul macOS exige des autorisations (enregistrement d'écran et accessibilité), accordées à l'application elle-même ; aucune demande n'apparaît tant que la fonction n'est pas utilisée.
- **OBT-125** Chaque agent a sa propre session de pilotage ; un contour et un curseur distincts signalent chaque agent actif (jusqu'à 8).
- **OBT-126** Le menu de la zone de notification liste les agents qui pilotent l'ordinateur et permet d'arrêter le pilotage d'un agent sans arrêter son tour.
- **OBT-127** Les tâches parallèles lancées par un agent s'exécutent sans pilotage du bureau ; le fil principal, les fils de routine et les salons le conservent.
- **OBT-128** Un bureau à distance diffuse l'écran de l'hôte vers un autre ordinateur, le client web ou le téléphone.
- **OBT-129** Le propriétaire choisit quels rôles peuvent ouvrir une session de bureau à distance et si la personne présente doit accepter chaque session ; sans réponse en 30 secondes, la demande est refusée.
- **OBT-130** Une session distante déclenche une notification sur l'hôte et un élément de menu nommant le membre, avec arrêt de toutes les sessions ; une session sans spectateur pendant 60 secondes se termine.
- **OBT-131** Un panneau vérifie les autorisations et l'état du bureau à distance et propose un test local (cliquer une cible, taper un code) puis un test depuis un autre ordinateur.
- **OBT-132** Un serveur sans écran fournit aux agents un affichage virtuel de taille réglable, sans dock ni îlot.
- **OBT-133** Le panneau latéral d'un agent local offre un terminal complet ouvert dans son dossier, dont le shell survit à la fermeture du volet.
- **OBT-134** L'administrateur voit les programmes laissés en fonctionnement par les agents sur un serveur et peut les arrêter.

## Routines, webhooks et automatisation

- **OBT-135** Une routine est une consigne enregistrée pour un agent ou un salon, déclenchée par un horaire, une seule fois, ou par un webhook.
- **OBT-136** Une routine se crée depuis les réglages, depuis une vue calendrier en cliquant un jour, ou en le demandant à l'agent.
- **OBT-137** Un flux de calendrier local (30 prochains jours) expose les exécutions à venir aux applications de calendrier de la machine, par une adresse secrète révocable.
- **OBT-138** Une exécution sans rien à signaler se termine en silence : pas de message, de notification ni de non-lu ; un lancement de test n'est jamais silencieux.
- **OBT-139** L'agent peut déclarer qu'une exécution a échoué ; elle apparaît en échec dans l'historique avec le motif, et n'est jamais silencieuse.
- **OBT-140** Une routine planifiée peut commencer par un script de vérification (60 secondes au plus) qui évite tout tour de modèle quand il n'y a rien de nouveau ; seul l'agent le définit, une personne ne peut que le retirer.
- **OBT-141** Une routine s'exécute dans la discussion de l'agent ou dans un fil dédié réutilisé d'une fois sur l'autre ; la discussion montre alors un repère avec un lien vers le fil.
- **OBT-142** Chaque exécution démarre une session neuve qui reçoit un rappel borné des exécutions et messages récents ; un court résumé de la réponse est reporté dans le contexte de la discussion.
- **OBT-143** Une exécution peut mettre sa propre routine en pause ; la liste indique quelle exécution l'a fait.
- **OBT-144** Après une veille, chaque routine en retard s'exécute une seule fois ; un réglage par routine décide de sauter ou de rattraper l'exécution manquée quand l'application était fermée.
- **OBT-145** Une routine webhook a sa propre adresse et son propre secret de signature, montré une seule fois ; un hôte en accepte 64 au plus.
- **OBT-146** Un webhook peut exiger un type d'événement et jusqu'à 128 filtres d'égalité sur les données ; un événement non conforme est enregistré comme ignoré avec sa raison.
- **OBT-147** Chaque requête doit être signée et horodatée à 5 minutes près ; un identifiant de livraison déjà vu dans les 7 jours ne relance pas la routine.
- **OBT-148** Le corps est limité à 512 Kio ; des données trop longues arrivent à l'agent tronquées avec le chemin d'un fichier complet.
- **OBT-149** Le relais public ne conserve pas les requêtes quand l'hôte est hors ligne (l'expéditeur doit réessayer) ; une requête réveille un serveur hébergé endormi.
- **OBT-150** L'adresse accepte aussi le format Standard Webhooks (Svix, Clerk, Resend, Composio) avec le secret fourni par l'expéditeur.
- **OBT-151** Un agent peut créer ou modifier une routine webhook sur demande d'une personne (jamais depuis une routine ou un autre agent) sans recevoir le secret ; le secret peut lui être confié comme clé privée après confirmation.
- **OBT-152** L'éditeur envoie un événement de test signé qui apparaît dans l'historique.
- **OBT-153** Les données d'un événement sont présentées à l'agent comme données externes, sans pouvoir accorder d'outil ni contourner une approbation.
- **OBT-154** Une interface locale réservée à la machine, activée agent par agent et éteinte par défaut, permet à un script d'envoyer un message, d'attendre la réponse, de lancer une routine, de lire et traiter questions et approbations, de changer modèle ou compte et d'ouvrir une nouvelle discussion.
- **OBT-155** Cette interface n'écoute que sur la boucle locale, change de jeton et de port à chaque démarrage, refuse les requêtes venant d'une page web, et ne peut pas presser un bouton réservé au propriétaire ni répondre à une question secrète.
- **OBT-156** Un outil en ligne de commande l'accompagne, avec des codes de sortie distincts pour terminé, échec, attente d'une personne, délai dépassé et application absente.
- **OBT-157** Une clé de réessai stable évite pendant 24 heures qu'un même message de script soit livré deux fois.
- **OBT-158** Un agent peut lancer une commande longue en arrière-plan et demander à être réveillé à sa fin par l'exécution d'une routine.
- **OBT-159** Un enchaînement de routines transmet la réponse d'une routine à d'autres agents ; un agent à plusieurs entrées les attend toutes, et l'ensemble peut être arrêté.
- **OBT-160** Un workflow est un graphe d'étapes (déclencheurs horaire, webhook, GitHub, Discord, Telegram, Slack ; agents, modèles, conditions, approbations, images, vidéos, sorties) éditable sur un canevas.
- **OBT-161** Un workflow offre modèles de départ, versions restaurables, pause, export et import en fichier, relance depuis une étape, champs de réponse typés réutilisables, dossiers et curseurs des autres personnes présentes.
- **OBT-162** Une routine ou l'agent, dans la discussion de l'utilisateur, peut lire une conversation Slack, Discord, Telegram ou WhatsApp connectée, par exemple pour un résumé quotidien.

## Compétences et plugins

- **OBT-163** Une compétence est un dossier contenant un fichier de description au format Agent Skills ; elle s'installe par agent et est copiée là où chaque fournisseur la lit.
- **OBT-164** Un agent peut créer une compétence à partir d'une méthode réutilisable ; elle rejoint une bibliothèque locale partagée et est activée pour lui.
- **OBT-165** Les révisions d'une compétence sont versionnées ; mettre à jour la bibliothèque ne modifie pas les copies installées, mises à jour explicitement, et les fichiers modifiés localement sont protégés.
- **OBT-166** L'apprentissage de compétences se règle sur automatique, demander d'abord ou désactivé ; en automatique, l'agent corrige aussi sa compétence après une correction ou un échec.
- **OBT-167** L'utilisateur peut supprimer une compétence de la bibliothèque ; la confirmation liste les agents qui l'utilisent.
- **OBT-168** Une place de marché propose agents, compétences et applications ; une compétence peut porter un exemple de demande inséré dans le brouillon sans l'envoyer.
- **OBT-169** Un plugin associe une application (serveur MCP) et des compétences ; l'installation est tout ou rien, et le serveur reste désactivé tant que ses identifiants manquent.
- **OBT-170** L'utilisateur ajoute ses propres serveurs MCP et choisit quels agents utilisent chaque serveur ; sur un serveur rejoint, celui ajouté par un membre ne tourne que dans les agents que ce membre gère.
- **OBT-171** L'usage d'un outil MCP peut exiger un consentement (demander d'abord ou toujours autoriser) ; formulaires et pages de connexion demandés par un serveur MCP s'affichent en cartes.
- **OBT-172** Sur demande, un agent ajoute, modifie, active, teste ou retire un serveur MCP, chaque changement attendant une approbation.

## Intégrations et e-mail

- **OBT-173** Un catalogue de plus de deux cents applications tierces se connecte par navigateur, clé de service ou jeton, et se transforme en outils pour les agents.
- **OBT-174** La page de connexion d'un service ouverte sur un serveur distant est relayée vers l'appareil de l'utilisateur, avec copie possible du lien.
- **OBT-175** Slack se connecte par une application unique : une mention ou un message direct ouvre une conversation dans le fil, traitée par un agent orchestrateur qui répond ou confie le travail à l'agent le plus adapté.
- **OBT-176** Dans Slack, des réactions indiquent réception et fin, un message d'attente est remplacé par la réponse, l'approbation se fait dans le fil par l'auteur seulement, et un mot d'arrêt stoppe la demande.
- **OBT-177** Discord, Telegram et WhatsApp se connectent de façon analogue ; pour WhatsApp, on choisit les contacts et groupes autorisés, éventuellement en lecture seule, et on peut couper les réactions d'état et le message d'attente.
- **OBT-178** Chaque connexion de messagerie garde sa liste de faits (32 de 500 caractères au plus), visible dans toutes ses conversations et distincte des mémoires privées de l'agent ; un fait venant d'un message direct n'est pas enregistré.
- **OBT-179** Un agent peut publier de sa propre initiative dans un lieu connecté, sans liste d'autorisation ni approbation ; une routine ne publie que si son exécution le fait explicitement.
- **OBT-180** Les messages WhatsApp des discussions autorisées sont conservés 90 jours avec leurs fichiers (2 Go par numéro) et sont consultables par mots ou par date.
- **OBT-181** Une page e-mail expérimentale, activée par l'administrateur, connecte une boîte IMAP/SMTP, partagée par l'équipe sur un serveur rejoint.
- **OBT-182** L'e-mail offre dossiers, étiquettes, règles par adresse ou domaine, brouillons automatiques, copie et réponse à tous, pièces jointes, alias, envoi depuis toute adresse du domaine, modèles, signatures, dictée et trois suggestions de réponse.
- **OBT-183** Après l'envoi d'un e-mail, une annulation reste possible pendant 5 secondes.
- **OBT-184** Les images distantes d'un e-mail ne se chargent que sur demande, pour ne pas révéler la lecture à l'expéditeur.
- **OBT-185** Un CRM expérimental réservé aux administrateurs suit prospects et clients, se relie à Stripe en lecture seule, et les agents autorisés n'y proposent que des changements à approuver.
- **OBT-186** Les agents peuvent payer des sites en cryptomonnaie depuis un portefeuille protégé par clé d'accès, avec plafond quotidien et carte de paiement affichée dans la discussion.

## Serveurs (local, auto-hébergé, hébergé) et synchronisation

- **OBT-187** Le produit fonctionne d'abord en local ; l'ordinateur peut être publié comme serveur et d'autres personnes invitées, sans lancer une seconde instance.
- **OBT-188** Les clients rejoignent l'hôte par connexion directe pair à pair, avec repli sur un relais ; le service central ne garde que comptes, adhésions et invitations, et ne transporte ni discussions, ni fichiers, ni commandes.
- **OBT-189** Un serveur sans écran s'installe sur une machine Linux par une commande, se rattache au compte par code e-mail et se pilote par des commandes de connexion, nom, état, journaux, mise à jour et redémarrage.
- **OBT-190** Le même serveur existe en conteneur Docker (avec page de configuration web optionnelle), en application Umbrel et en paquet Nix.
- **OBT-191** L'application fournit la commande d'installation d'un serveur sur une autre machine ; un agent peut aussi l'installer par SSH après approbation de la commande.
- **OBT-192** Un serveur hébergé par l'éditeur tourne quand l'ordinateur de l'utilisateur est éteint ; il s'endort après environ 15 minutes sans usage en gardant ses données.
- **OBT-193** Un serveur endormi est réveillé par un client, avant sa prochaine routine planifiée, par un message de messagerie adressé au produit, par un webhook ou par la montre.
- **OBT-194** Les serveurs hébergés se louent par formules avec paliers de stockage ; à la fin d'une formule, un compte à rebours précède la suppression et un renouvellement sous 14 jours restaure les données.
- **OBT-195** Un serveur qui n'arrive plus à démarrer garde une interface minimale indiquant à chaque membre la raison générale et la version, sans chemin ni secret.
- **OBT-196** Après trois démarrages ratés d'une nouvelle version, une fenêtre de récupération propose de réessayer, d'exporter les diagnostics, d'ouvrir le dossier de données ou de télécharger une version capable de lire les données.
- **OBT-197** Une version plus ancienne refuse de démarrer sur des données écrites par une version plus récente, sans rien modifier.
- **OBT-198** Clients et serveurs négocient les fonctions disponibles : une fonction absente d'un serveur ancien est masquée, et un client trop ancien est invité à se mettre à jour.
- **OBT-199** Chaque serveur peut choisir sa région de mise en relation d'après la latence mesurée.
- **OBT-200** L'administrateur redémarre un serveur depuis l'application ; les membres voient en quelques secondes qu'un serveur est hors ligne.
- **OBT-201** Par défaut, les discussions ne chargent aucun contenu depuis d'autres sites ; un réglage du serveur l'autorise.

## Mobile, montre, voiture

- **OBT-202** Les applications iPhone et Android s'appairent par code QR et donnent accès aux agents, discussions, salons, tâches, file d'attente éditable et réglages.
- **OBT-203** Approbations et questions se traitent en un geste ; le texte complet d'une longue approbation est transmis au téléphone.
- **OBT-204** Le téléphone ne reçoit les notifications d'un hôte qu'après un temps d'inactivité de l'ordinateur, réglable de 30 secondes à 10 minutes ou désactivable.
- **OBT-205** Les notifications poussées sont chiffrées pour l'appareil et peuvent contenir un aperçu de la réponse ; un type de notification se coupe par un interrupteur dédié.
- **OBT-206** Pendant une conversation vocale avec un agent, le téléphone ne reçoit pas de notification de réponse de cet agent.
- **OBT-207** Sur iPhone, une activité en direct montre l'agent au travail et l'étape de son plan ; Android offre un équivalent, alimenté même application fermée.
- **OBT-208** Le serveur envoie au téléphone une liste unique de ce qui attend l'utilisateur, tous agents confondus.
- **OBT-209** La montre Apple dialogue directement avec le serveur, de bout en bout chiffré, sans l'iPhone ; ses widgets et complications sont rafraîchis par le serveur, et Wear OS offre l'équivalent.
- **OBT-210** La montre cesse de fonctionner dès que l'iPhone associé est déconnecté ou révoqué.
- **OBT-211** En voiture (CarPlay, Android Auto), des onglets agents, salons et workflows s'affichent ; l'écran ne montre jamais le texte d'un message, seulement noms, compteurs et états.
- **OBT-212** En voiture, une conversation vocale ne démarre qu'avec un profil vocal enregistré au micro de la voiture, pour ne pas prendre la réponse diffusée pour la voix de l'utilisateur.
- **OBT-213** En voiture, une demande est lue à voix haute et l'autorisation n'est possible qu'après lecture complète ; une demande impossible en voiture reste en attente.
- **OBT-214** En voiture, un workflow se lance et l'application annonce sa fin, son échec ou son attente d'approbation.
- **OBT-215** Le bureau à distance de l'hôte s'affiche aussi sur le téléphone.
- **OBT-216** La déconnexion sur mobile supprime la connexion locale même hors ligne ; la révocation distante se termine dès que le service est joignable.

## Comptes, jetons d'accès, équipe

- **OBT-217** Le compte est facultatif et se crée par code à usage unique envoyé par e-mail (au moins un chiffre et une lettre).
- **OBT-218** Une connexion inutilisée 180 jours expire ; la liste des appareils connectés permet d'en révoquer un, ce qui ferme aussitôt sa liaison en direct.
- **OBT-219** Les clients utilisent des jetons d'accès de courte durée (10 à 30 minutes) renouvelés avant terme ; une connexion révoquée cesse de fonctionner en 60 secondes au plus.
- **OBT-220** Un serveur a trois rôles (propriétaire, administrateur, membre) et des rôles personnalisés fixant, agent par agent, un niveau d'accès parmi quatre ; un rôle général s'applique à tous.
- **OBT-221** Un membre reçoit le niveau le plus élevé de ses rôles ; propriétaires et administrateurs ont toujours tous les droits, et un nouvel agent est ouvert à tous tant qu'il n'est pas restreint.
- **OBT-222** Un membre limité à la consultation d'un agent ne peut ni le renommer, ni changer son image, ni voir ou piloter ses onglets de navigateur.
- **OBT-223** Un journal d'audit montre aux administrateurs les changements d'accès (arrivées, départs, rôles, niveaux), en conservant les noms d'époque.
- **OBT-224** Le propriétaire relie un serveur au fournisseur d'identité de l'entreprise (OpenID Connect) : test de connexion obligatoire avant enregistrement, domaine prouvé par enregistrement DNS, domaines de messagerie publics refusés.
- **OBT-225** Le propriétaire transfère un serveur à un autre compte par e-mail, avec acceptation du destinataire.
- **OBT-226** Tout membre peut importer des agents ; exporter, restaurer et gérer les fournisseurs est réservé aux propriétaires et administrateurs.

## Sécurité et confidentialité

- **OBT-227** Après un consentement explicite au premier lancement, les agents en accès complet lisent et modifient des fichiers, exécutent des commandes, utilisent le réseau et pilotent le navigateur sans confirmation par action.
- **OBT-228** Limites garanties : une page web ne peut atteindre les fonctions privilégiées de l'application, les pièces jointes gérées ne sortent pas de leur stockage, et un onglet reste attaché à son agent et à son fil.
- **OBT-229** Journaux, erreurs et diagnostics masquent jetons, clés d'API, en-têtes et mots de passe.
- **OBT-230** Les secrets (signature de webhook, clés de points d'accès) sont chiffrés avec le stockage sécurisé du système.
- **OBT-231** Le produit avertit que tous les agents d'une machine peuvent lire les fichiers de clés des autres, le choix d'agents par clé étant une règle d'usage et non une cloison.
- **OBT-232** Les statistiques d'usage du produit n'incluent ni texte de message, ni site visité, ni nom.
- **OBT-233** Les vulnérabilités se signalent en privé avec accusé de réception sous sept jours ; seule la dernière version reçoit des correctifs.

## Diagnostic, dépannage, export

- **OBT-234** Le menu du compte exporte une archive locale (profils d'agents, conversations, files, pièces jointes gérées), sans identifiants, cookies ni fichiers de travail.
- **OBT-235** Un export de diagnostics contient versions, états de capacités, compteurs agrégés et mesures de ressources, sans conversation, adresse visitée, e-mail ni chemin.
- **OBT-236** Chaque fournisseur en erreur propose de copier ses diagnostics ; le menu d'aide ouvre un formulaire de signalement prérempli.
- **OBT-237** Au lancement, une discussion séparée de son agent lui est automatiquement rendue.
- **OBT-238** L'état de l'application se réinitialise en déplaçant son dossier de données, les dossiers de travail des agents étant conservés à part ; la désinstallation ne touche pas aux outils des fournisseurs.
- **OBT-239** Une page d'état publique avec flux d'abonnement suit les services ; l'équipe éditrice reçoit incidents et maintenances par webhooks signés.

## Apparence et réglages

- **OBT-240** Thème clair, sombre ou système ; des fichiers de palette déposés dans un dossier sont listés comme thèmes et appliqués à chaud.
- **OBT-241** L'utilisateur choisit une couleur de fond par thème, un décor animé ou une vidéo derrière la fenêtre ; un agent peut créer et appliquer un décor assorti, avec annulation.
- **OBT-242** Polices d'interface et de code, flou d'arrière-plan, visages animés et animation de démarrage sont réglables, notamment pour les machines lentes.
- **OBT-243** Un dock d'agents flottant au bord de l'écran et un îlot d'état en haut de l'écran montrent les agents et ce qui attend ; ils sont redimensionnables, masquables et réordonnables, et on peut y répondre sans ouvrir la fenêtre principale.
- **OBT-244** Le panneau latéral accueille des volets (navigateur, fichiers, fils, terminal, question annexe) en onglets, divisibles en trois groupes superposés au plus.
- **OBT-245** Tous les raccourcis clavier sont listés, modifiables et réinitialisables, par appareil.
- **OBT-246** L'interface existe en anglais et une quinzaine d'autres langues, avec mise en page de droite à gauche pour l'arabe et l'hébreu.
- **OBT-247** Les réglages de voix offrent plusieurs modèles de reconnaissance locale notés selon les langues préférées, un nettoyage de dictée et des voix de synthèse tierces avec clé personnelle.
- **OBT-248** Les valeurs par défaut des nouveaux agents (scripts locaux, nouvelles discussions lancées par l'agent, plan avant les longues tâches, injection en cours de tour) se règlent pour tout le serveur.
- **OBT-249** Sur macOS, quitter l'application peut exiger un appui maintenu tant que des agents travaillent.
