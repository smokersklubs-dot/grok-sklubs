# SKLUBOT — architecture de l’expérience et parcours

> Ce diagnostic conserve le nom du produit audité. La direction commerciale proposée à la demande de l’utilisateur est **Zouvane**, avec le casting Oru, Vek, Nim et Tav. Voir `IDENTITE-DE-MARQUE.md` et `PERSONNAGES-ORIGINAUX.md`. Les contrats et parcours ci-dessous s’appliquent à cette nouvelle direction, sans supposer un renommage déjà livré dans l’application.

## 1. Périmètre et statut de ce dossier

**Ce document propose l’organisation cible de SKLUBOT. La navigation à sept destinations n’est pas branchée dans l’application.** Aucun écran, comportement applicatif ou service externe n’est créé par ce dossier documentaire.

La priorité proposée est de rendre cohérents les capacités déjà présentes, leur accès, le suivi du travail et les résultats conservés. Le produit possède déjà un centre de commandement, des missions, des décisions en attente, des conversations, des documents et un espace de travail à onglets. Une réorganisation doit s’appuyer sur ces composants.

### Références de version

| Référence | Statut au moment de la rédaction | Usage dans le dossier |
|---|---|---|
| `main` au commit `f5d099e646827b1c4db55907a88d000e23926372` | Base du worktree `design/experience-2026-11-30` ; PR9 fusionnée | Référence du code d’interface observé |
| PR10 au commit `6f5e59a` | Branche séparée, non fusionnée dans cette base | Source du catalogue de 142 capacités et des ajouts xAI, React et archives portables |
| Présent dossier | Proposition de produit et de conception | Navigation, emplacements, niveaux progressifs, contrats et critères de recette à réaliser |

Le catalogue source est `docs/grok-ultra-capabilities.csv` de PR10. Son empreinte SHA-256 au moment de la copie est `e269e674ab4af528ef15df05139be2611934438aae9c13a0ee0feff1083a9734`. Son nom de fichier n’existe pas dans la base `main` retenue ; le fichier enrichi `docs/experience/OPTIONS-INTERFACE.csv` en conserve les 142 lignes, leurs identifiants et leurs huit colonnes originales.

Les deux branches ont divergé : un diff direct de leurs têtes n’est pas la liste des changements que produirait une fusion de PR10. Le présent document ne propose aucune suppression des dossiers `docs/artifacts/` ou `docs/audits/` ajoutés sur `main`.

### Nature des constats

- **Observé dans le code** : structure, conditions d’affichage, navigation et traitement des états lus dans les fichiers de la base `main`.
- **Hérité du catalogue** : statut et limites fonctionnelles d’une capacité, conservés sans réécrire le résultat de l’audit source.
- **Proposé** : architecture d’information, emplacement cible, règles d’affichage et critères de recette.
- **À qualifier** : comportement réel avec comptes, modèles, services, appareils, déploiement et charge. La présence d’un fichier ou d’une suite de tests ne prouve pas cette qualification.

Aucun score de qualité ou de performance n’est inventé. Ce travail n’est pas une nouvelle revue exhaustive du backend. Les chemins de preuve sont relatifs à la racine du dépôt et attachés aux versions ci-dessus ; aucun numéro de ligne n’est supposé stable.

## 2. Inventaire de l’interface observée sur main

