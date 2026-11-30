> **Statut des explorations — 30 novembre 2026.** L’utilisateur a rejeté la V1 céramique et a jugé la V2 trop basique et peu expressive, puis a précisé que la planche V3 de créatures sortait du contexte. La direction demandée est une **forme abstraite colorée qui se déforme et ondule, avec des yeux expressifs**, sans anatomie de créature. La réalisation proposée se trouve dans [bots-fluid](../bots-fluid/README.md), avec son [handoff](../../docs/experience/BOTS-FLUIDES.md). Elle reste à évaluer ; aucune marque ou réalisation graphique n’est encore approuvée. Les contenus ci-dessous sont conservés comme historique et audits.

# Zouvane — proposition d’expérience

**Vos idées prennent forme.**  
Votre équipe IA, dans un seul espace.

Zouvane, prononcé **zou-vane**, est le nom proposé pour cette nouvelle direction. Ce prototype original et interactif explore l’interface, les parcours et quatre personnages propres au projet. **Il ne remplace pas l’application de production et ne démontre pas une connexion à un modèle d’IA.**

## Ouvrir le prototype

- **zouvane-experience.html** : export généré par package.mjs, avec CSS, JavaScript et cinq images incorporés ; aucune dépendance à installer pour le consulter. Cet export reproductible n’est pas versionné dans Git.
- **index.html**, **styles.css**, **app.js** : sources lisibles de la même proposition. L’ouverture d’index.html nécessite de conserver le dossier identity à côté.
- **review.html** : cadre de revue aux formats 390 × 844, 768 × 1024, 1440 × 900 et 1440 × 1600 ; sélection de l’écran et du thème.
- **package.mjs** : fabrication du HTML autonome avec Node.js uniquement.

Depuis la racine du dépôt :

    node design/experience/package.mjs

Une destination explicite peut être passée en argument :

    node design/experience/package.mjs /chemin/de/sortie/zouvane-experience.html

Les audits, les captures historiques et la planche character-proof conservent le point de départ Sklubot. Le dépôt et le nom de l’application de production n’ont pas été renommés.

## Direction visuelle

L’interface conserve l’ivoire, l’encre et l’accent terracotta du travail d’expérience existant. Le mot-symbole ZOUVANE est accompagné d’un pli abstrait, sans symbole astral. Les couleurs de personnages servent à l’identité ; les états de mission gardent leurs libellés et leurs couleurs sémantiques distinctes.

Les éléments de lecture et les actions restent à une taille utile : corps à 16 px, boutons et navigation à 14 px, informations secondaires généralement à 12–13 px. Les zones d’action visent 44 px au minimum. Les vues portrait utilisent des espaces généreux ; la présentation compacte permet de parcourir l’équipe plus rapidement.

Les portraits complets restent visibles avec object-fit: contain et des fonds teintés propres à chaque agent. Ils ne sont pas recadrés comme des visages humains.

## Une équipe originale, une famille commune

| Agent | Rôle | Couleur | Forme proposée |
|---|---|---|---|
| Oru | Coordination | Ivoire | Arche asymétrique |
| Vek | Analyse | Pétrole | Pli vertical |
| Nim | Création | Corail | Éventail |
| Tav | Exécution | Olive | Pont bas |

La famille commune se nomme **Céramique** : matière satinée, deux regards encastrés et une encoche à tranche bronze. Les filtres de la vue Agents portent sur les **rôles**, puisqu’il n’y a qu’une seule famille.

Le nom, le rôle, le portrait et le moteur sont des informations distinctes. Les fiches séparent **Identité**, **Apparence** et **Moteur & outils**. Aucun fournisseur n’est connecté par défaut ; les outils listés expriment les capacités proposées pour chaque rôle.

Les avatars de navigation sont présentés à 40 px. L’onglet Apparence permet d’examiner les portraits à 24, 40 et 80 px, avec un avertissement de statut : ce sont des aperçus de concepts raster. **La lisibilité de futurs avatars vectoriels n’est pas certifiée par cette démonstration.** Les vecteurs adaptés à chaque taille restent à produire.

## Parcours disponibles

1. **Accueil** : décision prioritaire, missions, puis résultats. Examiner et valider une proposition locale ; ouvrir les créations et les agents.
2. **Conversations** : sélectionner un échange d’exemple, choisir un agent, ajouter un message local, ouvrir les sources, passer entre Aperçu/Code/Versions et télécharger le document HTML.
3. **Missions** : filtrer, chercher, créer une mission en pause, ouvrir son détail, mettre en pause ou reprendre l’exemple.
4. **Créations** : filtrer la bibliothèque et ouvrir documents, page, tableau de données ou casting original.
5. **Connaissances** : lire ou télécharger un document, modifier les préférences d’exemple et importer en mémoire un fichier texte de moins de 2 Mo, sans téléversement.
6. **Agents** : filtrer par rôle, passer des portraits à la liste compacte, ouvrir les trois onglets de profil et modifier localement nom, rôle et manière de répondre.
7. **Applications** : examiner les accès proposés et activer ou désactiver un exemple local ; aucun compte réel n’est connecté.
8. **Utilitaires** : recherche globale, thème clair/sombre, densité, réduction du mouvement et réinitialisation des missions/messages.

