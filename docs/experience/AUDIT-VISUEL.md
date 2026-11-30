# Audit visuel de Sklubot

**Date : 30 novembre 2026.**  
**Objet :** interface, hiérarchie, mobile, états et preuves visuelles pour une proposition d’expérience haut de gamme.

**Évolution de la demande :** le diagnostic ci-dessous porte sur Sklubot. La cible visuelle a ensuite évolué vers la marque proposée **Zouvane** et quatre personnages originaux, décrits dans [Identité de marque](IDENTITE-DE-MARQUE.md) et [Personnages originaux](PERSONNAGES-ORIGINAUX.md). Les références historiques restent des preuves du point de départ.

## 1. Conclusion

La base possède déjà une identité reconnaissable et une profondeur fonctionnelle importante. La priorité est de mieux organiser l’attention, compacter la supervision et donner plus de place aux livrables. La palette ivoire/encre reste un point d’appui. À la demande de l’utilisateur, le casting cible est désormais original : Oru, Vek, Nim et Tav remplacent les anciennes références dans le prototype de proposition.

Ce document distingue trois niveaux de preuve :

- **Capture historique :** fichier existant du dépôt, réellement ouvert pour cet audit. Il représente son état au moment de sa capture.
- **Code inspecté :** comportement ou style retrouvé dans le code. Cela ne prouve pas un déploiement.
- **Hypothèse de conception :** proposition à éprouver dans le prototype et avec des utilisateurs.

L’inspection initiale a porté sur le commit **6f5e59a** de PR #10. Le travail de conception est écrit dans le worktree issu de **origin/main f5d099e**. Le nouvel éditeur React et ses protections sont proposés dans PR #10 ; leur disponibilité en production n’est pas établie.

**21 captures ont été ouvertes**, couvrant conversation, ordinateur, commandement, créations, aperçu interactif, modèles, réglages, Aujourd’hui, clair/sombre et mobile. Aucun serveur n’a été lancé pour l’audit historique. La validation du prototype dans un navigateur est conduite séparément.

## 2. Les fondations à préserver

### Une identité sobre

Le thème clair associe fond chaud, surfaces blanches et texte encre. Le thème sombre conserve une progression de surfaces graphite. Les valeurs sont centralisées dans [tokens.css](../../web/src/styles/tokens.css), notamment :

| Usage | Clair | Sombre |
|---|---|---|
| Fond | #f4f2ee | #131416 |
| Surface principale | #ffffff | #1a1c1f |
| Texte | #1e2024 | #eceef1 |
| Marque terracotta | #b23f1b | #ff8d66 |
| Texte sur couleur forte | #ffffff | #17181b |

Les couleurs des agents doivent rester distinctes de l’accent d’interface et des états opérationnels.

### Des états compréhensibles

Le commandement associe couleur, icône et mot. Une activité comme « Compare les offres de trois fournisseurs » décrit le travail. Les cartes de reconnexion indiquent ce qui se passe et proposent une action. Ces informations méritent une meilleure hiérarchie, sans disparition.

### Une base d’accessibilité

Le code et [DESIGN.md](../DESIGN.md) prévoient focus visible, libellés accessibles, tailles tactiles, états de chargement, réduction de mouvement et variantes clair/sombre. Cette inspection n’établit pas une conformité globale : elle relève ce qui est présent et un défaut concret corrigé ci-dessous.

## 3. Constats et actions

