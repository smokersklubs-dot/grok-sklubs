# ART-09 — Capacités système des mini-applications

Lot autorisé par le propriétaire. Ce document décrit ce qui est **codé et testé hors ligne** sur la branche
`claude/art09-system-capabilities`. Il ne vaut pas qualification sur appareil réel (voir « Limites »).

## Ce qui existe

Une création (mini-application) ouverte dans l'atelier authentifié dispose déjà de `window.sklubot`
(`load`, `save`, `ask`, `connect`). Quatre méthodes s'ajoutent, sur le **même pont** (`MessageChannel`
vers la page parente) et avec **la même validation humaine** :

| Méthode | Effet après accord | Ce que la personne voit avant d'accepter | Réponse rendue à la création |
| --- | --- | --- | --- |
| `notify(title, body)` | Notification système (API `Notification` du navigateur ; l'application de bureau l'autorise déjà pour l'origine du serveur) | Titre et texte de la notification | `true` |
| `copy(text)` | Copie dans le presse-papiers (`navigator.clipboard.writeText`, repli `execCommand`) | Le texte complet à copier | `true` |
| `saveFile(name, text, mime?)` | Téléchargement d'un fichier texte (Blob + lien `download` dans la page parente) | Nom, taille, type et début du contenu | `true` |
| `openFile(accept?)` | La personne choisit un fichier texte dans le sélecteur du système, puis voit son contenu et décide de le transmettre (deuxième accord) | Types proposés, limite de 1 Mo ; puis nom, taille et début du contenu | `{name, text}` |

Refus, délai dépassé (5 minutes, inchangé) ou requête invalide : la promesse est rejetée
(`denied`, `timeout`, `unavailable`, `blocked`, `too_large`). Une seule requête à la fois (`busy`).

Code :
- `server/src/artifacts/sdk.ts` — méthodes injectées (objet gelé) et consigne `artifactGuidance` pour le modèle ;
- `web/src/lib/artifactBridge.ts` — `parseCall` : validation stricte de chaque message ;
- `web/src/lib/artifactSystem.ts` — exécution dans la page parente (notification, copie, téléchargement, sélecteur) ;
- `web/src/components/ArtifactFrame.tsx` — panneau d'accord et exécution au clic ;
- `web/src/components/artifactSharingText.ts` — libellés en 7 langues (fr, en, es, de, it, pt, zh).

Aucun nouvel IPC Electron, aucune nouvelle dépendance, aucun nouvel appel serveur.

## Règles de sécurité

1. **Rien sans accord** : chaque appel affiche une demande dans la page parente ; l'action n'est exécutée
   qu'au clic sur le bouton d'accord, jamais depuis l'iframe (qui reste `sandbox="allow-scripts allow-forms"`,
   sans `allow-downloads`, sans accès au presse-papiers ni aux notifications).
2. **Validation stricte** (`parseCall`) :
   - notification : titre 1–120 caractères sur une ligne, texte ≤ 500 caractères ;
   - copie : 1 octet à 64 Kio ;
   - fichier : nom sans chemin ni fichier caché, ≤ 120 caractères, extension obligatoire parmi
     `txt`, `csv`, `json`, `md`, `html`, `htm` (donc aucun `.exe`, `.bat`, `.ps1`, `.js`, `.sh`…) ;
     contenu ≤ 1 Mio ; type limité à `text/plain`, `text/csv`, `application/json`, `text/markdown`,
     `text/html` (déduit de l'extension s'il est absent) ;
   - sélection : `accept` limité à des extensions et types texte (`.csv`, `text/plain`, `text/*`, `application/json`), ≤ 200 caractères ;
   - partout : caractères de contrôle (sauf tabulation et fins de ligne) et caractères d'inversion de sens
     d'écriture refusés, pour que le texte affiché soit celui exécuté.
3. **Fichier ouvert** : ≤ 1 Mio, refusé s'il contient un octet nul (non textuel) ; contenu montré avant
   transmission ; transmission bloquée si le détecteur de secrets existant (`findSecrets`) y trouve une clé.
4. **Invités** (lecteurs d'une création partagée) : `copy`, `saveFile` et `openFile` restent possibles avec accord ;
   **`notify` leur est refusé** (`unavailable`), car le code d'une création partagée est écrit par quelqu'un d'autre
   et une notification système peut imiter un message du système ou d'une autre application (hameçonnage).
5. Les droits du bureau sont inchangés : l'application de bureau n'accorde notifications et presse-papiers
   qu'à l'origine du serveur configuré (`companion/src/main/desktop-core.js`).

## Tests exécutés (16 décembre 2026)

| Commande | Résultat |
| --- | --- |
| `cd web && node --experimental-strip-types --no-warnings --test scripts/artifact-bridge.test.mjs` | 5/5 réussis (dont le nouveau cas ART-09 : bornes, noms dangereux, types, `accept`) |
| `cd server && SKLUBOT_REQUIRE_BROWSER=1 npx tsx --test test/artifact-sdk-browser.test.ts` (Chromium headless réel) | 3/3 réussis (exécuté 4 fois) |
| Tests serveur `artifact-*`, `artifacts-*`, `load-fixes`, `test-data-guard`, `react-artifact-browser`, `pages-artifacts` | 63/63 réussis |
| Suite web complète `cd web && node --experimental-strip-types --no-warnings --test --test-concurrency=1 scripts/*.test.mjs` (avec Chromium) | 771 tests : 769 réussis, 2 ignorés, 0 échec |
| `npm run typecheck` (serveur + web) | réussi |
| `npm run check:i18n` | 20/20 réussis |
| `npm run check:size` | 2/2 réussis |

Le test navigateur utilise la vraie page parente, la vraie iframe isolée (CSP `sandbox`), le vrai SDK et le
vrai pont. Il vérifie pour la notification, la copie et le téléchargement : la demande s'affiche, un refus ne
produit **rien** (aucune notification, presse-papiers inchangé, aucun téléchargement) et l'accord produit
l'effet attendu (contenu du fichier téléchargé relu). Il vérifie aussi le refus d'un `run.bat` sans panneau,
le choix d'un fichier via le sélecteur puis le second accord, le refus d'un fichier de 1 Mio + 1 octet, et,
côté invité, le refus de `notify` et la copie autorisée.

## Limites

- **Par conception** : aucun accès libre au système de fichiers (pas de dossier, pas de chemin, pas d'écriture
  directe sur le disque : le navigateur ou l'application de bureau décide de l'emplacement du téléchargement),
  aucun terminal, aucun Node.js, aucun fichier binaire, aucune lecture du presse-papiers.
- Le centre de notifications réel n'existe pas en Chromium headless : le test remplace le constructeur
  `Notification` de la page parente par un enregistreur. Lors d'un premier essai sans ce remplacement, le
  navigateur headless a refusé la notification et la création a bien reçu `blocked` (aucune réussite inventée).
- Non vérifié sur appareil réel : Windows, macOS, Linux de bureau (application Electron), iPhone, Android.
  Sur iOS, les notifications web ne sont disponibles que pour une application web ajoutée à l'écran d'accueil ;
  un téléchargement peut ouvrir un aperçu plutôt qu'enregistrer.
- Le presse-papiers et les notifications exigent un contexte sécurisé (HTTPS ou `localhost`) ; sinon la
  création reçoit `blocked`.
- Si la personne ferme le sélecteur de fichier dans un navigateur sans événement `cancel`, la demande reste
  affichée jusqu'à « Refuser ».
