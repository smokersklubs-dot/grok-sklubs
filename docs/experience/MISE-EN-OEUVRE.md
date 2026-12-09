# Mise en œuvre de la refonte — lot A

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
| Tâches (`TasksView.tsx`) | Missions | Destination « Missions » | Déplacé — page Missions unifiée **à construire au lot B** |
| Chantiers, tableau de travail (`Chantier.tsx`, `WorkBoard.tsx`) | Missions | Depuis la conversation et l’onglet Pilotage, inchangé | Déplacé — projection commune **lot B** |
| Routines (réglages d’un agent → Routines) | Missions | Depuis le profil de l’agent | Accès — **lot B** |
| Documents partagés (`LiveDocs.tsx`) | Créations | Destination « Créations » | Déplacé — catalogue des créations **à construire au lot C** |
| Artifacts et pages (`ArtifactPanel.tsx`, `PageWorkshop.tsx`, Réglages → Pages partagées) | Créations | Depuis la conversation et Réglages | Accès — Atelier (Aperçu / Code / Versions) **lot C** |
| Studio vidéo (`VideoStudio.tsx`) | Créations | Depuis la conversation (`?studio=video`) | Accès — **lot C** |
| Mémoire de l’équipe (Réglages → Mémoire) | Connaissances | Carte « Mémoire de l’équipe » | Accès |
| Mémoire d’un agent et archives importées (`BotSettings` → Mémoires, `PortableImport.tsx`) | Connaissances | Carte « Mémoire et archives de … » | Accès |
| Fichiers et dossier d’équipe (panneau de détails, `DiskAndTeamFolder.tsx`) | Connaissances | Carte « Fichiers et dossier d’équipe » | Accès — page Connaissances dédiée (collections, recherche, provenance) **à construire au lot D** |
| Connaissances (`KnowledgeView.tsx`) | Connaissances | Destination « Connaissances » : les trois cartes ci-dessus | Nouveau (index d’écrans existants) |
| Équipe (`AgentsView.tsx`, `TeamCards.tsx`) | Agents | Destination « Agents » : une carte par agent, capacités de l’équipe | Nouveau |
| Réglages d’un agent (`BotSettings.tsx`) | Agents | Bouton « Réglages » d’une carte, menu d’un agent | Accès — profil d’agent recomposé **lot C** |
| Créer un agent, modèles d’équipe, catalogue, import `.md`, salon (`Modals.tsx`, `TeamTemplates.tsx`, `Catalogue.tsx`, `TeamMarkdown.tsx`) | Agents | Boutons « Nouveau bot » et « Ajouter autrement » | Accès |
| Applications (`AppsView.tsx`) | Applications | Destination « Applications » : outils connectés, comptes d’applis, appareils, téléphonie, notifications, services de création | Nouveau |
| Catalogue d’outils (`ConnectorsModal`) | Applications | « Ajouter une application », action des lignes d’outils | Accès |
| Mes ordinateurs reliés (`MyComputer.tsx`, Réglages → Appareils) | Applications | Ligne « Mes ordinateurs reliés » | Accès |
| Téléphonie (`TelephonySettings.tsx`) | Applications | Ligne « Téléphonie » | Accès — page par application **lot D** |
| Réglages globaux (`AppSettings.tsx`, `SettingsNavigation.tsx`) | Réglages (utilitaire) | Menu du compte, ⌘, , feuille « Plus » | Inchangé |
| Palette de commandes (`CommandPalette.tsx`) | Utilitaire | ⌘K / Ctrl+K, feuille « Plus » ; « Aller à : … » pour chaque destination | Étendu |

## Adresses

L’écran affiché est dans l’adresse : `?view=<nom>` (`home`, `decisions`, `command`, `today`, `surveillance`, `announcements`, `conversations` avec `&bot=<id>`, `missions`, `creations`, `knowledge`, `agents`, `apps`). Retour et Avance du navigateur passent d’un écran à l’autre ; le rechargement garde l’écran (`web/src/lib/useRoute.ts`).

Les anciennes adresses continuent de marcher et sont réécrites : `?view=chat` → `conversations`, `?view=tasks` → `missions`, `?view=docs` → `creations`, `?view=inbox` → `decisions`. Celles des e-mails, notifications et alertes (`?view=today`, `?view=surveillance`, `?view=command`, `?bot=<id>`, `?view=security`, `?view=account`, `?artifact=`, `?studio=video`, `?connect=`) gardent leur effet. Des noms français tapés (`?view=accueil`, `connaissances`, `applications`…) sont acceptés.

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
- Les « Missions » et « Créations » ne sont pas encore des objets serveur avec liens stables : leurs destinations ouvrent les écrans existants (Tâches, Documents partagés). Lots B et C.
- Connaissances est un index d’écrans existants, pas encore la page de sources.
- Le badge d’Accueil compte les besoins du jour (`/api/today`), l’onglet Décisions les cartes en attente (`/api/inbox`), comme avant.
- Sur téléphone, la barre du bas reste visible dans une conversation ; la liste des conversations est le tiroir. Une liste dédiée et des vues successives Discussion / Travail / Résultat sont pour le lot B.

## Vérification

`web/scripts/destinations.test.mjs` (correspondance, adresses et redirections, barre du téléphone et feuille « Plus », mots de la palette), `web/scripts/home.test.mjs` (ordre d’Accueil, décisions d’abord, lien exact), `web/scripts/capabilities.test.mjs` (six états, raisons, actions, échec jamais disponible). Captures : `node web/scripts/shots-refonte.mjs <dossier>` (galerie `?dev=gallery&section=app`, données fictives) à 1 440, 768 et 390 px, clair et sombre, et en arabe à 390 px.

## Lots suivants recommandés

- **Lot B — Missions et contexte** : projection commune des tâches, objectifs, tâches de fond, routines, chantiers et tableaux (responsable, état, décisions, résultats) avec adresse stable ; page Missions ; liste des conversations sur téléphone et vues successives Discussion / Travail / Résultat ; état opérationnel textuel indépendant de l’expression du personnage (`botState.ts`).
- **Lot C — Créations et Atelier** : catalogue des créations (documents, pages, artifacts, médias) filtrable par mission, agent, type et date ; Atelier Aperçu / Code / Versions avec brouillon et conflits ; profil d’agent recomposé (identité, rôle, capacités, limites) à partir de `BotSettings`.
- **Lot D — Connaissances et Applications** : page des sources (mémoire, archives, fichiers, collections, provenance, recherche) ; une page par application (comptes, périmètres, journal d’accès) ; projection serveur des capacités par compte et par agent, y compris « non livrée » pour les lignes A_FAIRE du CSV.
