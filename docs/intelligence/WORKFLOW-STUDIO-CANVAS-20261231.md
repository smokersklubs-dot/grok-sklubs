# Studio Workflow — candidat canvas-first (31 décembre 2026)

Base exacte : `63fad3b2bbdd8d404c1f7f9fcaf7cb3510f27339`. Modification exclusivement web, sans nouvelle dépendance, sans changement des routes serveur, des permissions, des budgets ou du format de workflow.

## Intention et parcours

Le Studio rendait le graphe React Flow dans une longue fiche de gestion avec statistiques, cartes et boutons de création en dessous. Le graphe d'édition est maintenant l'espace central. Les fonctions existantes restent accessibles : sélecteur de brouillons, création / modèles / import / export, annulation et rétablissement, versions, exécutions, activation, approbations, clés, historique et routines.

- Palette de nœuds flottante, recherche insensible aux accents, activation clavier (Entrée/Echap), catégories Entrées, Étapes et Flux. Les opérations avancées restent dans Action et dans la recherche. Sélection, déplacement du canevas, zoom affiché, ajustement et mini-carte facultative.
- Inspecteur latéral à la demande ; conserver les formulaires non appliqués lorsqu'on change de vue ou de nœud. Mobile : panneau dans le flux et canevas adapté.
- Le déclencheur existant est sélectionné et non dupliqué. Toute création utilise le même brouillon et une connexion depuis l'étape sélectionnée. L'ajout d'un Prompt crée seulement une opération texte `format` / `text`, avec le même runner natif ; ce bloc ne contacte pas un LLM.
- Ressource, données, HTTP, sous-workflow, données de création, condition, agent, validation et sortie réutilisent les types et éditeurs existants. L'écriture du brouillon garde le numéro de révision et les contrôles d'appartenance. L'édition ne déclenche pas d'exécution. Suppression refusée si elle laisse un graphe déconnecté.
- LLM, Image et Vidéo sont indiqués comme **non raccordés**, sans exécution fictive. Les futurs blocs doivent employer les services natifs existants via des contrats vérifiés, avec validation du coût et choix du modèle, stockage de résultat, reprise, permissions et approbations. Le générateur conversationnel doit créer un brouillon validé par le moteur, jamais déclencher une exécution sans accord.

## Recette à exécuter

- `npm run typecheck -w web`, `npm run build -w web`, `node --test scripts/file-size-ratchet.test.mjs`.
- `SKLUBOT_REQUIRE_BROWSER=1 SKLUBOT_CHROMIUM_EXECUTABLE=<chromium> node --experimental-strip-types --no-warnings --test --test-concurrency=1 web/scripts/workflow-canvas*.test.mjs web/scripts/workflow-entry*.test.mjs web/scripts/workflow-mode-i18n.test.mjs web/scripts/workflow-stage.test.mjs web/scripts/workflow-exchange.test.mjs web/scripts/workflow-upstream.test.mjs web/scripts/workflow-stable-reference.test.mjs`
- Le navigateur réel monte les composants existants, mais utilise des réponses API de recette fictives et ne réalise aucune action externe. Les essais accordent une attention particulière au blocage des agents/Routines sans autorisation et à l'isolation des comptes. Une alerte ResizeObserver de Vite en dev lors du changement de taille ne constitue pas un échec du scénario ; elle reste à confirmer dans un navigateur sur le build servi.
- Coordination : comparer les modifications de ce studio aux branches de consolidation existantes avant intégration. Aucune fusion, aucun déploiement, aucun fournisseur payant lancé.

## Complément charte et fonctions manquantes

La famille de couleurs officielle est la DA des compagnons : blanc perle et charbon pour les surfaces, bleu nuit / bleu ciel pour les actions, violet/lilas pour la mise en avant, couleurs catégorielles de la palette et états réels séparés. Le contrôle de palette détectait trois écarts introduits dans le premier candidat ; ils sont remplacés par `--ink`, `--ink-fg`, `--brand`, `--brand-soft`, `--highlight`, `--signature`, `--viz-4`, `--viz-6`, les états et ombres natifs. Aucun changement de `tokens.css` ou de thème. Les catégories partagent maintenant leur couleur entre palette et carte. Le mode d'exécution n'est plus peint comme un succès. Le vrai ordre de styles de l'application est testé en clair, sombre et avec un thème de test modifié à la volée.

La fonction Ranger les nœuds est intégrée : placement topologique borné, variante dense, historique-annulation, pas de réécriture du graph ou de ses paramètres. Les workflows de 100 nœuds gardent des coordonnées valides et distinctes.

Écarts à la référence à traiter séparément, sans surcharge de l'éditeur :
- LLM, Image, Vidéo : trois adaptateurs natifs à qualifier (budget, permissions, modèles, exécution/reprise/artefacts). Prompt et Ressource sont des opérations réelles déjà disponibles.
- Ajout via conversation : produire un brouillon natif révisable, jamais de run implicite ; génération automatique de graphe et relecture avant validation.
- Commentaires libres, notes visuelles, formes et texte : seules les notes par bloc sont aujourd'hui disponibles. Les annotations libres devront être persistées et exportées séparément des étapes exécutables.
- Bibliothèque et raccourcis : modèles, import/export, historique et zoom existent ; favoris et recherche à l'intérieur d'un grand graphe restent à qualifier. Les métriques/coûts par étape doivent provenir de reçus d'exécution authentiques, pas de valeurs estimées présentées comme réelles.

