# Mise en œuvre de la refonte — lots A à D

Ce document suit la réalisation du dossier [README](README.md), [Architecture et parcours](ARCHITECTURE-ET-PARCOURS.md) et [Brief de réalisation](BRIEF-REALISATION.md) dans l’application. Branche : `claude/refonte-interface` (depuis `claude/integration`, décembre 2026).

## Décisions du propriétaire qui remplacent le dossier

- **Marque** : le nom « Zouvane » et les personnages Oru, Vek, Nim et Tav **ne sont pas adoptés**. Le nom du produit reste celui de `web/src/brand.ts` (un seul endroit, il changera plus tard) et les **177 compagnons en peluche** (`web/src/components/character/companion.tsx`, `CompanionImg`, `companionLoop`) restent l’identité des agents.
- **Direction visuelle** : celle de la page d’accueil publique validée — fond perle #f7f4f0, cartes ivoire #fffdfb, encre et action **charbon** #1d1a22 (le bleu nuit #1b2f5c est refusé comme couleur principale), dégradé multicolore seulement en accent, cartes douces, couleurs de fourrure pour l’identité des agents, couleurs sémantiques avec un mot et une icône pour les états. Détail des jetons : [DESIGN.md](../DESIGN.md), « Refonte, lot A ».
- **Pas de réécriture globale** : toutes les fonctions existantes restent ; les écrans existants sont rangés dans les destinations, pas remplacés.

## Ce que livre le lot A

1. **Fondations du système de design** : jetons (encre charbon, dégradé d’accent, échelles de titres, gouttière, rayons, ombre de carte, durée d’entrée, repli sans mouvement), primitives communes (boutons, champs, menus, fenêtres, onglets, puces d’état, états vides) en clair et en sombre.
2. **Navigation à sept destinations** : Accueil, Conversations, Missions, Créations, Connaissances, Agents, Applications ; Réglages et le compte restent des utilitaires (menu du compte, feuille « Plus »). Une seule table de correspondance : `web/src/lib/destinations.ts`.
3. **Accueil** (`HomeView.tsx`, `lib/home.ts`) : décisions d’abord (chacune ouvre son message exact), puis incidents, missions en cours, résultats récents, l’équipe en un coup d’œil ; consommation et ordinateurs en détail repliable.
4. **Contrat de disponibilité des capacités** (`server/src/clientshared/capabilities.ts`, `web/src/lib/capabilities.ts`, `components/Capability.tsx`).
5. **Textes** dans les dix langues, arabe de droite à gauche (propriétés logiques seulement).

## Correspondance des écrans

« Nouveau » : écran créé par le lot A. « Déplacé » : écran existant, inchangé, rangé dans une destination. « Accès » : écran existant ouvert depuis la destination (fenêtre, panneau ou section de Réglages).

