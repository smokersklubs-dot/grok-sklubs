# Atelier SKLUBOT · ART-01 à ART-07

**Candidat du 15 décembre 2026 à valider avant déploiement.** Le relevé du 29 novembre est conservé plus bas pour l’historique.

## Du chat à la création

1. Dans **Créations**, ouvrir une page provenant du chat ou choisir un modèle privé. Le compteur, la calculatrice, le tableau de tâches, les contacts, le tableau blanc et l’assistant compilent avec le moteur React existant. Les briefs guidés envoyés au bot dépendent des studios et des outils configurés sur l’instance.
2. Modifier dans **Code**, vérifier le brouillon puis enregistrer. L’aperçu affiche la version enregistrée. Pour le HTML, le bot choisit la mise à jour privée ou l’édition de la page partagée. Une écriture concurrente peut imposer de recharger.
3. Depuis **Partage et données**, inviter un membre d’un espace commun. Un lecteur peut consulter et faire une copie privée. Le commentateur peut discuter, le contributeur peut aussi modifier les données partagées et l’éditeur peut proposer du code HTML ou React sur une création privée compatible. Le propriétaire examine et applique la proposition. Les créations Studio spécialisées conservent leur propre éditeur.
4. Sur mobile, retrouver la création dans le chat ou la bibliothèque du bot. L’aperçu interactif utilise un lien de version signé dans le navigateur système intégré. Les demandes au bot depuis une mini-app passent par l’Atelier web.

La copie reçoit le code et les fichiers embarqués. Les valeurs enregistrées séparément, invitations, commentaires, propositions et connexions du propriétaire en sont exclus. Un lien de consultation peut être transféré pendant sa validité. Retirer un accès bloque les nouvelles lectures invitées et efface les commentaires, propositions et données personnelles de cet invité. Cela ne récupère pas les fichiers déjà téléchargés, les copies privées ou les liens publics indépendants. Pour retirer un lien public, utiliser la révocation ou la rotation des pages.

## Interface destinée aux mini-applications

Le serveur ajoute `window.sklubot` à la prévisualisation signée actuelle ouverte par l’Atelier. La communication passe par `ArtifactFrame` et un port dédié à cette iframe. Les exports et les pages ordinaires restent autonomes. Vérifier la disponibilité, déclencher chaque demande après un geste explicite et traiter le refus, le délai de cinq minutes et les conflits. Une seule demande peut être en attente.

```js
async function ajouterLigne(ligne) {
  const api = window.sklubot;
  if (!api) throw new Error("Ouvrir cette création dans l’Atelier");
  const { revision, value } = await api.load("personal");
  if (value !== null && !Array.isArray(value)) throw new Error("Format à vérifier");
  return api.save([...(value ?? []), ligne], revision, "personal");
}
```

- `load(scope)` et `save(value, revision, scope)` utilisent `/pages/:token/data/:scope`. Le mode par défaut est `personal`. Choisir délibérément `shared` pour les personnes invitées. Limites de 64 Kio par valeur et 8 Mio par compte. Une valeur nulle efface les données et avance la révision. Recharger après conflit, sans réessayer automatiquement. Une restauration du code conserve les valeurs. Vérifier leur compatibilité.
- `ask(text)` propose une demande de texte au bot propriétaire. `connect(app, text)` attend le nom d’un connecteur MCP actif, sans ambiguïté et autorisé pour le bot. La demande passe par la route des messages, la déduplication, les plafonds, la file et les autorisations du produit. Le premier mode retire les outils. Le second limite la liste au connecteur choisi, y compris au retour d’une approbation. Les moteurs CLI externes ne garantissent pas ce cloisonnement. Utiliser un modèle natif pour ces deux méthodes.
- Vérifier le texte et les coûts avant d’envoyer la demande. Les éventuelles autorisations complémentaires apparaissent dans le chat. Seul le texte sélectionné et confirmé par le propriétaire revient à la mini-app. Fermer le panneau après l’envoi interrompt le retour de la réponse. Pour arrêter le travail en cours, utiliser l’arrêt du chat. Un invité n’utilise pas le bot de l’auteur.
- Les profils Lecture seule et Discret interdisent les applications externes. Si la demande s’arrête après une erreur ou une limite de temps ou d’étapes, vérifier les actions déjà exécutées puis refaire une demande depuis l’aperçu. Une validation de budget seule ne relance pas une action. Les autorisations en attente conservent leur périmètre lors de la reprise après un plafond d’usage.
- Les données saisies sont séparées des sources. Ne placer ni secrets ni données privées dans le code ou les fichiers embarqués. La détection des formats sensibles est une aide et ne remplace pas la vérification humaine.

