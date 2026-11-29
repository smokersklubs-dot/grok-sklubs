# Atelier d'artefacts — architecture proposée

But : à gauche la conversation, à droite une création vivante qu'on peut toucher.
Principe : **on étend les Pages et artefacts qui existent** (`pagetools.ts`, `pagefiles.ts`, `pageroutes.ts`,
`ArtifactPanel.tsx`). On ne les remplace pas. Chaque ancien artefact reste servi comme aujourd'hui.

Règles de départ :
- Mise en œuvre **indépendante**, faite à partir de comportements publics et de bibliothèques libres. On ne cherche ni ne
  copie le code privé, les consignes système ou l'intérieur d'un produit d'un autre éditeur.
- Dans l'interface, nos propres mots : **« Atelier »** pour le panneau, **« artefact »** ou **« création »** pour l'objet.
  Aucun nom de marque d'un autre produit.
- Indépendant du modèle : tout passe par les outils de Sklubot, donc tout moteur qui sait appeler un outil s'en sert
  (voir « Modèles » plus bas).
- Pas de nouvelle base de données : SQLite suffit (voir « Supabase ? »).

---

## 1. Vue d'ensemble

```
 Navigateur (appli Sklubot, origine de l'appli)              Serveur Sklubot (Hono + SQLite)
 ┌──────────────────────────┬──────────────────────────┐     ┌──────────────────────────────────────────┐
 │ Conversation             │ Atelier (ArtifactPanel)  │     │ Outils du modèle : artifact_*            │
 │                          │  onglets Aperçu | Code | │◄───►│ Validation JSON Schema + règles fichiers │
 │                          │  Versions | Partage      │ API │ Construction (esbuild, sans réseau)      │
 │                          │ ┌──────────────────────┐ │     │ Versions (page_versions)                 │
 │                          │ │ iframe sandbox       │ │     │ Passerelle IA + quotas                   │
 │                          │ │ origine des pages    │ │     │ Partage, export                          │
 │                          │ └─────────▲────────────┘ │     └──────────────────────────────────────────┘
 └──────────────────────────┴───────────┼──────────────┘                 ▲
                         postMessage validé (pont)                         │ outils MCP (déjà là)
                                                                 Moteur du bot : Claude Code, Codex, API…
```

Trois zones, trois niveaux de confiance :
1. **L'appli** (origine de l'appli) : elle a la session. Elle ne lance jamais le code d'un artefact.
2. **L'artefact** (iframe, origine opaque, et à terme une **origine à part**) : aucun cookie, aucun stockage, aucun accès
   réseau sauf ses propres fichiers. Il parle à l'appli seulement par le **pont**, et l'appli vérifie chaque message.
3. **Le serveur** : il valide, construit, enregistre, et seul il appelle les modèles.

---

## 2. Le protocole (outils du modèle)

On garde les outils existants (aucun ancien appel ne casse) et on en ajoute peu, avec nos noms.