| Écran actuel (composant) | Destination | Accès dans la nouvelle navigation | Nature |
|---|---|---|---|
| Synthèse (`HomeView.tsx`) | Accueil | Onglet « Synthèse », écran d’ouverture de l’application | Nouveau |
| À valider (`InboxView.tsx`) | Accueil | Onglet « Décisions » (badge du nombre de cartes) ; ouvre désormais le message exact | Déplacé (corrigé) |
| Centre de commandement (`CommandView.tsx`, constellation) | Accueil | Onglet « Pilotage » | Déplacé |
| Aujourd’hui (`TodayView.tsx`) | Accueil | Onglet « Journée » | Déplacé |
| Surveillance (`SurveillanceView.tsx`) | Accueil | Onglet « Surveillance » (propriétaire et opérateurs seulement) | Déplacé |
| Annonces (`AnnouncementsView.tsx`) | Accueil | Onglet « Annonces » (auteurs seulement) | Déplacé |
| Conversation (`ChatView.tsx`, `Composer.tsx`, `ThreadPanel.tsx`, `SideChat.tsx`, `DetailsPanel.tsx`, `WorkspaceDock.tsx`, `HistoryViewer.tsx`) | Conversations | Destination « Conversations » : la dernière conversation ; liste des agents sous les destinations (tiroir sur téléphone) | Déplacé |
| Appel vocal, réunion, recherche dans la conversation | Conversations | Dans la conversation, inchangé | Déplacé |
| Missions (`MissionsView.tsx`, `MissionPage.tsx`, `MissionEdit.tsx`) | Missions | Destination « Missions » : liste filtrable et page de chaque mission (`?view=missions&mission=<id>`, `/missions/<id>`) | Nouveau (lot B) |
| Tâches (`TasksView.tsx`) | Missions | Onglet « Tâches » de Missions ; le tableau (kanban) par le bouton « Tableau » | Déplacé (lot B) |
| Chantiers, tableau de travail (`Chantier.tsx`, `WorkBoard.tsx`) | Missions | Depuis la conversation et l’onglet Pilotage, inchangé | Déplacé — projection commune **lot B** |
| Routines (réglages d’un agent → Routines) | Missions | Depuis le profil de l’agent | Accès — **lot B** |
| Créations (`CreationsView.tsx`, `CreationPage.tsx`, `CreationVersion.tsx`) | Créations | Destination « Créations » : catalogue filtrable et page de chaque création, versions (`?view=creations&creation=<id>&version=<id>`, `/creations/<id>/versions/<vid>`) ; lot C : l’Atelier Aperçu / Code / Versions (`Atelier.tsx`) | Nouveau (lots B et C) |
| Documents partagés (`LiveDocs.tsx`) | Créations | Onglet « Documents partagés » de Créations (`?view=documents`) | Déplacé (lot B) |
| Artifacts et pages (`ArtifactPanel.tsx`, `PageWorkshop.tsx`, Réglages → Pages partagées) | Créations | Depuis la conversation et Réglages ; dans l’Atelier d’une création, le code d’un artifact React (`ReactArtifactEditor`) et l’atelier d’une page | Accès — réutilisés par l’Atelier (lot C) |
| Studio vidéo (`VideoStudio.tsx`) | Créations | Depuis la conversation (`?studio=video`) | Accès — **lot C** |
| Mémoire de l’équipe (Réglages → Mémoire) | Connaissances | Carte « Mémoire de l’équipe » | Accès |
| Mémoire d’un agent et archives importées (`BotSettings` → Mémoires, `PortableImport.tsx`) | Connaissances | Carte « Mémoire et archives de … » | Accès |
| Fichiers et dossier d’équipe (panneau de détails, `DiskAndTeamFolder.tsx`) | Connaissances | Carte « Fichiers et dossier d’équipe » | Accès — page Connaissances dédiée (collections, recherche, provenance) **à construire au lot D** |
| Connaissances (`KnowledgeView.tsx`) | Connaissances | Destination « Connaissances » : les trois cartes ci-dessus | Nouveau (index d’écrans existants) |
| Équipe (`AgentsView.tsx`, `TeamCards.tsx`) | Agents | Destination « Agents » : une carte par agent (bouton « Profil »), capacités de l’équipe | Nouveau |
| Profil d’un agent (`AgentProfile.tsx`, `AgentProfileSections.tsx`) | Agents | « Profil » d’une carte (`?view=agents&agent=<id>`) | Nouveau (lot C) |
| Réglages d’un agent (`BotSettings.tsx`) | Agents | Bouton « Réglages » d’une carte, « Réglages avancés » du profil, menu d’un agent | Accès |
| Créer un agent, modèles d’équipe, catalogue, import `.md`, salon (`Modals.tsx`, `TeamTemplates.tsx`, `Catalogue.tsx`, `TeamMarkdown.tsx`) | Agents | Boutons « Nouveau bot » et « Ajouter autrement » | Accès |
| Applications (`AppsView.tsx`) | Applications | Destination « Applications » : outils connectés, comptes d’applis, appareils, téléphonie, notifications, services de création | Nouveau |
| Catalogue d’outils (`ConnectorsModal`) | Applications | « Ajouter une application », action des lignes d’outils | Accès |
| Mes ordinateurs reliés (`MyComputer.tsx`, Réglages → Appareils) | Applications | Ligne « Mes ordinateurs reliés » | Accès |
| Téléphonie (`TelephonySettings.tsx`) | Applications | Ligne « Téléphonie » | Accès — page par application **lot D** |
| Réglages globaux (`AppSettings.tsx`, `SettingsNavigation.tsx`) | Réglages (utilitaire) | Menu du compte, ⌘, , feuille « Plus » | Inchangé |
| Palette de commandes (`CommandPalette.tsx`) | Utilitaire | ⌘K / Ctrl+K, feuille « Plus » ; « Aller à : … » pour chaque destination | Étendu |

## Adresses

L’écran affiché est dans l’adresse : `?view=<nom>` (`home`, `decisions`, `command`, `today`, `surveillance`, `announcements`, `conversations` avec `&bot=<id>`, `missions` avec `&mission=<id>`, `tasks`, `creations` avec `&creation=<id>&version=<id>`, `documents`, `knowledge`, `agents` avec `&agent=<id>` (lot C), `apps`). Retour et Avance du navigateur passent d’un écran à l’autre ; le rechargement garde l’écran (`web/src/lib/useRoute.ts`).

