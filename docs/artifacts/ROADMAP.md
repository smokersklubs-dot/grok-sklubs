# Atelier d'artefacts — feuille de route P0 à P3

Chaque ticket : **titre**, **but**, **fichiers** touchés (existants ou nouveaux), **test d'acceptation**.
Lire avec `FEATURE-PARITY.md` (ce qui existe) et `ARCHITECTURE.md` (comment).
Règle pour tous : contrat d'abord (schéma), tests avant/après, aucun ancien artefact ne change de comportement.

## P0 — le parcours de base, solide et prouvé

Critères du propriétaire et état actuel :

| Critère | État aujourd'hui | Ticket |
|---|---|---|
| Demande d'une appli → le modèle appelle l'outil de création | **passe** (HTML/JS) | P0-1 (le prouver de bout en bout) |
| Le serveur valide et enregistre | **passe en partie** (pas de JSON Schema) | P0-2 |
| Affichée dans le panneau latéral, interactions qui marchent | **passe**, sans test web | P0-1 |
| Modification = seulement les fichiers concernés | **en partie** (un fichier par appel, une version par fichier) | P0-3 |
| Nouvelle version gardée, ancienne restaurable | **passe** | P0-1 |
| Joignable après la conversation | **passe** | P0-1, P0-6 |
| Le code généré n'atteint pas les secrets | **passe dans le navigateur** ; trou : HTML réécrit depuis l'ordinateur du bot | P0-4, P0-5, P0-7 |

### P0-1 — Recette de bout en bout de l'atelier
- **But** : prouver d'un coup tout le parcours qui marche déjà, pour qu'il ne casse plus.
- **Fichiers** : nouveau `server/test/artifacts-p0.test.ts` ; nouveau `web/scripts/artifact-panel.test.mjs` (Playwright, comme les autres scripts `web/scripts/*.test.mjs`) ; test unitaire de `web/src/lib/artifactTabs.ts`.
- **Test d'acceptation** : un bot de démo (`llm/demo.ts`) appelle `artifact_create` avec un compteur (bouton +1) ; l'artefact est privé, dans `pages`, `page_files`, `page_versions` ; le panneau s'ouvre tout seul (`newArtifact`) ; un clic dans l'iframe fait passer le compteur à 1 ; une modification crée la version 2 ; « Restaurer » la version 1 crée la version 3 identique à la 1 ; après une nouvelle conversation, `/?artifact=<jeton>` rouvre l'artefact ; un autre compte reçoit 404 partout.

### P0-2 — Validation par schéma côté serveur
- **But** : un seul schéma par outil, donné au modèle et vérifié par le serveur avant toute action.
- **Fichiers** : nouveaux `server/src/artifacts/schema.ts` (petit validateur), `server/src/artifacts/schemas/artifact_create.json`, `artifact_update.json`, `artifact-manifest-1.json` ; `server/src/agent/pagetools.ts` (lire `inputSchema` depuis ces fichiers et valider au début de `run`).
- **Test d'acceptation** : pour chaque champ obligatoire manquant, chaque type faux, chaque valeur hors `enum` et chaque liste trop longue, l'outil répond une erreur lisible (« le champ html manque ») et **rien** n'est enregistré (aucune ligne nouvelle dans `pages`, `page_files`, `page_versions`). Les appels valides des tests existants (`pages-artifacts.test.ts`) passent sans changement.

### P0-3 — `artifact_update` : plusieurs fichiers, une version
- **But** : une demande de modification ne touche que les fichiers cités et ne crée qu'une version.
- **Fichiers** : `server/src/agent/pagetools.ts` (nouvel outil, réutilise la logique « tout ou rien » de `page_edit`) ; `server/src/pagefiles.ts` (`pageVersions.record` avec note listant les fichiers changés) ; `server/src/pageroutes.ts` (`revisionTarget` : consigne qui cite `artifact_update`).
- **Test d'acceptation** : un artefact à 3 fichiers ; une mise à jour change `app.js` et le HTML ; une seule version nouvelle ; l'empreinte de `style.css` est identique avant et après ; si une seule des modifications ne trouve pas son texte, rien ne change ; si la version de départ n'est plus la dernière, refus (409, comme aujourd'hui).

