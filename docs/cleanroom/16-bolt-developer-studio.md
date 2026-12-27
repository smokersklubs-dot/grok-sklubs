# DV01–DV10 — REA salle blanche bolt.diy / SKLUBOT Developer Studio

Date : 2026-12-16. Demande du propriétaire : Developer Studio doit devenir un outil propre à Sklubot, vendable, au niveau des constructeurs d'applications par IA (bolt.diy, OpenHands), sans reprendre leur code.

## Source étudiée et frontière de la salle blanche

| Élément | Valeur |
|---|---|
| Source fonctionnelle | README public du dépôt `stackblitz-labs/bolt.diy` (lecture seule, 16/12/2026) |
| Licence | bolt.diy : **MIT**. Il s'appuie sur la technologie WebContainers, soumise à des **conditions commerciales séparées** pour un déploiement en entreprise : **ne pas l'utiliser**. Aucune reprise de code. |
| Méthode | Documentation publique seulement ; rien cloné, installé ni exécuté. Aucun code, invite système, texte ni nom interne repris. |
| Limite | REA = reproduction indépendante de comportements, pas une garantie juridique. |

## Ce que fait bolt.diy (comportements observables)

- Un espace de travail avec éditeur de code, terminal et visionneuse des différences, ouvert dès qu'une conversation démarre.
- Un aperçu en direct de l'application pendant sa construction.
- Le choix du modèle à chaque demande, parmi plus de 20 fournisseurs, dont des modèles locaux.
- Le clonage et l'envoi vers un dépôt git, l'export en ZIP et la restauration d'instantanés.
- Le déploiement en un clic vers des hébergeurs.
- Le choix automatique d'un projet de départ selon le framework demandé, et une bibliothèque d'invites.

## Ancrages natifs Sklubot existants

Chaque bot a déjà son ordinateur Linux (`computer.ts`, `linux.ts`, `agent/mycomputer.ts`), ses fichiers (bibliothèque), un terminal natif (`native-terminal.ts`, désactivé), la publication de pages (`agent/pagetools.js`, Créations → Pages), le Tableau de travail et la prise de main de l'écran. `DeveloperStudio.tsx` est aujourd'hui marqué « presentation only, no engine » : 6 raccourcis vers ces écrans.

## Écarts constatés en production le 16/12/2026

- Le terminal demande `SKLUBOT_NATIVE_TERMINAL=1`, un serveur non hébergé, le shell activé et `tmux` dans l'image. Il ne peut donc jamais marcher pour un client, et l'écran affiche « Indisponible » sans raison.
- Pas d'éditeur, pas d'aperçu, pas de git, pas de déploiement propres au studio.

## Décision préalable

Ce studio est le chantier le plus lourd. **Recommandation : le masquer dans la version officielle** et le livrer en version 2, en partant de ce qui marche déjà (bot qui code sur son ordinateur + Pages). La feuille de route ci-dessous vaut pour la version 2.

## Feuille de route et preuves d'acceptation (version 2)

| ID | Comportement à obtenir | Preuve d'acceptation |
|---|---|---|
| DV01 | Espace de travail : arborescence du projet et éditeur de code sur les fichiers de l'ordinateur du bot, avec les différences visibles avant validation | Une modification de l'agent s'affiche en différences ; l'utilisateur l'accepte ou la refuse |
| DV02 | Aperçu en direct : l'application tourne sur l'ordinateur du bot, exposée par une adresse privée temporaire | L'aperçu se met à jour après une modification ; l'adresse expire et n'est pas indexable |
| DV03 | Journal des commandes : chaque commande lancée par l'agent, dans l'ordre, avec son résultat et sa durée | Une commande qui échoue montre sa sortie d'erreur ; rien n'est caché |
| DV04 | Terminal pour le client, isolé dans l'ordinateur de son bot, compatible avec le mode hébergé | Le terminal ouvre une session sur l'ordinateur du bot et jamais sur le serveur |
| DV05 | Projets de départ dessinés par Sklubot (site vitrine, boutique, tableau de bord) | Un projet de départ s'ouvre et s'affiche dans l'aperçu en moins de 2 minutes |
| DV06 | Git : cloner, valider, envoyer et ouvrir une demande de fusion avec le compte du client | Un envoi exige l'accord explicite de l'utilisateur, à chaque fois |
| DV07 | Déploiement en un clic vers la publication de pages de Sklubot, puis vers des hébergeurs externes | Le premier déploiement donne une adresse publique ; un retour à la version précédente est possible |
| DV08 | Instantanés et export ZIP du projet | Un instantané se restaure sans perte ; le ZIP s'ouvre ailleurs |
| DV09 | Modèle choisi par demande, avec coût estimé affiché | Le modèle utilisé s'affiche sur chaque réponse de l'agent |
| DV10 | Raisons affichées pour toute fonction indisponible, avec l'action à faire | Plus aucun « Indisponible » sans explication |

## Règles