| Surface | Observation vérifiée | Preuves de code |
|---|---|---|
| Coquille de l’application | Huit types de vues : chat, tasks, today, surveillance, announcements, command, inbox, docs. Certaines dépendent des droits. Sélection par état applicatif. | `web/src/App.tsx`, `web/src/store.ts` |
| Barre latérale | Navigation, bots récents ou organisés, badges, recherche, création et accès aux réglages. Plusieurs destinations actives fonctionnent comme une bascule de retour au chat. | `web/src/components/Sidebar.tsx`, `web/src/components/InboxView.tsx` |
| Aujourd’hui | Besoins de l’utilisateur, travaux terminés, consommation, synthèse ; le temps économisé est présenté comme une estimation. | `web/src/components/TodayView.tsx` |
| Centre de commandement | Agents, missions, activité, consommation, ordinateurs, incidents, collaborations, filtres et pause globale. Il existe déjà. | `web/src/components/CommandView.tsx` |
| À toi | Liste transversale des approbations, questions et autres cartes ; actions rapides uniquement pour des approbations sans brouillon et non irréversibles. | `web/src/components/InboxView.tsx` |
| Conversation | Historique, recherche, fils, conversations parallèles, appels et actions de l’agent. | `web/src/components/ChatView.tsx` |
| Saisie | Pièces jointes, dictée, objectifs, réunion, artifact, navigateur, recherche approfondie, vidéo, sondage, chantier et connecteurs. Visibilité conditionnelle. | `web/src/components/Composer.tsx` |
| Espace de travail | Onglets par bot pour web, recherche, ordinateur et artifact ; navigation clavier entre onglets. | `web/src/components/WorkspaceDock.tsx` |
| Panneau de détails | Activité, tâches, bibliothèque et sous-sections contextuelles : routines, ordinateur, fichiers, événements et intégrations. | `web/src/components/DetailsPanel.tsx` |
| Réglages globaux | 28 sections déclarées dans quatre groupes ; recherche et sélecteur mobile. Certaines sections sont masquées selon les droits et le mode d’hébergement. | `web/src/components/SettingsNavigation.tsx` |
| Réglages d’un bot | Jusqu’à 12 onglets pour un agent propriétaire. Général regroupe identité, modèles, effort, autonomie, dépenses, outils, ordinateur et voix. | `web/src/components/BotSettings.tsx` |
| Mode Simple | Masque des sections avancées des réglages globaux ; la recherche et la section courante peuvent les réafficher. Désactivé par défaut sans préférence enregistrée. | `web/src/lib/simplemode.ts` |
| Palette de commandes | Recherche de bots et messages, commandes et raccourcis ; le résultat de message sait cibler une séquence via `jumpTo`. | `web/src/components/CommandPalette.tsx` |
| Artifacts sur main | Aperçu HTML, versions et export. Le dock est présent ; l’éditeur React multifichier et sa protection de brouillon ne le sont pas. | `web/src/components/ArtifactPanel.tsx`, `web/src/components/WorkspaceDock.tsx`, `web/src/store.ts` |
| Fondations visuelles | Couleurs sémantiques, clair/sombre, composants d’état, focus, cibles tactiles et mouvements réduits documentés. Typographie et espacements explicitement non tokenisés. | `docs/DESIGN.md`, `web/src/styles/tokens.css` |

### Différence main / PR10 à préserver dans les présentations

| Fonction | Base main | Ajout PR10, non fusionné |
|---|---|---|
| Transport xAI Responses et adaptation de l’effort | Intégrations de modèles existantes ; pas du nouvel adaptateur cité | `server/src/llm/xai-responses.ts`, changements de sélection du transport |
| Artifact React | HTML, ressources, versions et export existants | Compilation bornée, éditeur multifichier, diagnostics, conflits et garde de brouillon ; `web/src/components/ReactArtifactEditor.tsx`, `web/src/lib/reactArtifact.ts` |
| Import d’archives | Notes et mémoire applicative existantes | Import portable, branches historiques, aperçu, déduplication, recherche et lecture bornées ; `web/src/components/PortableImport.tsx`, `server/src/portableimportroutes.ts`, `server/src/agent/portablearchivetools.ts` |
| Médias xAI et recherche X auxiliaire | Génération et recherche déjà présentes | Nouveau défaut image, bases médias distinctes et comptage auxiliaire ; voir les lignes `MED02`, `MED10`, `COUT07` du CSV |

Les documents `docs/artifacts/ARCHITECTURE.md`, `docs/artifacts/FEATURE-PARITY.md` et `docs/artifacts/ROADMAP.md` présents sur main décrivent aussi des intentions. Une architecture écrite, même fusionnée dans un dépôt, ne rend pas ses fonctionnalités exécutables.

## 3. Navigation cible proposée

Sept destinations principales ; **Réglages** est un accès utilitaire avec le compte et l’administration. Le badge global des décisions ouvre une sous-vue d’Accueil. Les annonces de service et les fonctions d’auteur ne deviennent pas une destination principale pour tous les utilisateurs.

