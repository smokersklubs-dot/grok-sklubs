# Balayage ligne par ligne : AUDIT-AGENT-BROWSER (vercel-labs/agent-browser)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code a été lu tel qu'il est aujourd'hui (d'autres personnes le modifient en même temps).

**Résumé.** J'ai relu une par une les **62 lignes** des tableaux de `AUDIT-AGENT-BROWSER.md` marquées PARTIEL (22, dont une « IDÉE / PARTIEL ») ou MANQUANT (40), en cherchant le code d'aujourd'hui. Résultat : **31 FAIT, 22 PARTIEL, 9 MANQUE, 0 ÉCARTÉ**. Les gros trous de l'audit sont bouchés : clic refusé quand un bandeau couvre le bouton, indices pour les boutons sans nom, références stables, cadres (iframes), onglets, dialogues, attente, formulaires en un appel, envoi de fichier, téléchargements sous accord, console et réseau, capture annotée, image identique non renvoyée, coffre tapé dans le bon champ, liste de sites interdits, alerte « Chromium en retard », parcours rejoués sans modèle. Ce qui reste est surtout du confort (défilement gauche/droite, glisser par référence, presse-papiers, captures pleine page) et des outils de développeur (HAR, émulation, traces). J'ai aussi relu la liste « À faire » (18 points) et les verdicts « ADAPTER » des skills : tout est couvert par les lignes ci-dessous, sauf ce qui est dit en fin de section 3.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Lire · `snapshot` arbre complet | Une seule vue « titre > texte > bouton » de la page | `element_snapshot` : contrôles + titres de la page (`screen-elements.ts` `OUTLINE`, `agent/elements.ts`) ; après une action, « nouveau texte » (`afterAction`) ; `page_read` pour tout le texte | Pas d'arbre complet où les paragraphes et les contrôles sont rangés ensemble : le bot croise encore deux sorties | peu | M |
| Lire · `-c` / `-d` / `-s` portée | Lister seulement une zone (ex. le formulaire) | `limit` (150 par défaut, 300 au plus) dans `element_snapshot` (`agent/tools-elements.ts`) | **MANQUE.** Aucune portée par zone, par sélecteur ni par profondeur | peu | S |
| Lire · `frame @e3` / `frame main` | Limiter le relevé à un cadre | Les cadres sont dans le relevé et leurs références marchent directement (`screen-frames.ts`) | **MANQUE.** Pas de relevé limité à un seul cadre (besoin faible, puisque les références marchent sans changer de cadre) | non | S |
| Lire · `get value/attr/count…` | Lire la valeur d'un champ, un attribut, compter des éléments | Valeur des champs (`value="…"`) et états dans le relevé (`agent/elements.ts`) ; titre et adresse dans chaque réponse | Pas d'outil pour un attribut précis ni pour compter des éléments | peu | S |
| Lire · `find role/text/label… + action` | « Clique le bouton Envoyer » sans relevé complet | Rien (il faut un `element_snapshot`) | **MANQUE.** Tout | peu | M |
| Agir · clic droit / Ctrl+clic par référence | Menu contextuel, ouvrir dans un nouvel onglet | Double-clic par référence (`element_click` `double`) ; clic droit et milieu en pixels (`screen_click` `button`, `agent/tools.ts:164`) | Clic droit et touches Ctrl/Maj par référence | peu | S |
| Agir · `keydown` / `keyup` | Maintenir une touche | `screen_key` (combinaisons), `screen_type` (`agent/tools.ts:175-182`) | Pas de touche maintenue puis relâchée | non | S |
| Agir · `scroll` gauche/droite, conteneur, `scrollintoview` | Défiler une zone précise ou de côté | `screen_scroll` haut/bas à un point (donc dans une zone sous ce point) ; défilement auto avant un clic par référence | Pas de gauche/droite ; pas de « fais défiler jusqu'à cet élément » par référence | peu | S |
| Agir · `drag` par référence | Glisser-déposer un élément sur un autre | `screen_drag` en pixels (`agent/tools.ts:187`) | Glisser par référence (et glisser HTML5 fiable) | peu | M |
| Agir · `mouse move/down/up/wheel` | Contrôle fin de la souris | xdotool : clic, glisser, molette, survol (`linux.ts`) | Pas d'appui / relâche séparés. Le mouvement « humain » reste non repris dans l'audit (contournement anti-robot) | non | S |
| Agir · presse-papiers | Copier / coller pour le bot | `xclip` installé dans l'ordinateur, utilisable par le terminal (`docs/ORDINATEUR.md`) | Aucun outil dédié (lire, écrire, coller) | peu | S |
| Agir · `batch` | Plusieurs commandes en un appel | `element_fill` : jusqu'à 30 champs en un appel (`agent/tools-elements.ts`) ; lectures en parallèle | Pas de suite d'actions quelconques (clic, saisie, attente) en un seul appel | peu | M |
| Attendre · `wait <sélecteur>` / `--state hidden` | Attendre qu'un sablier disparaisse | `browser_wait` `gone` sur un **texte** (`agent/tools-elements.ts`) | Attendre la disparition d'un élément sans texte (une roue qui tourne) par référence ou par rôle | peu | S |
| Captures · format / qualité | Choisir la taille et la qualité de l'image | Capture JPEG qualité 70 de tout l'écran (`linux.ts:621`), image identique non renvoyée (`agent/screendedup.ts`) | Pas de réglage de format, de qualité ou de largeur ; les images envoyées au modèle ne sont pas réduites | peu | S |
| Captures · `--full` pleine page | Photo d'une longue page entière | « Capture » pleine page ou d'un élément pour **tes** pages publiées, côté propriétaire (`pageextras.ts`) ; `page_contact_sheet` photographie le premier écran (`contactsheet.ts`) | Le bot ne peut pas faire une capture pleine page d'un site quelconque à te livrer | oui | S |
| Captures · `pdf` de la page | Enregistrer une page web en PDF | « Fiche A4 / Enregistrer en PDF » pour tes pages publiées (`pageextras.ts`) ; LibreOffice pour les documents | Le bot ne sait pas imprimer en PDF une page web qu'il visite | oui | S |
| Vidéo · `record start/stop` | Vidéo d'une tâche à livrer | `video_frames`, `listen_screen` (`media.ts`), images de démonstration (`linux.ts` `frame`) ; ffmpeg dans l'image | Pas d'enregistrement vidéo d'une tâche du bot à te remettre | peu | M |
| Comparaison · `diff snapshot/screenshot/url` | « Qu'est-ce qui a changé sur cette page depuis hier ? » | Une étape « lire » d'un parcours compare le texte avec la dernière fois et prévient (`flows.ts`, `flow.page_changed`) ; comparaison des versions de tes pages (`pageextras.ts` `lineDiff`) | Pas de comparaison en pixels ni de la structure ; pas d'outil « compare avec hier » pour le bot hors parcours enregistré | oui | M |
| État · `cookies` | Se déconnecter d'un seul site | « Effacer » tout l'ordinateur ; « Oublier » une ligne du registre des sites (`siteregistry.ts`) n'efface pas la session du navigateur | Pas d'effacement des cookies d'un seul site | oui | S |
| Réglages · `set viewport/device` | Voir une page comme sur un téléphone | `page_contact_sheet` (390 / 768 / 1280 px, mode mobile sous 600 px) et `page_audit` à taille téléphone | L'onglet de travail du bot ne peut pas passer en taille téléphone | peu | M |
| Débogage · `highlight` | Montrer à l'humain où le bot va cliquer | Cercle éphémère **après** le clic sur la vue de l'écran (`agent/clicktrail.ts`, `web/src/components/ClickTrail.tsx`) | Rien **avant** le clic (surligner la cible) | peu | S |
| Performance · `trace`, `profiler` | Mesurer ce qui ralentit une page | `page_audit` (Lighthouse : vitesse, LCP, CLS) ; `chrome-devtools-mcp` 1.14 dans l'image, à ajouter en outil local (carte d'accord, `thirdpartymcp.ts`), sur un Chromium séparé sans écran | Aucun outil natif de trace ; il faut ajouter le serveur tiers | non | M |
| Intégration · `flow` | Tâche enregistrée une fois puis rejouée | Parcours enregistrés et rejoués sans modèle, preuves, accord à chaque étape engageante (`flows.ts`, `agent/flowrecord.ts`, test `flows-automations.test.ts`) | Pas de rejeu « en HTTP direct d'abord » ; en cas d'écart le parcours s'arrête au lieu de laisser le bot reprendre seul | peu | L |
| Intégration · Electron | Piloter VS Code, Slack, Discord de bureau | Sur Mac/Windows, lecture des contrôles d'une appli par l'accessibilité (`my_ui_tree`, `companion/src/main/capabilities/accessibility.js`) | Pas de pilotage par CDP (DOM) des applis Electron | peu | L |
| Installation · `doctor` | Vérifier que l'ordinateur du bot va bien | « Test du bureau » de bout en bout : port de débogage, profil, page lue et cliquée, fichiers, veille (`desktest.ts`) ; `ready()` relance le navigateur | Pas de contrôle du son ; le test tourne sur des bots inventés, pas « vérifie l'ordinateur de ce bot » | peu | S |
| Onglets · réveil d'un onglet « jeté » | Rouvrir un onglet que Chrome a endormi | Rien | **MANQUE.** Tout (rare dans l'ordinateur du bot) | non | S |
| Réseau · `network har start/stop` | Enregistrer tout le trafic d'une page dans un fichier | `browser_network` liste les requêtes (`agent/tools-elements.ts`) | **MANQUE.** Pas d'export HAR (base du skill `derive-client`) | non | M |
| Réglages · `set geo/offline/headers/credentials` | Position, hors-ligne, en-têtes, identifiant HTTP simple | Rien (grep `setGeolocationOverride`, `Fetch.continueWithAuth` : rien) | **MANQUE.** Tout ; l'identifiant HTTP simple (sites protégés par une fenêtre de mot de passe du navigateur) serait le plus utile | peu | S |
| Réglages · `set media dark/light` | Voir une page en mode sombre | Rien (grep `setEmulatedMedia` : rien) | **MANQUE.** Tout | peu | S |
| Intégration · `webmcp list/invoke` | Utiliser les actions qu'un site déclare pour les agents | Rien en natif | **MANQUE.** Tout (voir « Doutes ») | non | M |
| Bench · `benchmarks/`, `evals/` | Mesurer la réussite des tâches web des bots | Bancs d'essai pour la mémoire, la relecture et l'injection (`server/test/bench-*.test.ts`, `injection-bench.test.ts`) | **MANQUE.** Aucun banc de tâches web | peu | M |

