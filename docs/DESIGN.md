# Règles d'interface de Sklubot

*Ce que l'application web fait déjà, écrit pour qu'on continue pareil. Les personnages ont leur propre document : [DIRECTION-ARTISTIQUE.md](DIRECTION-ARTISTIQUE.md).*

## Principes

1. **Simple par défaut.** Une page montre ce qui sert maintenant ; le reste est replié (« Voir que faire », « Afficher plus », réglages avancés).
2. **Une action principale par carte.** Un seul bouton plein (`btn-accent` ou `btn-primary`), à droite. Les autres choix sont discrets (`btn-ghost`) ou normaux (`btn`), à gauche ou avant lui. Refuser est toujours possible.
3. **Jamais d'impasse.** Chaque arrêt dit pourquoi et propose une suite : « Continuer », « Attendre », « Changer d'IA », « Ouvrir les réglages ». Une erreur dit quoi faire, pas seulement ce qui a raté. Le travail déjà fait n'est jamais jeté.
4. **Expliquer l'irréversible.** Une action qu'on ne peut pas défaire (envoi, paiement, suppression, publication) porte le bandeau rouge « Action irréversible » avec la raison, n'offre jamais « Toujours autoriser », et une suppression se confirme en deux temps (`ConfirmButton`).
5. **Téléphone d'abord, 390 px.** Tout doit tenir sur un écran de 390 px de large sans défilement horizontal : textes qui passent à la ligne (`overflow-wrap: anywhere`), boutons de carte qui s'étirent sous 420 px, barre latérale en tiroir sous 720 px.
6. **Clair et sombre à égalité.** Chaque couleur existe dans les deux thèmes ; on ne livre pas un écran vérifié dans un seul. Le thème suit le système par défaut (`data-theme` sur `<html>`).

## Jetons (`web/src/styles/tokens.css`)

N'écris jamais une couleur en dur dans un composant : prends un jeton. Un nouveau jeton se déclare dans les deux thèmes.

### La DA des compagnons (décembre 2026)

*Demande du propriétaire : « Fais une DA qui va avec mes bots, la couleur de mes bots. » La structure, les composants et les personnages ne changent pas ; seules les couleurs changent, et elles viennent toutes des bots.*

**Pourquoi.** Les bots de Sklubot sont des compagnons en peluche, aux couleurs douces. L'interface est leur maison : elle reprend leurs couleurs, pour que l'outil et les personnages aient l'air d'aller ensemble. Le résultat doit être doux, moelleux et haut de gamme : des fonds chauds plutôt que du blanc clinique, des ombres tièdes, de grands rayons (déjà là), et jamais une grande surface en couleur pleine saturée.

**Les couleurs des bots** (jetons `--bot-*`, identiques dans les deux thèmes ; ton moyen du pelage, relevé dans `web/public/companions/256` et les planches « vives » et « contrastes ») — la source unique de la palette :

| Famille | Jeton | Hex |
|---|---|---|
| Violet | `--bot-violet` | #b46ddb |
| Lilas | `--bot-lilas` | #cb9be4 |
| Rose | `--bot-rose` | #f1829f |
| Corail | `--bot-corail` | #f06f72 |
| Pêche | `--bot-peche` | #f59d83 |
| Orange | `--bot-orange` | #f17322 |
| Jaune | `--bot-jaune` | #f6cd58 |
| Jaune soleil | `--bot-jaune-soleil` | #f7c12c |
| Menthe | `--bot-menthe` | #85d6a5 |
| Émeraude | `--bot-emeraude` | #0f8b4f |
| Turquoise | `--bot-turquoise` | #1cafa8 |
| Bleu ciel | `--bot-bleu-ciel` | #8ab9ea |
| Bleu nuit | `--bot-bleu-nuit` | #1b2f5c |
| Rouge cerise | `--bot-rouge-cerise` | #bc263b |
| Blanc perle (neutre) | `--bot-blanc-perle` | #f2eeea |
| Charbon (neutre) | `--bot-charbon` | #313133 |

**Comment les rôles en découlent.**