## Qualification et retour arrière

`pagefiles` installe les index de rendus et la correspondance des anciennes adresses pour le propriétaire. `registerPageApi` installe les tables SQLite de droits, données, commentaires et propositions. Les ajouts sont idempotents. Les 5 ou 20 versions actives sont complétées par au plus 40 instantanés référencés hors fenêtre par page. Les rotations sont suivies à partir de cette installation. Une version déjà purgée reste irrécupérable.

Avant toute mise en service, sauvegarder ensemble la base et les fichiers des bots et vérifier la restauration sur une instance isolée. Pour revenir en arrière, suspendre les écritures, revenir à la version précédente et conserver les tables de l’extension. Évaluer les écritures survenues entre-temps avant toute restauration de sauvegarde. L’ancienne purge ignore les instantanés épinglés.

Les tests ciblés couvrent notamment les conflits de versions, le catalogue de 1 001 fiches, les portées de données, la révocation et les modèles. Le scénario Chromium `artifact-sdk-browser.test.ts` utilise le vrai composant, le compilateur et une API simulée. La réception finale exige un aller-retour sur une instance isolée avec deux comptes, des téléphones physiques, un modèle et un connecteur autorisés. Vérifier aussi les refus, les plafonds, la révocation, la restauration et l’export hors ligne.

---

# Atelier d'artefacts — où en est Sklubot (relevé du 29/11/2026)

Ce relevé compare les 15 fonctions voulues par le propriétaire avec ce qui existe **déjà** dans le dépôt.
Chaque ligne donne la preuve (fichiers et tests) et ce qui manque, en mots simples.
Lecture seule : aucun code produit n'a été modifié, `data/sklubot.db` n'a pas été ouvert.

Légende : **FAIT** = marche aujourd'hui et un test le prouve · **PARTIEL** = une base existe, il manque des morceaux · **MANQUE** = rien d'utilisable.

## Résumé

| # | Fonction | État |
|---|---|---|
| 1 | Moteur d'artefacts | PARTIEL |
| 2 | Aperçu en direct | **FAIT** |
| 3 | Exécution React | MANQUE |
| 4 | Éditeur de code | MANQUE |
| 5 | Éditeur de documents | PARTIEL |
| 6 | Artefacts vivants (mis à jour pendant le travail) | PARTIEL |
| 7 | Versions | **FAIT** |
| 8 | IA dans les artefacts (passerelle serveur, quotas) | MANQUE |
| 9 | Tableau blanc | MANQUE |
| 10 | Studio de données (graphiques, tableaux de bord) | PARTIEL |
| 11 | Moteur d'animation | PARTIEL |
| 12 | Bibliothèque d'artefacts | PARTIEL |
| 13 | Publier et partager | PARTIEL |
| 14 | Export | PARTIEL |
| 15 | Espace de travail de l'agent (créer, tester, corriger) | PARTIEL |

**Total : 2 FAIT · 9 PARTIEL · 4 MANQUE.**

## Ce qui existe déjà (la base à étendre)

- **Pages et artefacts** : un artefact est une « page » rangée sous `artifacts/<nom>.html` dans la bibliothèque du bot.
  - Outils du modèle : `artifact_create`, `artifact_from_file`, `page_publish`, `page_edit`, `page_source` — `server/src/agent/pagetools.ts`.
  - Fichiers à côté du HTML (css, js, mjs, json, csv, svg, txt, md), noms et tailles vérifiés, quotas par forfait — `server/src/pagefiles.ts` (`checkFiles`, `cleanFileName`, `pageLimits`).
  - Stockage : le HTML servi est la dernière version en base depuis le 29/11 (une copie reste dans la bibliothèque du bot), les fichiers et les versions dans SQLite (`page_files`, `page_versions`, `server/src/migrations/017-page-versions.ts`).
  - Service des pages : `/p/:token`, adresse signée de 2 h (12 h avant le 29/11) pour une page privée, aperçu signé d'une version — `server/src/pageroutes.ts`.
