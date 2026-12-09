# Modèles d'équipe et fichier d'équipe

Sklubot sait décrire une équipe de bots dans **un seul fichier Markdown**, lisible par un humain (et par n'importe quel
assistant IA), que l'on peut partager, mettre sur GitHub, ou réimporter sur un autre Sklubot. La même forme sert à la
**galerie de modèles** livrée avec Sklubot.

- **Partir d'un modèle** : bouton **+** de la barre latérale → *Partir d'un modèle* (aussi au premier lancement, dans
  la palette de commandes et dans Réglages → Équipe). La galerie se filtre par catégorie et par recherche.
- **Importer un fichier d'équipe** : même fenêtre, onglet *Fichier* (un `.md` choisi ou collé) ou *Lien* (une adresse
  https, par exemple un lien brut GitHub).
- **Exporter en modèle** : menu d'une section ou d'un bot dans la barre latérale, ou Réglages → Équipe. On coche les bots,
  on donne un titre ; Sklubot montre le fichier puis le télécharge.
- **Modèles du serveur** (propriétaire seulement) : après *Exporter en modèle*, le bouton *Partager avec tous les
  comptes* publie l'équipe dans la galerie de **chaque compte de ce serveur**, en tête, avec le badge « Ce serveur ».
  Les clés et secrets sont masqués une seconde fois ; 40 modèles au plus. *Ne plus partager* (sur la carte) le retire ;
  les bots déjà créés restent. Ces modèles n'apparaissent pas sur la page d'accueil publique. Fichiers :
  `DATA_DIR/server-templates/srv-*.md` ; routes `POST /api/templates/server`, `DELETE /api/templates/server/:id`
  (`server/src/servertemplateroutes.ts`). Le propriétaire peut cocher *Mettre en avant dans la galerie* : le modèle va
  dans la bande « En avant ».