| Outil | Existe ? | Rôle |
|---|---|---|
| `artifact_create` | oui, à étendre | Crée un artefact privé. Nouveau champ facultatif `kind` (genre) et `entry` (fichier d'entrée). Sans `kind` : `html`, comme aujourd'hui. |
| `artifact_update` | **nouveau** | Modifie **plusieurs fichiers en une seule version** : remplacements exacts, ajout, suppression de fichier. Tout ou rien. Remplace l'usage de `page_edit` pour les artefacts (qui reste accepté). |
| `artifact_read` | oui (`page_source`) | Lit la source (liste des fichiers + morceau). Simple alias de `page_source`. |
| `artifact_test` | **nouveau** | Lance l'artefact dans Chromium (contrôle `pagecheck.ts` déjà là) avec des actions simples (cliquer, taper, attendre un texte) et rend erreurs, captures et résultats attendus. |
| `artifact_from_file` | oui | Inchangé (Craft Anything, fichier de la bibliothèque). |
| `page_publish` / `page_edit` | oui | Inchangés pour les pages classiques. |

Restaurer une version, partager et rendre public restent **des gestes du propriétaire** dans l'appli, pas des outils du
modèle (comme aujourd'hui pour la restauration).

### 2.1 Le manifeste d'un artefact

Chaque artefact a un petit fichier `artifact.json` (enregistré comme ses autres fichiers, donc versionné) :

```json
{
  "$schema": "https://sklubot.local/schemas/artifact-manifest-1.json",
  "kind": "react",
  "entry": "src/App.tsx",
  "title": "Suivi des devis",
  "libraries": ["react@19", "recharts@3"],
  "permissions": { "ai": false, "storage": false },
  "data": ["data/devis.csv"]
}
```

Genres prévus : `html` (aujourd'hui), `react`, `markdown` (document), `svg`, `mermaid`, `chart` (tableau de bord à partir
de données), `sheet` (tableur), `board` (tableau blanc), `motion` (animation).
`libraries` ne peut citer que des bibliothèques **fournies par Sklubot** (liste fermée, versions figées, voir 3.2).
`permissions` est **toujours faux par défaut** ; seul le propriétaire peut l'ouvrir, dans l'appli.

### 2.2 Schémas JSON et validation côté serveur

- Les schémas vivent dans le dépôt (proposé : `server/src/artifacts/schemas/*.json`) : un par outil `artifact_*` et un
  pour le manifeste. Le même schéma est donné au modèle (`inputSchema`) et utilisé par le serveur. Une seule source.
- Le serveur valide **avant** d'exécuter l'outil. Aujourd'hui, aucun validateur général n'existe : chaque outil vérifie
  à la main. Deux choix :
  - **Ajv** (licence MIT, très utilisé, JSON Schema 2020-12) en mode strict ;
  - un petit validateur maison limité aux mots-clés utilisés (`type`, `properties`, `required`, `enum`, `items`,
    `maxLength`, `maxItems`, `pattern`), dans l'esprit du reste du code (« notre propre code »).
  Recommandation : le validateur maison, parce que les schémas restent simples et qu'on garde la main sur les messages
  d'erreur, en français simple et lisibles par le bot (« le fichier X manque », « 20 fichiers au plus »).
- Après le schéma, les règles déjà là s'appliquent sans changement : `cleanFileName`, `checkFiles`, `pageLimits`.
- Règles nouvelles : `entry` doit exister dans les fichiers ; `kind` connu ; `libraries` dans la liste fermée ;
  extensions acceptées étendues à `.ts`, `.tsx`, `.jsx` (texte seulement, toujours aucun binaire) ;
  `artifact_update` refuse une modification si la version de départ n'est plus la dernière (comme le 409 actuel de
  `revisionTarget`).
- Toute erreur : rien n'est enregistré, et le bot reçoit une phrase qu'il peut corriger.

### 2.3 Enregistrement

On garde les tables existantes :
- `pages` (jeton, bot, titre, chemin, visibilité) ;
- `page_files` (fichiers actuels) ;
- `page_versions` (HTML + fichiers à chaque version).

Ajouts (migrations additionnelles, aucune colonne retirée) :
- `page_versions` : `author_kind` (`bot` / `user` / `restore`), `row_seq` (le message qui l'a demandée),
  `parent_id`, `pinned` (une version épinglée n'est jamais effacée), `build_hash`.
- **Le HTML servi vient de la base** pour les artefacts (la dernière version de `page_versions`), et plus de la
  bibliothèque du bot. Raison : la bibliothèque est montée en écriture dans l'ordinateur du bot (`/root/files`) ; un
  programme peut y réécrire `artifacts/x.html` sans version ni contrôle. La copie dans la bibliothèque reste, pour que le
  bot la lise et la travaille ; si elle diffère de la dernière version, l'appli le dit (« changé hors de l'atelier ») et
  propose d'en faire une version.
- `artifact_builds` : le résultat construit d'une version (fichiers JS produits), clé = empreinte des sources.
- `artifact_shares` : partages avec des comptes, liens à date de fin (section 6).
- `artifact_ai_usage` : consommation de la passerelle IA par artefact et par jour (section 5.4).

---

## 3. L'exécution (runtime)

### 3.1 Le choix : construire chez nous, sans réseau

| Option | Pour | Contre |
|---|---|---|
| **Sandpack** avec son empaqueteur par défaut | Très facile, éditeur et aperçu prêts | L'empaqueteur par défaut est **hébergé par un tiers** : le code de l'utilisateur part chez lui, et sans Internet rien ne marche. L'auto-hébergement existe mais il est lourd (plusieurs services à faire tourner). Il charge aussi des paquets npm à la volée. |
| esbuild-wasm **dans le navigateur** | Instantané pendant qu'on tape, rien côté serveur | Gros fichier wasm à charger ; le résultat n'est pas enregistré tel quel ; chaque visiteur recompile. |
| esbuild **dans l'ordinateur du bot** | Outils déjà là (Node 22) | Pas de bot sans ordinateur Linux ; cet ordinateur contient la session de l'abonnement du moteur et la bibliothèque du bot ; un `npm install` y lance des scripts de paquets inconnus. |
| **esbuild sur le serveur Sklubot**, sans réseau, sources en mémoire | Marche pour tous les bots, hors ligne, rapide, résultat enregistré et identique pour tous | Un binaire natif de plus dans l'image serveur |

**Choix : esbuild sur le serveur**, appelé par son API JavaScript (`build` avec `stdin`/fichiers virtuels et un
greffon `onResolve`/`onLoad` écrit par nous). Pourquoi :
- esbuild **n'exécute pas** le code qu'il transforme ; nos greffons ne lisent que les fichiers de l'artefact (en mémoire,
  depuis SQLite) et les bibliothèques fournies. Aucune lecture du disque du serveur, aucun accès réseau ;
- aucun `npm install` : pas de script de paquet, pas de dépendance inconnue ;
- le résultat est enregistré (`artifact_builds`) : un visiteur reçoit exactement ce que le propriétaire a vu ;
- bornes : 10 s par construction, taille d'entrée = quotas de `pageLimits`, une construction à la fois par compte,
  construction faite dans un `worker_thread` (ou un processus enfant) qu'on peut arrêter.
- **Repli** : si le binaire natif manque (architecture rare), `esbuild-wasm` à la même version, servi depuis notre serveur.
- Plus tard (P3), esbuild-wasm **auto-hébergé** dans le navigateur pour l'aperçu instantané pendant la frappe dans
  l'onglet Code ; la version enregistrée reste construite par le serveur.

À vérifier dans la documentation officielle d'esbuild à la version choisie avant d'écrire le code : options exactes de
`build`, `jsx: "automatic"`, `format: "esm"`, `platform: "browser"`, greffons. Citer la source en commentaire.

### 3.2 Les bibliothèques fournies

- Une liste **fermée et figée** : React, ReactDOM, Recharts, Three.js, Mermaid, et plus tard Excalidraw (tableau blanc).
  Chaque bibliothèque est empaquetée **une fois, au moment de construire Sklubot** (`npm ci` + esbuild), avec sa licence
  dans `THIRD_PARTY_NOTICES.md`, puis servie par notre serveur sous une adresse fixe, par exemple `/runtime/<nom>@<version>/`.
- L'artefact les importe par leur nom (`import { useState } from "react"`) ; la construction remplace ce nom par
  l'adresse fixe (liste d'import ou réécriture), jamais par un CDN.
