# Workflow Studio — plan d'action pour une livraison grand public

Complète `docs/WORKFLOW-AUDIT-N8N.md`. Légende : ✅ fait et testé hors ligne · 🟡 en cours · ⬜ à faire · 🔒 décision du propriétaire requise.
Principe : aucune ligne n'est « livrable » sans preuve ; rien n'est déclaré prêt avec un vrai service tant qu'il n'a pas été essayé avec un vrai service.

## A. Fait sur cette branche (`claude/workflow-on-main-1797379487`)

| # | Chantier | État | Preuve |
|---|---|---|---|
| A1 | Écritures HTTP sûres (jamais de rejeu après résultat incertain) | ✅ | `workflow-http-writes.test.ts` |
| A2 | Approbation par écriture pour les exécutions automatiques | ✅ | `workflow-write-approvals.test.ts`, isolation entre comptes |
| A3 | Lecture de connecteur épinglée (MCP, HTTP déclaré, texte des applis) | ✅ | `workflow-connector-block.test.ts`, `workflow-native-read.test.ts`, SSRF |
| A4 | Redémarrage et SSRF | ✅ | `workflow-restart.test.ts` (3 processus) |
| A5 | Blocs de données (split, tri, limite, doublons, champs, résumé, format), références `{{@Étape/…}}`, catalogue de champs | ✅ | `workflow-data-blocks.test.ts` |
| A6 | Éditeur Entrée / Paramètres / Sortie avec aperçu en direct | ✅ | Chromium 1440/768/390 |
| A7 | Revue indépendante : 14 défauts corrigés | ✅ | tests de non-régression ajoutés |
| A8 | Conditions ET/OU, contient / commence / finit par / dans une liste / vide, **Switch** (10 cas + sinon) | ✅ | `workflow-flow-control.test.ts`, Chromium (1440 et 390) |
| A9 | **Continuer malgré l'erreur** par bloc (jamais pour une écriture incertaine) | ✅ | `workflow-flow-control.test.ts` |
| A10 | **Pour chaque élément** (≤ 20 éléments, ≤ 100 appels par exécution) : tout construit avant d'envoyer, écritures automatiques toutes mises en attente, plafond vérifié avant de retenir la première, arrêt au premier échec sans rejeu | ✅ | idem + Chromium |
| A11 | Échantillon partiel signalé dans l'éditeur | ✅ | `partial` testé ; avertissement visible |

## B. Reste à faire, dans l'ordre