Les anciennes adresses continuent de marcher et sont réécrites : `?view=chat` → `conversations`, `?view=docs` → `documents` (les documents partagés, onglet de Créations ; `?view=tasks` reste l’onglet Tâches de Missions), `?view=inbox` → `decisions`. Celles des e-mails, notifications et alertes (`?view=today`, `?view=surveillance`, `?view=command`, `?bot=<id>`, `?view=security`, `?view=account`, `?artifact=`, `?studio=video`, `?connect=`) gardent leur effet. Des noms français tapés (`?view=accueil`, `connaissances`, `applications`…) sont acceptés.

Lot B : les chemins durables du résolveur (`/missions/<id>`, `/creations/<id>`, `/creations/<id>/versions/<vid>`, `/decisions/<id>`, `/conversations/<bot>/<génération>/<seq>`, `server/src/clientshared/workpaths.ts`) sont servis avec l’application (statut 200) ; elle ouvre l’écran voulu (une décision ou un message par le résolveur `GET /api/resolve`, au message exact, ou dans l’historique pour une conversation antérieure) puis réécrit l’adresse en `?view=…` (`web/src/lib/workRoute.ts`).

## Mise en page

- **Bureau (≥ 1 100 px)** : barre latérale repliable (⌘B) avec les sept destinations, puis la liste des conversations (agents épinglés, projets, équipe, partagés).
- **Tablette (721–1 099 px)** : rail compact d’icônes ; le bouton de la barre ouvre la barre complète par-dessus la page.
- **Téléphone (≤ 720 px)** : barre du bas Accueil, Conversations, Missions, Agents et **Plus** ; la feuille « Plus » donne Créations, Connaissances, Applications, la recherche, Réglages, les applis, la pause générale et le compte. Le tiroir (bouton menu) devient la liste des conversations.

Raccourcis conservés : ⌘K / Ctrl+K (palette, qui accepte les anciens noms : « Aujourd’hui », « Commandement », « À valider », « Tâches », « Documents »… et des synonymes), ⌘B, ⌘, , ⌘⇧, , ⌘I.

## Contrat de disponibilité des capacités

Forme partagée par le serveur et l’application (`server/src/clientshared/capabilities.ts`) :

```ts
interface Capability {
  id: "models" | "computer" | "devices" | "voice" | "telephony" | "push" | "images" | "video" | `tool:${string}` | `app:${string}`;
  state: "available" | "needs_setup" | "not_allowed" | "temporarily_unavailable" | "not_delivered" | "not_supported";
  reason: CapabilityReason;           // code précis, formulé dans la langue de la personne (cap.reason.*)
  params?: Record<string, string | number>;
  action: { kind: "settings"; section } | { kind: "connectors"; catalogId? } | { kind: "retry" } | null;
}
```

Les fonctions de calcul ne lisent que des réponses du serveur (`/api/models`, `/api/voice`, `/api/telephony`, `/api/push`, `/api/relay/devices`, l’état des ordinateurs, des outils et des comptes d’applis) et les limites de l’appareil (prise en charge des notifications). Une réponse qui n’a pas pu être lue donne « Temporairement indisponible » avec « Réessayer », jamais « Disponible ». Hors ligne, tout ce qui dépend du serveur passe en « Temporairement indisponible ». Le serveur reste juge des droits : le contrat explique, il n’autorise rien.

Le composant `CapabilityRow` montre le nom, la puce d’état (mot + icône), la raison et l’action. Il est utilisé dans Accueil (modèles à configurer), Agents (modèles, ordinateurs, voix) et Applications (outils, comptes, appareils, téléphonie, notifications, images, vidéo). « Non livrée » est prévu pour les capacités du CSV encore à faire ; le lot A n’en montre aucune comme commande active.

## Écarts au dossier

- Marque et personnages : voir les décisions ci-dessus.
- Missions et Créations sont réelles depuis le lot B (voir « Lot B » ci-dessous) ; l’Atelier Aperçu / Code / Versions et le profil d’agent depuis le lot C.
- Connaissances est un index d’écrans existants, pas encore la page de sources.
- Le badge d’Accueil compte les besoins du jour (`/api/today`), l’onglet Décisions les cartes en attente (`/api/inbox`), comme avant.
- Sur téléphone (lot B), la barre du bas est masquée dans une conversation ; la flèche de l’en-tête ouvre le tiroir (conversations et sept destinations). Il n’y a pas encore d’écran plein de liste des conversations distinct du tiroir.

## Lot B — Missions et Créations réelles

Branche `claude/refonte-lot-b` : fusion de `claude/refonte-interface` (lot A) et `claude/missions-creations` (couche serveur, [MISSIONS-CREATIONS.md](MISSIONS-CREATIONS.md)), puis les écrans.

