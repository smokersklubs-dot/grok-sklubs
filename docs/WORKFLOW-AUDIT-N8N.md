# Workflow Studio — audit complet face à n8n

Branche `claude/workflow-on-main-1797379487` (base `main` f76d02f). Légende : ✅ présent et testé hors ligne · 🟡 partiel · ❌ absent · ➖ absent volontairement.
Aucun point n'est « validé avec de vrais services » : tout est testé avec des données fictives et des services locaux. La CI de la branche n'a pas de verdict.

Sources et fiabilité : le catalogue n8n vient de ma connaissance du produit, recoupée par recherche sur la [documentation « flow logic »](https://docs.n8n.io/build/flow-logic) et les [nœuds](https://docs.n8n.io/build/workflows/nodes/) ; le comportement des réglages d'erreur vient de discussions de la [communauté n8n](https://community.n8n.io/t/retry-on-fail-and-on-error-compatibility/123694?tl=en), pas de la doc officielle. Les noms et options exacts sont à confirmer dans la version n8n visée. Mon recensement du côté SKLUBOT vient du code lu dans cette session.

## 1. Ce que le Studio sait faire aujourd'hui (preuves en code)

- Blocs exécutables directement : déclencheur, condition VRAI/FAUX, traitement local, appel à un service (HTTP), lecture de connecteur épinglée (lecture seule), rapport. Les blocs « agent » et « validation humaine » ne s'exécutent pas ici : ils passent par un chantier.
- Graphe sans cycle ; limites : 50 blocs, 20 appels HTTP, 5 lectures de connecteur, 5 minutes, 512 Ko en circulation, 50 exécutions conservées par workflow.
- Données : une valeur JSON par bloc (pas de liste d'« items » comme n8n). Références `{{/chemin}}` et `{{@Étape/chemin}}`. Blocs : select, filter, map, set, split, sort, limit, unique, summarize, format, merge, condition.
- Écritures HTTP : jamais rejouées après résultat incertain ; en exécution automatique (planifiée, adresse web, événement) une écriture attend l'approbation du propriétaire ; en manuel elle part.
- Déclenchement automatique : via les routines (cron, une fois, adresse web, courrier reçu, événements internes comme `routine.run_failed`). Il faut un agent éligible et une routine liée.
- Sécurité : clés liées à un seul hôte, masquage des secrets, pas de code évalué, pas de redirection suivie, réseau interne refusé.

## 2. Déclencheurs (« quand ça démarre »)

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| Manuel | ✅ | Bouton « Exécuter maintenant » |
| Planification (intervalle, cron, fuseau) | 🟡 | Le panneau « Routine » du Studio crée et lie la routine (fréquence prédéfinie : 15 min / heure / jour, expression cron, fuseau) ; elle reste en pause jusqu'à activation ; il faut un agent éligible ; **correction : une version précédente de cet audit disait à tort qu'il n'y avait pas de sélecteur** |
| Webhook (méthodes, auth, test/production, réponse) | 🟡 | Adresse de routine à jeton ; pas de choix de méthode, pas d'authentification configurable, pas de « répondre au webhook », pas d'URL de test distincte |
| Formulaire | ❌ | |
| Chat | ❌ | Le produit a un chat d'agent, pas un déclencheur de workflow |
| Erreur (workflow d'erreur) | 🟡 | Événement `routine.run_failed` + modèle « Alerte quand une routine échoue » ; pas de réglage « workflow d'erreur » par workflow |
| Appelé par un autre workflow | ❌ | Pas de sous-workflow |
| Déclencheurs d'applications (Gmail, Slack, Sheets…) | 🟡 | Courrier reçu, dossier surveillé, calendrier ical, événements internes ; pas de catalogue d'applications |
| RSS, IMAP, SSE, MCP serveur | ❌ / 🟡 | Courrier via la boîte du bot ; le reste absent |

## 3. Logique de flux

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| IF | ✅ | Plusieurs tests ET/OU (10 au plus), égal, différent, comparaisons, contient, commence/finit par, dans une liste, vide, existe ; pas d'expression régulière (volontaire), pas de date |
| Switch (plusieurs sorties) | ✅ | 10 cas ordonnés + « sinon » ; le premier cas vrai gagne ; câblage vérifié avant exécution |
| Filter | ✅ | Mêmes tests que IF (ET/OU, contient…) |
| Merge (ajouter, par position, par champ, SQL, choisir une branche) | 🟡 | Seulement concaténer des listes ; pas de jointure par champ |
| Loop Over Items / par lots | 🟡 | « Pour chaque élément » sur l'appel de service (20 éléments, 100 appels par exécution) ; pas de boucle générale ni de lots |
| Wait (délai, date, webhook, formulaire) | ❌ | |
| Execute Workflow / sous-workflow | ❌ | |
| Stop and Error | ❌ | |
| No Operation | ➖ | Utile surtout visuellement |
| Compare Datasets | ❌ | |
| Sortie d'erreur par nœud (« continuer avec la sortie d'erreur ») | 🟡 | « Continuer malgré l'erreur » sur les blocs de traitement : le suivant reçoit `{ error }` et peut bifurquer ; pas de sortie d'erreur dédiée sur le canvas |
| Branches parallèles qui se rejoignent | 🟡 | Rejoindre exige un bloc « Fusionner » ; pas d'attente de toutes les branches ni de modes de fusion |

## 4. Données : sélecteurs, expressions, transformations

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| Modèle « items » (liste d'objets, un traitement par item) | ❌ | Choix actuel : une valeur JSON ; les listes se traitent par les blocs de liste |
| Sélecteur de champs de l'étape précédente, clic pour insérer | ✅ | Éditeur 3 volets, après une première exécution |
| Aperçu de sortie sans exécuter | ✅ | Route de calcul pur ; limite : échantillon tronqué à ~4 Ko (voir §9) |
| Référence à n'importe quelle étape (`$('Nœud')`) | ✅ | `{{@Étape/chemin}}` — seulement dans les adresses, corps JSON et entrées de lecture, pas dans les blocs de données |
| Éditeur d'expressions (autocomplétion, aperçu, fonctions) | ❌ | Seulement des chemins ; aucun calcul inline (`{{ a + b }}`), pas de texte/nombre/date en ligne |
| Variables d'environnement / variables du workflow (`$vars`, `$env`) | ❌ | |
| Date & heure (maintenant, ajouter, formater, fuseau) | ❌ | |
| Edit Fields / Set | ✅ | |
| Split Out | ✅ | |
| Aggregate | 🟡 | Via `map` (extraire) et `summarize` ; pas de « tout regrouper en une liste » dédié |
| Summarize | ✅ | count, sum, avg, min, max par groupe ; pas de concat, ni de comptage de distincts |
| Sort / Limit / Remove Duplicates | ✅ | Tri sans choix de langue (« 10 » avant « 9 ») |
| Rename keys | 🟡 | Via set/map |
| Code (JS/Python) | ➖ | Refusé volontairement (pas d'exécution de code) ; c'est la plus grande différence de souplesse |
| Texte : remplacer, découper, regex, majuscules, extraire | ❌ | |
| JSON ↔ texte, XML, HTML, Markdown, CSV | ❌ | |
| Fichiers / binaire (lire, écrire, convertir, compresser, images) | ❌ | Hors périmètre actuel ; l'HTTP lit au plus 1 Mo de texte |
| Chiffrement / hachage / JWT | ❌ | |
| Valeur par défaut quand un champ manque | 🟡 | Corps JSON → `null` ; adresse → échec ; pas de réglage |
| Lisible pour l'humain (tableau, liste, texte) | ✅ | Plus avancé que n8n pour le résultat final ; pas d'export CSV/Excel |

## 5. Appels et intégrations

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| Requête HTTP | 🟡 | Méthodes, en-têtes, corps JSON, tentatives (0–5), délai 1–30 s ; pas de pagination, pas de formulaire/fichier, pas de proxy, pas de suivi de redirection, pas de réponse non-JSON riche |
| Authentifications HTTP (Bearer, Basic, clé en en-tête/paramètre, OAuth2, signature) | 🟡 | Une clé dans un en-tête, liée à un hôte ; pas d'OAuth2, pas de Basic dédié, pas de clé en paramètre |
| Import d'une API (OpenAPI) | ✅ | |
| Catalogue d'applications (400+ nœuds) | ❌ | Les applications passent par les connecteurs et par l'HTTP |
| Lecture d'application depuis un workflow | 🟡 | `connector_read` épinglé : MCP distant, API HTTP déclarée, lecture de texte des applis intégrées ; lecture seule, contrat vérifié avant chaque exécution |
| Écriture d'application (Gmail envoyer, Slack poster…) | ❌ | Seulement via l'HTTP avec clé ; pas de bloc natif avec approbation |
| GraphQL, SSH, FTP, base de données, Execute Command | ❌ / ➖ | Hors périmètre actuel |
| Envoyer un e-mail depuis un workflow | ❌ | Via une API HTTP uniquement |
| IA : agent, chaînes, mémoire, outils, base vectorielle | 🟡 | Les agents existent dans le produit mais un workflow direct ne les appelle pas ; il passe par un chantier |
| Modèles prêts à l'emploi | 🟡 | 7 modèles (météo, taux, surveillance, Discord, commandes, API privée, alerte d'échec) contre des centaines |

## 6. Réglages par bloc et par workflow

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| Réessayer en cas d'échec (nombre, attente) | 🟡 | HTTP seulement ; jamais sur une écriture déjà partie |
| Continuer en cas d'erreur / sortie d'erreur | 🟡 | `continueOnFail` HTTP seulement ; ne cache jamais une écriture incertaine |
| Toujours produire une sortie, exécuter une seule fois | ❌ | |
| Désactiver un bloc | ❌ | |
| Notes et pense-bêtes (sticky notes) | ❌ | |
| Délai maximal par workflow | ✅ | 5 minutes fixes, non réglables |
| Workflow d'erreur, fuseau, conservation des exécutions, concurrence | ❌ | Fuseau côté routine seulement ; 50 exécutions conservées, non réglable |
| Données épinglées (pin data) pour tester | 🟡 | Existe côté routine (`pinDataRoutine`), pas d'interface dans le Studio |
| Exécuter une étape seule, rejouer depuis l'étape en échec | ❌ | Reprise depuis l'échec absente (voulu pour les écritures : jamais de rejeu à l'aveugle) |

## 7. Exploitation et organisation

| n8n | SKLUBOT | Commentaire |
|---|---|---|
| Historique des exécutions, détail par bloc | ✅ | 50 dernières, étapes, champs, résultat lisible ; pas de filtre ni de recherche |
| Activer / désactiver un workflow publié | 🟡 | Passe par l'état de la routine liée |
| Versions du workflow | ✅ | Historique des révisions |
| Étiquettes, dossiers, partage, projets, rôles | ❌ | Compte propriétaire seulement (cloisonnement testé) |
| Import / export JSON d'un workflow | ❌ | |
| Copier-coller de blocs, multi-sélection, annuler/rétablir | 🟡 | Annuler/rétablir présent ; le reste non vérifié |
| Recherche de blocs par catégorie (panneau « + ») | 🟡 | Boutons de création par type, pas de catalogue par catégorie |
| Mode file d'attente / montée en charge | ❌ | Capacité non qualifiée (100 clients non testés) |
| Journalisation externe, secrets externes, Git | ❌ / ➖ | |

## 8. Validation humaine (là où SKLUBOT est devant)

Approbation par écriture, liée à l'action exacte, à usage unique, avec expiration 24 h, plafond de 20 en attente, état « incertain » honnête, masquage. n8n a « envoyer et attendre » ; il n'a pas ce niveau de garantie par défaut.
Après approbation de toutes les écritures d'un bloc, le reste du graphe reprend avec la réponse du service (refus, échec, résultat incertain, expiration ou remplacement par une exécution plus récente arrêtent l'exécution, sans rejeu)..

## 9. Ce qui pourrait ne pas fonctionner (risques classés)

Bloquants avant de promettre « comme n8n » :
1. **Aucune vraie boucle** : impossible d'envoyer un message par ligne d'un tableau. C'est le premier cas d'usage réel après « lire des données ».
2. **Écritures d'applications absentes** : sans Gmail/Slack natifs, il faut une clé HTTP et connaître l'API.
3. **Automatique + écriture = attente d'approbation** : un workflow quotidien qui envoie un message ne part pas seul. C'est un choix de sécurité ; il faut une décision du propriétaire sur des approbations permanentes bornées (limites, hôte, quota).
4. **Pas de gestion d'erreur par branche** : un échec arrête tout le graphe.
5. **CI sans verdict** sur la branche ; 3 tests web échouent déjà sur `main`.
6. **Aucun test avec un vrai service, un vrai modèle, un vrai planificateur de production, un vrai téléphone** : l'ensemble reste « testé hors ligne ».

Défauts connus de mon propre travail :
7. **Aperçu en direct sur échantillon partiel** : la sortie d'une étape n'est conservée que sur ~4 Ko. Si elle a été coupée, l'aperçu (et les calculs d'un résumé) portent sur une partie des lignes sans l'indiquer. À corriger : marquer « échantillon partiel » dans l'éditeur.
8. L'échantillon d'une étape HTTP n'est pas exploitable (sortie préfixée par les tentatives) : pas d'aperçu en direct après un appel de service.
9. Un nom d'étape avec `/`, `{` ou `}` ne peut pas être référencé ; deux étapes de même nom bloquent l'exécution (voulu, mais à signaler dans l'éditeur dès la frappe).
10. Les champs ne sont connus qu'après une première exécution ; une étape non atteinte (branche non prise) n'a pas de champs.
11. `unique` traite un champ absent comme vide ; `split` + `keep` écrase un champ homonyme ; le tri n'a pas de langue.
12. Interface : pas de glisser-déposer d'un champ vers un paramètre (clic seulement) ; pas de relecture clavier complète vérifiée ; pas de test avec lecteur d'écran.

## 10. Ordre proposé pour que ça fonctionne « comme n8n » (utile, borné, sûr)

| # | Chantier | Pourquoi | Taille | Décision requise |
|---|---|---|---|---|
| 1 | Conditions : ET/OU, « contient », regex, vide ; bloc Switch | Les décisions du quotidien | M | Non |
| 2 | « Pour chaque élément » borné (≤ 50 passages) avec approbation par écriture | Débloque un appel par ligne | L | Plafonds d'itérations et d'écritures |
| 3 | Branche d'erreur par bloc + workflow d'erreur | Un échec ne doit pas tout arrêter | M | Non |
| 4 | Écritures natives Gmail et Slack, approuvées | Cas d'usage n°1 des utilisateurs | L | Oui : périmètre des applications |
| 5 | Approbations permanentes bornées pour les workflows planifiés | Sinon rien d'automatique ne part | M | Oui : sécurité et dépense |
| 6 | Déclencheur planification/webhook configurable dans le bloc | Déjà possible depuis le panneau « Routine » du Studio (cron, webhook, événement) ; reste : le faire dans le bloc déclencheur lui-même, choix de méthode et d'authentification du webhook | S | Non |
| 7 | Attendre (délai/date) et reprise du graphe après approbation | Complète 2 et 5 | L | Non |
| 8 | Sous-workflows | Réutilisation | L | Non |
| 9 | Texte, date, nombres en ligne (mini-langage fermé, sans code) | Remplace la plupart des usages du nœud Code | L | Non |
| 10 | Exécutions : filtres, épingler des données, exécuter une étape | Mise au point | M | Non |
| 11 | Authentifications HTTP : OAuth2, Basic, clé en paramètre | Couvre davantage d'API | M | Oui : stockage des jetons |
| 12 | Import/export, étiquettes, notes, désactiver un bloc | Confort | S–M | Non |

Hors périmètre actuel, à ne lancer que sur ordre : fichiers/binaire, base de données, SSH, exécution de code.

## 11. Preuves existantes

`server/test/workflow-*.test.ts` (runner, HTTP, écritures, approbations, lecture de connecteur, redémarrage, SSRF, blocs de données) : 155 tests proches de la suite verts localement ; Chromium 1440/768/390 px sur les panneaux d'approbation, de lecture épinglée et d'éditeur de données. Rien de plus.