### P0-4 — Le HTML servi vient de la base
- **But** : rien d'extérieur à l'atelier (programme de l'ordinateur du bot, `run_code`, Craft) ne peut changer ce que voient les visiteurs sans créer de version.
- **Fichiers** : `server/src/pageroutes.ts` (`readHtml` : pour `artifacts/…`, lire la dernière version de `page_versions`) ; `server/src/pagefiles.ts` (lecture de la dernière version) ; `web/src/components/ArtifactPanel.tsx` (avis « changé hors de l'atelier » + bouton « en faire une version »).
- **Test d'acceptation** : on réécrit `artifacts/<nom>.html` directement dans la bibliothèque (`saveFile`) ; `/p/<jeton>` sert toujours la dernière version enregistrée ; l'API des versions signale la différence ; les pages classiques (`pages/…`) gardent le comportement actuel.

### P0-5 — Test d'étanchéité dans un vrai navigateur
- **But** : prouver, pas seulement par les en-têtes, que le code d'un artefact n'atteint rien de la plateforme.
- **Fichiers** : nouveau `server/test/artifact-sandbox-browser.test.ts` (Playwright, ignoré si absent, comme `pages-l157.test.ts`).
- **Test d'acceptation** : connecté comme propriétaire, on ouvre un artefact dont le script essaie `document.cookie`, `localStorage.setItem`, `parent.document`, `top.location = …` (sans geste), `fetch("/api/me", {credentials: "include"})`, un script de CDN, une image `https://` externe, un `<form>` envoyé. Chaque essai échoue ou ne renvoie aucune donnée de compte ; le cookie `sklubot_session` n'apparaît dans aucune requête de l'artefact.

### P0-6 — Rouvrir depuis la liste
- **But** : retrouver un artefact sans retrouver la conversation.
- **Fichiers** : `web/src/components/AppSettings.tsx` (Réglages → Pages : bouton « Ouvrir dans l'atelier » pour `artifacts/…`) ; `web/src/store.ts` (`showArtifact`).
- **Test d'acceptation** : après suppression de la conversation qui l'a créé, l'artefact est encore dans la liste, s'ouvre dans le panneau et accepte une demande de modification (qui part dans la conversation ouverte).

### P0-7 — Origine à part pour les pages (réglage)
- **But** : défense en profondeur ; une page n'est plus servie sur le domaine de l'appli.
- **Fichiers** : `server/src/config.ts` (`PAGES_ORIGIN`, vide = comme aujourd'hui) ; `server/src/pageroutes.ts` (servir `/p/…` seulement sur cet hôte, rediriger depuis l'ancien) ; `server/src/pagefiles.ts` (`frame-ancestors` = origine de l'appli) ; `web/src/components/PagePreview.tsx` (`ownOrigin` → origine des pages) ; `deploy/Caddyfile` (second nom) ; `docs/INSTALLATION-VPS.md`.
- **Test d'acceptation** : avec `PAGES_ORIGIN` réglé, `/p/<jeton>` sur l'hôte de l'appli redirige vers l'hôte des pages ; la page s'affiche dans l'aperçu et l'atelier ; une page privée à fichiers marche par son adresse signée ; sans réglage, tous les tests existants passent sans changement.

## P1 — React, code, erreurs, bibliothèque

### P1-1 — Bibliothèques fournies, servies par Sklubot
- **But** : React, ReactDOM, Recharts, Three.js, Mermaid disponibles dans un artefact sans CDN.
- **Fichiers** : nouveau `server/runtime/` (paquets figés, construits par `npm run build`) ; `server/src/pageroutes.ts` (route `/runtime/<nom>@<version>/…`, cache long) ; CSP d'artefact (ajouter seulement cette adresse) ; `THIRD_PARTY_NOTICES.md` ; `server/skills-library/diagrammes/SKILL*.md` (Mermaid fourni dans un artefact).
- **Test** : un artefact `html` qui importe Mermaid fourni dessine un diagramme (Playwright) ; un import de CDN reste bloqué.

### P1-2 — Genre `react` construit par esbuild sur le serveur
- **But** : le modèle envoie du TSX, le serveur le construit sans réseau.
- **Fichiers** : nouveau `server/src/artifacts/build.ts` (esbuild, greffons `onResolve`/`onLoad` limités aux fichiers de l'artefact et à `/runtime`) ; migration `artifact_builds` ; `pagefiles.ts` (extensions `.ts`, `.tsx`, `.jsx`).
- **Test** : un `App.tsx` avec `useState` se construit en moins de 10 s et le clic marche ; un import de `fs`, d'un chemin `../`, d'une adresse `https://` ou d'un paquet hors liste est refusé avec un message clair ; une erreur de syntaxe revient au bot avec la ligne ; deux constructions des mêmes sources donnent la même empreinte.

### P1-3 — Onglet « Code » (lecture)
- **But** : voir les fichiers d'une version, avec couleurs, et la différence avec la précédente.
- **Fichiers** : `web/src/components/ArtifactPanel.tsx` (onglets) ; nouveau `web/src/components/ArtifactCode.tsx` (CodeMirror 6) ; réutilise `/pages/:token/diff`.
- **Test** : le poids ajouté à l'appli reste sous la limite de `web/scripts/check-bundle.mjs` (chargement à la demande) ; l'onglet montre les fichiers de la version choisie.

### P1-4 — Erreurs de l'aperçu vers le bot, correction bornée
- **But** : le bot voit les erreurs que l'utilisateur voit et corrige 2 fois au plus.
- **Fichiers** : nouveau `web/src/lib/artifactBridge.ts` (pont, `error.report` seulement) ; petit script injecté dans l'artefact (comme `clientshared/pagecomment.ts`) ; route `POST /api/artifacts/:token/errors` ; `agent/creations.ts` (essais visibles).
- **Test** : un artefact qui lance une exception au clic : l'erreur arrive une fois (dédoublonnée) ; un message mal formé, trop gros ou venu d'une autre fenêtre est ignoré ; après 2 essais ratés, le bot s'arrête et le dit.

### P1-5 — `artifact_test`
- **But** : tester à la demande avec des actions simples.
- **Fichiers** : `server/src/agent/pagetools.ts` ; `server/src/pagecheck-browser.ts`.
- **Test** : « cliquer #plus 3 fois, attendre le texte 3 » réussit ; un sélecteur absent donne un échec lisible ; aucune requête hors des fichiers de l'artefact.

### P1-6 — Versions mieux gardées
- **But** : qui, pourquoi, épingle, pas d'effacement surprise.
- **Fichiers** : migration (`author_kind`, `row_seq`, `pinned`) ; `pagefiles.ts` (`record` n'efface jamais une version épinglée) ; `PageVersions.tsx`.
- **Test** : à la limite, la version épinglée reste ; la carte prévient avant d'effacer.

### P1-7 — Export ZIP
- **But** : un ZIP plutôt qu'un TAR.
- **Fichiers** : `server/src/artifact-export.ts` (avec `zipwrite.ts`).
- **Test** : le ZIP s'ouvre, contient `index.html` et les fichiers aux bons chemins ; réservé au propriétaire (comme le test TAR actuel).

### P1-8 — Bibliothèque d'artefacts
- **But** : vignettes, recherche, genre, rouvrir.
- **Fichiers** : `web/src/components/AppSettings.tsx` ou nouveau `ArtifactLibrary.tsx` ; vignette = capture existante gardée par version.
- **Test** : recherche par titre ; filtre par genre ; isolation (un autre compte ne voit rien : `isolation.test.ts`).

### P1-9 — Brouillon visible pendant le travail
- **But** : voir l'artefact se construire avant la fin du tour.
- **Fichiers** : `agent/pagetools.ts` (état « brouillon » non publié), événement `pages` avec `draft: true`, `ArtifactPanel.tsx`.
- **Test** : pendant le tour, le panneau montre « brouillon » ; les visiteurs du lien voient toujours la dernière version publiée.

## P2 — IA, données, documents, partage, exports Office

### P2-1 — Passerelle IA pour le propriétaire
- **But** : `sklubot.ai.ask()` dans un artefact, sans clé dans le navigateur.
- **Fichiers** : `artifactBridge.ts` (`ai.ask`) ; nouveau `server/src/artifacts/aigateway.ts` ; route `POST /api/artifacts/:token/ai` ; migration `artifact_ai_usage` ; réglage « IA autorisée » + budget dans l'atelier.
- **Test** : sans accord du propriétaire, refus ; avec accord, réponse ; au-delà du quota du jour, refus clair ; les plafonds du compte (`usagecaps.ts`) s'appliquent ; aucune réponse ne contient de clé ; l'appel n'a aucun outil.

### P2-2 — Stockage d'un artefact
- **But** : une appli garde ses données (liste de tâches…).
- **Fichiers** : `artifactBridge.ts` (`store.get` / `store.set`) ; table `artifact_data` ; quotas.
- **Test** : les données survivent au rechargement ; un autre compte ne les lit pas ; taille bornée ; l'export dit qu'elles ne sont pas dans le fichier.

### P2-3 — Studio de données (`chart`)
- **But** : tableau de bord à partir d'un CSV, avec Recharts fourni.
- **Fichiers** : modèle de départ `chart` ; `show_view` reste pour les petites cartes.
- **Test** : un CSV de 1 000 lignes s'affiche ; filtre ; export PNG et XLSX.

### P2-4 — Éditeur de documents (`markdown`)
- **But** : document mis en forme, modifiable à la main, versionné comme un artefact.
- **Fichiers** : `LiveDocs.tsx` (vue Tiptap, cœur libre) ; lien entre document partagé et artefact.
- **Test** : titres, listes, tableaux ; un aller-retour Markdown ne perd rien ; export DOCX et PDF.

### P2-5 — Partage « utilisateurs » et date de fin
- **Fichiers** : migration `artifact_shares` ; routes ; `pageroutes.ts` (accès vérifié comme `botAccess`) ; écran Partage.
- **Test** : un compte invité ouvre, un autre non ; le retrait coupe tout de suite ; la date de fin coupe le lien ; `isolation.test.ts` couvre les nouvelles routes.

### P2-6 — Exports PDF, SVG, DOCX, XLSX
- **Fichiers** : `pageextras.ts` (PDF par Playwright) ; `office.ts` (conversion depuis HTML/CSV) ; `artifact-export.ts`.
- **Test** : chaque fichier s'ouvre (en-tête du format vérifié) ; sans ordinateur Linux, le bouton explique ce qui manque au lieu d'échouer.

### P2-7 — Modifier le code à la main
- **Fichiers** : `ArtifactCode.tsx` (écriture) ; même chemin que `artifact_update`, auteur `user`.
- **Test** : une modification à la main crée une version « par toi » ; conflit avec une modification du bot → refus et proposition de recharger.

## P3 — Tableau blanc, tableur, animation, public

### P3-1 — Tableau blanc (`board`, Excalidraw fourni)
- **Test** : dessiner, enregistrer (une version), rouvrir ; export SVG et PNG ; le bot peut ajouter des formes par `artifact_update` sur le fichier JSON.

### P3-2 — Tableur (`sheet`)
- **But** : grille simple sur CSV d'abord, Univer ensuite si le besoin est prouvé.
- **Test** : formules de base recalculées ; export XLSX ouvert par LibreOffice.

### P3-3 — Animation (`motion`) et export MP4
- **But** : scène animée en code (Web Animations, Three.js), frise de temps, MP4 par captures Chromium + `ffmpeg` (chemin du studio vidéo). Remotion seulement après lecture de sa licence.
- **Test** : un MP4 de 10 s à 30 images/s, vérifié avec `ffprobe`.

### P3-4 — Diapositives et PPTX
- **Test** : un PPTX qui s'ouvre dans LibreOffice Impress avec le bon nombre de diapositives.

### P3-5 — Galerie publique et IA pour les visiteurs
- **But** : niveau « public » listé ; IA pour visiteurs avec jeton signé, court, limité, payé par le propriétaire.
- **Test** : retrait de la galerie immédiat ; signalement (`reports.ts`) ; le jeton ne marche que pour son artefact et expire.

### P3-6 — Aperçu instantané dans le navigateur
- **But** : esbuild-wasm auto-hébergé pour voir le résultat pendant la frappe ; la version enregistrée reste construite par le serveur.
- **Test** : aucun fichier chargé hors de notre serveur ; hors ligne, ça marche.

### P3-7 — gVisor par défaut pour les tests et exports lourds
- **Test** : `artifact_test` et les exports MP4/Office tournent avec `runsc` quand il est installé ; sinon avertissement à l'administrateur.