- **Neutres** : le thème clair est **blanc perle** (fond #f7f4f0, cartes #fffdfb, texte charbon #1e1c22) ; le thème sombre est **charbon** (fond #121115, cartes #1a191d, texte blanc perle #f5f1ec). Les gris sont tous légèrement chauds (une pointe de violet), jamais bleutés.
- **Encre et action** : **charbon** (refonte, lot A — décision du propriétaire, décembre 2026 : le bleu nuit n’est plus la couleur principale, voir ci-dessous). `--ink` et `--accent` (bouton principal, bouton d’accent, envoyer, interrupteur, pilule de la navigation, mes messages, toast) = charbon #1d1a22, texte ivoire #fffdfb, en clair, survol #3a3342 ; **blanc perle** #f2eeea avec un texte charbon en sombre (survol ivoire). `--ink-accent` : l’icône de la ligne active, lilas #cb9be4 sur la pilule charbon (clair), violet #8a48b4 sur la pilule blanc perle (sombre). `--brand` = #4a3f57 en clair (gris violacé de la page d’accueil publique, surtitres et marqueurs), #ddd3e6 en sombre ; `--accent-soft` / `--brand-soft` #ece8ee (clair), #2a2530 (sombre). `--focus` = violet #8a48b4 (clair), lilas #cb9be4 (sombre) : l’anneau reste distinct de l’encre charbon.
- **États** : `--ok` émeraude (menthe en sombre) ; `--warn` jaune soleil (un ocre #7a5600 pour le texte en clair) ; `--danger` rouge cerise (rose cerise #f48b9b en sombre) ; `--info` turquoise ; `--signature` (non lu, nouveau) émeraude / menthe ; `--sun` jaune soleil pour la pépite ; `--highlight` **violet** pour ce qu'on met en avant (jamais un état).
- **Graphiques** : `--viz-1` … `--viz-8`, les compagnons dans l'ordre (bleu nuit, turquoise, violet, orange, émeraude, rose, jaune soleil, bleu ciel ; teintes plus claires en sombre). `ChatChart.css` les lit.
- **Halo et ombres** : `--halo` (lilas) et `--halo-2` (bleu ciel) pour la lumière d'ambiance ; ombres `--shadow-*` et `--e-*` en charbon tiède (rgba(43, 33, 48, …)), jamais en noir pur.
- **La discussion d'un bot compagnon prend l'accent de son compagnon** (`companionAccent()`, `web/src/lib/colors.ts`, classe `.bot-accent`) : sa couleur (`COMPANION_TINT` = les `--bot-*`), rendue lisible (4,5:1) sur les fonds des deux thèmes ; un test vérifie que ces fonds sont ceux de `tokens.css`.
- Mobile : `mobile/src/theme/index.ts` reprend les mêmes valeurs ; le serveur (`server/src/botthemes.ts`, thèmes proposés par les bots) aussi, et un test garde les deux listes identiques.

**À faire / à ne pas faire.**

- ✔ Prendre un jeton (`var(--accent)`, `var(--ok-soft)`, `var(--viz-3)`…). Une couleur écrite en dur doit être une teinte ou une nuance d'une couleur de bot, ou un neutre.
- ✔ Couleurs de bot en **pastille, puce, filet, fond doux, graphique** ; la couleur pleine sur une petite surface seulement (badge, bouton).
- ✔ Une couleur forte par zone ; le texte d'état sur son fond doux ou sur `--surface`.
- ✘ Pas de bleu électrique, de néon, ni de teinte qu'aucun compagnon ne porte (vert citron, cyan, azur, indigo, magenta).
- ✘ Pas de grande surface saturée (un fond de page violet, une carte orange pleine) ; pas de noir pur ni de blanc pur pour les grandes surfaces.
- ✘ Ne pas abaisser un seuil de contraste pour garder une couleur : on fonce (clair) ou on éclaircit (sombre) la couleur.

**Le contrôle.** `npm run check:palette -w web` (`web/scripts/check-palette.mjs`) lit les `--bot-*` de `tokens.css`, puis chaque couleur écrite dans une feuille de style de `web/src` : il échoue sur une couleur hors palette (teinte à plus de 14° de toute couleur de bot, ou plus vive que sa famille ne le permet ; les neutres passent) et sur le jeton supprimé `--ember`. Une ligne marquée `/* art: own colours */` (dessin d'un personnage, sélecteur de couleur libre) ou `/* brand: third-party */` (logo d'une autre marque, ex. Google) n'est pas lue. Les personnages gardent leurs propres couleurs et formes (`character.css`, `components/character/`).

**Fonds** — `--bg` (la page), `--surface` (cartes, panneaux, fenêtres), `--surface-2` (lignes surélevées, puces, survol doux), `--surface-3` (onglets, tuiles de logo), `--hover`, `--active` (calques transparents de survol et d'appui), `--scrim` (voile derrière une fenêtre), `--canvas` (scène derrière la connexion, le studio, les installateurs), `--halo` (lumière d'ambiance de la palette, en haut à gauche et derrière les personnages).

**Bordures** — `--border` (séparateurs), `--border-strong` (champs, boutons normaux). Une bordure ne porte jamais seule une information.

**Texte** — `--text` (principal), `--text-2` (secondaire : sous-titres, `.muted`), `--text-3` (indices, heures, textes d'attente). `--on-strong` : texte posé sur une couleur d'état pleine (bouton rouge, pastilles de compte).

**Action et signature** — `--ink` / `--ink-fg` : le bouton principal (encre), le toast, la pilule active de la navigation. `--accent` / `--accent-fg` (charbon #1d1a22 en clair, blanc perle #f2eeea en sombre, depuis le lot A) : la couleur d'action (bouton d'accent, envoyer, interrupteur allumé, icône active) ; `--accent-hover` au survol, `--accent-soft` son fond doux. `--brand` / `--brand-soft` : le bleu pour du texte et des icônes (surtitres, liens, marqueurs). `--highlight` / `--highlight-soft` (violet) : ce qu'on met en avant. `--signature` / `--signature-fg` (émeraude, menthe en sombre) : non lu, nouveau, épinglé, flèche active. `--sun` / `--sun-fg` / `--sun-soft` (jaune soleil) : **toujours un fond** avec du texte encre (badge « Nouveau », pépite), jamais du texte sur fond clair. `--pepite` : l'étincelle de la pépite.

**États** — chaque état a une couleur et son fond doux : `--danger` / `--danger-soft` (rouge cerise, erreurs seulement), `--warn` / `--warn-soft` (jaune soleil : ocre #7a5600 en clair pour le texte), `--ok` / `--ok-soft`, `--info` / `--info-soft`. Le texte d'état se pose sur son fond doux ou sur `--surface`. `--focus` : l'anneau de focus.

**Profondeur** — `--e-1` (surface : contour 1 px + liseré clair en haut), `--e-2` (ce qui flotte : zone de saisie, menus), `--e-3` (fenêtres, ⌘K). En sombre, la profondeur vient de la clarté des surfaces et d'un liseré blanc 5 %. `--glass` (+ `backdrop-filter: blur(14px)`) **seulement** sur ce qui flotte : en-tête du téléphone, en-tête défilé, ⌘K, puces d'état de l'accueil ; jamais sur un panneau fixe. Les ombres `--shadow-sm/md/lg` restent ; `--shadow-sm` est la levée douce et tiède des cartes (un filet + un halo large et pâle, brun tiède en clair : les tuiles « bento » des planches DA), posée aussi par `signature.css` sur les cartes qui n'en avaient pas (Aujourd'hui, annonces, catalogue).

**Rayons** — `--r-sm` 6 px (petits éléments), `--r-md` 10 px (boutons, champs, encadrés), `--r-lg` 20 px (cartes, panneaux : plus moelleux, comme les tuiles des planches DA), `--r-xl` 24 px (fenêtres, zone de saisie), `--r-pill` (puces et badges).

**Polices** (auto-hébergées dans `web/public/fonts`, `web/src/styles/fonts.css`, toutes sous licence SIL OFL 1.1) — `--font` : **Inter** (interface et texte) ; `--font-display` / `--display` : **Bricolage Grotesque** (titres de page, grands chiffres, nom du bot, pages publiques) ; `--mono` : **JetBrains Mono** (code, commandes, noms bruts de modèles).

**Tailles de texte** — `--fs-display` 28/34 · `--fs-title` 24/28 (titres de page, en `--font-display`) · `--fs-heading` 15/21 (titres de carte et de fenêtre) · `--fs-body` 14/21 · `--fs-bot` 14,5/24 (texte des bots) · `--fs-ui` 13,5/19 (boutons, listes, onglets) · `--fs-meta` 12,5/17 (heures, indices). **12,5 px est le plancher** de ce qui se lit ; seules les petites capitales de section (11,5 px, +0,07 em) et les pastilles de nombre descendent en dessous. Graisse : 520 (navigation), 550 (boutons, libellés), 600–650 (titres), 700 (titres de page d'accueil).

**Espacements** — `--sp-1` à `--sp-10` : 4, 6, 8, 10, 12, 14, 16, 20, 24, 32 px. 8 px entre boutons, 10 px entre les blocs d'une carte, 14 px de marge intérieure de carte (12 px sous 420 px).

**Mouvement** — `--dur-fast` 120 ms (survol, couleur), `--dur-base` 160 ms (menus, onglets), `--dur-slow` 220 ms (tiroir, panneau, feuille), `--ease-out` (le « ressort doux » `cubic-bezier(0.16, 1, 0.3, 1)`). Sous `prefers-reduced-motion: reduce`, les trois durées passent à 0.

**Détails signature** (`web/src/styles/signature.css`, chargé en dernier) — la ligne active de la navigation est une pilule d'encre charbon, son icône lilas (`--ink-accent`) ; les compteurs non lus sont émeraude / menthe, « attend ta réponse » en jaune doux ; mes messages dans une bulle d'encre (charbon), les réponses des bots **sans bulle** (14,5/24, un filet à gauche) ; la zone de saisie flotte (`--e-2`) cernée d'encre, un anneau bleu quand on écrit ; la pépite est une carte jaune doux avec la lueur du soleil ; les onglets sont soulignés de bleu ; le verre (`--glass` + flou 14 px) seulement sur ce qui flotte (⌘K, recherche). Aucun texte lu sous 12,5 px (11,5 px pour les chiffres des pastilles).

**Dégradé de la phrase d'accroche** — `--grad-tagline` (tokens.css) : bleu ciel → lilas → rose → pêche → jaune, en `var(--bot-*)`. Il peint le « qui travaille pour toi. » et la phrase sous le titre de l'accueil (`.ln-sub`, launch.css), toujours sur le fond charbon du héros (chaque couleur ≥ 7:1), avec une couleur pleine en repli (`@supports background-clip: text`) ; rien ne bouge. Sur un fond clair, ce dégradé ne se met jamais sur du texte : il devient le fond d'une pilule sous un texte charbon (planche 3).

**Page d'accueil publique** (décembre 2026, DA validée par le propriétaire) — `web/src/components/Landing.tsx` et un module par section dans `web/src/components/landing/`, styles `web/src/styles/lx-base.css`, `lx-sections.css`, `lx-more.css`. Toujours claire, quel que soit le thème de l'appli (ses propres jetons dans `.lx`) : fond perle `#f7f4f0`, cartes ivoire `#fffdfb`, encre **charbon** `#1d1a22` pour les titres et les boutons (jamais le bleu nuit ici), le dégradé multicolore des compagnons (violet → rose → orange → jaune soleil, `--lx-grad`) sur la seconde moitié des titres, titres en Bricolage Grotesque 800 serré. Les compagnons y jouent leurs boucles animées quand elles existent (`companionLoop`, `character/companion.tsx`), leur image fixe sinon ; les vidéos de scènes (`web/public/landing/video`) ne se chargent qu'à l'écran ; tout s'arrête hors écran, onglet caché ou sous `prefers-reduced-motion`. Les chiffres montrés dans les maquettes (fenêtre de l'appli, téléphones, compteurs, avant / après) sont des exemples et le disent. Le nom du produit vient de `web/src/brand.ts` (`{brand}` dans les textes « lx.* »). Logos des modèles IA : `web/public/landing/models`, avec la mention « Les noms et logos des modèles appartiennent à leurs propriétaires respectifs ». La page `/telecharger` (`DownloadPage.tsx`, `web/src/components/download/`, `dlx.css`) reprend la même DA : vidéo de scène en tête, cartes de plateformes colorées avec un compagnon qui fait coucou, étapes d'installation par système, fichiers réels de `GET /api/downloads`.

**Logo** — dégradé **bleu → menthe** (#1d5bff → #3ee6a0, 145°), « S » blanc. Il n'a pas encore suivi la DA des compagnons (question ouverte au propriétaire : le passer en bleu nuit → turquoise, comme sur le téléphone). Les sources sont `web/public/icon.svg` et `icon-maskable.svg` ; les PNG se refont avec `node web/scripts/make-icons.mjs`, ceux de l'appli ordinateur avec `node companion/scripts/make-icons.js`.

### Refonte, lot A (décembre 2026)

Mise en œuvre du dossier `docs/experience/` (voir [MISE-EN-OEUVRE.md](experience/MISE-EN-OEUVRE.md)), avec les décisions du propriétaire qui le remplacent : nom du produit inchangé (`web/src/brand.ts`), les 177 compagnons en peluche restent l’identité des agents, et la direction visuelle est celle de la page d’accueil publique validée.

- **Changement de couleur voulu** : l’encre et l’action passent du bleu nuit #1b2f5c au **charbon** #1d1a22 en clair (blanc perle en sombre). `npm run check:contrast -w web` et `npm run check:palette -w web` passent sans changer leurs attentes : les paires mesurées sont les mêmes, seules les valeurs des jetons ont changé. Le bleu nuit reste une couleur de compagnon et la première couleur des graphiques.
- **Dégradé multicolore** `--grad-accent` (#b46ddb → #f1829f → #f17322 → #e0a400) : un accent seulement — mots mis en valeur d’un titre, célébration (le titre d’Accueil quand rien n’attend). Classe `.grad-text`, avec la couleur d’encre en repli et en contraste forcé. Jamais un état, jamais un bouton.
- **Échelles partagées** : typographie des destinations `--fs-h1` (26/30), `--fs-h2` (18/23), `--fs-h3` (15,5/20), `--fw-display` 750, `--tracking-tight` −0,02 em, titres en Bricolage Grotesque (`--font-display`) ; espacements `--sp-1` … `--sp-12` et la gouttière `--gutter` (16 px téléphone, 24 px tablette, 32 px grand écran) ; rayons `--r-card` 18 px ; ombre `--shadow-card` (la carte douce de l’accueil public) ; mouvement `--dur-enter` 260 ms, ramené à 0 sous `prefers-reduced-motion` comme les autres durées.
- **Primitives** (`base.css`, `destinations.css`) : boutons arrondis 12 px (principal charbon avec un léger relief), champs 12 px avec l’anneau violet, menus 16 px, titres de fenêtre et d’état vide en police d’affichage, **puce d’état** `.status-chip` (un mot et une icône sur son fond doux : `is-ok`, `is-warn`, `is-danger`, `is-info`, neutre — jamais la couleur seule), cartes douces ivoire sur fond perle (`.home-section`, `.team-card`, `.hub-card`), lignes de capacité `.cap-row`.
- **Navigation** : sept destinations (barre latérale repliable ; rail compact sur tablette 721–1 099 px ; barre du bas et feuille « Plus » sur téléphone ≤ 720 px), onglets d’Accueil, `aria-current="page"` sur la destination et l’onglet actifs.

### Refonte, lot B (décembre 2026)

Missions et Créations deviennent de vrais écrans (voir [MISSIONS-CREATIONS.md](experience/MISSIONS-CREATIONS.md) et [MISE-EN-OEUVRE.md](experience/MISE-EN-OEUVRE.md)). Styles : `web/src/components/Work.css`, mêmes jetons que le lot A, propriétés logiques seulement.

- **État opérationnel** : chaque état d’une mission (`à préparer`, `en attente`, `en cours`, `décision requise`, `en pause`, `bloquée`, `arrêtée`, `terminée`, `échec`, `résultat incertain`, `annulée`) a un mot, une icône et un ton (`lib/missionView.ts` `MISSION_STATE`), montrés par `MissionStateChip` (la puce d’état du lot A). Il ne se déduit jamais de l’expression du compagnon : l’avatar dit qui, la puce dit où en est le travail.
- **Cartes de travail** (`.work-card`) : carte ivoire douce, titre en police d’affichage, puis le compagnon responsable, les décisions en attente (ton « attention »), l’échéance (ton « danger » si elle est dépassée), le plafond, la barre d’avancement charbon (seulement si un avancement a été donné, jamais inventé). Une décision en attente entoure la carte d’un filet ambre.
- **Catalogue des créations** (`.creation-card`) : vignette de la version courante quand elle a une image (sinon l’icône du type), type, statut (brouillon, en revue, validée, publiée), numéro de version, mission.
- **Pages d’objet** (`WorkPageHead`, `WorkSection`) : retour à la liste, titre focalisé à l’ouverture, sections en cartes douces ; un conflit (409) s’affiche dans un encadré ambre qui dit ce qui a changé et propose de réappliquer ou d’abandonner.
- **Conversation liée** : une puce de mission dans l’en-tête (bureau) ; sur téléphone, trois onglets Discussion / Travail / Résultat sous l’en-tête, sans barre du bas (la flèche de retour ouvre le tiroir, qui montre alors aussi les sept destinations). L’étiquette courte « Discussions » remplace « Conversations » dans la barre du bas (`dest.phone.conversations`).

### Refonte, lot C (décembre 2026)

L’Atelier des créations et le profil des agents (voir [MISE-EN-OEUVRE.md](experience/MISE-EN-OEUVRE.md), « Lot C »). Styles : `web/src/components/Atelier.css`, `AgentProfile.css`, mêmes jetons, propriétés logiques seulement.

- **Atelier** : carte ivoire en tête de la page d’une création ; onglets segmentés Aperçu / Code / Versions (l’onglet actif en relief, pastille ambre sur « Code » quand un fichier est modifié) ; **puce d’état d’enregistrement** (la puce d’état du lot A : enregistré en vert, non enregistré et hors ligne en ambre, enregistrement en bleu, conflit et échec en rouge, lecture seule neutre — toujours un mot et une icône) ; « Enregistrer une version » n’apparaît qu’avec des modifications. Le conflit reprend l’encadré ambre du lot B ; la version arrivée pendant la modification est un bandeau bleu doux (`--info-soft`).
- **Éditeur de code** : boîte perle bordée, gouttière de numéros sur `--surface-2`, police `--mono` 13/20, sans retour à la ligne, toujours de gauche à droite (même en arabe), anneau de focus sur la boîte. Arbre des fichiers à côté (bureau) ou au-dessus (téléphone), le fichier ouvert marqué d’un filet charbon du côté du début de ligne.
- **Comparaison** : empilée, jamais deux vignettes côte à côte ; lignes ajoutées sur `--ok-soft` avec « + » vert, retirées sur `--danger-soft` avec « − » rouge (et « ajouté » / « retiré » pour les lecteurs d’écran), parties identiques repliées en italique ; bascule Différences / A / B en boutons pressables.
- **Profil d’agent** : le grand compagnon (96 px dans une tuile ivoire de 120 px, 104 px sur téléphone) est la seule grande image de l’application ; les cartes, listes et puces gardent de petites marques (24 à 64 px), vérifiées à 24, 40 et 80 px en clair et en sombre (galerie `&sizes=1`). L’état opérationnel est une puce (mot + icône) à côté du nom ; avec le mouvement réduit, les compagnons s’arrêtent et la puce reste lisible. Sections en cartes douces (920–980 px de large au plus), barre de saut vers chaque section, lignes de capacité `.cap-row` du lot A.

### Refonte, lot D (décembre 2026)

Applications, Connaissances et capacités calculées par le serveur (voir [MISE-EN-OEUVRE.md](experience/MISE-EN-OEUVRE.md), « Lot D »). Styles : `web/src/components/AppsKnowledge.css`, mêmes jetons, propriétés logiques seulement.

- **Cartes d’application et de source** : tuiles perle bordées dans les sections ivoire (`.app-card`), icône de 40 px sur ivoire, nom en titre court, puce d’état du contrat (mot + icône) ; filet ambre quand il faut configurer, rouge quand c’est indisponible ; lignes de détail en `--text-2` avec une petite icône (compte, agents, date).
- **Page d’une application** : en-tête de page de travail (retour, icône, titre, puce et raison), sections Comptes, Autorisations (périmètres en `code`, puces « Lecture seule » / « Peut modifier » en ambre), Agents (puce « Peut s’en servir » / « Pas autorisé »), Accès récents (lignes datées, statut en puce ; « aucun journal n’est tenu » dit en clair).
- **Options du catalogue** : nombres par état en puces, listes repliables (la première ouverte) groupées par destination, nom de l’option, puce et identifiant de la ligne du CSV en petit.
- **Connaissances** : recherche en pilule ivoire ombrée ; sources groupées par sorte ; « Qui lit quoi » est un vrai tableau défilant horizontalement sur téléphone (en-têtes de colonnes et de lignes, chaque cellule un mot et une icône, vert pour toujours, bleu pour sur demande) ; provenance d’une note en bouton discret « Voir le message d’origine » suivi des mots gardés en italique, ou une phrase avec une icône d’information.
- **Agents** : chaque carte ajoute une ligne « Capacités disponibles : n sur m » et, s’il y a lieu, la première puce à régler avec les noms concernés.


- **Cartes** (`.card`, `web/src/components/Cards.tsx`) : en-tête (tuile de logo + titre en 650 + sous-titre `--text-2`), détail éventuel (`.card-detail`, police mono), raison (`.card-reason`), puis `.card-actions` (refus à gauche, action principale à droite). Une fois répondue, la carte garde sa trace en une ligne `.card-outcome` (« Autorisé une fois · fait »), sans boutons. Largeur max 480 px. Chaque type et chaque état sont dans la galerie.
- **Avis** (`.notice`, dans la discussion) : une pilule centrée `info` / `warn` / `error`, avec ses choix dessous (`.notice-actions`, petits boutons). Une fois traité, l'avis ne fait plus que dire (`.notice-done`).
- **Boutons** (`.btn`) : 36 px de haut (30 px en `btn-small`), 44 px sur écran tactile. Variantes : `btn-primary` (encre), `btn-accent`, `btn` (normal), `btn-ghost` (discret), `btn-danger` (rouge plein, rare), `btn-ghost-danger` (retirer). Icône seule : `IconButton` (`.icon-btn`, 32 px) avec toujours un `label` lu par les lecteurs d'écran. Un bouton occupé change de texte (« Enregistrement… ») et se désactive.
- **Badges et puces** : `.chip` (neutre) et ses états `.state-ready`, `.state-working`, `.state-needs_input`, `.state-error` ; `.count-badge` (nombre, `is-attention` en jaune) ; non lu en menthe (`--signature`) ; pastilles `.dot-*`. La couleur n'est jamais seule : un mot ou une icône l'accompagne.
- **États vides** (`Empty` de `ui.tsx`) : une icône ronde, un titre court, une phrase qui dit quoi faire pour remplir la page. Pas de page blanche, pas de « Aucune donnée ».
- **Bandeaux** : `.pause-banner` (bot en pause, avec « Reprendre »), `.surv-banner` (état de la Surveillance), `.callout` (`is-warn`, `is-ok`), `ErrorNote` (erreur avec croix pour fermer). Un bandeau = une phrase en gras + une phrase d'explication + au plus un bouton.
- **Chargement** : `Loading` (petit cercle + texte), jamais un écran vide.

## Écriture

- **Tutoiement**, phrases courtes, voix active : « Reconnecte Gmail », pas « Il est nécessaire de procéder à la reconnexion ».
- **Pas de jargon** : « clé », « connexion », « ordinateur du bot » plutôt que token, OAuth, conteneur. Un terme technique n'apparaît que dans un détail (`code`).
- **Dire ce qui va se passer** sur le bouton : « Autoriser une fois », « Supprimer 3 fichiers », pas « OK ».
- **Deux langues** : chaque texte existe en français et en anglais (`web/src/i18n/fr.ts`, `en.ts`, mêmes clés ; le français d'abord). Les données des bots (titres de cartes, e-mails) ne se traduisent pas.
- Typographie française : espace insécable avant `: ; ? !`, guillemets « », nombres « 5,00 $ ».

## Accessibilité

- **Contraste** : texte ≥ 4,5:1 ; grand texte, icônes et contrôles ≥ 3:1, dans les deux thèmes. `npm run check:contrast -w web` mesure chaque paire texte/fond déclarée dans `web/scripts/check-contrast.mjs` et échoue en dessous (aussi dans la CI). Une nouvelle paire utilisée pour du texte s'ajoute à sa liste `PAIRS`.
- **Focus visible** : `:focus-visible` dessine un anneau `--focus` de 2 px ; ne le retire jamais sans le remplacer.
- **Cibles tactiles ≥ 44 × 44 px** sur écran tactile : le bloc `@media (pointer: coarse)` de `base.css` agrandit les boutons et champs, et donne aux petits contrôles une zone de toucher invisible de 44 px. `web/scripts/touch-targets.test.mjs` (dans `npm test -w web`) échoue si une nouvelle classe de bouton n'y figure pas.
- **Mouvement réduit** : sous `prefers-reduced-motion: reduce`, animations et transitions s'arrêtent (règle globale de `base.css`) ; une animation qui porte une information garde un équivalent fixe.
- Chaque bouton icône a un `aria-label` ; les mises à jour (toast, bandeaux) sont dans une région `role="status"` ; les fenêtres gardent le focus (`useDialogFocus`) et se ferment avec Échap.

## Vérifier un écran

- **Galerie des états** (développement seulement) : `npm run dev -w web`, puis `http://localhost:5173/?dev=gallery`. Les vrais composants avec des données factices : cartes de chaque type dans chaque état, avis, bandeaux, états vides, pages Aujourd'hui, Surveillance et Annonces (`section=announcements` : bandeau de maintenance, panneau de la cloche, page de l'administrateur). Réglages dans l'adresse : `theme=dark`, `frame=390` (cadre de téléphone), `lang=en`, `long=1` (textes très longs), `empty=1` (pages vides), `fail=1` (les boutons échouent), `section=cards&type=approval&status=pending`. Elle n'entre jamais dans la version de production (`npm run check:bundle -w web` le vérifie après le build).
- **La discussion entière** : `?dev=gallery&section=chat` montre la vraie vue de discussion (barre latérale en tiroir, en-tête, fil, zone de saisie) sur une longue conversation : réponses longues, lien de 200 caractères, bloc de code, tableau, avis brut d'un outil, plusieurs « Arrêté. ». Options : `panel=thread` (fil ouvert), `nav=1` (tiroir ouvert), `running=1` (le bot travaille), `long=1` (nom de bot très long). Ajoute `embed=1` pour la page seule, à la taille de la fenêtre.
- **Rien de plus large que l'écran** : `npm run check:responsive -w web` lance son propre serveur Vite et Chromium (Playwright), ouvre les pages de la galerie (discussion, avis, cartes, Aujourd'hui, Surveillance, Annonces) à 360, 390 et 768 px, et échoue si la page défile de côté ou si un élément dépasse du bord droit (sauf dans les boîtes qui défilent seules : code, tableaux, détails de carte). Pas dans `npm test` (il lui faut un navigateur, ~30 s) : lance-le après tout changement de mise en page. Captures avant/après de la v2 : `docs/screenshots/responsive-v2/`.
- **Règle de mise en page** : un élément flex ou grille qui contient du texte libre (message, avis, tableau) prend `min-width: 0` (et une grille `minmax(0, 1fr)`, jamais `1fr` seul) ; sinon son mot le plus long ou son bloc de code impose sa largeur à toute la colonne. Les blocs de code et les tableaux défilent dans leur propre boîte.
- Un rendu ne se déclare pas fini sans avoir été regardé : capture en clair et en sombre, à 390 px et sur grand écran.
- **Taille des fichiers** : `npm run check:size` (dans `npm test`) empêche les gros fichiers de `web/src` et `server/src` de grossir (voir `scripts/file-size-ratchet.test.mjs`). Un nouveau composant va dans un fichier nommé d'après ce qu'il fait. Après avoir découpé un fichier : `npm run check:size:update`, et on commite `scripts/file-size-baseline.json` avec.
