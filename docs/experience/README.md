> **Statut des explorations — 30 novembre 2026.** L’utilisateur a rejeté la V1 céramique et a jugé la V2 trop basique et peu expressive, puis a précisé que la planche V3 de créatures sortait du contexte. La direction demandée est une **forme abstraite colorée qui se déforme et ondule, avec des yeux expressifs**, sans anatomie de créature. La réalisation proposée se trouve dans [design/bots-fluid](../../design/bots-fluid/README.md) ; voir le [handoff Bots fluides](BOTS-FLUIDES.md). Elle reste à évaluer ; aucune marque ou réalisation graphique n’est encore approuvée. Les contenus ci-dessous sont conservés comme historique et audits.

# Zouvane : marque proposée, expérience et personnages originaux

Dossier de travail du **30 novembre 2026**, préparé à partir du dépôt, de ses références visuelles et de sources publiques officielles.

## Conclusion de direction

Sklubot possède déjà une base fonctionnelle étendue. La prochaine étape consiste à rendre ses capacités compréhensibles, ses résultats retrouvables et ses personnages cohérents entre les surfaces. Une conversation exprime la demande ; une mission organise le travail ; une création conserve le résultat. Ces objets doivent rester reliés pendant les changements d’écran, les décisions et les reprises.

La direction proposée adopte **Zouvane**, prononcé « zou-vane », comme nom commercial de travail, et **Oru, Vek, Nim et Tav** comme nouveau casting original. La signature est « Vos idées prennent forme. » ; le descriptif produit est « Votre équipe IA, dans un seul espace. ». Le nom et les personnages sont des propositions concrètes, pas une validation définitive de marque par l’utilisateur.

L’interface donne davantage de place au travail et à ses résultats, organise les réglages par périmètre et réserve les grandes images aux présentations d’agents et aux supports de marque. Les anciens personnages et captures sont conservés dans les audits pour documenter le point de départ ; ils ne forment plus la cible artistique de cette proposition.

![Casting original proposé : Oru, Vek, Nim et Tav](../../design/experience/identity/casting-v1.png)

## Lire le dossier

| Document | Contenu |
| --- | --- |
| [Identité de marque](IDENTITE-DE-MARQUE.md) | Zouvane, alternatives, positionnement, repérage des noms publics et limites de la recherche. |
| [Personnages originaux](PERSONNAGES-ORIGINAUX.md) | Les quatre nouvelles identités : silhouettes, rôles, ton, règles de production et comportement. |
| [Architecture et parcours](ARCHITECTURE-ET-PARCOURS.md) | Diagnostic du système, navigation cible, contrats communs et critères des parcours. |
| [Options et interface](OPTIONS-INTERFACE.csv) | Les 142 capacités, leurs preuves et limites, avec destination et règles de présentation. |
| [Audit visuel](AUDIT-VISUEL.md) | Observations sur les captures, provenance, problèmes vérifiés et propositions d’écrans. |
| [Audit des personnages historiques](BIBLE-PERSONNAGES.md) | Anciennes familles, incohérences d’identité, personnalisation, états et cohérence mobile. |
| [Inventaire des assets historiques](ASSETS-PERSONNAGES.csv) | 32 fichiers existants vérifiés : références, GIF et affiches, avec dimensions et provenance connue. |
| [Brief de réalisation](BRIEF-REALISATION.md) | Instructions utilisables par un outil de développement pour réaliser les lots. |
| [Vérification](VERIFICATION.md) | Contrôles effectivement exécutés et limites de vérification. |
| [Mise en œuvre](MISE-EN-OEUVRE.md) | Lot A réalisé dans l’application : correspondance des écrans et des destinations, adresses, contrat des capacités, écarts et lots suivants. |