- La CSP d'un artefact ajoute **seulement** cette adresse à `script-src` et `style-src`. Ça règle aussi la contradiction
  actuelle de la compétence `diagrammes` (Mermaid par CDN, interdit dans un artefact).

### 3.3 Avis sur les outils proposés

| Outil | Licence | Avis |
|---|---|---|
| React + TypeScript | MIT / Apache-2.0 | Oui : l'appli est déjà en React 19 ; genre `react` des artefacts. |
| Sandpack | Apache-2.0 | **Non par défaut** (empaqueteur hébergé par un tiers, voir 3.1). On peut s'inspirer de son comportement public, rien de plus. |
| Monaco | MIT | Possible mais lourd (plusieurs Mo, peu adapté au téléphone). **Préférer CodeMirror 6** (MIT), plus léger, pour l'onglet Code ; le script `web/scripts/check-bundle.mjs` surveille déjà le poids de l'appli. |
| esbuild | MIT | **Oui**, sur le serveur (3.1). |
| Tiptap | MIT pour le cœur ; certaines extensions sont payantes | Oui pour l'éditeur de documents, **avec le cœur libre seulement**. Vérifier à la version choisie quelles extensions (Markdown, collaboration) sont libres. |
| Univer | Apache-2.0 pour le cœur ; offres payantes à part | Pour le tableur, plus tard (P3). Très lourd : à charger seulement dans l'iframe d'un artefact `sheet`. Commencer par CSV + grille simple. |
| Excalidraw | MIT | Oui pour le tableau blanc (P3), comme bibliothèque fournie dans l'iframe. |
| Mermaid | MIT | Oui, bibliothèque fournie ; export SVG par le navigateur ou `mmdc` déjà présent sur l'ordinateur du bot. |
| Recharts | MIT | Oui, bibliothèque fournie pour le studio de données. |
| Three.js | MIT | Oui, bibliothèque fournie ; le contrôle WebGL existe déjà (`pagewebgl.ts`). |
| Remotion | **Licence spéciale** : gratuite pour les particuliers et les petites structures, payante au-delà | **Attention** : ce n'est pas une licence libre classique. Avant tout usage, lire sa licence à la version choisie. Pour l'export MP4, préférer la voie déjà là : images capturées par Chromium puis `ffmpeg` (studio vidéo). |
| Docker + gVisor | Apache-2.0 | Déjà là : ordinateurs des bots en conteneurs limités ; gVisor facultatif (`SKLUBOT_DESKTOP_RUNTIME=runsc`, `docs/INSTALLATION-VPS.md`). Utile pour `artifact_test` et les exports lourds. |
| Playwright | Apache-2.0 | Déjà là (`pagecheck-browser.ts`, `pageextras.ts`) ; sert à `artifact_test`, PNG, PDF. |
| Supabase | Apache-2.0 | **Non** (voir ci-dessous). |