| Destination | Question de l’utilisateur | Contenu principal | Nombre de lignes dont c’est la destination dominante |
|---|---|---|---:|
| **Accueil** | Que se passe-t-il et qu’attendez-vous de moi ? | Synthèse, commandement, décisions, incidents et consommation synthétique | 5 |
| **Conversations** | Avec qui travailler et comment lui parler ? | Discussions, fils, salons, appels, contexte et espace de travail | 27 |
| **Missions** | Quel travail est confié et où en est-il ? | Objectifs, tâches, chantiers, délégations, routines, réunions et reprises | 12 |
| **Créations** | Où retrouver ce qui a été produit ? | Documents, artifacts, applications, médias, versions, revue et exports | 26 |
| **Connaissances** | Quelles sources l’équipe peut-elle consulter ? | Fichiers, mémoire, archives importées, collections et portée des sources | 17 |
| **Agents** | Qui compose mon équipe et avec quelles capacités ? | Rôles, personnages, compétences, modèles, ordinateur, accès et limites | 10 |
| **Applications** | Quels services et appareils sont reliés ? | Connecteurs, comptes, canaux, serveurs MCP, appareils et périmètres d’accès | 11 |
| Réglages, utilitaire | Comment administrer mon compte et le service ? | Compte, fournisseurs, facturation, voix, apparence, sécurité et exploitation | 34 |
| **Total** | | | **142** |

Ces nombres ne sont pas des nombres d’écrans et ne mesurent pas la valeur des destinations. Une capacité transversale possède une destination dominante pour rester comptable, puis des accès contextuels décrits dans le CSV.

### Distinctions à rendre visibles

**Connaissances** contient les sources consultables ; **Créations** contient les résultats produits. Un fichier source peut être cité par une création sans être déplacé ni dupliqué artificiellement. Une archive importée reste une archive ; elle ne devient pas automatiquement une mémoire active ou une instruction.

**Agents** sert à composer et administrer l’équipe. **Conversations** sert aux échanges. La liste des conversations récentes n’a pas à reproduire toute l’administration des agents.

**Accueil** réunit des vues internes complémentaires : Synthèse, Pilotage, Décisions, Incidents. Aujourd’hui, Commandement et À toi apportent déjà l’essentiel de ces composants. La fusion de leur navigation ne doit pas supprimer leur profondeur.

**Missions** est le terme utilisateur commun pour le travail confié. Les objets actuels tâche, objectif, tâche de fond, routine, job, chantier et tableau de travail ne sont pas fusionnés aveuglément dans la base : une projection commune présente leur responsable, leur état, leurs contraintes et leurs résultats tout en conservant leur type.

### Niveaux progressifs

| Niveau | Règle de présentation proposée | Lignes |
|---|---|---:|
| N0 — essentiel | Visible dans le parcours principal : écrire, confier, décider, consulter un résultat | 18 |
| N1 — contextuel | Accessible là où l’action devient pertinente, sans détour par une grande page de paramètres | 67 |
| N2 — avancé | Déployé à la demande avec description de la conséquence et recherche possible | 42 |
| N3 — administration | Réservé aux rôles concernés ; diagnostic et exploitation hors du parcours quotidien | 15 |

Un niveau progressif n’est pas une autorisation. Les contrôles serveur restent déterminants. Une capacité non configurée peut être montrée avec une raison et une action de résolution ; une capacité non livrée ne doit pas apparaître comme une commande active. L’option d’affichage avancé ne doit jamais ouvrir des droits.

## 4. Conversation, mission et résultat : trois objets reliés

Une **conversation** conserve l’intention et les échanges. Une **mission** porte le travail, le responsable, les critères et les contraintes. Un **résultat** est conservé, versionné et consultable indépendamment de la dernière réponse.

```mermaid
flowchart TD
    C["Conversation"] --> M["Mission"]
    M --> E["Exécutions et délégations"]
    E --> D["Décision requise"]
    D --> E
    E --> R["Résultat"]
    R --> V["Versions et revue"]
    R --> S["Sources et provenance"]
    C --> R
```

Ce schéma décrit une cible de navigation et de relations, pas des tables nouvelles déjà créées. Une conversation peut lancer plusieurs missions ; une mission peut avoir plusieurs exécutions et résultats. Une décision est attachée à une action et à son contexte, avec demandeur, valideur, expiration et état de résolution.

