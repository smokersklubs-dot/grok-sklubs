# Balayage ligne par ligne : AUDIT-CHROME-DEVTOOLS-MCP (ChromeDevTools/chrome-devtools-mcp)

Date : 29/11/2026. Lecture seule : aucun code, test ou document existant n'a été modifié. Les tests n'ont pas été relancés. Le code a été lu tel qu'il est aujourd'hui (d'autres personnes le modifient en même temps).

**Résumé.** J'ai relu une par une les **49 lignes** des tableaux de `AUDIT-CHROME-DEVTOOLS-MCP.md` marquées PARTIEL (15) ou MANQUANT (34), en cherchant le code d'aujourd'hui. Résultat : **24 FAIT, 20 PARTIEL, 5 MANQUE, 0 ÉCARTÉ**. Le bug vérifié pendant l'audit (un 2ᵉ `browser_open` lançait un 2ᵉ navigateur) est corrigé, les dialogues ne figent plus rien, et le bot a maintenant des onglets, une attente, des formulaires en un appel, l'envoi de fichier, la console, le réseau (en-têtes masqués), Lighthouse et axe (`page_audit`), une liste de sites interdits et des réponses en texte. Un point change beaucoup de lignes : **`chrome-devtools-mcp` 1.14 est installé dans l'image du bot** et peut être ajouté comme « outil local » (télémétrie coupée, outils qui agissent demandés à chaque fois, `thirdpartymcp.ts`). Ses outils avancés (traces de performance, points de journal, problèmes DevTools, émulation) existent donc **en option**, sur un Chromium séparé sans écran, mais pas en natif : je les compte PARTIEL. J'ai aussi relu la liste « À faire » (18 points) et les verdicts des 8 skills.

## 1. Ce qui manque encore

| Repère dans l'audit | Ce que c'est (mots simples) | Ce qui existe déjà | Ce qui manque exactement | Utile pour un non-développeur ? | Taille |
|---|---|---|---|---|---|
| Entrée · `drag` uid → uid | Glisser un élément sur un autre | `screen_drag` en pixels (`agent/tools.ts:187`) | Glisser par référence ; glisser-déposer HTML5 fiable | peu | M |
| Entrée · `type_text` + Tab / Échap | Finir une saisie par Tab ou Échap | `element_type` `submit` (Entrée seulement) ; `screen_key` à part | Tab / Échap en fin de saisie dans le même appel (« À faire » n° 9, fait en partie) | non | S |
| Navigation · back / forward / reload | Page précédente, suivante, recharger | `browser_back` (retour et avance, `agent/tools-elements.ts`) | Pas d'outil « recharger » (ni « sans cache ») ; il faut rouvrir l'adresse | peu | S |
| Navigation · `file:`, `javascript:`, `data:` | Refuser les adresses dangereuses | `browser_open` refuse tout sauf http(s) (`agent/tools-elements.ts` `openInWords`) ; liste de sites (`netpolicy.ts`) | Un lien `javascript:` dans la page reste cliquable (rien trouvé côté clic) | non | S |
| Lecture · `take_snapshot` arbre complet | Une vue « titre > paragraphe > bouton » | `element_snapshot` (contrôles + titres), « nouveau texte » après action (`agent/elements.ts`), `page_read` | Pas d'arbre unique avec textes et contrôles mêlés | peu | M |
| Lecture · résultat dans un fichier | Mettre un long résultat dans un fichier | `spillIfLong` pour `page_read` et `web_fetch` (`agent/tools.ts:212`) | Pas pour `element_snapshot` ni pour les captures | non | S |
| Lecture · capture d'un **élément** | Photo d'un graphique ou d'un reçu seul | « Capture » d'un élément de **tes** pages publiées, côté propriétaire (`pageextras.ts`) | Le bot ne peut pas photographier un seul élément d'un site (« À faire » n° 13) | oui | S |
| Lecture · capture **pleine page** | Photo d'une longue page | « Capture » pleine page de tes pages (`pageextras.ts`) ; `page_contact_sheet` = premier écran (`contactsheet.ts`) | Pas de capture pleine page d'un site quelconque par le bot (« À faire » n° 13) | oui | S |
| Lecture · format / qualité / largeur max | Images plus petites pour le modèle | JPEG qualité 70 de tout l'écran (`linux.ts:621`) ; image identique non renvoyée (`agent/screendedup.ts`) ; 960 px pour les démonstrations | Pas de réduction des captures envoyées au modèle, pas de réglage | peu | S |
| Lecture · `get_css_styles` | Les styles d'un élément précis | `design_reference_layout` : mesures de mise en page (`agent/tools.ts:149`) | Styles calculés d'un élément choisi par référence | non | M |
| Débogage · message de console avec pile | Où une erreur JavaScript est née | `browser_console` donne le fichier et la ligne du 1ᵉʳ appel (`browser-cdp.ts:468-473`) | Pas la pile d'appels complète | non | S |
| Débogage · `set_logpoints` | Points de journal dans le code d'une page | Seulement par l'outil local `chrome-devtools-mcp` (outil engageant, carte à chaque fois, `thirdpartymcp.ts`) | Rien en natif sur le navigateur du bot | non | M |
| Débogage · « issues » DevTools | Problèmes cookies SameSite, CSP… | Seulement par l'outil local `chrome-devtools-mcp` | Rien en natif | non | M |
| Débogage · `screencast` vidéo | Vidéo d'une page | `video_frames`, `listen_screen` (`media.ts`) ; images de démonstration | Pas de vidéo MP4 d'une page à la demande du bot | peu | M |
| Performance · `performance_start/stop_trace` | Mesurer la vitesse d'une page | `page_audit` (Lighthouse : LCP, CLS, TBT, `pageaudit.ts`) ; traces par l'outil local `chrome-devtools-mcp` | Pas d'outil natif de trace | peu | M |
| Performance · `performance_analyze_insight` | Explication lisible d'une trace | Résumé Lighthouse de `page_audit` | Pas d'analyse « LCPBreakdown » en natif (seulement par l'outil local) ; pas de skill `debug-optimize-lcp` adapté | peu | M |
| Émulation · `emulate` | Voir en mode sombre, réseau lent, téléphone… | Largeurs téléphone / tablette / ordinateur (`page_contact_sheet`), `page_audit` à taille téléphone ; `emulate` par l'outil local (engageant) | Pas de mode sombre, réseau lent, CPU lent, position en natif (« À faire » n° 15) | peu | M |
| Émulation · `resize_page` | Changer la taille de la page | Onglet temporaire à plusieurs largeurs (`browser-cdp.ts` `op_sheet`) | L'onglet de travail du bot garde la taille fixe de l'écran | non | S |
| Connexion · `--autoConnect` au Chrome de l'utilisateur | Lire les pages du Chrome de l'utilisateur | Sur Mac/Windows, contrôles des applis par l'accessibilité (`my_ui_tree`, `companion/src/main/capabilities/accessibility.js`) ; sinon pixels | Pas d'accès au DOM des pages du Chrome de l'utilisateur | peu | L |
| CLI · `chrome-devtools` + démon | Scripts de navigation dans le terminal du bot | Le paquet 1.14.0 est dans l'image (`docker/desktop/web-tools/package-lock.json` déclare le programme `chrome-devtools`) | Aucune consigne ni skill (`chrome-devtools-cli`) pour s'en servir ; et l'utiliser contre le navigateur du bot passerait à côté des accords (voir l'audit) | non | S |
| Navigation · `--backgroundNewPages` | Ouvrir un onglet sans gêner l'humain qui a la main | Actions refusées pendant que l'utilisateur conduit (`agent/tools.ts` `respectDriver`) | **MANQUE.** Pas d'onglet de fond pendant la prise de main | non | S |
| Lecture · `verbose` (tout l'arbre) | Voir tous les nœuds, pas seulement les contrôles | `limit` jusqu'à 300 contrôles | **MANQUE.** Pas de mode « arbre entier » | non | S |
| Extensions · installer / lister / retirer | Bloqueur de pubs ou de bandeaux cookies dans le navigateur du bot | Rien dans le navigateur du bot (l'outil local agit sur son propre Chromium) | **MANQUE.** Tout | peu | M |
| WebMCP · `list/execute_webmcp_tool` | Actions déclarées par un site pour les agents | Rien en natif | **MANQUE.** Tout (voir « Doutes ») | non | M |
| Fiabilité · multiplicateurs de délai | Attendre plus longtemps sur une machine lente | Délais fixes plafonnés (`screen-elements.ts` `smart`) | **MANQUE.** Pas de réglage | non | S |

## 2. Écarté exprès

Aucune des 49 lignes n'est écartée. Éléments voisins exclus dans `A-FAIRE.md` § 4 :

| Élément | Raison (A-FAIRE.md § 4) |
|---|---|
| Skills `memory-leak-debugging` et `inspect-in-devtools` | « Public développeur ; seule une famille « Développeur » optionnelle est gardée (L127). » |
| Statistiques d'usage activées par défaut | « Sklubot n'envoie rien ; à garder. » (coupées : `thirdpartymcp.ts`) |
| Installation de l'outil dans l'image | Décision du propriétaire n° 10 (A-FAIRE § 5) : « DÉCIDÉ (25/11/2026) : tout le lot » — fait, pas exclu. |

## 3. Fait

- `click` par référence + double-clic + attente après le clic → `element_click` (`agent/tools-elements.ts`), `screen-elements.ts` `press` / `smart`
- `fill` (texte, liste, case true/false, radio) et `fill_form` → `element_fill`
- `hover` → `element_hover`
- `upload_file` → `element_upload` (accord à chaque fois)
- `handle_dialog` et dialogue détecté pendant une action → `browser_dialog`, veilleur `browser-cdp.ts`, `DialogOpen` dans `screen-elements.ts` `act`
- Attente de chargement avec délai → `smart` après `browser_open` (`browser-cdp.ts` `op_open`), `browser_wait` `load`
- `list_pages`, `select_page`, `close_page` → `browser_tabs`, `browser_tab` (`agent/tools-browser.ts`, `browser-cdp.ts` `op_tabs` / `op_tab_switch` / `op_tab_close`)
- `wait_for` texte → `browser_wait`
- Iframes → `screen-frames.ts`, test `browser-frames.test.ts`
- `list_console_messages` (3 pages) → `browser_console` (`browser-devtools.ts`)
- `list_network_requests`, `get_network_request`, en-têtes masqués → `browser_network` (`maskHeaders`, `maskUrl`)
- Liste de sites interdits / autorisés → `netpolicy.ts` (politique Chromium `URLBlocklist` / `URLAllowlist`)
- `lighthouse_audit` → `page_audit` (`agent/tools-pageaudit.ts`, `pageaudit.ts`) + compétence `accessibilite-mesuree`
- Avertissement avant d'installer un outil tiers → carte `local_tool_server_add` (commande montrée, `agent/tools.ts:1118-1124`) + télémétrie coupée d'office (`thirdpartymcp.ts`)
- Attente après action → `screen-elements.ts` `smart` (chargement + calme, plafonné) ; pause puis calme du DOM pour les clics à l'écran (A-FAIRE L75)
- Délai borné et message clair quand un dialogue fige la page → `dialogWords` (`browser-cdp.ts`)
- Réponse qui rappelle les onglets et le dialogue en cours → `tabNote` (`browser-cdp.ts`, utilisé dans `agent/elements.ts`)
- Console et réseau gardés sur 3 navigations → `browser-devtools.ts`

Points en plus : bug des deux navigateurs (« À faire » n° 1) → `browser-cdp.ts` `op_open` ouvre un onglet par CDP ; tests réels deux `browser_open` / `alert()` / `target=_blank` / iframe (n° 3 et ligne « Tests ») → `server/test/browser-tabs.test.ts` ; outils d'entrée de `chrome-devtools-mcp` marqués engageants (n° 17) → `thirdpartymcp.ts` ; skill `chrome-devtools` (« relevé plutôt que capture ») → `agent/prompt.ts:118` ; skill `a11y-debugging` → `accessibilite-mesuree`. Restent : n° 9 (Tab / Échap), n° 13 (captures élément / pleine page), n° 15 (émulation mobile / sombre), skills `chrome-devtools-cli` et `debug-optimize-lcp` non adaptés (IDÉE / ADAPTER dans l'audit).

## 4. Doutes

- `chrome-devtools-mcp` : je ne l'ai pas lancé. Je ne sais pas quels outils (WebMCP, extensions, « issues ») sont actifs en 1.14.0 sans option expérimentale. Je compte les lignes concernées PARTIEL quand l'outil est connu par l'audit, MANQUE pour WebMCP et les extensions (dont le but est le navigateur du bot, que l'outil local ne touche pas par défaut).
- Programme `chrome-devtools` : le fichier de verrouillage le déclare, mais je n'ai pas vérifié qu'il est bien dans le `PATH` de l'image.
- Lien `javascript:` cliqué dans une page : je n'ai rien trouvé qui le bloque ; je ne l'ai pas essayé.
- Aucun test lancé : preuves par lecture du code et des noms de tests.

## Fait depuis ce balayage (29/11/2026)

- Lien `javascript:` / `data:` / `vbscript:` dans une page : refusé par `element_click` et `screen_click` (`agent/unsafelink.ts`, test réel `browser-unsafe-links.test.ts`).
- Glisser par référence (`element_drag`), Tab / Échap en fin de saisie (`element_type` `then`), capture d'un élément et pleine page (`browser_screenshot`), capture réduite (`screen_view` `size: "small"`), mode sombre et taille téléphone pour une image (`browser_screenshot` `dark` / `phone`, l'onglet revient à la normale). Test réel `server/test/browser-extra.test.ts`.