- **Bac à sable** : en-tête CSP avec `sandbox` sans `allow-same-origin`, donc une origine opaque (pas de cookie, pas de stockage, pas d'accès à `/api` avec la session). Les artefacts ont une CSP plus stricte : ressources du projet seulement, aucun CDN, `connect-src` limité au dossier de l'artefact (`documentHeaders` dans `pageroutes.ts`). Les iframes de l'appli ajoutent leur propre `sandbox` (`web/src/components/PagePreview.tsx`, `ArtifactPanel.tsx`).
- **« Rien de perdu »** à la refonte : `server/src/pagekeep.ts`, routes `pagekeeproutes.ts`, carte `web/src/components/PageKeep.tsx`.
- **Comparer, copie autonome, fiche A4, capture** : `server/src/pageextras.ts`, routes dans `server/src/chatcomfortroutes.ts` (`/pages/:token/diff`, `/standalone`, `/a4`, `/capture`), écran `web/src/components/PageExtras.tsx`.
- **Contrôle automatique** après chaque publication (photos téléphone et ordinateur, erreurs de console, règles) : `server/src/pagecheck.ts`, `pagecheck-browser.ts` ; audit Lighthouse et axe : `server/src/pageaudit.ts`, `agent/tools-pageaudit.ts`.
- **Cartes de données** (`show_view`) : `server/src/agent/viewcard.ts`, `viewtypes.ts`, `web/src/components/ViewCard.tsx` ; épinglage au tableau de bord : `server/src/dashboardpins.ts`.
- **Créations suivies** (rendus successifs, étapes, budget, questions) : `server/src/agent/creations.ts`, `creationplus.ts`, `creationroutes.ts`, `web/src/components/TrajectoryCard.tsx`.
- **Document partagé** en temps réel (OT) : `server/src/livedoc.ts`, `livedocroutes.ts`, `agent/livedoctools.ts`, `web/src/components/LiveDocs.tsx`.
- **Code qui appelle les outils** (`run_code`, Python sur l'ordinateur du bot) : `server/src/agent/toolcode.ts`.
- **Craft Anything** (salle blanche forcée) : `server/src/agent/craft-run.ts`, `craft-relay.ts`, `docker/desktop/install-craft.sh`.
- **Mermaid** : `mmdc` (mermaid-cli 12.2.0) dans l'image de l'ordinateur du bot (`docker/desktop/Dockerfile`, `docker/desktop/web-tools`) et la compétence `server/skills-library/diagrammes/`.
- **Studio vidéo** (montage, MP4) : `server/src/videostudio.ts`, `studiomp4.ts`, `studioclips.ts`, `studiocanvassource.ts`, `web/src/components/StudioEditor.tsx`.
- **Exports déjà présents** : artefact en HTML ou TAR (`server/src/artifact-export.ts`), notes en ZIP (`server/src/notesarchive.ts` avec `zipwrite.ts`), conversation (`web/src/lib/chatexport.ts`), rapport de recherche (`web/src/lib/reportexport.ts`), documents Office convertis par LibreOffice sur l'ordinateur du bot (`server/src/office.ts`), aperçu Office en lecture (`officepreview.ts`).
- **Liens publics et jetons** : lien de page tournant (`POST /pages/:token/rotate`), lien temporaire vers un fichier (`server/src/publiclinks.ts`), partage de conversation en lecture seule (`server/src/convshare.ts`), clés d'API par bot (`server/src/botapi.ts`).
- **Modèles** : Claude Code et Codex par abonnement (`server/src/agent/engine.ts`), Anthropic, xAI, OpenAI-compatible (`server/src/llm/index.ts`), fournisseurs ajoutés par l'utilisateur au format OpenAI, avec préréglages DeepSeek et OpenRouter (`server/src/apimodels.ts`, `openrouter.ts`).
- **Tests d'étanchéité** : `server/test/isolation.test.ts` (un inconnu reçoit 403/404 sur toutes les routes), `isolation-hosted.test.ts`, `pages-artifacts.test.ts` (CSP, fichiers, page privée), `page-comment.test.ts` ; le bac à sable de Chromium de l'ordinateur du bot : `browser-sandbox.test.ts`.

## Détail des 15 fonctions

### 1. Moteur d'artefacts — PARTIEL
- **Preuves** : `artifact_create` crée un artefact privé avec un nom stable `artifact-<jeton>` ; `checkFiles` refuse les mauvais noms, les doublons et les tailles trop grandes ; tout est enregistré (bibliothèque + SQLite) et un lien s'ajoute à la conversation (`publishPage` dans `server/src/agent/pagetools.ts`).
  Tests : `server/test/pages-artifacts.test.ts` (« publish an interactive page with files », « file names and sizes are checked », « private native artifact, OpenDesign theme, source, revision and owner-only full export »).
- **Manque** :
  - un seul genre d'artefact : HTML + fichiers texte. Pas de genre déclaré (`react`, `markdown`, `svg`, `mermaid`, `graphique`, `tableur`, `tableau blanc`, `animation`) ni de fichier manifeste ;
  - pas de validation générale des arguments par JSON Schema côté serveur : le schéma est donné au modèle, mais le serveur vérifie champ par champ à la main (aucun validateur trouvé dans `server/src`) ;
  - pas de modification de plusieurs fichiers **en une seule version** : `page_edit` touche un fichier à la fois et crée une version à chaque appel ;
  - le HTML servi est relu dans la bibliothèque du bot, que l'ordinateur du bot peut aussi écrire (`/root/files`, `server/src/linux.ts` `libraryMount`) : un programme peut changer l'artefact sans passer par l'outil, donc sans version ni contrôle.

### 2. Aperçu en direct — FAIT
- **Preuves** : aperçu dans la conversation (`web/src/components/PagePreview.tsx`, iframe `sandbox="allow-scripts allow-popups"`) ; panneau latéral « atelier » avec choix de version et demande de modification (`web/src/components/ArtifactPanel.tsx`, iframe `sandbox="allow-scripts allow-forms"`) ; ouverture automatique du panneau quand un nouvel artefact arrive (`newArtifact` dans `web/src/lib/artifactTabs.ts`, `page.open` mis par `publishPage`) ; rechargement à chaque changement (événement `pages`, `pageChanges` dans le store).
  Tests : `pages-artifacts.test.ts` (adresse de version et CSP de l'aperçu), `page-comment.test.ts`.
- **Petit manque** : aucun test côté web ne vérifie l'ouverture du panneau (`artifactTabs.ts` n'a pas de test).

### 3. Exécution React — MANQUE
- Aucun empaqueteur (pas d'esbuild, pas de transformation JSX/TSX). Un artefact ne peut pas charger React depuis un CDN : sa CSP l'interdit (c'est voulu). Seules les anciennes « pages » (`pages/…`) acceptent cdnjs, jsDelivr et unpkg.
- Conséquence visible : la compétence `server/skills-library/diagrammes/SKILL.md` conseille de charger Mermaid depuis un CDN « dans une page ou un artefact », ce qui échoue dans un artefact.
- **Manque** : un jeu de bibliothèques fournies par Sklubot (React, ReactDOM, Recharts, Three.js, Mermaid…), servies depuis notre propre serveur, et une étape de construction (TSX → JS).

### 4. Éditeur de code — MANQUE
- Morceaux existants : le bot relit sa source (`page_source`) ; le propriétaire compare deux versions ligne à ligne (`/pages/:token/diff`, `PageExtras.tsx`) ; test `server/test/comfort-wave7.test.ts` (« line diff folds unchanged stretches… »).
- **Manque** : un onglet « Code » dans le panneau (liste des fichiers, lecture avec couleurs, modification par l'utilisateur qui crée une version).

### 5. Éditeur de documents — PARTIEL
- **Preuves** : document Markdown partagé, modifié en même temps par le propriétaire et ses bots, historique avec auteurs, « Annuler » (`server/src/livedoc.ts`, `clientshared/textop.ts`, `LiveDocs.tsx`).
  Tests : `server/test/wave7-extensions.test.ts` (« L178 text operations », « L178 shared document: concurrent owner + bot edits converge… »).
- **Manque** : l'éditeur est un `<textarea>` (pas de mise en forme visuelle, pas de titres/tableaux cliquables) ; le document n'est pas un artefact (pas d'aperçu dans le panneau, pas d'export DOCX/PDF, pas de versions de page).

### 6. Artefacts vivants — PARTIEL
- **Preuves** : chaque enregistrement émet l'événement `pages` et le panneau recharge ; « le bot travaille » s'affiche (`live.running` dans `ArtifactPanel.tsx`) ; carte de trajectoire des rendus (`agent/creations.ts`, tests `creations.test.ts`, `creations-plus.test.ts`) ; document partagé en direct (L178).
- **Manque** : rien n'apparaît pendant que le bot écrit (on voit le résultat seulement à l'enregistrement) ; pas d'état « brouillon en cours » distinct de la version enregistrée ; pas de remontée des erreurs de l'aperçu vers le bot.

### 7. Versions — FAIT
- **Preuves** : une version à chaque publication, modification et restauration (`pageVersions.record`) ; restauration qui crée une nouvelle version (`POST /pages/:token/versions/:id/restore`) ; aperçu signé de chaque version ; comparaison ; « rien de perdu » ; une demande faite sur une ancienne version est refusée (409, `routes.ts` `revisionTarget`).
  Tests : `pages-artifacts.test.ts` (« page_edit: the HTML or a file, all or nothing, a version each time; restore and history »), `pages-l157.test.ts` (« L157 nothing lost… »).
- **Petits manques** : au-delà de 20 versions (5 en forfait gratuit) les plus anciennes sont effacées sans prévenir ; une version ne dit pas qui l'a faite (bot ou personne) ni à quel message elle répond ; pas d'étiquette ni d'épingle « à garder ».

### 8. IA dans les artefacts — MANQUE
- Un artefact ne peut joindre que ses propres fichiers (`connect-src` de son dossier). Il n'existe pas de route pour qu'un artefact appelle un modèle.
- Bases réutilisables : choix et garde des modèles (`server/src/llm/index.ts`, `setProviderGate`), plafonds par compte et par bot en argent et en jetons (`server/src/usagecaps.ts`, tests `usage-caps.test.ts`, `usage-caps-hosted.test.ts`), clés jamais renvoyées au navigateur (`apimodels.ts`).
- **Manque** : un pont `postMessage` entre l'artefact et l'appli, une route « passerelle IA » côté serveur, une autorisation par artefact, un quota par artefact.

### 9. Tableau blanc — MANQUE
- Seul existe l'annotation d'image (`web/src/components/ImageAnnotate.tsx`). `boardplan.ts` et `workboard.ts` sont un tableau de tâches, pas un tableau blanc.

### 10. Studio de données — PARTIEL
- **Preuves** : `show_view` dessine chiffres clés, tableau, barres, courbes, progression et petit formulaire, à partir de données seules, sans HTML du modèle (`agent/viewcard.ts`, `ViewCard.tsx`) ; épinglage au tableau de bord (`dashboardpins.ts`).
  Tests : `server/test/view-cards.test.ts`, `server/test/l184-chat-plus.test.ts`.
- **Manque** : peu de types de graphiques, pas de données en fichier (CSV) liées, pas de filtres, pas d'export, pas de tableau de bord comme artefact.

### 11. Moteur d'animation — PARTIEL
- **Preuves** : studio vidéo natif avec scènes, plans, sous-titres, voix, export MP4 sur l'ordinateur Linux (`videostudio.ts`, `studiomp4.ts`, `StudioEditor.tsx`) ; notes de production qui renvoient à des procédures de rendu (`videoworkflows.ts`).
  Tests : `server/test/studio-layers.test.ts`, `studio-workflows.test.ts`, `ai-video-label.test.ts` ; `web/scripts/studio-techniques.test.mjs`.
- **Manque** : pas de genre « animation » pour un artefact (scène animée en code, frise de temps, export MP4 d'un artefact).

### 12. Bibliothèque d'artefacts — PARTIEL
- **Preuves** : **Réglages → Pages** liste les pages du compte, avec visibilité, versions, restauration, suppression (`web/src/components/AppSettings.tsx`, `PageVersions.tsx`, `GET /pages`) ; lien direct `/?artifact=<jeton>` (`web/src/App.tsx`).
  Tests : `pages-artifacts.test.ts`, `isolation.test.ts`.
- **Manque** : pas de vignettes, de recherche, d'étiquettes, de tri par genre ; on ne peut pas rouvrir le panneau depuis la liste ; pas de galerie de modèles à partir desquels partir. (`web/src/dev/Gallery*.tsx` est la galerie des composants pour les développeurs, pas une galerie d'artefacts.)

### 13. Publier et partager — PARTIEL
- **Preuves** : privé (le propriétaire connecté) ou « lien » (toute personne qui a l'adresse) ; publier pour tous demande l'accord, sauf si le propriétaire vient de le demander (`agent/taintguard.ts` `publishVerdict`) ; nouvelle adresse qui coupe l'ancienne (`/pages/:token/rotate`) ; suppression ; pages `noindex`.
  Tests : `pages-artifacts.test.ts` (« private page with files: the owner gets a signed address, strangers get nothing », « a new address: the old link stops working at once »).
- **Manque** : partage avec des comptes précis (« utilisateurs ») ; page « publique » listée ; date de fin ; liste de qui a accès ; révocation par personne.

### 14. Export — PARTIEL
| Format | État | Preuve / manque |
|---|---|---|
| HTML | FAIT | `artifact-export.ts`, copie autonome `pageextras.ts` (`standaloneHtml`) |
| ZIP | **FAIT** (29/11) | `?format=zip` par `zipwrite.ts` (`artifact-export.ts`) : bouton de l'atelier et Réglages → Pages ; le TAR reste pour les anciens liens ; test `artifacts-security.test.ts` (P0-6) |
| PDF | PARTIEL | fiche A4 + impression du navigateur (`/pages/:token/a4`) ; pas de fichier PDF fabriqué par le serveur |
| PNG | PARTIEL | capture par Chromium du serveur, mode navigateur seulement (`/pages/:token/capture`) |
| SVG | MANQUE | `mmdc` peut faire du SVG sur l'ordinateur du bot, mais pas d'export SVG d'un artefact |
| DOCX, XLSX, PPTX | MANQUE pour les artefacts | LibreOffice sait convertir sur l'ordinateur du bot (`office.ts`) ; rien ne le relie aux artefacts |
| MP4 | PARTIEL | studio vidéo seulement (`studiomp4.ts`) |
- Tests : `pages-artifacts.test.ts` (export TAR réservé au propriétaire), `comfort-wave7.test.ts` (copie autonome, A4), `pages-l157.test.ts` (`/standalone`).

### 15. Espace de travail de l'agent — PARTIEL
- **Preuves** : contrôle automatique après chaque `page_publish` / `page_edit`, rapport rendu au bot (`pagecheck.ts`, tests `pagecheck.test.ts`, `pagecheck-browser.test.ts`) ; audit Lighthouse/axe (`page-audit.test.ts`) ; outils de contrôle qualité (`page-qa-tools.test.ts`) ; `run_code` (`tool-code.test.ts`) ; trajectoire et budget de création (`creations*.test.ts`) ; Craft Anything (`craft-install.test.ts`, `craft-relay.test.ts`).
- **Manque** : un outil « tester l'artefact » à la demande (clics scriptés, vérifications attendues) ; la remontée des erreurs JavaScript vues dans le panneau de l'utilisateur ; une boucle « corriger » bornée (nombre d'essais limité, visible sur une carte).

## Critères d'acceptation P0 du propriétaire

| Critère | Aujourd'hui | Preuve |
|---|---|---|
| L'utilisateur demande une appli, le modèle appelle un outil de création | **PASSE** (HTML/JS) | `artifact_create`, `pagetools.ts` |
| Le serveur valide et enregistre | **PASSE** (29/11) : schéma JSON strict d'`artifact_create` et d'`artifact_update`, vérifié avant tout, erreurs claires, rien d'enregistré si faux | `server/src/artifacts/schema.ts`, `schemas.ts` ; test P0-2 de `artifacts-security.test.ts` |
| Elle s'affiche dans le panneau latéral, interactions qui marchent | **PASSE** (29/11) : prouvé dans Chromium (clic → compteur à 1) dans le même bac à sable que le panneau | `artifacts-p0.test.ts` |
| Une modification ne touche que les fichiers concernés | **PASSE** (29/11) : `artifact_update` change plusieurs fichiers en **une** version, les autres restent identiques à l'octet près ; tout ou rien ; version périmée refusée | `server/src/artifacts/update.ts` ; tests P0-3 et P0-1 |
| Une nouvelle version est gardée, l'ancienne se restaure | **PASSE** | `pageVersions`, route `restore`, test |
| La création reste joignable après la conversation | **PASSE** : la page est liée au bot, pas à la conversation ; Réglages → Pages ; `/?artifact=` | `store.ts` `pages`, `App.tsx` |
| Le code généré ne peut pas atteindre les secrets de la plateforme | **PASSE** (29/11) : HTML servi depuis la base (S1), origine des pages à part en option (S2), CSP stricte des pages et de la fiche A4 (S3), adresses signées révocables de 2 h et aucune navigation d'un autre site vers `/api` connecté (S4), preuve dans Chromium (S5) | voir « Sécurité P0 » ci-dessous |


## Sécurité P0 et socle P0 — fait le 29/11/2026

| Ticket | Avant | Après | Preuve |
|---|---|---|---|
| S1 (P0-4) HTML servi depuis la base | `/p/…` lisait la copie de la bibliothèque, inscriptible par l'ordinateur du bot | la dernière version de `page_versions` est servie, relue par `page_source`, base de `page_edit`, export, comparaison ; la copie changée hors de l'atelier est signalée (« En faire une nouvelle version », geste du propriétaire) ; chaque version dit qui l'a faite (bot, toi, Sklubot) | `pagestore.ts` ; tests S1 |
| S2 (P0-7) origine à part | tout sur le domaine de l'appli | `PAGES_ORIGIN` facultatif : pages servies seulement sur cet hôte, l'appli y redirige, rien d'autre n'y est servi, `frame-ancestors` = l'appli ; sans réglage, comme avant | `pagesorigin.ts`, [DEPLOIEMENT.md](../DEPLOIEMENT.md#pages-des-bots-sur-leur-propre-adresse-facultatif-recommandé) ; tests S2 et S5 |
| S3 CSP des pages classiques et de la fiche A4 | jsDelivr, unpkg, images `https:` de partout | cdnjs seulement, images : fichiers, `data:`, Wikimedia Commons ; Mermaid servi par Sklubot (`/runtime/mermaid@12.3.0/`) ; une ancienne page qui s'en servait garde ses règles et le dit dans Réglages → Pages | `pagefiles.ts`, `pagelegacy.ts`, `pagea4.ts`, `runtimelibs.ts` ; tests S3 |
| S4 liens signés | 12 h, révocables seulement tous ensemble (nouvelle adresse) | 2 h (au plus 2 h 15), chacun révocable ; une navigation venue d'un autre site (fenêtre ouverte par une page) vers une route `/api` connectée est refusée, et `/api/me` y répond comme à un visiteur | `pagefiles.ts` (`page_links`), `navguard.ts` ; tests S4 (toutes les routes GET passées en revue) |
| S5 (P0-5) test Chromium | aucun | l'artefact ne lit ni cookie, ni stockage, ni `parent`, n'appelle pas `/api`, ne charge ni CDN ni image extérieure ; le cookie ne part avec aucune de ses requêtes ; limite connue écrite : `location = …` reste possible, donc aucune donnée du compte n'est jamais mise dans un artefact | `artifact-sandbox-browser.test.ts` |
| P0-1 recette | — | parcours complet par un vrai tour de bot | `artifacts-p0.test.ts` |
| P0-2 | — | voir le tableau ci-dessus | |
| P0-3 | — | `artifact_update` | |
| P0-6 | — | « Ouvrir dans l'atelier » et ZIP dans Réglages → Pages | `PageWorkshop.tsx` |

Reste : la passerelle IA, React construit par esbuild (une autre branche apporte un compilateur React : à réconcilier),
l'onglet Code, `artifact_test`. `artifact_update` refuse un artefact partagé par lien (il passe par `page_edit` et ses
règles d'accord) et un artefact React (il passe par son propre outil).