- **Missions** (`MissionsView.tsx`) : toutes les missions visibles (les cartes du tableau en sont aussi), décision requise d’abord ; filtres par état (en cours, décision requise, terminées, arrêtées, toutes, avec leurs nombres), agent (responsable ou aide), origine, et mots (sans accents). Chaque carte : titre, compagnon responsable, état opérationnel en mot et icône, avancement (s’il est connu), décisions en attente, échéance et plafond. Onglet « Tâches » (l’ancien écran) et bouton « Tableau » (le kanban) : mêmes données.
- **Page d’une mission** (`MissionPage.tsx`) : but, avancement, responsable et aides, contraintes, origine (ouvre le message exact), décisions (chacune ouvre son message exact), créations, conversations et exécutions liées, activité (pages plus anciennes à la demande) ; modification du titre, du but, de l’état et des contraintes avec la révision (`MissionEdit.tsx`) : un 409 montre la dernière version avec les changements de la personne remis par-dessus et les champs changés des deux côtés.
- **Créer une mission depuis ce message** : bouton cible des actions d’un message (conversation principale d’un agent), fenêtre pré-remplie, origine = le message exact (`MissionFromMessage.tsx`).
- **Conversation liée** : puce de mission dans l’en-tête (`GET /api/missions?conversation=<bot>:<génération>`) ; sur téléphone, onglets Discussion / Travail (la page de la mission) / Résultat (ses créations), la discussion restant montée dessous (`ConversationMission.tsx`).
- **Créations** (`CreationsView.tsx`) : catalogue filtrable par mission (ou sans), agent, type, statut, date et mots ; vignette de la version courante quand elle a une image (`cover`), type, statut, numéro de version, mission. Onglet « Documents partagés » (LiveDocs).
- **Page d’une création** (`CreationPage.tsx`, `CreationVersion.tsx`) : fiche (type, statut modifiable avec la révision, mission, conversation d’origine, sources), version ouverte avec ses fichiers et leur disponibilité (images, vidéos, sons, page épinglée dans son bac à sable, texte et Markdown nettoyé, sinon téléchargement ; « ce fichier a changé depuis cette version » quand l’empreinte diffère), liste des versions (auteur, date, résumé), « Restaurer » (nouvelle version ; un 409 montre la version plus récente).
- **Accueil** : « Missions en cours » et « Résultats récents » lisent `GET /api/missions?open=1` et `GET /api/creations` (repli sur les lignes du lot A tant que ces listes ne sont pas lues) ; les décisions gardent leur message exact.
- **⌘K** trouve les missions et les créations par leur titre. **En direct** : événements `work` (`useWorkData.ts`, `useWorkRevision`), relecture au retour de la connexion ; états chargement, erreur, hors ligne, vide et « il faut d’abord un agent ».

## Lot C — Atelier des créations et profil des agents

Branche `claude/refonte-lot-c` (depuis `claude/refonte-lot-b`).

### Atelier (`Atelier.tsx`, `AtelierPreview.tsx`, `AtelierCode.tsx`, `AtelierVersions.tsx`, `lib/atelier.ts`, `lib/useAtelier.ts`)