## Lot recherche et audit des moteurs (31/12, 01h10 à Paris)

Recherche dans le graphe : une loupe dans le dock réutilise le panneau de recherche natif. Elle filtre uniquement les nœuds du brouillon courant (nom/type, accents et casse ignorés), sélectionne le bon bloc, ouvre sa configuration et ajuste le zoom. Entrée choisit un résultat unique, Échap ferme le panneau, aucun résultat est signalé. Aucune modification du graphe, du numéro de révision ou de l'historique, aucun appel serveur d'écriture. Les couleurs, classes et traductions existantes sont conservées.

### Nœuds IA : causes concrètes des trois raccords encore absents

| Bloc | Moteur existant vérifié dans le code | Contrat nécessaire avant activation |
| --- | --- | --- |
| LLM | `llm/index.ts` (`resolveModel`, droits du propriétaire, garde hosted, masquage) et `agent/sidemodel.ts` (`sideAsk`, requête texte sans outils, consommation enregistrée) | Le direct runner ne gère actuellement que du JSON déterministe, HTTP et les opérations qualifiées. `resolveModel` peut remplacer le modèle demandé par un modèle gratuit ou de secours. Un nœud dédié doit lier la référence explicitement sélectionnée à un modèle effectivement résolu, refuser tout changement silencieux, contrôler consentement et plafond avant la requête, puis retourner une réponse textuelle et un reçu de consommation. Le simple appel de `sideAsk` n'est pas un contrat d'autorisation de workflow. |
| Image | `agent/tools-media.ts`, `image_generate` ; GPU local Wan2GP ou fournisseur hébergé avec réservation, plafond journalier et idempotence | La carte d'approbation appartient au dispatcher des outils d'un bot ; appeler directement `imageTool.run` ne la déclenche pas. Le choix implicite de moteur peut sélectionner un service payé. Un bloc doit demander l'engine exact sans fallback payant, utiliser la même décision de consentement et la réservation native, produire une référence d'artefact propriétaire et conserver le reçu de génération. |
| Vidéo | `agent/tools-media.ts`, `video_generate` ; API, Wan2GP et éventuel connecteur Higgsfield ; `creative-job-runner.ts` garde un état durable de travail créatif | Le chemin connecteur renvoie des instructions à l'agent et non une vidéo terminée ; il peut consommer des crédits. Le bloc doit distinguer prêt, attendu, arrêté, résultat vérifié, soumission incertaine ; il doit associer un job unique à la révision/étape/tentative et réconcilier avant toute reprise. Consentement GPU/visages et coûts doivent suivre les protections natives. La durée totale du runner (5 min) ne saurait provoquer une nouvelle soumission si un job est toujours en cours. |

Ne pas présenter une tâche agent générique comme un bloc LLM/Image/Vidéo dédié. Les chemins existants `workflow-chantier-proposal.ts` et `workflow-mixed-contract.ts` restent les seules orchestrations avec agent ; le contrat mixte accepte une chaîne linéaire et des opérations locales, et ne doit pas interpréter une action externe à partir d'une simple description. Préférer un adaptateur de capacité commun, avec préflight propriétaire, révision et arguments immuables, accord par étape, preuve de coût et résultat vérifié. Réutiliser les approbations et job stores existants, pas une deuxième orchestration. Aucun de ces trois blocs n'est déclaré raccordé dans ce lot ; maintenir le badge et leur bouton inactif jusqu'à preuve de fonctionnement réel.

### Brouillons créés depuis le chat

La voie déjà disponible est l'import de fichiers JSON natifs `{format:"sklubot-workflow",version:1,nodes,edges}` dans `WorkflowTemplates.tsx` / `workflowExchange.ts`. Un chat peut préparer ce fichier sans créer ni exécuter une routine. L'import attribue un nouveau workflow au compte authentifié et valide le graphe côté serveur. Les exports écartent affectations d'agents, échantillons épinglés et clés HTTP, afin de les reconfigurer dans l'espace du propriétaire. La prochaine étape est un outil natif de proposition de brouillon : aperçu structuré, nœuds et arêtes validés, configuration assainie, import explicite ; aucun lancement implicite, aucun droit externe hérité, aucun secret. L'import de fichier reste le parcours actuellement disponible ; aucun outil conversationnel automatique n'est déclaré livré.

### Coordination

Les PR ouvertes #406 (inspecteur), #425 (audit des références) et #391 (consolidation) couvrent des parties voisines. Les comparer avant toute fusion ; ce lot prolonge exclusivement la branche isolée du canvas. Aucun serveur, modèle, génération, clé ou crédit sollicité.