| ID | Preuve | Constat | Direction proposée |
|---|---|---|---|
| V01 | Capture + code + calcul | Les chiffres de l’étape active des créations sont blancs sur le terracotta clair du thème sombre. Contraste 2,27:1 pour 11 px. | Correctif ciblé réalisé : utiliser le jeton on-strong ; 7,82:1 en sombre et 5,80:1 en clair. |
| V02 | Commandement mobile + command.css | Cinq KPI, recherche, équipe et filtres précèdent la première carte. | Décision urgente d’abord ; indicateurs compacts, détails du coût et des ordinateurs à la demande. |
| V03 | Commandement + CommandView.tsx | Chaque carte répète une fiche presque complète : activité, mission, ordinateur, budget, incidents, résultat et commandes. | Vue compacte par défaut ; fiche détaillée lorsque l’agent est ouvert. |
| V04 | Capture + code | « Aucun incident », « Pas de mission » et « Rien de fini » occupent une surface importante. | Réduire les états sans événement, donner la priorité aux décisions et résultats. |
| V05 | Commandement desktop | Les sections contenant un seul agent laissent deux colonnes vides. | Une liste de supervision et une vue des collaborations complémentaires. |
| V06 | command.css + capture mobile | Les filtres d’état débordent dans un défilement horizontal dont la barre est masquée. | Garder deux ou trois choix visibles ; placer le reste dans « Tous les états » ou rendre le défilement identifiable. |
| V07 | Capture + code | Pause, arrêt, ordinateur et incidents sont des boutons iconiques proches. Les libellés accessibles existent. | Clarifier leur sens visuel : action principale explicite, accès ordinateur identifiable, menu pour les commandes rares. |
| V08 | Capture + code | Le titre mobile et certaines missions sont tronqués ; le dernier résultat ne dispose que d’une ligne. | Titre court « Commandement », mission sur deux lignes et accès au contenu complet. |
| V09 | Scénario Aujourd’hui | Annonce produit, limite d’usage, résumé d’incidents et panne fournisseur s’empilent avant la décision. | Une zone « À décider », regroupement des incidents liés et annonces non urgentes après le travail. |
| V10 | Tiroir mobile + shell.css | La grande carte du bot principal repousse l’équipe vers le bas. | Ligne compacte dans la navigation ; grande représentation sur la fiche de l’agent. |
| V11 | Créations mobile + TrajectoryCard.css | La comparaison reste sur deux colonnes à 390 px ; chaque aperçu devient étroit. | Bascule A/B ou vues empilées sur mobile, côte à côte sur grand écran. |
| V12 | PagePreview mobile | Annotation de page, actions de document et commentaire de fichier créent plusieurs zones de saisie simultanées. | Un seul contexte de modification actif et une cible clairement nommée. |
| V13 | PagePreview.css | L’aperçu inline mobile est haut de 260 px ; la page d’exemple est partiellement visible. Il s’agit d’un aperçu, pas d’un échec du document. | Accès « Ouvrir dans l’atelier » près du titre ; lecture/édition dans une vue dédiée. |
| V14 | DESIGN.md + feuilles CSS | Les couleurs sont centralisées ; tailles typographiques et espacements restent locaux avec de nombreuses demi-tailles. | Échelle typographique lisible, tokens d’espacement et styles nommés. Corps 16 px, contrôles 14 px, métadonnées 12–13 px. |

### Le correctif de contraste

Fichier : [TrajectoryCard.css](../../web/src/components/TrajectoryCard.css).

Avant : blanc littéral sur la couleur de marque.  
Après : **var(--on-strong)** sur **var(--brand)**.

Une paire a été ajoutée au [contrôle existant](../../web/scripts/check-contrast.mjs) pour éviter de réintroduire l’écart.

Commande exécutée :

    node web/scripts/check-contrast.mjs

Résultat : **102 paires valides, 51 paires dans deux thèmes**.

Il ne faut pas extrapoler ce défaut à tous les gris de l’interface. Les couples de texte secondaire examinés restent au-dessus du seuil fixé dans DESIGN.md ; par exemple environ 5,12:1 pour le texte tertiaire sur la surface sombre.

## 4. Ce qui a déjà évolué dans le code

### Réglages

Les anciennes captures OpenRouter montrent un menu plat d’une vingtaine d’entrées. Le code [SettingsNavigation.tsx](../../web/src/components/SettingsNavigation.tsx) possède déjà :

- quatre groupes ;
- une recherche avec alias ;
- un mode Simple ;
- un sélecteur mobile regroupé.

Le menu plat est donc un **constat historique**, pas une correction encore absente du code.

### Atelier React

Les images historiques sélectionnées montrent :

- TrajectoryCard : étapes et comparaison de créations ;
- PagePreview : aperçu inline et annotation ciblée.