- **Un seul contexte de modification** : le brouillon de la personne, posé sur une version de base. Aperçu, Code et Versions sont trois onglets (clavier : flèches, Début, Fin ; sens de lecture respecté en arabe) sur la page de la création, en tête, avant la fiche. Sur téléphone, mêmes onglets (Discussion / Travail / Résultat restent ceux de la conversation).
- **Aperçu** : le brouillon tel qu’il est tapé — Markdown par le nettoyeur de l’application, HTML dans un cadre `sandbox="allow-scripts"` sans même origine (les règles de l’application empêchent ses scripts d’y tourner ; l’aperçu de la page publiée les fait tourner, et l’écran le dit) ; tout autre fichier avec les visionneuses existantes (`VersionFileView` de `CreationVersion.tsx` : images, vidéos, sons, page épinglée dans son bac à sable).
- **Code** : l’arbre des fichiers de la version (dossiers d’abord) et un éditeur léger fait ici, faute d’éditeur de code dans l’application (zone de texte, numéros de ligne qui défilent avec elle, police à chasse fixe, sans retour à la ligne, Tab / Maj+Tab indentent les lignes, Échap puis Tab sort de l’éditeur). Une page publiée qui est un artifact React s’ouvre dans **l’éditeur de source existant** (`ReactArtifactEditor` : erreurs de compilation avec leur fichier et leur ligne, « Enregistrer » pour réessayer) ; une fois la page enregistrée, l’Atelier crée la version de la création qui l’épingle, sur la même base ; toute autre page s’ouvre dans **son atelier** (`ArtifactPanel`). Le reste n’est pas du texte et se voit dans Aperçu.
- **État d’enregistrement** en un mot et une icône : enregistré, modifications non enregistrées, enregistrement…, conflit de version, pas enregistré (avec « Réessayer »), hors ligne (brouillon gardé ici), lecture seule (un membre qui n’est pas propriétaire).
- **Brouillon local** : `localStorage` sous `atelier:<création>:<version de base>`, écrit à chaque frappe (un quart de seconde après), relu au rechargement, effacé après l’enregistrement ou « Abandonner » ; une mémoire refusée ou cassée ne casse rien. Quitter la page avec un brouillon demande d’abord.
- **Enregistrer** : la création est relue ; si sa version courante n’est plus la base, rien n’est écrit (conflit) ; sinon chaque fichier modifié est écrit dans la bibliothèque du bot avec la version sur laquelle il a été ouvert (`PUT /bots/:id/files/text`, 409 si le bot l’a changé entre-temps), puis `saveCreationVersion` avec `baseVersionId` et tous les fichiers de la base (bibliothèque et pages ; un rendu de la trajectoire reste dans les versions précédentes). Un 409 `version_conflict` montre la dernière version (qui, quand, résumé) et le choix : **garder mes modifications par-dessus la v{n}** (seuls mes fichiers remplacent les leurs, le reste de la dernière version est gardé), **comparer avec mon brouillon**, ou **abandonner**.
- **Version d’un bot pendant la modification** : sans brouillon, l’Atelier passe à la nouvelle version et le dit (« Mise à jour : v3 par Atlas ») ; avec un brouillon, un bandeau « Nouvelle version v3 par Atlas » propose comparer, adopter la v3 (abandonne le brouillon) ou continuer — le brouillon n’est jamais remplacé sans geste.
- **Versions** : liste (auteur, date, résumé, nombre de fichiers), « Restaurer » (nouvelle version ; 409 géré), « Comparer » deux versions ou une version et le brouillon : **Différences** (diff de lignes empilé par fichier, signe, numéro et texte, parties identiques repliées) ou **A / B** (un côté entier à la fois), lisible sur téléphone. Le texte d’une ancienne version vient de `GET /api/creations/:id/versions/:vid/text?path=` (nouveau, propriétaire seulement) : le fichier s’il a encore l’empreinte relevée, sinon la copie gardée par une sauvegarde précédente (les dix dernières, `botfileops.ts` `textAtDigest`) ; sinon l’écran dit que ce texte n’est plus gardé.
- Lien vers la mission et la conversation d’origine : la fiche de la création (sous l’Atelier).

### Profil d’un agent (`AgentProfile.tsx`, `AgentProfileSections.tsx`, `lib/agentProfile.ts`)

- Adresse stable `?view=agents&agent=<id>` (Retour, rechargement, lien partagé) ; « Profil » sur chaque carte d’Agents remplace les « Détails » provisoires (la consommation du jour reste une ligne). « Réglages avancés » ouvre `BotSettings.tsx`, inchangé.
- **En-tête** : le grand compagnon (96 px sur sa carte) — la seule grande image ; partout ailleurs, de petites marques (24, 40, 44, 64 px). Nom, rôle, état opérationnel en mot et icône (`command.state.*` : au travail, en attente de toi, erreur, en pause, en veille), jamais déduit de l’humeur du compagnon ; ce qu’il fait maintenant ; « Discuter ».
- **Identité** : compagnon (sélecteur des compagnons existant), nom, rôle, « À propos », personnalité et ton (instructions), façon de parler (`BotStyleField`). Son bouton n’envoie que ces champs.
- **Voix** : `BotVoicePicker` (voix actuelle, écouter, changer).
- **Cerveau** : modèle utilisé, abonnement en cours (`SubscriptionBadge`), choix (`BrainPicker`), santé du modèle, modèles de secours (`BotFallbacks`). « Utiliser ce modèle » n’envoie que `model` : **changer de modèle ne change jamais l’identité** (`sectionPatch`, testé).
- **Capacités** (mots du contrat de capacités) : ordinateur (propre ou partagé ; à configurer), outils (familles permises sur le total), numéro de téléphone (attribué, à attribuer, téléphonie à relier, refusé par le rôle), canaux (Telegram, Slack, Discord, e-mail) — chacun avec son état et l’action qui le règle. Une réponse non lue donne « Temporairement indisponible », jamais « Disponible ».
- **Limites** : autonomie, point d’étape de dépense (`BotSpendField`), plafonds (`BotCapsField`), mode nuit (le travail lourd de cet agent attend-il la nuit ? lien vers Réglages → Points quotidiens).
- **Activité** : missions dont il est responsable, créations récentes, décisions qui t’attendent (chacune ouvre son message exact).
- **Mémoire** : mémoire de l’agent (Réglages avancés → Mémoires) et mémoire de l’équipe.
- Agent partagé : lecture seule. Chaque section est protégée : une partie qui échoue à s’afficher ne fait pas tomber le profil.

