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