Elles ne montrent pas le nouvel ArtifactPanel/ReactArtifactEditor de PR #10. Une capture de ces images ne doit pas servir de preuve d’un éditeur React en production. L’atelier du prototype de conception utilise un **document HTML local d’exemple**, sans compilation ni modèle réel.

## 5. Sélection de onze images

Toutes les dimensions indiquent les pixels du fichier. Les captures du commandement utilisent un facteur 2 : 2 880 px correspondent à un viewport de 1 440 px CSS.

Les sources sont des captures de la galerie de développement, avec composants réels et fixtures. Les personnes, montants, missions et résultats visibles sont des exemples rattachés aux fichiers de fixtures inspectés. Aucun secret ou donnée personnelle réelle identifié dans cette sélection.

| N° | Fichier | Dimensions | Légende recommandée |
|---|---|---:|---|
| 01 | [Commandement clair](../screenshots/commandement/command-1440-light.png) | 2880 × 4752 | Capture historique : équipe de démonstration, indicateurs et collaborations. Les miniatures d’ordinateurs sont des SVG fictifs. |
| 02 | [Commandement mobile sombre](../screenshots/commandement/command-390-dark.png) | 780 × 8416 | Capture historique : adaptation du commandement à 390 px CSS. Scénario de huit agents préparé en galerie. |
| 03 | [Chat desktop clair](../screenshots/interface/chat-math-fold-1440-light.png) | 1440 × 900 | Capture historique : rendu de mathématiques, code repliable et tableau dans la conversation. |
| 04 | [Chat mobile sombre](../screenshots/interface/chat-math-fold-390-dark.png) | 390 × 844 | Capture historique : lecture de contenus longs et zone de saisie sur mobile. |
| 05 | [Navigation d’équipe mobile](../screenshots/interface/bot-activity-working-390-light.png) | 320 × 844 | Capture historique : tiroir de navigation et filtre d’activité des agents. |
| 06 | [Étapes des créations](../screenshots/creations/cards-1440-light.png) | 1440 × 900 | Galerie historique : trois états de TrajectoryCard avec rendus d’exemple. |
| 07 | [Comparaison mobile](../screenshots/creations/compare-390-dark.png) | 390 × 1571 | Galerie historique : comparaison de deux versions et défaut de contraste de l’étape active, corrigé dans le code. |
| 08 | [Annotation d’une page](../screenshots/confort9/page-1440-dark.png) | 1440 × 900 | Galerie historique : aperçu de page et demande de modification ciblée. Ce n’est pas une capture du nouvel éditeur React. |
| 09 | [Annotation mobile](../screenshots/confort9/page-390-light.png) | 390 × 844 | Galerie historique : zones de modification de page et de fichier sur mobile. |
| 10 | [Aujourd’hui et incidents](../screenshots/incidents/today-summary-1440-light.png) | 1440 × 900 | Galerie historique : composition des alertes et des décisions dans un scénario d’incidents fictifs. |
| 11 | [États de l’ordinateur](../screenshots/ecran/ecran-etats-1440-light.png) | 1156 × 315 | Planche historique de composants : ordinateur en cours, reconnexion et échec. |

### Provenance technique

| Groupe | Script et données |
|---|---|
| Commandement | web/scripts/shots-command.mjs ; web/src/dev/commandFixtures.ts ; fakeScreen() génère les miniatures SVG |
| Interface | web/scripts/shots-ui-rows.mjs ; galerie et fixtures de chat |
| Créations | web/scripts/shots-creations.mjs ; section de galerie trajectory |
| Annotation | web/scripts/shots-confort9.mjs ; web/src/dev/GalleryComfort9.tsx |
| Aujourd’hui | web/scripts/shots-incidents.mjs ; web/src/dev/Gallery.tsx |
| Ordinateur | web/scripts/shots-ecran.mjs ; web/src/dev/GalleryScreen.tsx |

### Images écartées des vues premium