### Galerie et captures

`node web/scripts/shots-refonte-c.mjs <dossier>` : Atelier (Aperçu, Code, Versions avec comparaison, bandeau d’une nouvelle version, conflit), profil d’agent, Agents, compagnons à 24, 40 et 80 px avec leur état (mouvement réduit), à 1 440 et 390 px, clair et sombre, et en arabe à 390 px. Données d’exemple : `web/src/dev/atelierFixtures.ts` (site en trois versions, `&draft=1` pose un brouillon sur la v2), `GalleryAgentSizes.tsx` (`&sizes=1`).

## Lot D — Capacités calculées par le serveur, Applications et Connaissances

Branche `claude/refonte-lot-d` (depuis `claude/refonte-lot-c`).

### Projection des capacités (`server/src/capabilityprojection.ts`)

- `GET /api/capabilities` (le compte) et `GET /api/bots/:id/capabilities` (un agent) rendent une `CapabilityProjection` (`server/src/clientshared/capabilities.ts`) : `{ scope, botId, viewer, computedAt, capabilities, options, agents }`, chaque capacité `{ id, state, reason, params?, action }` dans les six états du dossier. Les faits sont lus **sur le serveur** dans les données du compte (modèles, ordinateurs, ordinateurs reliés, voix, notifications, téléphonie, outils MCP, comptes d’applis, canaux, familles d’outils de chaque agent, numéros attribués, outils permis à chaque agent) ; un fait illisible donne « temporairement indisponible ». Compte hébergé suspendu : tout « non autorisé » avec la sortie (abonnement).
- **Agent** : modèle (le sien, ou « à choisir » s’il n’est plus disponible), ordinateur (le sien ou partagé), familles d’outils permises, numéro, Telegram, Slack, Discord, e-mail, chaque outil et compte d’appli (« non autorisé » quand la famille « apps » est coupée ou l’outil décoché pour lui), voix, images, vidéo. Un **membre** d’un espace qui regarde l’agent partagé d’un autre ne voit que ses capacités générales (modèle, ordinateur, familles), jamais les comptes, numéros ou canaux du propriétaire (« réservé au propriétaire de l’agent »), sans action ; un inconnu reçoit 404.
- **Les 142 options du catalogue** (`options`, `opt:<ligne>`) : `server/src/clientshared/optionscatalog.ts` est **écrit depuis le CSV** par `node scripts/options-catalog.mjs` (le test `web/scripts/capability-client.test.mjs` échoue s’ils diffèrent). Non construite → « non livrée » (aucune commande active) ; limite d’un fournisseur ou du déploiement → « non prise en charge » ; administration du serveur (sauvegardes, migrations…) pour un autre que le propriétaire du serveur → « non autorisée » ; construite → disponible quand ce qu’elle demande est là (un modèle, un ordinateur, un compte Gmail ou Outlook…), sinon l’état de ce qui manque et l’endroit qui le règle.
- **Cache et invalidation** : 15 s par compte (et par agent et lecteur). Vidé à l’instant par une requête réussie qui change une clé, la téléphonie (numéro attribué compris), les notifications, la voix, un compte d’appli ou un outil, un ordinateur relié, un abonnement, un espace, les réglages ou canaux d’un agent (`INVALIDATING_PATH`), et par les événements du compte (`connectors`, `native`, `computer`, `relay`, `health`, `roster`, `workspaces`, `apiConnectors`, `pauses`, `localtools`, `reach` — `bus.ts tapEvents`). Chaque vidage envoie `{ type: "capabilities" }` (regroupé 250 ms) : l’application relit.
- **Client** (`web/src/lib/capabilityClient.ts`, `lib/capabilities.ts`) : la réponse est vérifiée (une forme fausse = lecture échouée ; un état, une raison ou une action inconnus = « temporairement indisponible ») ; ce que les écrans attendent et qui manque est « temporairement indisponible » avec « Réessayer » ; gardée 10 s, relue sur l’événement `capabilities`, au retour de la connexion et sur « Réessayer ». Seules les limites de l’appareil s’ajoutent dans le navigateur (prise en charge des notifications, voix du navigateur) et la perte de connexion. `agentCapabilities` de `lib/agentProfile.ts` a disparu : le profil et les cartes d’Agents lisent le serveur.

### CSV revérifié (`docs/experience/OPTIONS-INTERFACE.csv`)

