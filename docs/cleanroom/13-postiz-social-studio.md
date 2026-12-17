# SO01–SO15 — REA salle blanche Postiz / SKLUBOT Social Studio

Date : 2026-12-16. Demande du propriétaire : Social Studio doit être **l'outil propre de Sklubot**, vendable, sans dépendre de Postiz ni de n8n. On s'inspire des comportements observables de Postiz, sans reprendre son code ni brancher son service dans le produit.

## Source étudiée et frontière de la salle blanche

| Élément | Valeur |
|---|---|
| Source fonctionnelle | README public du dépôt `gitroomhq/postiz-app` et pages publiques postiz.com (lecture seule, 16/12/2026) |
| Licence | **AGPL-3.0**. Toute reprise de code obligerait Sklubot (MIT) à publier ses sources sous AGPL : **interdit**. |
| Méthode | Lecture de la documentation publique seulement ; rien cloné, installé ni exécuté. Aucun code, texte d'interface, invite, nom interne, image ni schéma repris. Ce document est transmis seul à l'implémenteur. |
| Limite | REA = reproduction indépendante de comportements, pas une garantie juridique. |

## Ce que fait Postiz (comportements observables)

- Planifie et publie sur une trentaine de réseaux depuis un calendrier unique, avec publication croisée, posts répétés, délais, signatures et ensembles de posts.
- Mesure la performance des posts. En auto-hébergé, il faut ses propres applications développeur, avec les droits « statistiques ».
- Propose un copilote d'écriture, la génération d'images et de vidéos, le découpage de vidéos et un agent qui planifie seul.
- Permet à une équipe de commenter et de planifier ensemble.
- Expose une API publique avec webhooks, un SDK, un nœud n8n, un serveur MCP et une ligne de commande pour les agents.
- Connecte chaque réseau par le parcours OAuth officiel de la plateforme. En auto-hébergé, chaque plateforme exige sa propre application validée ; Meta, YouTube et TikTok peuvent prendre plusieurs semaines.

## Ancrages natifs Sklubot existants

`social-registry.ts`, `social-service.ts`, `social-publisher.ts`, `social-oauth.ts`, `social-store.ts`, et un module par famille de réseaux : `social-net-meta.ts`, `social-net-linkedin-x.ts`, `social-net-fediverse.ts`, `social-net-pins.ts`, `social-net-video.ts`, `social-net-chat.ts`, `social-net-nostr.ts`, et le bac à sable `social-net-sandbox.ts`. S'y ajoutent `social-local-policy.ts` (le verrou « mode local »), `social-agent-tools.ts` et, côté web, `SocialStudio.tsx` avec `components/social/*`.

**Le moteur existe déjà ; c'est la mise en service et le parcours qui manquent.** L'ancien branchement facultatif vers une instance Postiz a été **retiré du produit** le 16/12/2026 sur décision du propriétaire : aucun module, texte ni réglage ne le mentionne plus, et un compte Postiz restant est déconnecté au démarrage.

## Écarts constatés en production le 16/12/2026

- `SOCIAL_REMOTE_NETWORKS` est vide : le studio tourne en « Mode local ». Connexion des comptes, validation et publication sont désactivées.
- 0 compte connecté, 0 campagne. Les statistiques sont vides.
- Deux bandeaux d'avertissement sans action. Le bouton « Rédiger avec Client » est grisé sans raison affichée. Le compteur « Programmées » est coupé en deux.
- Le propriétaire a un compte Postiz et une connexion « Postiz API » dans son n8n. Ils servent à son usage personnel, pas au produit vendu.

## Observations sur un compte réel (16/12/2026)

Observation faite dans le compte Postiz du propriétaire, en lecture seule : une fenêtre de rédaction ouverte puis fermée sans enregistrer, aucune publication, aucun réglage modifié. Les comportements sont décrits avec nos mots ; aucun texte, aucune couleur, aucune mise en page ni aucun nom de fonction n'est à reprendre. Idéalement, l'implémenteur n'a pas vu l'outil et ne travaille qu'à partir de cette liste.

**Rédaction d'un post**
- On choisit les comptes de destination dans une rangée d'avatars, chacun marqué de l'icône de son réseau.
- Le texte est d'abord **commun** à tous les comptes choisis. Chaque compte a son onglet ; tant qu'on n'a pas « détaché » un compte, son texte suit le texte commun et reste verrouillé. Détacher un compte permet de modifier sa version seule.
- Un compteur de caractères affiche la limite du réseau le plus strict parmi ceux choisis.
- Une pastille d'alerte sur l'onglet d'un compte signale un manque bloquant pour ce réseau (par exemple une image ou une vidéo obligatoire).
- Un aperçu à droite imite l'affichage du réseau de l'onglet actif.
- Chaque réseau a ses options propres : type de publication (post, reel, story…), collaborateurs (avec une limite), son pour les reels, diffusion d'essai aux non-abonnés, et une **case « fait avec l'IA »** pour la transparence.
- On peut ajouter des commentaires ou une suite de posts (fil) sous le post principal.
- Étiquettes, répétition périodique, date et heure, « brouillon » ou « ajouter au calendrier ». La publication immédiate est un choix secondaire, pas le bouton principal.
- Fermer une rédaction non enregistrée demande une confirmation.

**Calendrier** : vues jour, semaine, mois et liste ; filtre ; navigation par période ; la colonne du jour est mise en évidence.

**Statistiques** : par compte, sur 7, 30 ou 90 jours, avec des indicateurs (impressions, vues, engagement, abonnés), leur évolution face à la période précédente, une courbe et les meilleurs posts.

**Médiathèque** : commune au compte, avec recherche par nom, envoi de fichiers et pagination.