### 3.4 Supabase ?

Sklubot tourne sur **SQLite** : un fichier, des sauvegardes et une restauration déjà testées (`autobackup.ts`,
`deploy/restore-drill.sh`), des comptes et des sessions à lui. Supabase ajouterait Postgres, un second système de
comptes et un service de plus à faire tourner, pour un besoin (fichiers, versions, quotas) que les tables actuelles
couvrent. **Recommandation : rester sur SQLite.** À revoir seulement si un jour plusieurs serveurs Sklubot doivent
partager les mêmes données.

---

## 4. Sécurité

### 4.1 Ce qui est déjà bien
- Origine opaque (`sandbox` sans `allow-same-origin`) dans la CSP **et** dans l'attribut `sandbox` des iframes.
- CSP d'artefact stricte : `default-src 'none'`, scripts et styles du dossier de l'artefact, `connect-src` limité à ce
  dossier, `form-action 'none'`, `base-uri 'none'`, `frame-ancestors 'self'` (`documentHeaders`, `pageroutes.ts`).
- Cookie de session `HttpOnly` + `SameSite=Lax` (`twofactor.ts`) : une requête venue d'une origine opaque ne le porte pas.
- Messages de l'iframe acceptés seulement s'ils viennent de **cette** iframe (`e.source === frame.contentWindow`,
  `PageComment.tsx`) et revérifiés.
- Noms de fichiers stricts, fichiers texte seulement, jamais exécutés par le serveur.

### 4.2 Ce qu'on ajoute
1. **Origine à part pour les pages** (`PAGES_ORIGIN`, réglage facultatif puis recommandé) : par exemple un autre nom de
   domaine que celui de l'appli. Aujourd'hui `/p/…` est servi sur le domaine de l'appli : la seule barrière est l'en-tête
   CSP `sandbox`. Avec une origine à part, un proxy qui retirerait la CSP, ou un navigateur qui l'ignorerait, ne donnerait
   toujours rien. Et une page publique d'un compte ne pourrait plus se faire passer pour l'écran de connexion de Sklubot
   sur son vrai domaine. Sans réglage : comportement actuel. `frame-ancestors` passe de `'self'` à l'origine de l'appli.
2. **Attributs `sandbox`** des iframes de l'atelier : `allow-scripts` seul par défaut. `allow-forms` (déjà là, inoffensif
   avec `form-action 'none'`) peut être retiré. Jamais `allow-same-origin`, `allow-top-navigation`,
   `allow-popups-to-escape-sandbox`, `allow-modals` (sauf la fiche A4, à part).
3. **Réseau coupé par défaut** : `connect-src` = fichiers de l'artefact. L'IA et le stockage passent par le pont, jamais
   par un `fetch` direct. Pas d'image externe (`img-src` sans `https:`) pour les artefacts, comme aujourd'hui.
   Limite connue : une page dans un bac à sable peut encore **changer sa propre adresse** (`location = …`) et emporter des
   données dans l'adresse ; aucune CSP ne l'empêche aujourd'hui. Parade : un artefact ne reçoit que les données qu'il a
   lui-même ou que le propriétaire a données ; le pont ne lui donne jamais de secret, de jeton ni de donnée du compte.