### Liens stables proposés

Les routes doivent identifier l’espace autorisé et l’objet : conversation, mission, résultat/version ou décision. Le nom exact des URL est à choisir pendant l’implémentation. Retour, avance, rechargement, notification et ouverture dans un autre onglet doivent conduire au même objet après contrôle des droits.

Le brouillon local, la largeur d’un panneau ou un menu ouvert ne sont pas des identités d’objet. Une URL partageable ne contient ni secret ni contenu privé en clair. Un lien n’accorde pas automatiquement un accès.

### Disposition de l’espace de travail

Sur grand écran : navigation latérale, conversation principale, zone de travail extensible. `WorkspaceDock` constitue la base de cette dernière. L’inspecteur de sources, version, permissions, coût et responsable est un panneau contextuel, avec une commande visible pour le retrouver.

Sur petit écran : vues successives **Discussion / Travail / Résultat**, retour explicite et maintien du contexte. Les actions d’arrêt, de décision et de restitution du contrôle restent accessibles sans ouvrir une cascade de fenêtres.

L’ouverture d’un artifact ne doit pas faire perdre le fil de la mission. Si un panneau en remplace un autre, la bascule et la restauration du contexte doivent être compréhensibles. Dans la base actuelle, cette priorité est implicite : artifact, puis discussions parallèles, puis fil, puis détails (`web/src/App.tsx`).

## 5. Dix problèmes à traiter en priorité

Les conséquences d’ergonomie sont des risques à valider par les parcours ; les comportements de code cités sont observés sur main.

| Priorité | Constat | Résolution proposée et preuve de recette |
|---|---|---|
| P0 | `InboxView.tsx` ouvre le bot et éventuellement le fil, sans cibler `i.seq`. Les boutons rapides visibles sont des pouces, malgré leurs libellés accessibles. | Réutiliser le ciblage de `CommandPalette.tsx`. Ouvrir précisément la carte ; afficher Autoriser une fois, Refuser, Examiner. La décision résolue disparaît des listes et badges concernés. |
| P0 | `botState.ts` donne priorité à l’euphorie ; ses états expressifs ne contiennent pas erreur, pause ou hors ligne. Un bureau Linux fermé peut conduire à sleeping. | État opérationnel textuel indépendant du personnage. Une demande d’accord reste prioritaire ; un ordinateur fermé ne signifie pas moteur indisponible. |
| P1 | `store.ts` initialise la vue sur chat et `setView` ne synchronise pas l’URL. Des paramètres d’entrée sont ensuite supprimés. | Routes durables, historique navigateur et reprise de contexte. Tester notification, rechargement et retour sans perte de sélection. |
| P1 | Aujourd’hui, Commandement, Tâches et À toi se partagent le suivi. Certaines entrées actives rebasculent vers chat. | Sept destinations et sous-vues explicites. Cliquer une entrée active est idempotent ; chaque intention principale a une destination claire. |
| P1 | Documents, pages, fichiers, artifacts et vidéo sont dispersés entre vue, réglages, panneau et fenêtre. | Catalogue Créations. Retrouver tout livrable par titre, mission, agent, type et date ; ouvrir version et source. |
| P1 | Les panneaux se masquent selon une priorité dans `App.tsx`. | Zones explicites Discussion / Travail / Résultat, avec restauration du panneau précédent. Sur mobile, pas d’empilement de colonnes miniaturisées. |
| P1 | 28 sections globales ; jusqu’à 12 onglets par bot ; Général mélange identité, travail, accès et limites. Mode Simple désactivé par défaut. | Recomposer le profil agent et appliquer N0–N3. Modifier un rôle ou une voix ne nécessite pas de comprendre les clés API. |
| P1 | Disponibilité et permissions sont conditionnées séparément dans les surfaces, notamment `Composer.tsx`. | Contrat commun de capacité : disponible, à configurer, non autorisée, indisponible, non livrée ou non prise en charge. Cause et résolution à proximité. |
| P2 | Typographie et espacements non tokenisés selon `docs/DESIGN.md`. | Tokens sémantiques et densités régulières. Vérification des écrans majeurs en clair/sombre, 390 px/grand écran et clavier. |
| P2 | Store général, grandes surfaces importées statiquement et deux instances indépendantes de `useInbox` pour barre latérale et vue. | Modules par domaine, cache commun, événements et chargement différé. Vérifier une seule collecte active par ressource partagée ; mesurer le chargement avant de promettre un gain. |