**Agent** : discussion avec choix des comptes concernés et historique des conversations. Il programme un ou plusieurs posts et génère images et vidéos. Il est aussi utilisable comme serveur MCP.

**Réglages** : fuseau horaire, format d'heure, notifications par e-mail (succès, échec, rappel de régularité), équipes, webhooks, publication automatique depuis un flux RSS, signatures réutilisables, ensembles de posts, intégrations. Un compteur de jours consécutifs de publication encourage la régularité.

## Feuille de route et preuves d'acceptation

| ID | Comportement à obtenir | Preuve d'acceptation |
|---|---|---|
| SO01 | Mise en service native : applications développeur au nom de l'éditeur de Sklubot sur chaque réseau (Meta, LinkedIn, X, TikTok, YouTube, Pinterest), réseaux autorisés par configuration, état « publiable » affiché | Un post test va de « À valider » à « Publié » par l'API officielle du réseau, sans service tiers ; en mode local, l'écran dit pourquoi et quoi faire **Code livré le 16/12/2026** (application partagée `SOCIAL_APP_*`, bouton en un clic) ; reste la création des applications et leur validation par les plateformes. |
| SO02 | Premier écran sans compte : un seul appel à l'action « Connecte ton premier réseau », plus de bandeaux empilés | Un nouveau compte arrive sur cet écran ; une fois le réseau connecté, l'écran disparaît **En partie livré le 16/12/2026** : connexion en un clic, détails techniques repliés. |
| SO03 | Aperçu fidèle par réseau : longueur, coupure du texte, recadrage des médias, limites de chaque plateforme | Un même post montre 3 aperçus différents ; un dépassement de limite bloque la validation avec la raison |
| SO04 | Variantes par réseau : un post maître, une variante de texte et de médias par réseau, éditables séparément | Modifier la variante LinkedIn ne change pas la variante X ; l'historique garde les deux |
| SO05 | Agent planificateur : à partir d'un objectif et d'une période, l'agent propose un lot de posts en brouillon, jamais publiés sans validation | 5 brouillons créés, 0 publication avant validation explicite du propriétaire |
| SO06 | Publication fiable : file durable, nouvelles tentatives bornées, état « incertain » jamais rejoué automatiquement | Coupure réseau pendant l'envoi : aucun doublon publié ; l'état incertain est affiché et demande une décision |
| SO07 | Statistiques réelles par post et par réseau, rapatriées périodiquement | Les chiffres d'un post correspondent à ceux de la plateforme à ±1 relève près |
| SO08 | Recyclage et premier commentaire : republier un post performant, ajouter un commentaire automatique après publication | Le commentaire part une seule fois ; le recyclage respecte un délai minimal entre deux reprises |
| SO09 | Liens entre studios : « Programmer » depuis Studio vidéo, Design Studio et Créations, avec le média déjà attaché | Un export vidéo arrive dans un brouillon social sans nouvel envoi de fichier |
| SO10 | Plusieurs marques ou clients dans un même compte, chacun avec ses réseaux et son calendrier | Un post de la marque A ne peut pas partir sur un réseau de la marque B |

## Lots ajoutés après observation

| ID | Comportement à obtenir | Preuve d'acceptation |
|---|---|---|
| SO11 | Texte commun avec héritage par compte : un compte suit le texte commun jusqu'à ce qu'on le détache ; on peut le rattacher | Modifier le texte commun change les comptes rattachés, pas les comptes détachés |
| SO12 | Contrôles avant publication par réseau : limite de caractères du plus strict, média obligatoire, format et durée vidéo ; pastille et raison sur le compte concerné | Un post Instagram sans média ne peut pas être programmé, et la raison est affichée sur l'onglet Instagram |
| SO13 | Options propres à chaque réseau (type de publication, collaborateurs, audio, essai) et mention « fait avec l'IA » cochée d'office quand un média vient d'une génération IA | Un média généré par Sklubot coche la mention ; l'utilisateur peut la voir avant validation |
| SO14 | Notifications de résultat : succès, échec avec la raison, rappel de régularité ; par l'appli et par e-mail | Un échec de publication envoie une notification avec la raison et un bouton « réessayer » |
| SO15 | Publication automatique depuis un flux RSS et signatures réutilisables, toujours en brouillon à valider | Un nouvel article RSS crée un brouillon, jamais une publication directe  **Codé et testé hors ligne le 16/12/2026** (`social-feeds.ts`, onglet « Flux et signatures », `social-feeds.test.ts`) ; pas encore validé sur un vrai flux en production. |

## Règles

- **Indépendance commerciale :** aucune fonction vendue ne passe par Postiz, n8n ou un autre service sous licence AGPL ou « Sustainable Use ». Les réseaux sont joints par leurs API officielles.
- Mastodon et Bluesky ne demandent pas de validation de plateforme : ce sont les premiers à ouvrir. Meta, YouTube et TikTok peuvent demander plusieurs semaines de validation : lancer ces demandes dès maintenant, au nom de la société qui vend Sklubot. Vérifier aussi les conditions d'accès à l'API de X et de LinkedIn (niveaux d'accès, quotas) avant de les promettre aux clients.

- Aucune publication sans l'accord du propriétaire, à chaque fois. Le « oui » vient de l'interface, jamais d'un texte lu par l'agent.
- Les jetons d'accès des réseaux restent dans le coffre, jamais dans les journaux ni dans les exports.
- Les données privées SKLUBS restent hors des démonstrations et des modèles partagés.
- Ne pas reprendre : textes d'interface Postiz, noms de ses fonctions (« Plugs », « Sets »…), mise en page, icônes, invites de son agent.