4. **Le pont `postMessage`** (nouveau fichier proposé : `web/src/lib/artifactBridge.ts`) :
   - l'appli n'écoute que les messages dont `e.source` est l'iframe de l'artefact ouvert ;
   - chaque message a une forme fixe `{ v: 1, id, type, payload }`, vérifiée par schéma (types connus seulement :
     `ai.ask`, `store.get`, `store.set`, `error.report`, `ready`) ; taille bornée (64 Ko) ; un nombre maximal par minute ;
   - l'appli répond avec `targetOrigin: "*"` (obligatoire vers une origine opaque) mais **ne met jamais rien de secret**
     dans une réponse ;
   - toute action passe ensuite par une route `/api` normale avec la session et ses vérifications (propriétaire, droits de
     l'espace de travail, quotas).
5. **Le HTML servi vient de la base** (2.3), pour que rien d'extérieur à l'atelier ne change ce que voient les visiteurs.
6. **Construction sans réseau** (3.1) et **tests dans un vrai navigateur** : un artefact de test essaie de lire
   `document.cookie`, `localStorage`, `parent.document`, `fetch("/api/me")`, un CDN, une image externe ; tout doit échouer.

### 4.3 La passerelle IA (fonction 8)

- Dans l'artefact : `await sklubot.ai.ask({ messages, maxTokens })` (petit script fourni avec les bibliothèques),
  qui envoie `ai.ask` par le pont.
- L'appli envoie à `POST /api/artifacts/:token/ai` avec la session.
- Le serveur vérifie : l'artefact appartient au compte (ou lui est partagé) ; `permissions.ai` a été **ouvert par le
  propriétaire** dans l'appli (pas par le modèle) ; le quota de l'artefact (jetons et dollars par jour, défaut bas) ; les
  plafonds du compte (`usagecaps.ts`) ; un débit maximal.
- Le modèle utilisé est celui choisi par le propriétaire pour cet artefact (par défaut, le modèle du bot), résolu par
  `resolveModel` et la garde `setProviderGate` : mêmes règles qu'ailleurs (jamais de passage silencieux au payant).
- Appel **sans outils**, sans mémoire, sans accès aux fichiers ; consignes fixes ajoutées par le serveur (« tu réponds dans
  une petite appli ; tu n'as aucun outil ») ; ce que l'artefact envoie est du contenu extérieur, jamais la parole du
  propriétaire.
- **Aucune clé dans le navigateur** : la clé reste scellée sur le serveur (`apimodels.ts`).
- Visiteurs d'un lien ou d'une page publique : IA **coupée** par défaut. Le propriétaire peut l'ouvrir avec un budget à
  lui ; la page publique est alors servie dans une petite page hôte (sur l'origine des pages) qui tient un jeton signé,
  propre à l'artefact, court et limité (même principe que `signPage`). P3.
- Abonnements (Claude Code, Codex) : ils tournent dans l'ordinateur du bot et ne sont pas faits pour servir des visiteurs.
  La passerelle utilise d'abord les fournisseurs par API ; un abonnement n'est proposé que pour le propriétaire lui-même,
  si les conditions du service le permettent (à vérifier pour chaque service).

### 4.4 Modèles (indépendance)

Ce que la couche fournisseurs sait faire aujourd'hui :
- **Claude Code** et **Codex** par abonnement, dans l'ordinateur Linux du bot (`agent/engine.ts`) : ils voient les outils
  de Sklubot par MCP, donc les outils `artifact_*` sans travail en plus.
- **Anthropic**, **xAI**, **OpenAI** (et tout service au format OpenAI) réglés par le serveur (`llm/index.ts`).
- **Fournisseurs de l'utilisateur** au format OpenAI, avec préréglages **DeepSeek** et **OpenRouter** (`apimodels.ts`).
- **Gemini** : pas de préréglage ; possible comme fournisseur au format OpenAI si son point d'accès compatible est utilisé
  (à vérifier dans la documentation officielle de Google avant d'ajouter un préréglage).
- **Ollama local** : pas de préréglage. Un fournisseur ajouté par l'utilisateur doit être une adresse publique
  (`assertPublicUrl`) ; une adresse locale n'est acceptée qu'avec `ALLOW_PRIVATE_FETCH=1`, qui lève la règle pour tout le
  serveur. Voie propre : l'administrateur règle `OPENAI_BASE_URL` vers le point d'accès compatible OpenAI d'Ollama, ou on
  ajoute un préréglage « modèle local » limité à une seule adresse déclarée par l'administrateur. À décider.

L'atelier ne dépend d'aucun d'eux : il ne connaît que des appels d'outils validés.

---

## 5. Versions

- Une version = l'état complet (fichiers + manifeste) **et** son résultat construit. Restaurer = créer une nouvelle version
  identique à l'ancienne (comme aujourd'hui).
- `artifact_update` = **une** version pour toute la modification, même si elle touche plusieurs fichiers ; les fichiers non
  cités ne bougent pas (on compare leurs empreintes pour le prouver dans le test).
- « Rien de perdu » (`pagekeep.ts`) s'applique à chaque version.
- La limite de 20 (5 en gratuit) reste, mais : on prévient avant d'effacer, et une version **épinglée**, publiée ou citée
  dans la conversation n'est jamais effacée.
- Chaque version dit qui l'a faite et pourquoi (message de la conversation).

## 6. Publier et partager

| Niveau | Qui voit | Aujourd'hui | Ajout |
|---|---|---|---|
| Privé | le propriétaire connecté | oui | — |
| Utilisateurs | des comptes choisis (membres d'un espace de travail ou adresses e-mail de comptes) | non | table `artifact_shares`, vérifié comme `botAccess` |
| Lien | toute personne qui a l'adresse | oui | date de fin facultative |
| Public | listé dans la galerie du serveur, indexable si le propriétaire le veut | non | accord du propriétaire, page de signalement (`reports.ts`) |

- **Révocable** : nouvelle adresse (déjà là), retrait d'une personne, fin automatique à la date choisie, retour au privé.
- Passer à « lien » ou « public » reste un geste qui demande l'accord (`irreversible.ts`) ; le modèle ne peut pas le faire
  seul.
- Les visiteurs voient toujours la **dernière version publiée**, pas un brouillon.

## 7. Export

| Format | Comment | Où |
|---|---|---|
| HTML | copie autonome (déjà là, `standaloneHtml`), avec le résultat construit pour `react` | serveur |
| ZIP | remplacer le TAR par `zipwrite.ts` (déjà dans le dépôt) ; garder le TAR un temps | serveur |
| PDF | Playwright `page.pdf()` sur le Chromium du serveur ou du bot ; sinon la fiche A4 actuelle | serveur / ordinateur du bot |
| PNG | capture déjà là (`capturePage`) | serveur |
| SVG | genres `svg` et `mermaid` : le fichier lui-même, ou rendu par Mermaid dans le navigateur | navigateur / serveur |
| DOCX | genre `markdown` : HTML propre puis LibreOffice (`office.ts`) | ordinateur du bot |
| XLSX | genre `sheet` / `chart` : CSV puis LibreOffice | ordinateur du bot |
| PPTX | diapositives : HTML puis LibreOffice Impress (résultat moyen) ou petit écrivain OOXML à nous (spécification ECMA-376, comme `officepreview.ts` la lit déjà) | ordinateur du bot / serveur |
| MP4 | genre `motion` : images capturées par Chromium puis `ffmpeg`, même chemin que le studio vidéo | ordinateur du bot |

Chaque export est réservé à qui peut voir l'artefact, sort en `attachment`, avec `nosniff` et une CSP `sandbox` (comme
`artifact-export.ts`).

## 8. Espace de travail de l'agent (créer, tester, corriger)

1. Le modèle crée (`artifact_create`) ; le serveur valide, construit, enregistre.
2. Contrôle automatique (déjà là, `pagecheck.ts`) + `artifact_test` à la demande.
3. Les erreurs JavaScript vues dans l'atelier de l'utilisateur remontent par le pont (`error.report`) et sont ajoutées,
   résumées, au prochain tour du bot.
4. Correction automatique **bornée** : 2 essais au plus par demande, chaque essai visible sur la carte de trajectoire
   (`creations.ts`) ; au-delà, le bot s'arrête et explique. Jamais d'impasse : la dernière version qui marchait reste là.

## 9. Ce qu'on ne fait pas
- Pas de code d'un artefact exécuté par le serveur (seulement transformé par esbuild).
- Pas de CDN dans un artefact, pas de `npm install` à la demande.
- Pas de clé, jeton ou donnée du compte transmis à un artefact.
- Pas de nom de marque d'un autre produit dans l'interface.