## 6. Référentiel d’état opérationnel proposé

Le statut doit répondre à cinq questions : **que se passe-t-il, pourquoi, qui doit agir, quelle est la prochaine action, de quand date l’information ?**

### Axes indépendants

| Axe | Exemples | Ne doit pas être déduit de |
|---|---|---|
| Mission | À préparer, en attente, en cours, décision requise, en pause, arrêtée, terminée, échec, résultat incertain | Une expression du personnage ou le bureau allumé |
| Moteur | Prêt, connexion requise, indisponible, quota atteint, inconnu | La présence d’un avatar ou d’une clé enregistrée |
| Ordinateur | Éteint, démarrage, prêt, contrôlé par l’agent, contrôlé par la personne, déconnecté | L’état de la mission seule |
| Connecteur | Connecté, droit manquant, expiré, révoqué, erreur | Une connexion ancienne ayant réussi |
| Donnée affichée | À jour, en cours de mise à jour, ancienne, inconnue | Un point vert décoratif |
| Expression du personnage | Neutre, attentif, concentré, satisfait | Une garantie de réussite ou un droit supplémentaire |

Un état inconnu reste inconnu. « En direct » nécessite une information suffisamment récente selon le contrat du flux, avec dernière mise à jour accessible. Le statut textuel et l’icône fonctionnent sans couleur et sans mouvement.

Les célébrations ne masquent pas une décision requise, une erreur, un contrôle manuel ou une pause. Une photo remplaçant l’avatar conserve un emplacement textuel pour l’état et une description accessible. Un personnage, son nom et sa forme rendent l’agent reconnaissable ; ils ne changent ni ses permissions ni son niveau de fiabilité.

Sources des états actuels : `web/src/components/CommandView.tsx`, `web/src/lib/botState.ts`, `web/src/components/Avatar.tsx`. La direction artistique `docs/DIRECTION-ARTISTIQUE.md` est une proposition datée du 14 novembre 2026, à distinguer d’une identité finale approuvée.

## 7. Disponibilité, permissions, comptes et budgets

### Contrat de capacité

Pour une capacité proposée dans un écran, conserver une fiche commune : identifiant du catalogue, état de livraison, fournisseur ou moteur, compte, prérequis, droit, coût connu ou inconnu, limites et action de résolution. Une absence de droit, une absence de configuration et un service temporairement indisponible sont trois causes différentes.

Le CSV est une spécification documentaire, pas un service de vérité d’exécution. À terme, l’interface doit recevoir une projection des capacités effectivement autorisées pour le compte et l’agent. Les décisions d’accès restent validées côté serveur ; aucune case grisée ne constitue un mécanisme de sécurité.

### Quatre périmètres distincts

1. **Compte** : identité, sessions, clés et paiement du propriétaire.
2. **Espace** : membres, rôles, partage et politiques communes.
3. **Agent** : modèles, outils, compétences, ordinateur et limites déléguées.
4. **Mission** : autorisation ponctuelle, cible, documents, budget et échéance.

Une fiche d’action doit nommer le service, le compte, l’opération, la cible et l’effet attendu. Autoriser une fois n’est pas créer une règle permanente. Partager un agent ne transmet pas les clés du propriétaire ni une autorisation générale de publier en son nom.

Les surfaces existantes à réutiliser sont notamment `BotSettings.tsx`, `SettingsNavigation.tsx`, les cartes de décision et les réglages de connecteurs. Une remise en ordre des écrans ne remplace pas les contrôles du serveur.

### Budget lisible

L’utilisateur doit distinguer dépense confirmée, estimation à venir, prix inconnu, plafond de mission, plafond d’agent et plafond global. Le détail indique fournisseur, modèle et payeur effectifs. Une génération média expose son estimation avant le lancement lorsque l’autorisation est nécessaire ; le résultat présente le coût connu ou l’absence de mesure.