- **Indépendance commerciale :** pas de WebContainers ni d'autre technologie à licence commerciale séparée ; l'exécution se fait sur l'ordinateur Linux du bot, déjà propre à Sklubot.
- Tout envoi externe (git, déploiement, publication) exige l'accord explicite de l'utilisateur.
- Ne pas reprendre : invites système, bibliothèque d'invites, textes et mise en page de bolt.diy.

## État au 18/12/2026 — décision du propriétaire : garder et finir le studio

Décision explicite du propriétaire (18/12) : Developer Studio est conservé et doit être fini et mis en place. Cette décision lève le gel FIN03 « aucune nouvelle fonctionnalité » pour ce studio seulement. La recommandation « masquer en version officielle » ci-dessus est donc remplacée. Branche `claude/developer-studio-fin`.

Principe retenu : le studio ne crée aucun nouveau moteur. Il réunit les moteurs déjà présents et ajoute seulement deux routes propriétaire (`server/src/developerstudio.ts`).

| ID | Ce qui marche, et par quel moteur | Niveau |
|---|---|---|
| DV01 | « Fichiers » : bibliothèque de l’agent et éditeur de texte avec contrôle de version au moment de l’enregistrement (`botfileops.ts`). Les différences d’un tour de l’agent s’acceptent ou s’annulent depuis la carte « Fichiers modifiés » (`snapshots.ts`). Les différences d’un worktree s’affichent dans « Worktrees de code ». | codé, testé hors ligne (tests existants) |
| DV02 | Aperçu dans l’Atelier pour les projets web. L’écran de l’ordinateur de l’agent sert aussi d’aperçu. **Pas d’adresse privée temporaire vers un serveur lancé sur l’ordinateur du bot** : il faut une origine séparée, que l’administrateur doit décider et héberger. Le studio l’affiche clairement (`livePreview.off = "origin"`). | partiel ; décision du propriétaire requise |
| DV03 | « Journal des commandes » : les commandes `shell` et `ssh_exec` de l’agent, lues dans le journal d’actions existant (`journal.ts`) et affichées dans l’ordre avec leur résultat (terminée, échouée, issue inconnue, refusée). Les commandes en arrière-plan (`jobs.ts`) montrent leur durée et le bouton Stop. La durée d’une commande simple n’est pas enregistrée par le journal. | codé, testé hors ligne |
| DV04 | Terminal natif existant (tmux), toujours en option (`SKLUBOT_NATIVE_TERMINAL=1`) et désactivé en mode hébergé. Sa tuile affiche la raison de l’arrêt. | inchangé ; non qualifié sur Docker réel |
| DV05 | « Nouveau projet » : trois projets de départ dessinés par Sklubot (site vitrine, boutique, tableau de bord). Le projet est un fichier HTML unique et original, avec des données fictives. Il est écrit dans la bibliothèque sans jamais écraser un fichier, puis enregistré comme version 1 d’une création. L’Atelier s’ouvre ensuite dessus, avec l’aperçu, le code, les versions, le ZIP et la publication (`lib/devStarters.ts`). | codé, testé hors ligne |
| DV06 | Worktrees (`worktree.ts`) et livraison git du tableau de travail (`workboardpr.ts`). Chaque envoi demande l’accord du propriétaire. | existant, raccordé |
| DV07 | Publication par les pages Sklubot, depuis l’Atelier. **Pas de déploiement vers des hébergeurs externes** (indiqué dans le studio). | partiel |
| DV08 | Versions et ZIP d’une création, dans l’Atelier. Nouveau : `GET /bots/:id/developer/export?path=` exporte un dossier de la bibliothèque en ZIP. Les fichiers et dossiers simples y entrent ; les liens sont exclus. `.git`, `node_modules` et les fichiers cachés comme `.env` sont exclus. La limite est de 2 000 fichiers et 50 Mo. Au-delà, l’export est refusé en entier (413) et n’est jamais partiel. L’export est journalisé. | codé, testé hors ligne |
| DV09 | Le choix du modèle à chaque demande se fait dans la conversation (sélecteur existant). Le studio n’affiche pas de coût estimé. | existant ; coût estimé non fait |
| DV10 | `GET /bots/:id/developer` donne l’état et la raison de chaque fonction : ordinateur, terminal, aperçu en direct, tâches en cours et ordinateurs SSH. Les tuiles désactivées affichent leur raison. Une section « Pas encore proposé » indique quoi utiliser à la place. | codé, testé hors ligne |

Mise en place : une adresse `?view=developer` ouvre maintenant le studio au rechargement ou depuis un lien partagé. Avant ce correctif, elle ne l’ouvrait qu’avec les boutons Précédent et Suivant (`web/src/lib/useRoute.ts`). Le studio fait aussi partie du contrôle responsive, en sens normal et de droite à gauche. La passe à 360, 390, 768 et 1 440 px a été réussie, avec des captures vérifiées dans la galerie de développement. Ce ne sont pas des captures Pixel Close comparées à une maquette.