| # | Chantier | Dépend de | Critère de sortie (preuve exigée) |
|---|---|---|---|
| B1 | **Écritures natives Gmail et Slack avec approbation** 🔒 | A2, décision de périmètre | Voir § D. Un bloc « Envoyer un e-mail / poster un message » ; approbation liée à l'action exacte ; test avec faux service local ; aucun envoi sans accord |
| B2 | **Approbations permanentes bornées** 🔒 | B1 | Règle « autoriser POST vers cet hôte, au plus N par jour » ; expiration ; révocation ; journal ; test de dépassement |
| B3 | **Reprise du graphe après approbation** — ✅ moteur et tests (9) ; ✅ test avec redémarrage entre-temps (3 processus) ; ⬜ rafraîchissement automatique de l’historique dans l’interface | A2 | Fait : après la dernière approbation d'un bloc (écriture simple ou boucle), la suite s'exécute avec la réponse ; refus/échec/incertain/expiration/remplacement ferment l'exécution ; un refus annule les autres écritures du bloc |
| B4 | **Attendre** (délai, date) | B3 | Le workflow reprend après redémarrage du serveur ; test |
| B5 | **Branche d'erreur dédiée et workflow d'erreur** — 🟨 couvert autrement : « Continuer malgré l'erreur » + condition sur `/error` (branche d'erreur dans le même graphe), et un workflow déclenché par l'événement `routine.run_failed` (modèle « Une routine échoue ») ; **pas de port de sortie « erreur » dessiné sur le bloc** | A9 | Sortie « erreur » sur le bloc ; réglage « en cas d'échec, lancer le workflow X » |
| B6 | **Déclencheur configurable dans le bloc** (intervalle, cron, fuseau ; webhook : méthode, secret) — 🟨 le panneau « Routine » du Studio crée déjà la routine liée (cron, webhook, événement) ; l'adresse web accepte seulement POST (JSON) ; la sécurité du webhook existe déjà côté routine (signature HMAC GitHub/Stripe/Standard Webhooks, anti-doublons, plafond d'appels, journal des refus ; 7 tests `webhook-trust`) et se règle dans la page de l'agent, pas dans le Studio ; reste : l'afficher dans le Studio, d'autres méthodes (GET), réglage dans le bloc lui-même | — | Création de la routine depuis le Studio ; plus besoin de passer par un agent |
| B7 | **Sous-workflows** — 🟨 « Réutiliser un workflow » : bloc qui exécute un de tes workflows de **traitement de données seulement** (aucun appel, aucune écriture, aucun autre sous-workflow : pas de boucle, pas d'approbation imbriquée) ; 4 tests serveur, éditeur vérifié dans Chromium (liste des workflows) ; ⬜ sous-workflows qui appellent des services (demandent une reprise d'approbation imbriquée) ; ⬜ exécution de bout en bout du bloc dans le navigateur | — | Appel parent → enfant, refus des boucles |
| B8 | **Texte, date, nombres en ligne** (mini-langage fermé) — ✅ moteur + éditeur Studio (`transform`), tests ; ✅ vérifié dans Chromium (éditeur, épinglage, exécution) | — | Fonctions fixes (majuscules, remplacer, découper, date +/−, arrondi) ; pas de code évalué ; tests de bornes |
| B9 | **Exécutions** : filtres, épingler des données, exécuter une étape — ✅ données épinglées (moteur + Studio, manuel seulement, 3 tests) ; ✅ filtres de l'historique (résultat, départ ; vérifié dans Chromium) ; ✅ « jusqu'à ce bloc » (le bloc visé et ses ancêtres s'exécutent, les autres sont sautés ; 3 tests serveur ; vérifié dans Chromium : sélecteur, avertissement, blocs suivants « Ignoré » sur la carte) ; ✅ vérifié dans Chromium (éditeur, épinglage, exécution) | — | Chromium |
| B10 | **Authentifications HTTP** : Basic ✅ (tests, local), clé en paramètre ✅ (3 tests serveur dont masquage brut et encodé, formulaire vérifié dans Chromium à 1440 et 390 px : préfixe masqué, nom de paramètre, clé listée), OAuth2 🔒 ⬜ | — | Stockage de jetons chiffré, rafraîchissement, test avec faux serveur OAuth |
| B11 | Import / export, étiquettes, notes, désactiver un bloc — 🟨 import/export JSON ✅ (existait, maintenant testé aller-retour ; l'export retire clé enregistrée, données épinglées et agent) ; ✅ désactiver un bloc et note par bloc (moteur testé ; éditeur vérifié dans Chromium à 1440 px : case, note, « modifiés », bloc désactivé qui laisse passer les données) ; ⬜ étiquettes | — | Tests aller-retour |
| B12 | Catalogue de modèles (≥ 20) qualifiés un par un — 🟩 **20 modèles** : les 7 d'origine, 6 modèles de données, puis 7 autres (une ligne par article, échéances à 30 jours, alerte stock bas, étiqueter des contacts, fusionner deux listes, étiquettes de produits, fourchette de prix). Tous sont exécutés de bout en bout avec un faux service local ; les 13 de données ont leurs résultats vérifiés valeur par valeur. ⬜ Aucun test avec de vrais services, aucune relecture par un utilisateur extérieur | B1, A8, A10 | Chaque modèle exécuté avec des faux services |

## C. Critères de sortie « grand public » (tous requis, aucun n'est atteint aujourd'hui)

1. **CI verte** sur la branche : `server`, `web-browser`, `android`. État actuel : pas de verdict lu.
2. **Suites locales complètes vertes** : serveur (`npm test`) et web (`npm test`) ; les 3 échecs web déjà présents sur `main` corrigés ou justifiés.
3. **Qualification avec de vrais services** (un service HTTP public sans clé ; une application Google réelle lue ; un envoi réel approuvé), faite par le propriétaire ou par Codex avec autorisation distincte.
4. **Planificateur réel** : un workflow planifié exécuté sans intervention pendant 48 h, journal relu.
5. **Capacité** : essai avec des charges réalistes (plusieurs comptes, boucles, approbations en attente) ; limites relevées.
6. **Sécurité** : revue indépendante complète (secrets, SSRF, isolation entre comptes, boucles, déni de service) sur toute la branche, pas seulement sur les blocs de données.
7. **Accessibilité et mobile** : relecture clavier, lecteur d'écran, appareil physique.
8. **Documentation utilisateur** en français, avec exemples ; messages d'erreur relus. — 🟨 guide rédigé : `docs/WORKFLOW-GUIDE-UTILISATEUR.md` (non relu par un utilisateur ; messages d'erreur non relus)
9. **Reprise sur incident** : sauvegarde / restauration d'un compte avec ses workflows et approbations en attente.
10. **Décision de livraison** par le propriétaire : PR, fusion dans `main`, déploiement Coolify. Rien de cela n'est fait ni autorisé par ce plan.

## D. Écritures natives Gmail / Slack (B1) — ce que l'exploration du code montre

- Les outils natifs existent (`server/src/native/tools.ts`, noms de la forme `<app>_<compte>__<action>`, ex. `mail_send`) avec un niveau de risque (`read`, `safe`, écriture) et les approbations liées à l'action exacte (`agent/executions.ts`).
- Le runner de workflow n'appelle aujourd'hui que des **lectures** (`connector_read`, chaîne `dispatchUniversalRead`). Il n'existe pas de chemin « écriture native » hors d'un tour d'agent.
- Deux options : (1) un bloc `connector_write` qui réutilise `agent/executions.ts` (approbation et réservation `running → done|failed|uncertain` existantes) ; (2) router ces écritures par le mécanisme `workflow_write_approvals` de ce travail, avec un exécuteur natif. L'option (1) évite un second système d'approbation (consigne « pas de second moteur ») mais touche le cœur de l'agent : à faire avec revue dédiée.
- Je ne l'ai pas implémenté : c'est la partie la plus risquée (envoi réel de messages) et elle demande votre décision sur le périmètre (quelles applis, quelles actions, quels plafonds).

## E. Limites connues de ce qui est livré (honnêteté)

- Un nom d'étape avec `/`, `{` ou `}` ne peut pas être référencé ; deux étapes de même nom bloquent l'exécution.
- Un bloc « pour chaque élément » ne s'applique qu'à l'appel de service ; pas aux lectures de connecteur ni aux blocs de données (ceux-ci traitent déjà des listes).
- Le Switch s'appuie sur des sorties reliées ; retirer une sortie réinitialise la condition (test « existe » à compléter).
- La route d'approbation attend la fin du reste de l'exécution (jusqu'à 5 minutes).
- Les sorties d'étapes ne sont gardées qu'en aperçu (~4 Ko) : l'aperçu en direct l'indique mais ne remplace pas une exécution.
- Aucune des preuves ci-dessus n'a utilisé de vrai service ni de vrai modèle.

## F. Suite complète du serveur (constat du 16/12, environnement du conteneur)

- 3505 tests : 3425 réussis, 28 en échec, 52 ignorés.
- Les 28 échecs tiennent à 11 fichiers. Ils ont été rejoués sur `main` (copie propre) : **desk, elements, team-disk, browser-frames, browser-tabs, browser-text, bench-computer-browser-lab, artifact-sandbox-browser, artifacts-p0 échouent à l'identique**. Cause relevée : Docker et le navigateur du bureau ne sont pas disponibles dans ce conteneur (`COMPUTER=linux was requested but Docker is not installed`).
- Les fichiers `privatebot-roundtable`, `provider-presets`, `public-signup-off` ont échoué dans la suite complète mais passent isolément ; la suite a été lancée pendant que je modifiais les sources, donc ce résultat n'est pas fiable. Une relance complète sans modification reste à faire.
- Aucun échec n'est propre à cette branche. Ces tests (navigateur, Docker) restent **non qualifiés** : ils demandent un environnement qui les exécute.

## G. État de la branche `claude/workflow-step-run-1797429214` (suite de la PR #271, fusionnée par le propriétaire)

Ajouté depuis la fusion : test partiel « Jusqu'où exécuter » (B9), import/export testé et durci (B11), désactiver un bloc et notes (B11), sous-workflows limités au traitement de données (B7), modèles exécutés un à un (B12), clé Basic et clé en paramètre d'adresse (B10), message du Studio vers la sécurité du webhook (B6).

- **Preuves :** tests serveur `workflow-*` + `isolation` (188 au dernier passage) ; vérifications Chromium à 1440 px (test partiel, désactivation, sous-workflow, clé) et 390 px (test partiel, clé). Pas de test avec de vrais services, pas de test sur appareil réel.
- **CI :** `server` et `web-browser` verts sur la tête `d2fb0dbe` ; les commits suivants (sous-workflows, clé en paramètre) n'ont pas encore de verdict complet, plusieurs pushs ayant annulé les exécutions en cours.
- **Non fait :** OAuth2, étiquettes, port d'erreur dessiné, sous-workflows qui appellent des services, écritures natives Gmail/Slack (attendent le périmètre du propriétaire), passage dans Claude Design (outil indisponible dans cette session).
- **Rien n'est « prêt pour le grand public » :** les critères du §C restent non atteints. Aucune fusion, aucun déploiement, aucune dépense, aucune dépendance ajoutée.

### G.1 Page Applications (catalogue et modèles)

- **Fait :** recherche et filtres par catégorie sur le catalogue « À connecter », pastille d'initiales colorée calculée (aucun fichier ajouté, lisibilité contrôlée par test), section « Modèles de workflows » qui réutilise les modèles du catalogue (20 depuis la branche `claude/workflow-templates-20`) et les copie dans un nouveau brouillon (rien n'est exécuté ni envoyé).
- **Preuves :** `app-badge.test.mjs` (4), `tsc` propre, contrôle des 7 langues, Chromium à 1440 et 390 px (recherche, filtres, 13 cartes, « Utiliser ce modèle », pas de défilement horizontal). Les 5 langues autres que en/fr sont de ma traduction, à faire relire.
- **Non fait, décision du propriétaire :** vrais logos de marque (fichiers à ajouter, question de marque déposée) et hub de centaines d'outils de type Composio (compte, coût possible).