Sur mobile : quatre entrées principales et **Plus**, qui donne accès aux trois autres rubriques et aux réglages. Le prototype prévoit navigation clavier, contrôles libellés, onglets avec flèches et dialogues natifs fermables avec Échap. La réduction de mouvement de l’appareil reste prioritaire.

## États opérationnels cohérents

L’état affiché pour un agent est dérivé de ses missions, avec la priorité suivante : **À valider → En cours → En pause → Disponible**. Une mission terminée ne rend pas son responsable occupé.

Dans l’exemple initial, Oru a une proposition à valider ; Vek et Nim ont une mission en cours ; Tav possède une mission en pause à **0 %**, sans résultat. La reprise de Tav change son état dans la mission, la fiche et la barre latérale. La validation de la proposition d’Oru le rend disponible lorsqu’aucune autre mission active ne lui est affectée.

La chronologie dépend de la progression et de la présence d’un résultat. Une nouvelle mission n’annonce ni brief traité ni proposition déjà produite. Les actions changent seulement la session locale ; elles ne lancent aucun travail serveur.

## Images et provenance

Les cinq images de la nouvelle direction sont incorporées sans conversion ni retouche par le script de packaging :

| Source | Contenu | Format |
|---|---|---|
| identity/casting-v1.png | Oru, Vek, Nim et Tav sur une même ligne de sol | PNG, 1752 × 897 px |
| identity/oru-v1.png | Portrait transparent d’Oru | PNG RGBA, 1254 × 1254 px |
| identity/vek-v1.png | Portrait transparent de Vek | PNG RGBA, 1254 × 1254 px |
| identity/nim-v1.png | Portrait transparent de Nim | PNG RGBA, 1254 × 1254 px |
| identity/tav-v1.png | Portrait transparent de Tav | PNG RGBA, 1254 × 1254 px |

Ce sont des **concepts originaux générés pour le projet**, et non des photographies ni des modèles 3D éditables. La planche et les portraits ont été inspectés visuellement avant leur intégration. L’interface les étiquette **concept v1** : cela ne vaut pas approbation de personnages canoniques, contrôle final de chaque bord transparent, production de vues arrière ou livraison d’animations.

La provenance détaillée et les suites du travail sont décrites dans [identity/README.md](identity/README.md) et [la bible des personnages originaux](../../docs/experience/PERSONNAGES-ORIGINAUX.md). Les prompts disponibles sont conservés dans le dossier identity. Les anciennes illustrations Juno/Dots/Muse ne sont pas chargées par l’interface Zouvane.

## Portée technique

Toutes les missions, dates, budgets, conversations, états et configurations d’applications sont des **données d’exemple**. Aucun appel à une IA, serveur produit, connecteur ou système d’authentification n’est effectué. Les modifications sont conservées en mémoire jusqu’au rechargement ; seule la préférence de thème utilise le stockage local du navigateur.

L’atelier emploie une page HTML d’exemple. L’onglet Code et le fichier exporté utilisent le même contenu et les mêmes règles de présentation que l’aperçu, avec la version choisie. Il ne compile pas un projet React et ne simule pas un serveur actif. L’éditeur React et ses protections sont proposés dans **PR #10** du dépôt de travail ; leur disponibilité en production n’est pas établie.

Le packaging incorpore les fichiers via des callbacks de remplacement et neutralise les fermetures HTML à l’intérieur du JavaScript embarqué. Cela conserve les chaînes à l’identique après interprétation et évite que l’injection d’un hôte d’aperçu coupe le script.

## Contrôles effectués sur cette version

- Vérification syntaxique de app.js et package.mjs avec Node.js.
- Analyse du CSS avec le parseur PostCSS disponible dans le dépôt de travail.
- Extraction du script du HTML empaqueté, puis contrôle syntaxique de ce script.
- Vérification d’un seul script intégré, de cinq PNG incorporés et de l’absence de fermetures HTML littérales dans le JavaScript embarqué.
- Contrôles ciblés dans un contexte JavaScript local : quatre identités, famille commune, filtre Exécution, état initial des agents, reprise/pause de Tav, validation d’Oru, cohérence de la barre latérale, chronologie sans résultat inventé et singulier « 1 création ».
- Vérification de l’absence des anciens noms et chemins d’images dans les sources du nouveau produit cible.

Le HTML autonome final mesure **7 639 631 octets**. Les captures et les parcours vérifiés dans le navigateur, dont l’export HTML complet, sont consignés dans [VERIFICATION.md](../../docs/experience/VERIFICATION.md). Les contrôles de source et l’inspection visuelle sont deux preuves complémentaires.

Le correctif antérieur de contraste de TrajectoryCard appartient au code produit ; son contrôle de 102 paires n’est pas une certification de contraste de l’ensemble de ce prototype.

## Points de capture

- index.html#accueil : signature, décision prioritaire, quatre missions et casting.
- index.html#conversations : discussion et atelier.
- index.html#agents : quatre portraits Céramique, rôles et statuts.
- index.html#creations : bibliothèque et casting original.
- index.html?theme=dark#missions : supervision sombre avec mission Tav en pause.
- index.html?theme=light#accueil à 390 px : priorité de lecture et navigation mobile.
- Fiche Tav, puis Apparence : silhouette complète, statut séparé et statut explicite des aperçus de petite taille.