Les 9 lignes dont la colonne « Ce qui manque exactement » commence par **MANQUE** sont des MANQUE ; les 22 autres sont PARTIEL.

## 2. Écarté exprès

Aucune des 62 lignes n'est écartée. Pour mémoire, des éléments voisins de cet audit sont exclus dans `A-FAIRE.md` § 4 :

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| Commande `chat` (passerelle IA Vercel) | « Services payants ou tiers : … passerelle IA Vercel (`chat`) … Payant, ou envoie le contenu à un tiers. » |
| Skill `slack` (Slack par le navigateur) | « L'API officielle est préférable (L162). » |
| Mouvement de souris « humain » (dans la ligne `mouse`) | Marqué NON REPRIS dans l'audit (contournement anti-robot) ; pas de ligne dédiée dans A-FAIRE § 4. Je l'ai laissé dans la ligne PARTIEL. |

## 3. Fait

- `-u` adresses des liens → `screen-elements.ts` (`HREF`, repris d'agent-browser, Apache-2.0)
- Indices pour boutons sans nom → `screen-elements.ts` `hints()` (`HINT_FUNCTION`)
- Référence périmée retrouvée par rôle + nom unique (jamais pour un clic engageant) → `screen-elements.ts` `find_again` / `check_node`
- `snapshot --delta` → `agent/elements.ts` `afterAction` (« What changed »)
- Iframes dans le relevé, y compris d'un autre site → `screen-frames.ts`, test `browser-frames.test.ts`
- `read` Markdown / `llms.txt` / copie `.md` → `agent/webfetchmd.ts`, `web_fetch` (`agent/tools.ts:226`)
- `is visible/enabled/checked` → états dans le relevé (`agent/elements.ts`)
- Clic refusé si l'élément est couvert → `screen-elements.ts` (`document.elementFromPoint`), test `browser-tabs.test.ts`
- `dblclick` → `element_click` `double`
- `hover` → `element_hover` ; focus fait par `element_type`
- `check` / `uncheck` → `element_fill` (cases relues, case engageante laissée à `element_click`)
- `upload` → `element_upload` (accord à chaque fois, `/root/files` seulement)
- `download` + fin de téléchargement → `browser-downloads.ts` (état en cours / terminé), `browser_downloads`, `browser_download`, test `browser-downloads.test.ts`
- `wait --text`, `wait --url`, `wait --load` → `browser_wait` ; attente « calme » après chaque action (`screen-elements.ts` `smart`)
- Onglets (liste, nouveau, changer, fermer) → `browser_tabs`, `browser_tab`, `browser_open` `new_tab` (`agent/tools-browser.ts`, `browser-cdp.ts`)
- Références liées à leur onglet → `agent/elements.ts`, `screen-elements.ts` `same_page`
- Dialogues (`alert`, `confirm`, « quitter la page ? ») → veilleur de `browser-cdp.ts`, `browser_dialog`
- Capture annotée → `element_snapshot` `picture` (`browser-history.ts` `op_annotate`)
- `--if-changed` → `agent/screendedup.ts`, test `screen-same.test.ts`
- `network requests` → `browser_network` (en-têtes masqués, `browser-devtools.ts`)
- `console`, `errors` → `browser_console` + contrôle au `page_publish` (`pagecheck-browser.ts`)
- `vitals` → `page_audit` (Lighthouse, `pageaudit.ts`)
- `a11y` → `page_audit` (axe) + compétence `accessibilite-mesuree`
- `auth login` + `--no-navigate` (site vérifié jusqu'au champ, frappe par CDP dans l'onglet vérifié) → `agent/tools-browser.ts` `typeSecret`, `browser-cdp.ts` `op_secret_type`, test `browser-secret-fields.test.ts`
- Liste de domaines (y compris après un clic) → `netpolicy.ts` (politique Chromium `URLBlocklist`), `agent/clickhosts.ts`
- Avertissement « Chromium en retard » → `browserfreshness.ts`, `browsersandbox.ts`, test `browser-sandbox.test.ts`
- Consigne livrée avec les outils (skill `core`) → `agent/prompt.ts:118`
- Tests réels 2 onglets / dialogue / iframe / bouton couvert → `server/test/browser-tabs.test.ts`, `browser-frames.test.ts`, `browser-l75.test.ts`

Points en plus (liste « À faire », écarts, skills) : références stables (ligne DIFFÉRENT, « À faire » n° 5) → `agent/elements.ts` ; nouvel hôte après un clic (n° 10) → `agent/clickhosts.ts` ; skill `dogfood` (« Testeur de site ») → compétence `testeur-de-site` et modèle `server/templates/controle-qualite-pages.md`. Restent ouverts : n° 14 « portée `-s` » (MANQUE, ci-dessus), n° 15 « comparaison » (PARTIEL), n° 17 « rejeu » (PARTIEL).

## 4. Doutes

- WebMCP : `chrome-devtools-mcp` (présent dans l'image) a peut-être des outils WebMCP, sur son propre Chromium sans écran ; je ne l'ai pas lancé et je ne sais pas s'ils sont actifs sans option expérimentale. Je compte donc la ligne comme MANQUE (rien en natif).
- Je n'ai lancé aucun test : les preuves viennent de la lecture du code et des noms de tests.
- « Test du bureau » (`desktest.ts`) : je n'ai pas vérifié s'il couvre le disque ; je n'ai pas trouvé de contrôle du son.
- Le serveur tiers `chrome-devtools-mcp` donne des traces de performance à un bot si le propriétaire l'ajoute ; je ne l'ai pas vérifié en marche.

## Fait depuis ce balayage (29/11/2026)

- Clic droit par référence → `element_right_click` ; défilement gauche/droite d'une zone → `element_scroll` ; glisser par référence → `element_drag` (glisser souris ; le glisser-déposer HTML5 natif n'est pas garanti) ; presse-papiers → `screen_clipboard` ; suite d'actions en un appel → `element_batch` (sans clic engageant) ; captures plus petites → `screen_view` `size: "small"` ; pleine page / un élément → `browser_screenshot` ; PDF d'une page → `browser_pdf` ; « qu'est-ce qui a changé » → `page_version` ; se déconnecter d'un seul site → `browser_signout` ; taille téléphone et mode sombre → `browser_screenshot` `phone` / `dark` (pour une image, remis après). Liens `javascript:` / `data:` / `vbscript:` jamais cliqués. Code : `server/src/browser-extra.ts`, `server/src/agent/tools-browserplus.ts`, `server/src/agent/unsafelink.ts` ; tests réels `server/test/browser-extra.test.ts`, `browser-unsafe-links.test.ts`.
