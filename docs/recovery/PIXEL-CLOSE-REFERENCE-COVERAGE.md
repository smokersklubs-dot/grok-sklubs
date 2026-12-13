# FIN03 — Inventaire de couverture visuelle Pixel Close (2026-12-12)

Le propriétaire a fourni sept captures et confirmé leur direction artistique. Les pixels utiles sont à (0,1021)-(1320,1847) dans les PNG 1320×2868. Le recadrage 1320×826 ne change aucun pixel. Les deux fichiers Connaissances sont identiques en pixels utiles. Les six références distinctes correspondent exactement aux SHA-256 déjà imposés par scripts/pixel_close.py. Les originaux et leurs recadrages sont conservés dans l'archive remise au propriétaire, SKLUBOT_Pixel_Close_References_2026-12-12.zip. **Les fichiers binaires ne sont pas encore présents dans ce dépôt.** Le registre ci-dessous ne prétend pas les y importer.

| Nom attendu par pixel_close.py | Source propriétaire | Nom dans references/ | SHA-256 recadré | SHA-256 original |
|---|---|---|---|---|
| 01-accueil.png | IMG_5426(3).png | accueil-synthese.png | 8135f30de6748de1a8c42c3789bf9f663c49ce75cfd41d907cd5b84fa279cae5 | fbb81bb1d33ce24bd8a84c4b0f589fc9d610514d6b241e1a97b8e2f89aab7f2f |
| 02-applications.png | IMG_5427(3).png | applications.png | a5b177904b8a57e64b06cc9c04ba0241722afc1bf72306c93ec1d70fba7226ce | cbd15c41959a28583d1efef62a4a2e45ed0767bea84376b61810cb2bc4e02fdd |
| 03-connaissances.png | IMG_5428(3).png | connaissances-a.png | fdd94ec87b8b9d4dec30a7563ddcdb3d5b7a1fbe4ee8ed90fa3c850e68f3dc49 | 86ed6db9141a320d83ad04ceec08b35282a4481eab1ed4b67a10f48a69ad0635 |
| 03-connaissances.png | IMG_5429(3).png | connaissances-b.png | fdd94ec87b8b9d4dec30a7563ddcdb3d5b7a1fbe4ee8ed90fa3c850e68f3dc49 | 05313b1912c3e4727ffb13a5ada86767f69592ea3e3e902fe5dd069aa8210f1e |
| 04-missions.png | IMG_5430(3).png | missions.png | 47d4d160c37c27bbb19a325ff7bb0cd2eac18fe9d34f3c37cc60e80e284fe904 | 1e3560176d3bb56b969e65375f91550c190591ecdba5e1fb1863d5451da503a6 |
| 05-agents.png | IMG_5431(3).png | agents.png | 135f1b580b22bade352a3c54677775287e2cbef7f682288bdd9f6b91c5c2bb02 | 4c0d183a6e1abfd62664079aee44564bdf0796dc46d24d8fd6cacd7f87b37ec9 |
| 06-atelier.png | IMG_5432(3).png | atelier-apercu.png | 14860cff0c299d4171ef7fe622a232e0bc97af0d1dfe8493258a00514ef46e6b | bf5cf334617b55dde71a8e162f66a02734cecf0b478946c4d2922cc4d56b0904 |

## Recherche Higgsfield
Espace privé connecté; projet Pub Sklubot et projets non titrés vérifiés pour les images placées, aucun résultat dans les dossiers examinés. Historique de 1 600 générations image parcouru du 12 décembre au 8 décembre à 19:49 UTC (inclut de nombreuses animations GIF); icône Missions et illustration d'équipe retrouvées, mais pas de maquette complète attestée de cette série. Recherche historique partielle, aucun nouveau rendu. Ne pas confondre ressources X-Field, compagnons et captures d'écrans. Les ID d'origine des maquettes complètes restent à identifier.

## Couverture minimale, sans nouvelle fonctionnalité
Source d'inventaire: web/src/lib/destinations.ts (16 vues historiques), web/src/lib/nativeDestinations.ts (studios FIN03), et composants de détail déjà récupérés.

| Écran principal historique | Référence approuvée |
|---|---|
| Accueil / Synthèse | 01-accueil.png |
| Conversations | manquante |
| Missions / liste | 04-missions.png |
| Tâches / tableau | manquante |
| Créations / catalogue | manquante |
| Documents partagés | manquante |
| Connaissances | 03-connaissances.png |
| Agents | 05-agents.png |
| Applications | 02-applications.png |
| Décisions | manquante |
| Pilotage | manquante |
| Journée | manquante |
| Surveillance | manquante |
| Annonces | manquante |
| Automatisations / Workflow Studio | manquante pour la DA de référence |
| Social Studio | manquante pour la DA de référence |

Détail déjà documenté: Atelier / Aperçu (06-atelier.png). Détails à retrouver/qualifier: MissionPage, MissionEdit, MissionFromMessage, AgentProfile, AgentProfileSections, AppPage, KnowledgeSource, CreationPage, CreationVersion, AtelierCode, AtelierVersions. Design et Developer Studio sont des destinations FIN03 supplémentaires déjà présentes, références à retrouver. Autres surfaces à inventorier dans le code avant réception: paramètres globaux, paramètres agents, connexion/création de compte, menus, modales, états vides/erreur/chargement, variantes de plateforme, clair/sombre et responsive. La liste n'est pas un décompte exhaustif des écrans secondaires.

## Garde de livraison
1. Retrouver les références historiques manquantes, ou documenter explicitement l'absence de référence et obtenir une validation de la vue historique rendue avant de la déclarer conforme. Ne jamais fabriquer une fausse référence.
2. Importer les PNG approuvés en stockage versionné. Dans l'archive, copier references/ vers le répertoire de référence en utilisant les noms attendus ci-dessus (une seule copie Connaissances suffit). Vérifier les SHA-256.
3. Rendre les écrans historiques depuis les véritables composants, à 1320×826 avec données de recette non privées. Comparer via scripts/pixel_close.py; aucune image de référence utilisée comme interface ou comme capture candidate. La correspondance des empreintes de références ne qualifie pas le rendu du code.
4. Conserver les moteurs FIN03 et ne reprendre les nouveaux raccordements/activations qu'après inventaire visuel et validation des références nécessaires. Aucun merge main, déploiement, nouvelle DA, nouvelle génération payante ni modification R2.

Les modifications de ce commit sont documentaires uniquement. Aucun test de rendu ou compilation effectué.