Le [prototype interactif](../../design/experience/index.html) et ses sources se trouvent dans `design/experience`. Le script `package.mjs` produit une version HTML autonome ; `build_dossier.py` compose le PDF à partir des images et des captures documentées. Le prototype utilise des données locales d’exemple ; il n’exécute aucune requête à un fournisseur IA. La nouvelle identité n’est pas appliquée à l’application de production.

Le dossier [identity](../../design/experience/identity/README.md) contient la planche, les quatre portraits PNG, les prompts de création et leur statut. Les rendus ont été générés pour cette proposition. Les fichiers vectoriels pour les petites tailles, les modèles 3D animables et leurs animations restent à produire.

## Navigation cible

| Espace | Intention principale |
| --- | --- |
| Accueil | Décider et superviser. |
| Conversations | Échanger et reprendre un contexte. |
| Missions | Confier, suivre et reprendre le travail. |
| Créations | Retrouver, éditer, versionner et exporter les résultats. |
| Connaissances | Gérer les sources et la mémoire consultables. |
| Agents | Définir identité, rôle, capacités et limites. |
| Applications | Relier les services et comprendre les accès. |

Les réglages, le compte et l’administration restent dans une zone utilitaire. Les sept destinations constituent une proposition de restructuration ; elles ne décrivent pas un changement déjà intégré à l’application.

## Portée et provenance

- **Base actuelle inspectée :** `f5d099e646827b1c4db55907a88d000e23926372` sur `main`.
- **Travail de capacités distinct :** PR #10, commit `6f5e59a886ff07a824d4da4df0072ee469afd5df`. Ses ajouts ne sont pas assimilés à du code déjà présent sur `main`.
- **Captures historiques :** galeries de développement et scénarios fictifs. Elles montrent des composants, pas une preuve de production ou d’exécution des fournisseurs.
- **Personnages historiques :** 32 références présentes dans le dépôt ; aucune approbation de masters ou provenance non documentée n’est inventée.
- **Personnages proposés :** cinq nouveaux fichiers d’illustration (une planche, quatre portraits), issus d’une direction originale et de générations documentées. Pas de garantie d’exclusivité juridique ni de masters 3D livrés.
- **Nom commercial :** recommandation après repérage web daté ; disponibilité des marques, domaines et identifiants sociaux non établie.
- **Nouvelle interface :** prototype de conception, indépendant du backend.
- **Correction applicative ciblée :** contraste de l’étape active de création en mode sombre, via le token sémantique `--on-strong`.

## Références publiques utilisées

Consultées le 30 novembre 2026. Elles éclairent les règles de conception ; le dossier ne prétend pas révéler l’architecture interne de ces produits.

- [W3C : WCAG 2.2](https://www.w3.org/TR/WCAG22/) : contraste, clavier et accessibilité.
- [W3C : taille minimale des cibles](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum) : minimum AA de 24 pixels CSS ou exceptions ; 44 pixels reste ici un objectif produit de confort tactile.
- [Microsoft Fluent 2 : Handoffs](https://fluent2.microsoft.design/handoffs) : maintien du contexte entre les surfaces de travail.
- [Microsoft Fluent 2 : Responsible AI](https://fluent2.microsoft.design/responsible-AI) : capacités explicites, contrôle et compréhension de l’activité.
- [Anthropic : Artifacts](https://support.claude.com/en/articles/17153992-what-are-artifacts-and-how-do-i-use-them) : résultat éditable à côté de la conversation et possibilité de le retrouver.

## Ordre de réalisation recommandé

1. Contrats des objets, des états et de l’identité.
2. Navigation durable et ouverture précise des décisions.
3. Catalogue des créations et atelier avec versions et brouillons.
4. Production des versions vectorielles et animables du casting Zouvane, puis cohérence web et mobile.
5. Finition du système de design et validation des parcours réels.

Chaque lot doit être livré avec un parcours démontrable, ses sources, ses états d’erreur et les limites restantes. Un nombre de fonctionnalités, une animation ou un beau visuel ne remplace pas cette preuve.