Clés API personnelles, crédits SKLUBOT et abonnement d’un outil externe sont des circuits distincts. Les droits d’un abonnement consommateur ne se transfèrent pas automatiquement dans une API. Une interruption arrête les prochaines actions possibles ; elle ne promet pas l’annulation de dépenses déjà engagées.

Preuves applicatives conservées dans les lignes `COUT01` à `COUT07` et `DRO01` : `server/src/usage.ts`, `server/src/usagecaps.ts`, `server/src/hosted.ts`, `server/src/providercredit.ts`, `server/src/subscriptionconnect.ts`. Le supplément de recherche X de `COUT07` appartient aux ajouts de PR10.

## 8. Architecture technique progressive

La recommandation est une évolution des composants existants. Aucune réécriture de tous les services ou migration générale de base de données n’est nécessaire pour commencer à corriger l’expérience.

| Couche cible | Rôle | Point de départ existant | Travail proposé |
|---|---|---|---|
| Navigation | Objet sélectionné, URL, historique et résolution des droits | `App.tsx`, `store.ts` | Routes durables et adaptation des destinations |
| Modules produit | Conversations, missions, créations, connaissances, agents, applications | Composants de vues et panneaux existants | Regroupement progressif, interfaces de domaine et chargement des grandes surfaces à la demande |
| Données de consultation | Requêtes, cache, révisions, fraîcheur et mutations cohérentes | `api.ts`, store et hooks de polling | Collecte partagée et invalidation explicite ; événements rapprochés de leur domaine |
| État local | Brouillons, panneaux, préférences et sélection temporaire | Zustand et états des composants | Séparer les données serveur des états de présentation ; préserver les brouillons |
| Contrats transversaux | Disponibilité, état, permissions, coût et provenance | Contrôles déjà présents dans les fonctions | Projections communes sans supprimer les contrôles serveur |
| Design system | Composants, tokens, densité, focus et responsive | `docs/DESIGN.md`, `web/src/styles/tokens.css`, composants UI | Compléter typographie/espacement et couvrir les états réels |

### Séquence de mise en œuvre proposée

**Lot 1 — contexte et confiance.** Corriger l’ouverture précise des décisions, les libellés, la cohérence du badge et la priorité de l’état opérationnel. Établir les critères de fraîcheur et les états inconnus.

**Lot 2 — navigation et relations.** Ajouter les routes stables, organiser Accueil et Missions, conserver l’accès aux composants existants et introduire le lien conversation–mission–résultat. Aucun type métier existant n’est effacé pour simplifier une maquette.

**Lot 3 — catalogue des résultats et des sources.** Unifier les accès à Créations et Connaissances avec filtres, propriétaire, version, source, partage et suppression dans leur périmètre réel. Intégrer les ajouts PR10 uniquement après leur propre revue et leur fusion explicite.

**Lot 4 — configuration et cohérence technique.** Recomposer les profils d’agents, les comptes et les applications ; introduire les projections de capacités et le cache partagé. Mesurer le chargement et les mises à jour avant et après ; ne pas annoncer une amélioration sans données.

**Lot 5 — extension fonctionnelle.** Traiter les lignes A_FAIRE et PARTIEL selon leur valeur, leur coût et leurs dépendances. SSO, SCIM, Collections xAI, Files xAI, audio natif xAI, backend de mini-applications ou haute disponibilité sont des chantiers distincts ; une entrée dans un menu ne les livre pas.

## 9. Parcours et critères de recette

Ces critères décrivent une recette à exécuter sur l’implémentation future. Ils ne sont pas marqués comme passés par la production de ces documents.