Isolation : les deux routes sont réservées au propriétaire d’un agent individuel. Pour tout autre compte, la réponse est 404. Elles entrent dans `server/test/isolation.test.ts` par la règle générique `bots:id`. Le statut ne renvoie aucun secret, aucun hôte et aucun chemin. Tests : `server/test/developer-studio.test.ts` et `web/scripts/developer-studio.test.mjs`. Textes dans les 10 langues.

**Non fait ici :** validation en préproduction et en navigateur réel, captures Pixel Close du studio, terminal et SSH sur Docker réel, aperçu en direct sur une origine isolée, déploiement externe, coût estimé par demande. Aucune fusion ni aucun déploiement.


## DV02 — contrat de sécurité pour un futur aperçu privé de serveur (27/12)
Le serveur a déjà une origine facultative pour les pages statiques (`PAGES_ORIGIN`, exclusivement `/p/` et `/runtime/` sur cet hôte). Elle ne donne aucun accès au serveur de développement dans l’ordinateur du bot. Un port ou schéma différent sur le même nom d’hôte n’isole pas les cookies ; la configuration est refusée, et les secrets saisis par erreur ne sont pas inclus dans le diagnostic. Les cookies de session actuels sont host-only, HttpOnly et SameSite=Lax (`twofactor.ts`) ; un hôte distinct permet le fonctionnement de pages statiques sandboxées. Une passerelle dynamique devra faire ses propres vérifications, notamment un site séparé ou une preuve équivalente contre les requêtes cross-site et l’injection de cookies. Une configuration valide de l’origine statique ne prouve ni DNS ni la disponibilité du runtime. Le statut affiche « origin » sans adresse distincte valide, « runtime » lorsque l’adresse statique est configurée, et aucun bouton n'expose une route fictive.

Avant d'activer le futur service de prévisualisation :
- hôte HTTPS distinct, cookies d’application non émis/non transmis, aucune route app/API ni redirection vers l’origine app ; contrôle serveur de Host/Origin et CSP restrictive, pas de CORS permissif ni d’accès au stockage de session ;
- départ explicite du propriétaire : référence interne à un bot, workspace, révision, processus et port autorisé, pas d’URL/hôte/arbitraire fourni par le modèle, pas d’exposition générale au réseau ;
- autorisation opaque, temporaire et révocable, vérification à chaque ouverture et requête, isolation entre comptes et preview obsolète refusée ; aucun jeton ni secret dans le chat/log/référent ;
- reverse proxy limité au service explicitement réservé, suppression des en-têtes sensibles, cookies et redirections hors périmètre, limites temps/taille/connexions, arrêt/réconciliation après redémarrage, fermeture à la révocation ; HTTP streaming et WebSocket seulement après tests spécifiques ;
- publication séparée, avec accord et version identifiée ; ni aperçu ni fermeture ne publient, ne restaurent ou ne modifient une version existante. Contrôles réels distincts pour les deux comptes, le navigateur, les ports, les changements de révision, le redémarrage et la révocation ; ne pas activer sur une simple simulation.
Aucun chemin proxy n’a été ajouté ici. L’Atelier et l’écran du bot restent les alternatives existantes ; le runtime live reste bloqué en toute configuration.


### DV02.1 — aperçu HTML privé limité (preuve distincte du futur serveur live)
Le Developer Studio propose désormais l’aperçu d’une seule version HTML autonome enregistrée par le compagnon, dans ses Créations (sans publication préalable) ou une page déjà privée et sans fichiers annexes. Une autorisation opaque est générée sur action du propriétaire, valable 60 secondes, utilisable une seule fois, limitée à sa session, au compagnon/génération, au projet, à sa version actuelle et à l’origine distincte configurée. L’HTML enregistré est relu à son empreinte exacte ; un changement de version, de compte/session, la révocation ou le redémarrage invalident la prochaine lecture. Une ressource déjà livrée dans le navigateur ne peut pas être effacée à distance ; fermer l’éditeur retire son iframe locale. Aucun objet n’est créé, modifié, restauré ou publié.
Le cadre passif rend l’HTML et les styles directement sur l’hôte pages distinct, sans script, réseau, formulaires, navigation utilisateur, cookie, stockage ou ressource externe. Les applications nécessitant des scripts/une API ou un serveur en développement doivent être ouvertes dans l’Atelier ou sur l’ordinateur du bot ; le mode statique n’est pas HMR, pas WebSocket, pas une preuve d’exécution de l’application. Toute passerelle live reste désactivée. Les titres/versions de projets privés ne sont listés qu’au propriétaire du compagnon ; les jetons ne figurent pas dans le chat. Le jeton passe uniquement dans le corps d’une requête POST vers un chemin fixe, avec origine app vérifiée ; aucune URL portant un jeton. Les journaux du proxy/domaine restent à qualifier pour ne pas enregistrer le corps des demandes.