- computer.png affiche une erreur TLS du navigateur. Ce n’est pas une preuve d’un ordinateur fonctionnel.
- chat.png affiche du texte anglais de démonstration, du JSON brut et une miniature vide ; un profil dont la provenance n’a pas été établie y apparaît.
- Les anciennes vues de catalogue OpenRouter ne doivent pas être interprétées comme une documentation actuelle des prix, modèles ou abonnements.
- Une planche de galerie présentant plusieurs états doit être identifiée comme telle.

## 6. Trois écrans de référence

### A. Commandement et accueil

**Desktop :** navigation latérale, décision prioritaire, synthèse compacte, missions lisibles et livrables récents. Les détails d’un agent ou d’une mission s’ouvrent dans une vue dédiée. La carte ne répète pas tous les faits disponibles.

**Mobile :** navigation principale réduite à quatre entrées + Plus. La décision précède les statistiques et les longues listes. Les actions régulières disposent d’une cible d’au moins 44 px.

**Recette proposée :** une décision prioritaire et un premier aperçu de travail doivent être compris rapidement ; distinguer clairement attente, pause, exécution et résultat. Aucun compteur de démonstration ne doit ressembler à une mesure de production.

### B. Conversation et atelier

**Desktop :** discussion centrale et résultat à côté ; source, version, export et état du document clairement identifiés. Les onglets Aperçu, Code et Versions restent au même niveau.

**Mobile :** bascule Discussion / Atelier plutôt que deux panneaux étroits. Les comparaisons de documents doivent rester lisibles ; un seul champ de modification actif à la fois.

**Recette proposée :** navigation clavier des onglets ; maintien du contexte ; message explicite lorsqu’aucune IA n’est exécutée. Pour PR #10, vérifier séparément brouillons, changements de version, compilation en erreur et restauration.

### C. Fiche de l’agent

**Desktop :** nom, rôle, statut et résultat attendu avant les options d’apparence. Séparer Identité, Apparence et Moteur/outils. Une image de référence ne valide pas le portrait définitif.

**Mobile :** profil compact, puis section choisie. Les aperçus 24/40/80 px du prototype concernent les portraits de référence. Ils ne remplacent pas la vraie planche SSR du composant Character, réalisée séparément.

**Recette proposée :** l’identité ne change pas lorsque le modèle change. L’état opérationnel reste compréhensible sans animation et avec une photo personnelle éventuelle.

## 7. Prototype livré

Sources : [design/experience](../../design/experience/README.md).

Sept espaces : Accueil, Conversations, Missions, Créations, Connaissances, Agents et Applications. Les réglages restent utilitaires. L’édition Zouvane du prototype utilise cinq nouveaux PNG de `design/experience/identity` : une planche de casting originale et quatre portraits transparents générés à partir de cette planche. Les prompts sont archivés. L’ancienne édition Sklubot utilisait les images du dépôt ; elle ne décrit plus la proposition cible.

Les interactions fonctionnent localement : navigation, filtres, thème, détail/validation/pause des exemples de missions, saisie locale, lecture des documents, atelier Aperçu/Code/Versions, profil d’agent, tailles de portraits et configuration d’application illustrative.

**Limites explicites :** aucun appel IA, aucun compte connecté, aucun travail serveur. Les états, budgets et conversations sont des exemples. Le prototype n’est pas une refonte déployée du produit.

### Vérification réalisée dans ce périmètre

- Contrôle existant de contraste : 102 paires valides.
- Syntaxe du JavaScript source : node --check.
- Empaquetage HTML autonome ; l’édition Zouvane incorpore la planche et les quatre nouveaux portraits.
- Extraction du script inline par HTMLParser et contrôle node --check après correction du packager.
- L’inspection navigateur et les captures du prototype relèvent de la validation séparée de l’agent principal.

## 8. Séparer les preuves dans le dossier final

1. **Existant historique :** les onze captures ci-dessus, avec leurs légendes et leurs limites.
2. **Code proposé ou actuel :** état du dépôt et de PR #10, sans supposer un déploiement.
3. **Cible de conception :** captures du prototype et principes à valider.

Cette distinction rend le dossier précis : elle permet de savoir ce qui est déjà montré, ce qui a été corrigé dans le code et ce qui reste une proposition.