| ID | Scénario | Résultat observable exigé |
|---|---|---|
| RECETTE-01 | Premier résultat avec compte API configuré | L’utilisateur identifie le fournisseur et le modèle, joint une source, reçoit un résultat puis le retrouve dans Créations après rechargement. Un mode démo reste explicitement nommé. |
| RECETTE-02 | Deux décisions du même agent | Chaque carte ouvre la bonne séquence et le bon fil. La cible et l’effet de l’action restent visibles. Résoudre la première ne résout pas la seconde. |
| RECETTE-03 | Décision sensible ou irréversible | Examiner, Refuser et l’autorisation applicable ont des libellés explicites. Un refus produit un état final refusé ; une expiration n’est pas présentée comme succès. |
| RECETTE-04 | Décision depuis une notification ou un autre onglet | L’URL résout l’objet autorisé. Une décision déjà résolue est montrée avec son état courant, sans deuxième validation ambiguë. |
| RECETTE-05 | Mission longue avec délégations | Brief, critères, responsable, sous-tâches, décisions et résultats restent liés. Pause, reprise et arrêt distinguent les effets déjà accomplis. |
| RECETTE-06 | Mission interrompue pendant une action externe | L’état incertain demande une vérification ; le produit ne rejoue pas automatiquement un effet déclaré incertain et ne le déclare pas annulé. |
| RECETTE-07 | Résultat et revue | Le résultat montre mission, auteur, version et sources. La revue d’une ancienne version reste identifiable après modification. |
| RECETTE-08 | Passage discussion, navigateur, ordinateur, artifact | Chaque bascule préserve le contexte. Fermer le résultat permet de retrouver la conversation et la mission. Retour navigateur et rechargement respectent l’objet sélectionné. |
| RECETTE-09 | Compte ou connecteur expiré | La cause exacte est visible, le parcours conduit au bon compte et le brouillon est préservé. Une panne n’est pas assimilée à zéro résultat. |
| RECETTE-10 | Plafond et prix inconnu | Le payeur, le plafond applicable et les dépenses engagées sont visibles. Un prix inconnu n’est jamais affiché comme gratuit ; le refus d’une génération soumise à accord ne la lance pas. |
| RECETTE-11 | Agent partagé | Un membre voit le périmètre partagé, le valideur et le circuit de paiement ; il n’accède pas aux secrets privés ni à des réglages dont il n’a pas le droit. |
| RECETTE-12 | Personnage en célébration et demande urgente | Le statut textuel de décision, erreur, contrôle manuel ou pause reste prioritaire. Le même état est compréhensible avec photo, animations désactivées et absence de couleur. |
| RECETTE-13 | Écran mobile et clavier | Discussion, décision, mission, résultat et réglages essentiels sont utilisables à 390 px et au clavier. Focus, fermeture des panneaux et retour restent prévisibles en clair et sombre. |
| RECETTE-14 | Import portable après intégration de PR10 | Aperçu, sélection, branches, provenance déclarée, doublons et limites sont visibles ; les pièces jointes non importées et les archives non fiables ne sont pas masquées par une coche de succès globale. |
| RECETTE-15 | Édition React après intégration de PR10 | Diagnostic localisé, dernier aperçu valide, refus de quitter préservant le brouillon et conflit concurrent sans écrasement silencieux. Une sauvegarde en mémoire n’est pas présentée comme persistance hors ligne. |
| RECETTE-16 | Interface sur données anciennes ou indisponibles | Dernière mise à jour et état de reconnexion sont visibles ; le label En direct est retiré lorsque sa condition n’est plus remplie. |

La vérification de régression doit réutiliser les scénarios utiles et la galerie existante. Des captures datées des états normal, vide, chargement, erreur, non autorisé, budget atteint et hors ligne sont plus probantes qu’une seule page idéale. Les cas exigeant fournisseur, appareil ou infrastructure sont rapportés comme non exécutés lorsqu’ils ne sont pas disponibles, sans les compter comme succès.

## 10. Lecture et conservation de la matrice des 142 options

`OPTIONS-INTERFACE.csv` contient **142 lignes de données et 19 colonnes**. Les identifiants source sont uniques et conservés dans leur ordre. Les huit colonnes originales sont inchangées : `id`, `domaine`, `fonction`, `statut`, `preuve_code`, `limite`, `priorite`, `critere_acceptation`.

Les onze colonnes ajoutées sont :

| Colonne | Sens |
|---|---|
| `catalogue_source_commit` | Commit complet de la source PR10 |
| `etat_main` | Statut documentaire sur la base main ; jamais une promesse de fonctionnement réel |
| `etat_pr10` | Statut documentaire de la capacité sur PR10 |
| `preuves_presentes_main` | Chemins source dont la présence a été vérifiée dans la base main |
| `preuves_uniquement_pr10` | Chemins source absents de main et présents au commit PR10 |
| `destination_cible` | Destination dominante proposée, ou Réglages utilitaire |
| `emplacement_cible` | Écran, section et accès contextuels proposés |
| `niveau_progressif` | N0, N1, N2 ou N3 |
| `visibilite_cible` | Règle d’affichage, incluant non-livraison ou limitation lorsque nécessaire |
| `condition_disponibilite` | Prérequis fonctionnels, droits, comptes, services ou travail restant |
| `critere_recette_interface` | Résultat utilisateur vérifiable, complémentaire au critère source conservé |

