# Balayage ligne par ligne : AUDIT-AGENT-DESKTOP (vercel-labs/agent-desktop)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code a été lu tel qu'il est aujourd'hui (d'autres personnes le modifient en même temps).

**Résumé.** J'ai relu une par une les **43 lignes** des tableaux de `AUDIT-AGENT-DESKTOP.md` marquées PARTIEL (20) ou MANQUANT (23), en cherchant le code d'aujourd'hui. Résultat : **12 FAIT, 22 PARTIEL, 9 MANQUE, 0 ÉCARTÉ**. Le plus important est fait : sur le Mac ou le PC Windows de l'utilisateur, le Relais lit maintenant les contrôles d'une appli par l'accessibilité et le bot agit **par référence**, même en arrière-plan sans bouger la souris (`my_ui_tree`, `my_ui_act`, `companion/src/main/capabilities/accessibility.js`, repris d'agent-desktop, Apache-2.0) ; les raccourcis dangereux sont refusés par le Relais (`guard.js`) ; l'ordinateur Linux du bot a son propre lecteur d'applis (AT-SPI, `app_tree` / `app_act`). Ce qui reste : surtout la **vérification automatique après action** et le **statut « peut-on réessayer »** côté bureau, les fenêtres (fermer, déplacer, identité sûre), les notifications, le presse-papiers, l'attente d'un texte ou d'un élément, et Linux côté utilisateur. J'ai aussi relu la liste « À faire » (10 points), les écarts et les 6 skills.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Observer · `-i`, `--compact`, `--max-depth`, `--skeleton` / `--root` | Explorer une grosse appli par morceaux | `interactiveOnly`, plafonds fixes de nœuds et de profondeur (`accessibility.js` `MAX_NODES`, `MAX_DEPTH`) ; `limit` pour le navigateur | Pas de lecture « squelette puis zone choisie » | peu | M |
| Observer · observation partielle signalée | Dire ce qui n'a pas été lu | « … (more controls not shown: the app is large) » et `complete` (`accessibility.js` `renderSnapshot`) ; « N more » pour le navigateur | On ne sait pas **où** la lecture s'est arrêtée | non | S |
| Observer · capture d'une fenêtre / d'un écran choisi | Photo d'une fenêtre ou du 2ᵉ écran | `my_screen_other` regarde un autre écran (`agent/mycomputerplus.ts`) | Pas de capture d'une seule fenêtre ; pas de vérification que l'image est bien celle de la fenêtre visée | peu | M |
| Observer · rôles normalisés, « Connu / Absent / Inconnu » | Mêmes mots pour les contrôles partout | Rôles communs Mac / Windows (`accessibility.js`, tables d'agent-desktop) ; rôles AT-SPI bruts sur l'ordinateur du bot (`agent/tools-apptree.ts`) | Pas les mêmes rôles sur Linux ; pas de différence entre « absent » et « inconnu » | non | M |
| Agir · double / triple / clic droit par référence | Double-clic ou menu contextuel dans une appli | `press` par référence (`my_ui_act`, `app_act`) ; double et clic droit en pixels (`my_click`, `screen_click`) | Double-clic et clic droit par référence | peu | M |
| Agir · `type` / `set-value` / `clear`, `--stdin` | Remplir un champ sans que le texte se voie dans la liste des processus | `set_value` par référence ; sous Windows le texte passe par l'entrée standard (`accessibility.js` `act`) | Sur Mac le texte passe en argument d'`osascript` (visible un instant dans la liste des processus) ; pas de « vider » à part | non | S |
| Agir · `check` / `uncheck` idempotents, `collapse` | Cocher seulement si ce n'est pas déjà coché | `toggle`, `select`, `expand` (`accessibility.js` `ACTIONS`) ; côté navigateur `element_fill` met l'état voulu | `toggle` inverse sans regarder l'état ; pas de « replier » | peu | S |
| Agir · `focus`, `scroll`, `scroll-to` par référence | Faire défiler jusqu'à un contrôle | `focus` par référence ; `my_scroll` en pixels | Défilement par référence | peu | M |
| Agir · contrôles avant action | Ne pas agir sur un contrôle caché ou qui bouge | Navigateur : refus si désactivé ou couvert (`screen-elements.ts`) ; bureau : même contrôle relu (chemin, rôle, nom) et appli de devant revérifiée (`relay-core.js` `axAct`) | Bureau : pas de test « stable » ni « masqué par une autre fenêtre » | peu | M |
| Agir · vérification après action | Relire l'état pour savoir si ça a marché | Navigateur : saisie, liste et cases relues (« vérifiée », `agent/tools-elements.ts`) | Bureau : le bot est seulement invité à relire (`agent/myui.ts`) ; aucune relecture automatique de la valeur (« À faire » n° 3, côté Relais) | oui | M |
| Agir · `--wait-for` / `--wait-for-gone` | Attendre un effet juste après l'action | Navigateur : `browser_wait` ; bureau : `my_window_wait` (titre de fenêtre) | Bureau : pas d'attente d'un contrôle ou d'un texte | peu | S |
| Agir · `disposition.retry` safe / unsafe | Dire si on peut réessayer sans risque | Navigateur : « envoyé mais non confirmé » et « vérifie avant de recommencer » (`agent/tools-elements.ts` `notDone`) ; actions externes « incertaines » (`agent/executions.ts`) | Bureau (`my_click`, `my_type`, `my_ui_act`) : rien (« À faire » n° 4) | peu | S |
| Agir · codes d'erreur fermés avec remède | Erreurs claires et ce qu'il faut faire | Codes du Relais (`stale_ref`, `password_field`, `blocked_app`, `keep_out`, `foreground_unknown`…) et messages dans `agent/myui.ts` | Les autres erreurs du bureau remontent encore en message brut (`failed`) | non | S |
| Fenêtres · `launch`, `close-app` | Ouvrir et fermer une appli | `my_open` (`desktop.js` `openApp`) | Fermer une appli proprement | peu | S |
| Fenêtres · `list-windows` avec ids sûrs | Viser la bonne fenêtre | `window.list` renvoie un id et un titre (`desktop.js` `listWindows`) ; `my_ui_tree` garde le processus | `my_window_focus` vise toujours par **titre** (`agent/mycomputer.ts:771`, `desktop.js` `focusWindow`) | peu | M |
| Écrans · `list-displays`, agir sur le 2ᵉ écran | Travailler sur le 2ᵉ écran | Nombre d'écrans (`screenInfo`), `my_screen_other` pour regarder | Clics et touches restent sur l'écran principal | peu | M |
| Presse-papiers | Lire / écrire le presse-papiers | `xclip` dans l'ordinateur du bot, par le terminal | Aucun outil ; rien sur l'ordinateur de l'utilisateur (peut contenir des secrets : à décider) | peu | M |
| Attente · `wait --element / --text / --menu…` | Attendre qu'une fenêtre ou un texte apparaisse | `my_window_wait` (titre, 60 s, `agent/mycomputerplus.ts`) | Attendre un contrôle, un texte ou un menu sur le bureau | peu | M |
| Batch | Plusieurs commandes en un appel | Navigateur : `element_fill` (30 champs) | Bureau : rien | non | M |
| Fiabilité · identité de fenêtre (handle + processus) | Ne pas viser une autre fenêtre après fermeture / réouverture | Le processus (`pid`) est gardé avec la lecture et revérifié avant une action (`relay-core.js` `axAct`) | Pas pour `my_window_focus` ni `my_window_wait` (titres seulement) | peu | M |
| Fiabilité · tests sur vraies applis | Tester le Relais sur un vrai Mac / PC | Tests réels Linux du navigateur du bot (`browser-tabs.test.ts`), tests unitaires du Relais (`companion/test/unit/accessibility.test.js`, `guard.test.js`) | Aucun test réel sur Mac ni Windows (les scripts ne tournent que là) | non | M |
| Linux · AT-SPI, X11, Wayland | Arbre d'accessibilité sur un PC Linux | Ordinateur du bot : AT-SPI dans l'image (`docker/desktop/Dockerfile:75-82`, `apptree.ts`) ; PC Linux de l'utilisateur : pixels X11, avertissement Wayland (`companion/src/renderer/app.js`) | Pas d'arbre d'accessibilité sur le PC Linux de l'utilisateur ; Wayland toujours très limité | peu | L |
| Observer · `find` (rôle, nom, texte) | Trouver un contrôle sans tout lire | Rien | **MANQUE.** Tout | peu | M |
| Observer · indicateur « web wrapper » | Ne pas se perdre dans les applis Electron | Rien | **MANQUE.** Tout | non | M |
| Agir · observation après livraison incertaine | Dire « l'appli a planté » | Rien | **MANQUE.** Tout | peu | M |
| Fenêtres · déplacer, redimensionner, réduire, agrandir | Ranger les fenêtres | Rien | **MANQUE.** Tout | peu | M |
| Notifications | Lire un code reçu en notification (avec accord) | Rien | **MANQUE.** Tout | peu | M |
| Attente · appli Electron, 3 lectures identiques | Ne pas croire trop tôt qu'une appli web est prête | Rien | **MANQUE.** Tout | non | S |
| Fiabilité · fenêtre bloquée pour les attentes | L'attente reste sur la fenêtre de départ | Rien | **MANQUE.** Tout | non | S |
| Fiabilité · audit des licences (`deny.toml`) | Vérifier les licences des dépendances | `THIRD_PARTY_NOTICES.md` écrit à la main | **MANQUE.** Aucun contrôle automatique des licences (rien dans `scripts/` ni les `package.json`) | non | S |
| Bench · `benchmarks/` | Mesurer la réussite des tâches de bureau | Bancs d'essai d'autres sujets (`server/test/bench-*.test.ts`) | **MANQUE.** Aucun banc pour le bureau | non | M |

Les 9 lignes dont la colonne « Ce qui manque exactement » commence par **MANQUE** sont des MANQUE ; les 22 autres sont PARTIEL.

## 2. Écarté exprès

Aucune des 43 lignes n'est écartée. Éléments voisins exclus dans `A-FAIRE.md` § 4 :

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| Skill `jev-desktop` (clé `TYPESAFE_API_KEY`) | « Services payants ou tiers : … `jev-desktop` (Typesafe) … Payant, ou envoie le contenu à un tiers. » |
| Bacs à sable de fournisseurs (`providers/`, `sandbox`) | Marqués NON REPRIS / DIFFÉRENT dans l'audit (un ordinateur par bot) ; A-FAIRE § 4 garde les « DIFFÉRENT où Sklubot est plus prudent (… conteneur isolé …) ». |

## 3. Fait

- `snapshot --app` (arbre d'accessibilité, une référence par contrôle) → `my_ui_tree` (`agent/myui.ts`), `companion/src/main/capabilities/accessibility.js`, test `companion/test/unit/accessibility.test.js` ; ordinateur du bot : `app_windows` / `app_tree` (`agent/tools-apptree.ts`, `apptree.ts`)
- `get` / `is` (valeur, état) → valeurs, « désactivé », « focus », cases dans les lignes de `my_ui_tree` et `app_tree`
- `list-surfaces` (boîtes ouvertes) → « Open dialogs » en tête de `my_ui_tree` ; boîte de devant listée d'abord dans `app_tree`
- Sans bouger la souris → `my_ui_act` `background` (`relay-core.js` `axAct`)
- Ambiguïté refusée → navigateur : élément retrouvé seulement si unique (`screen-elements.ts` `check_node`) ; bureau : chemin + rôle + nom revérifiés
- Raccourcis dangereux refusés → `companion/src/main/guard.js` `DANGEROUS_SHORTCUTS`, test `guard.test.js` (« À faire » n° 1)
- Artefact « où le bot a cliqué » → `agent/clicktrail.ts`, `web/src/components/ClickTrail.tsx` ; pointeur du bot chez l'utilisateur (`companion/src/main/bot-pointer.js`)
- `status`, guide des autorisations macOS → carte « Autorisations du système » avec « Ouvrir les réglages » et alerte Wayland (`companion/src/renderer/app.js:50-70`, « À faire » n° 6)
- Bibliothèque C → fait par un autre moyen : scripts JXA (macOS) et PowerShell UI Automation (Windows) dans `accessibility.js`, sans binaire à embarquer
- Résolution stricte des références → `accessibility.js` `resolveRef` (référence liée à sa lecture, `@e8` nu refusé), `app_act` (même appli, même place, même rôle et nom)
- macOS AX API → `accessibility.js` `MAC_TREE` / `MAC_ACT` (System Events)
- Windows UI Automation → `accessibility.js` `WIN_TREE` / `WIN_ACT`

Points en plus : « À faire » n° 2 (intégrer agent-desktop au Relais) → fait (ci-dessus) ; n° 8 (attente d'une fenêtre) → `my_window_wait` ; n° 9 → `agent/clicktrail.ts` ; n° 10 (AT-SPI dans l'image du bot) → `docker/desktop/Dockerfile:75-82`, `app_tree` ; écart n° 3 (`element_type` / `element_select` relus) → `agent/tools-elements.ts`. Restent : n° 3 côté Relais, n° 4, n° 5, n° 7 (en partie). Skill `agent-desktop` (ADAPTER) : la règle « relis après avoir agi » est dans `my_ui_act`, pas dans `my_click` / `my_type` (`agent/mycomputer.ts:657, 707`), et « ne rejoue pas si incertain » n'y est pas.

## 4. Doutes

- Les scripts Mac et Windows ne tournent que sur un vrai Mac / PC : je n'ai pu lire que leur code et les tests de l'analyse (pas d'essai réel).
- Contrôle « masqué » sur le bureau : je n'ai pas trouvé de test de ce genre dans `MAC_ACT` / `WIN_ACT`, mais ces scripts sont denses ; à confirmer.
- Ligne « valeur modifiable jamais utilisée comme identité » (FAIT esprit, hors balayage) : le nom accessible d'un champ peut encore contenir sa valeur sur certains sites ; le correctif récent des champs secrets (`screen-elements.ts`, test `browser-secret-fields.test.ts`) masque les valeurs secrètes mais je n'ai pas vérifié ce cas précis.
- Aucun test lancé : preuves par lecture du code et des noms de tests.

## Fait depuis ce balayage (29/11/2026, Relais 1.10)

- Sur Mac, le texte de `set_value` passe par l'entrée standard d'`osascript` (plus dans la liste des processus).
- Vérification après action : `my_ui_act` relit le contrôle et dit si ça a pris (`took`).
- `disposition.retry` : chaque erreur du Relais porte `retrySafe`, dit au bot en mots.
- `close-app` → `my_app_close` (carte + question sur l'ordinateur) ; fenêtres par id → `my_window_focus`, `my_window_wait` (`id`, `gone`) ; déplacer / redimensionner → `my_window_move` ; clic sur le 2ᵉ écran → `my_click_other` ; presse-papiers de l'ordinateur de l'utilisateur → `my_clipboard` (carte à chaque fois ici et question à chaque fois sur l'ordinateur ; décision « à décider » prise ainsi : demandé chaque fois).
- Nom accessible qui contient la valeur d'un champ secret : remplacé par « (hidden) » côté navigateur du bot (`screen-elements.ts` `ax_name`).
- Code : `companion/src/main/desk-extra.js`, `capabilities/windows-extra.js`, `server/src/agent/mywindows.ts` ; tests `companion/test/unit/desk-extra.test.js`, `server/test/my-windows.test.ts`. Scripts Mac / Windows **non lancés sur une vraie machine**.