16 lignes passent à `LIVRE` avec leurs preuves (`MED03`, `MED08`, `MED09`, `EQU07` — anciennes `A_FAIRE` ; `INT05`, `MEM07`–`MEM10`, `MEM13`, `MEM14`, `SEC08`, `ART05`–`ART08` — ajouts de PR10 présents dans le code) ; `CLI05` passe à `PARTIEL` (brouillons et file d’envoi du téléphone) ; 4 ajouts jamais fusionnés repassent à `A_FAIRE` avec la raison (`INT04`, `MED02`, `MED10`, `COUT07`). Bilan : 91 `BASE`, 16 `LIVRE`, 10 `PARTIEL`, 8 `EXTERNE`, 17 `A_FAIRE`. Les lignes `telephony`, notifications, déclencheur Stripe, mode nuit, semaine des routines, missions, créations, Atelier et dix langues ne sont pas des lignes du CSV : elles apparaissent comme capacités ou écrans.

### Applications (`AppsView.tsx`, `AppPage.tsx`, `server/src/appsroutes.ts`)

- `?view=apps` : les applications **connectées** (comptes Gmail, Agenda, Drive, Outlook, Slack, Search Console ; serveurs MCP et outils du catalogue — GitHub, Stripe, Composio, Notion… ; téléphonie Twilio et WhatsApp ; canaux Telegram, Slack, Discord, e-mail ; routines « Paiement Stripe »), chacune avec son état, son compte et le nombre d’agents qui s’en servent ; appareils et services (projection) ; **à connecter** (le catalogue des applis et canaux non reliés, « à configurer », avec le parcours existant) ; **ce que fait l’application** : les 142 options en nombres par état, et par destination les non livrées, celles livrées en partie et les limites des fournisseurs.
- `?view=apps&app=<id>` : état et raison ; comptes (qui les a reliés, quand, état) ; autorisations (périmètres OAuth exacts, outils annoncés en lecture seule ou en écriture, numéros et leurs usages, groupes où l’agent répond) ; agents qui peuvent s’en servir (lien vers leur profil) ; **journal d’accès réel** : les lignes du journal d’utilisation des outils de cette appli (`action_journal`), le journal de téléphonie pour la téléphonie, ou « aucun journal n’est tenu » (canaux, déclencheurs). Reconnecter / gérer / déconnecter passent par l’existant : `ConnectorsModal` (avec l’appli choisie), `TelephonySettings`, les canaux d’un agent (`BotSettings`), ses routines.

### Connaissances (`KnowledgeView.tsx`, `KnowledgeSource.tsx`, `server/src/knowledgeroutes.ts`)

- `?view=knowledge` : recherche dans toutes les sources (`GET /api/knowledge/search` réutilise la recherche de la mémoire, des archives, des fichiers, des notes d’équipe et des documents) ; sources par sorte — mémoire de chaque agent, collections de documents (d’un agent ou d’un projet), notes d’équipe (espace ou projet), archives importées (ChatGPT, dot…), fichiers de chaque agent et dossier d’équipe ; **qui lit quoi** (tableau : toujours, sur demande, coupé, non) ; ce qui n’est pas livré (collections et fichiers gérés par xAI).
- `?view=knowledge&source=<id>` : contenu page par page avec recherche, dossiers et téléchargements pour les fichiers, agents qui la lisent ; pour une note de mémoire, **sa provenance** : le message où elle a été dite (retrouvé par les mots de la personne, ouvert au message exact par le résolveur `message:<bot>:<génération>:<seq>`), ou « origine non conservée », « importée », « apprise après une tâche » — jamais devinée. Modifier reste dans les réglages de l’agent (Mémoires, import d’archives).

### Galerie et captures

`node web/scripts/shots-refonte-d.mjs <dossier>` : Applications (catalogue, Gmail, téléphonie), Connaissances (sources, mémoire de Juno avec provenance), capacités d’un agent depuis le serveur, Agents, à 1 440 et 390 px, clair et sombre, arabe à 390 px. Données d’exemple : `web/src/dev/appsKnowledgeFixtures.ts` (états calculés avec les règles du serveur).

### Tableau final des écrans (lots A à D)

| Destination | Écran | Adresse | Lot |
|---|---|---|---|
| Accueil | Synthèse, Décisions, Pilotage, Journée, Surveillance, Annonces | `?view=home`, `decisions`, `command`, `today`, `surveillance`, `announcements` | A |
| Conversations | Conversation, fils, appel, réunion, historique | `?view=conversations&bot=<id>`, `/conversations/<bot>/<gén>/<seq>` | A (B : puce de mission, surfaces téléphone) |
| Missions | Liste, page d’une mission, Tâches, Tableau | `?view=missions&mission=<id>`, `/missions/<id>`, `?view=tasks` | B |
| Créations | Catalogue, page d’une création, Atelier, versions, documents partagés | `?view=creations&creation=<id>&version=<id>`, `/creations/<id>/versions/<vid>`, `?view=documents` | B, C |
| Connaissances | Sources, recherche, qui lit quoi, page d’une source avec provenance | `?view=knowledge&source=<id>` | A (index), **D** |
| Agents | Équipe avec capacités par agent, profil d’un agent | `?view=agents&agent=<id>` | A, C, **D** (capacités du serveur) |
| Applications | Connectées, à connecter, ce que fait l’application, page d’une application | `?view=apps&app=<id>` | A, **D** |
| Utilitaires | Réglages, réglages d’un agent, palette, compte | menu du compte, ⌘, , ⌘K | inchangés |