**Présence d’un chemin ne signifie pas implémentation de toute la capacité.** Une ligne A_FAIRE peut citer un composant voisin présent ; une ligne EXTERNE peut citer un adaptateur existant tout en décrivant une limite de fournisseur. Ces colonnes rendent les preuves retrouvables, elles ne changent pas le statut source.

| Statut source | Lignes | Interprétation |
|---|---:|---|
| BASE | 91 | Code de base identifié par le catalogue ; déploiement, configuration et qualification réels à vérifier |
| AJOUT | 16 | Ajouts de PR10, non fusionnés dans la base du dossier |
| PARTIEL | 9 | Couverture incomplète, limites conservées dans la ligne |
| A_FAIRE | 18 | Fonction non livrée ; pas de commande active à simuler |
| EXTERNE | 8 | Dépendance, droit, engagement ou actif ne pouvant pas être fourni par la seule interface |
| **Total** | **142** | |

Cas particulier `INT13` : les agents locaux existent, mais ils ne constituent pas la recherche multiagents propriétaire de xAI. PR10 apporte un adaptateur ; le sélecteur dédié, ses paramètres et sa qualification ne sont pas livrés. Les deux colonnes d’état l’indiquent explicitement.

Les 17 familles conservées couvrent intelligence/modèles, recherche, agents, mémoire/import, fichiers/documents, artifacts, images/vidéo, voix/audio, connecteurs, ordinateur, clients, collaboration, sécurité, exploitation, coûts, entreprise et droits/limites. Chaque ligne possède un emplacement et une condition propres ; le regroupement ne supprime aucune exigence.

## 11. Limites propriétaires et formulation du produit

Le projet peut intégrer des modèles et services via les API, comptes, outils et licences autorisés, et construire ses propres comportements de conversation, création et supervision. Le code de l’application ne fournit pas les poids privés, le code interne, les instructions privées, l’orchestration ni les bases de données internes de Grok, Claude ou OpenAI.

Les données que l’utilisateur fournit avec un export autorisé peuvent être normalisées et conservées dans les limites du format. Cela ne reproduit pas une mémoire privée inaccessible, ne transfère pas tous les éléments d’un compte fournisseur et ne garantit pas un format officiel dot lorsque seul un schéma portable propre à SKLUBOT est pris en charge.

La bonne promesse est celle des fonctions effectivement testées : modèles disponibles, sources, outils, livrables, permissions et budgets. Une interface ressemblante ou un catalogue très complet ne démontre pas une identité des réponses avec l’application d’un fournisseur ou son abonnement le plus cher. Les lignes `DRO01` à `DRO04`, `MEM11`, `ENT04`, `ENT05` et `ENT07` restent explicites à ce sujet.

## 12. Images et preuves visuelles

Les visuels de conception doivent porter leur statut : **capture de la base**, **galerie de scénarios** ou **proposition d’interface**. Les chiffres, conversations et identités de démonstration ne sont pas des statistiques de production.

- `docs/screenshots/commandement/command-1440-dark.png` montre une galerie du centre de commandement avec données de scénario. C’est une référence de structure, pas une preuve d’agents réellement en activité ni de facturation.
- `docs/screenshots/chat.png` est une ancienne capture explicitement en mode démo, avec messages « This is demo mode ». Elle ne doit pas illustrer une capacité réelle d’un modèle connecté ni la navigation actuelle.
- `docs/DIRECTION-ARTISTIQUE.md` propose un personnage décliné en vectoriel animé et en image 3D. L’identité et les états doivent rester cohérents entre ces rendus, sans faire dépendre le statut opérationnel de l’expression.

Une nouvelle présentation doit privilégier des captures récentes et annotées des parcours réels, puis des maquettes identifiées comme propositions. La qualité visuelle attendue tient aussi à la lisibilité des données, à la cohérence des états et à la continuité des parcours.