- **Publier avec un lien** (tout le monde) : après *Exporter en modèle*, choisis *Mon équipe* (un de tes espaces
  d'équipe) ou *Public (avec le lien)*, puis *Publier et obtenir le lien*. Détails plus bas, § « Publier avec un lien ».

Code : `server/src/teamfile.ts` (lecture, écriture, aperçu, création), `server/templates/*.md` (la galerie),
`server/src/templatepublish.ts` (publier avec un lien), `web/src/components/TeamTemplates.tsx` (galerie, relecture,
export) et `web/src/components/TemplatePublish.tsx` (« En avant », étapes d'installation, publication). Tests : `server/test/team-templates.test.ts` et
`server/test/team-templates-hosted.test.ts`.

## Ce qu'un fichier peut contenir — et rien d'autre

Le format est une **liste blanche**. Par bot, un fichier peut porter :

| Élément | Où | Ce qu'il devient à l'import |
|---|---|---|
| nom | `## Bot: <nom>` | le nom du bot (un numéro est ajouté s'il est déjà pris) |
| rôle | `- role:` | sa description |
| personnalité | `### Personnalité` | ajoutée à ses consignes (« Personnalité et ton : … ») |
| consignes | `### Consignes` | ses consignes |
| compétences | `### Compétence: <nom>` | des compétences **en brouillon** (le bot ne s'en sert qu'une fois activées) |
| routines | `### Routine: <nom>` | des routines **en pause** (rien ne tourne avant que tu les actives) |
| applis suggérées | `- apps:` | une liste « À faire » dans la conversation du bot ; **rien n'est connecté** |
| apparence | `- look:` | forme, couleur et allure du personnage |

Pour toute l'équipe, un fichier peut aussi porter des **étapes d'installation** écrites par l'auteur (section
`## Étapes d'installation`, voir plus bas) : elles sont montrées avant de créer, puis en liste à cocher après, et
recopiées dans la note « À faire » du premier bot créé.

Un fichier **ne porte jamais** : modèle, niveau d'autonomie ou de validation, effort, outils, ordinateur, applis
connectées, connecteurs, clés, coffre-fort, souvenirs, conversations, espace de travail, partage, Telegram, voix,
plafonds de dépense. Si un fichier en contient quand même (à la main ou par malveillance), **le lecteur les retire** et
l'aperçu dit lesquels et où (« non autorisé », « non reconnu » ou « ressemble à un identifiant »), sans jamais montrer la
valeur. Tout ce qui ressemble à un secret dans un texte autorisé (clé d'API, jeton, mot de passe, cookie, numéro de
carte…) est remplacé par `[secret retiré]`.

Quoi que dise le fichier, les bots créés démarrent **en mode prudent** (ils demandent avant d'agir), sur le **modèle
par défaut du compte**, avec les outils par défaut.

## Le format, version 1

```markdown
---
format: sklubot-equipe
version: 1
title: "Boutique en ligne"
description: "Deux bots pour une petite boutique…"
icon: star
category: commerce
categories: [sales]
tags: ["e-commerce", "catalogue"]
language: fr
author: "Ton nom"
limits: "Ne publie rien et ne change aucun prix sans ton accord."
---

# Boutique en ligne

Un paragraphe libre (ignoré à l'import).

## Étapes d'installation

1. Connecte ta boutique (Réglages → Applis).
2. Donne deux ou trois fiches produits en exemple.

## Bot: Capucine

- role: Rédige et améliore les fiches produits.
- look: shape=mochi color=rose type=mascot eyes=round accessory=bow idle=float
- apps: Shopify, Google Drive

### Personnalité

Précise, enthousiaste sans en faire trop.

### Consignes

Tu t'occupes du catalogue de la boutique.
- Tu proposes toujours un brouillon : rien n'est publié sans mon accord.

### Compétence: Écrire une fiche produit

- when: Quand je donne un nouveau produit.

1. Rassembler les caractéristiques.
2. Écrire le titre.

### Routine: Contrôle du catalogue

- cron: 0 9 * * 1
- timezone: Europe/Paris
- schedule: chaque lundi à 9 h

Fais le tour des fiches modifiées la semaine passée.
```

### En-tête (front matter YAML)

Un bloc entre deux lignes `---` tout en haut. Seul un petit sous-ensemble de YAML est lu : `clé: valeur`, valeurs entre
guillemets `"…"` ou `'…'`, listes `[a, b]` ou en lignes `  - a`. Clés reconnues (alias français entre parenthèses) :

| Clé | Valeur |
|---|---|
| `format` | `sklubot-equipe` (un autre format est refusé ; absent : lu comme version 1, avec un avertissement) |
| `version` | `1` (plus grand : lu quand même, avec un avertissement) |
| `title` (`titre`) | titre de l'équipe, 80 caractères |
| `description` (`resume`) | une ou deux phrases, 400 caractères |
| `icon` (`icone`) | `users`, `chart`, `search`, `target`, `mail`, `calendar`, `book`, `image`, `star`, `bulb`, `shield`, `globe`, `folder`, `sun`, `brain`, `wrench`, `phone`, `chat`, `tasks`, `send` (sinon `users`) |
| `category` (`categorie`) | `commerce`, `marketing`, `sales`, `admin`, `finance`, `support`, `personal`, `research` |
| `tags` (`etiquettes`, `mots-cles`) | 8 au plus |
| `language` (`langue`) | par exemple `fr` |
| `author` (`auteur`) | libre ; affiché sur la carte de la galerie (« par … ») |
| `categories` (`autres-categories`) | d'autres catégories que `category`, mêmes valeurs, 4 au plus (sans `category`, la première devient la principale) |
| `limits` (`limites`, `ne-fait-pas`) | une ligne : ce que l'équipe ne fait pas (« demande avant d'envoyer »), 200 caractères |
| `featured` (`en-avant`) | `oui` / `yes` : bande « En avant » de la galerie. **Pris en compte seulement** pour les modèles livrés et ceux du serveur ; retiré d'un modèle publié par un compte |

Toute autre clé est retirée et signalée.

### Corps

- `# Titre` : facultatif (sert de titre si l'en-tête n'en a pas).
- `## Bot: <nom>` (ou `## Bot : <nom>`) : ouvre un bot. Un autre titre de niveau 2 (`## À propos`…) est ignoré et
  signalé, avec tout ce qu'il contient.
- `## Étapes d'installation` (aussi `## Installation`, `## Mise en place`, `## Avant de commencer`, `## Setup`,
  `## Setup steps`) : les étapes de l'auteur, pour toute l'équipe, où que soit la section. Une ligne numérotée
  (`1.`, `2)`) ou à puce (`-`, `- [ ]`) ouvre une étape ; les lignes juste dessous la continuent ; un paragraphe seul
  est une étape. **10 étapes** de **300 caractères** au plus (au-delà, l'aperçu le dit) ; un secret y est masqué
  comme ailleurs. L'export l'écrit en liste numérotée. Un Sklubot plus ancien ignore cette section (et la signale).
- Juste sous `## Bot:`, des **champs** : lignes `- clé: valeur` (clé d'un seul mot), suivies d'une ligne vide.
  `role` (`rôle`, `job`), `look` (`apparence`), `apps` (`applications`, `applis`, séparées par des virgules ; noms
  seulement : adresses et liens sont retirés).
- `### Personnalité` (`Personality`, `Ton`) et `### Consignes` (`Instructions`) : texte libre.
- `### Compétence: <nom>` (`Skill:`) : champ `- when:` (`quand`), puis une ligne vide, puis les étapes.
- `### Routine: <nom>` : champs `- cron:` (expression à 5 champs), `- timezone:` (`fuseau`, un fuseau IANA ; sinon
  celui du profil), `- schedule:` (`horaire`, en mots), puis une ligne vide, puis la tâche. Sans cron valide, la routine
  est montrée dans l'aperçu : tu peux en taper un ; sinon elle n'est pas créée et va dans la liste « À faire ».
- Tout autre `### …` est retiré et signalé (`### Souvenirs`, `### Modèle`… sont « non autorisés »).
- Un titre de niveau 4 ou plus, les listes, le gras, les blocs de code sont du texte ordinaire. Dans un bloc de code,
  rien n'est lu comme structure.
- Une ligne de texte qui commence par `#` est écrite `\#` à l'export ; la barre oblique est retirée à la lecture.

### Apparence (`look`)

Des paires `clé=valeur` séparées par des espaces : `shape` (`forme`), `color` (`couleur`), `type` (`mascot`, `dots`,
`muse`), `eyes` (`yeux`), `accessory` (`accessoire`), `idle` (`mouvement`), `mouth` / `cheeks` (`yes` / `no`),
`intensity` (0 à 1), `tint` (`teinte`, `#RRGGBB`). Les valeurs sont celles de l'éditeur d'apparence ; une valeur
inconnue reprend la valeur par défaut. Les réglages de comportement du personnage (suivi du curseur, euphorie, cri) ne
viennent jamais d'un fichier.

### Limites

200 Ko par fichier ; 20 bots, 30 compétences et 20 routines par bot, 30 applis ; les textes sont coupés aux mêmes
longueurs que dans l'application (consignes 6 000 caractères, compétence 20 000…). Au-delà, l'aperçu le dit.

## Import depuis un lien

L'adresse doit être en **https**. Le serveur la récupère via son garde réseau (`guardedFetch` : jamais un réseau privé
ou local, redirections vérifiées à chaque saut), en 20 secondes au plus, et **s'arrête au-delà de 200 Ko** (la taille
est comptée en lisant, pas seulement d'après l'en-tête). Une page web (HTML) ou un fichier qui n'est pas du texte est
refusé. Un lien de page GitHub `https://github.com/<compte>/<dépôt>/blob/<branche>/<chemin>` est converti en
`https://raw.githubusercontent.com/…`. L'aperçu affiche la source (hôte et chemin) ; elle est aussi notée dans le
journal d'activité et dans la note « À faire » de chaque bot créé. Quelques lectures d'adresse par compte et par quart
d'heure au plus.

## Aperçu puis création

1. **Aperçu** : rien n'est créé. Il est gardé 15 minutes, pour ce compte seulement. Il montre la source, ce qui a été
   retiré ou masqué, les avertissements, la place restante (limite `MAX_BOTS` du serveur, offre en mode hébergé).
2. **Relecture** : tu coches les bots, compétences, routines et applis gardés, tu peux renommer, corriger un cron, et
   ranger les bots dans une nouvelle section.
3. **Création** : en **une seule transaction** ; si une limite (serveur ou offre) ne le permet pas, **rien** n'est créé,
   pas même la section. Routines en pause : elles ne comptent pas dans les routines actives de l'offre tant que tu ne
   les actives pas.

## Export

« Exporter en modèle » écrit le fichier à partir de tes bots : nom, rôle (sa description), consignes (la personnalité
ajoutée par un import retourne dans sa section), compétences, routines planifiées, apparence. Il ne lit **jamais** les
souvenirs, les conversations, le modèle, l'autonomie, les outils, l'ordinateur, les connexions ni les clés ; chaque
texte passe par le masque à secrets, et la fenêtre dit combien de passages ont été masqués. Seuls tes propres bots et
sections peuvent être exportés.

## Publier avec un lien

Après *Exporter en modèle* → *Préparer le fichier*, le bloc **Publier avec un lien** propose :

| Choix | Qui le voit | Qui peut ouvrir le lien |
|---|---|---|
| **Mon équipe** (un de tes espaces d'équipe) | les membres de cet espace, dans leur galerie (badge « Équipe · nom ») | les membres de cet espace |
| **Public (avec le lien)** | personne : il n'est dans aucune galerie ni sur la page d'accueil publique | tout compte connecté de ce serveur qui a le lien |

- Le lien a la forme `<adresse du serveur>/?template=pub-<jeton>` (l'adresse est `PUBLIC_URL`, sinon celle du
  navigateur). Le jeton est tiré au hasard (`randomBytes`) : il ne se devine pas. En l'ouvrant, on se connecte si
  besoin, puis l'aperçu du modèle s'ouvre : **rien n'est créé sans accord**, comme pour tout modèle.
- Sans accès (pas membre, lien retiré, mauvais jeton), la réponse est la même « Ce modèle n'existe pas » (404) :
  rien ne dit que le modèle existe.
- Le serveur **masque encore les secrets**, vérifie que le fichier se lit comme une équipe (au moins un bot, 200 Ko au
  plus) et retire la marque « En avant ». **20 publications** par compte au plus. Un « lecteur »
  d'un espace ne peut pas y publier.
- **Mon équipe** suit l'interrupteur « bots partagés » de l'offre (mode hébergé) : c'est aussi un partage avec une
  équipe. **Public** peut être coupé par le propriétaire du serveur avec `TEMPLATE_PUBLIC_LINKS=off`.
- *Mes modèles publiés* (en bas de la galerie) : voir, copier le lien, **Ne plus publier**. Le lien cesse aussitôt de
  marcher ; les bots déjà créés restent. Quitter l'espace d'équipe ferme l'accès à ses modèles.
- Données : table `published_templates` (migration 36). Routes : `POST /api/templates/published`
  `{ text, scope, workspaceId? }`, `GET /api/templates/published`, `DELETE /api/templates/published/:id`
  (`server/src/templatepublish.ts`).

## Galerie intégrée

Les modèles livrés sont des fichiers de `server/templates/` (un fichier par équipe, nom en minuscules et tirets). Ils
sont écrits pour Sklubot (textes originaux) et vérifiés par les tests : chacun se lit sans rien retirer, a une
description, une icône, une catégorie, et des routines planifiées. Pour en ajouter un, dépose un `.md` au même format
dans ce dossier.

La galerie montre en haut la bande **En avant** (modèles livrés ou du serveur marqués `featured: oui` ; jamais un modèle
publié par un compte), puis les filtres par catégorie (un modèle peut être dans plusieurs), puis les cartes : titre,
résumé, ligne « limites » de l'auteur, créateur (« par … »), bots, compétences et routines. Aujourd'hui *Boutique en
ligne*, *Secrétariat* et *Prospection B2B* sont en avant.

| Fichier | Titre | Catégorie | Bots |
|---|---|---|---|
| `boutique-en-ligne.md` | Boutique en ligne | commerce | Capucine (fiches produits), Gaspard (commandes et stocks) |
| `seo-contenu.md` | Référencement et contenus | marketing | Noé (SEO), Iris (articles) |
| `reseaux-sociaux.md` | Réseaux sociaux | marketing | Lou (calendrier éditorial, publications) |
| `prospection-b2b.md` | Prospection B2B | sales | Hector (prospects), Margaux (messages et relances) |
| `secretariat.md` | Secrétariat et administratif | admin | Odile (e-mails, agenda, devis, échéances) |
| `suivi-finances.md` | Suivi des finances | finance | Colette (trésorerie, impayés, comptable) |
| `service-client.md` | Service client | support | Basile (réclamations, avis, FAQ) |
| `assistant-personnel.md` | Assistante personnelle | personal | Paloma (journée, rappels, rendez-vous) |
| `veille-recherche.md` | Veille et recherche | research | Ernest (concurrents, fournisseurs, synthèses) |

## Versions

- **1** (décembre 2026, ajouts compatibles) : `categories`, `limits`, `featured` et la section `## Étapes
  d'installation`. Un fichier sans eux reste valide ; un Sklubot plus ancien les ignore en les signalant.
- **1** (novembre 2026) : première version. Une version future ajoutera des champs ; un Sklubot qui lit la version 1
  ouvrira un fichier plus récent avec un avertissement, en ignorant (et signalant) ce qu'il ne connaît pas.

L'ancien export JSON (Réglages → Équipe → *Exporter l'équipe*, `sklubotTeam: 1`) reste disponible pour déplacer une
équipe complète d'un serveur à l'autre.