## Vérification

Lot D : `server/test/isolation.test.ts` (chaque route, dont Applications, Connaissances et la projection des capacités, refusée à un autre compte ; vue filtrée d’un membre), `server/test/apps-content.test.ts` (contenu de GET `/api/apps` et `/api/apps/:id`, catalogue, déconnexion), `server/test/knowledge-pixel-close.test.ts` (sources réelles du compte, refus des inconnus, provenance jusqu’au résolveur), `web/scripts/capability-client.test.mjs` (formes fausses jamais « disponibles », client et cache, limites de l’appareil, catalogue écrit depuis le CSV, textes), `web/scripts/apps-knowledge.test.mjs` (adresses, réponses vérifiées, catalogue, journal, qui lit quoi, états des pages, textes, propriétés logiques), `web/scripts/agent-profile.test.mjs` (règles d’agent du serveur).


Lot C : `web/scripts/atelier.test.mjs` (fichiers modifiables, arbre, brouillon gardé puis effacé, état d’enregistrement, fichiers envoyés, « garder mes modifications », bandeau d’une version d’un bot, diff et repli, touches Tab), `web/scripts/agent-profile.test.mjs` (sections séparées, changement de modèle sans effet sur l’identité, état opérationnel, capacités, mode nuit, adresse, textes), `server/test/missions-creations.test.ts` (texte d’une version tel qu’enregistré, enregistrement de l’Atelier, 409, droits).

Lot B : `web/scripts/missions-ui.test.mjs` (ordre et filtres, mots d’état, conflit, catalogue, adresses et chemins du résolveur, Accueil, mission depuis un message, surfaces du téléphone), `server/test/missions-creations.test.ts` (missions d’une conversation, vignette, chemins servis) ; captures : `node web/scripts/shots-refonte-b.mjs <dossier>` (données d’exemple `web/src/dev/workFixtures.ts`).

`web/scripts/destinations.test.mjs` (correspondance, adresses et redirections, barre du téléphone et feuille « Plus », mots de la palette), `web/scripts/home.test.mjs` (ordre d’Accueil, décisions d’abord, lien exact), `web/scripts/capabilities.test.mjs` (six états, raisons, actions, échec jamais disponible). Captures : `node web/scripts/shots-refonte.mjs <dossier>` (galerie `?dev=gallery&section=app`, données fictives) à 1 440, 768 et 390 px, clair et sombre, et en arabe à 390 px.

## Lots suivants recommandés

- **Lot B — Missions et contexte** : livré (voir « Lot B » ci-dessus). Reste : un écran plein de liste des conversations sur téléphone, la projection des routines et chantiers comme exécutions visibles sur la page d’une mission.
- **Lot C — Atelier et profils** : livré (voir « Lot C » ci-dessus). Reste : un aperçu du brouillon HTML qui fait tourner ses scripts (il faudrait servir le brouillon depuis l’origine des pages), un éditeur de code plus riche si l’usage le demande, les fichiers d’une version qui ne sont pas dans la bibliothèque (rendus) modifiables.
- **Lot D — Connaissances et Applications** : livré (voir « Lot D » ci-dessus).

### Ce qui reste du dossier après les lots A à D

- Les 17 options « non livrées » du CSV (xAI : transport Responses, collections, fichiers, voix temps réel, STT et TTS natifs, Imagine par défaut, bases médias ; réponses orales en réunion ; dépendances et serveur des mini-applications ; évaluation comparative des modèles ; haute disponibilité ; SSO, SCIM, contrôles d’inférence d’entreprise ; budget de la recherche X), et les 10 « livrées en partie ».
- Un écran plein de liste des conversations sur téléphone ; les routines et chantiers comme exécutions sur la page d’une mission ; l’aperçu du brouillon HTML qui fait tourner ses scripts.
- La provenance d’une note de mémoire n’est retrouvée que par les mots gardés (`quote`) : enregistrer le message d’origine au moment où la note est écrite la rendrait exacte pour les notes apprises.
- Le journal d’accès des canaux (Telegram, Slack, Discord, e-mail) et des déclencheurs Stripe : pas de journal dédié aujourd’hui (l’écran le dit).
- La marque et les personnages du dossier restent non adoptés (décision du propriétaire).
