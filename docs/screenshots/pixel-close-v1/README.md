# Pixel Close V1 — comparaison aux maquettes et corrections (15 décembre 2026)

Tâche 24 du plan d'action (nuée E, branche `claude/nuee-e-pixel-close`). Référence normative : les six maquettes du
propriétaire, `docs/product/pixel-close-references/` (1320 × 826). Règle appliquée : le code se rapproche des maquettes,
jamais l'inverse ; couleurs uniquement par tokens existants ; aucune nouvelle fonctionnalité.

Captures réelles de l'application (build web local, serveur local, compte fictif Léa / Juno / Nova / Atlas, clair,
fr-FR, `deviceScaleFactor` 1), même procédé que `scripts/shots-pages.mjs` :

- `avant/` et `apres/` : `<page>-1320.png` (format des maquettes), `<page>-1440.png` et `<page>-390.png` (page entière) ;
- `compare-<page>.png` : à gauche la maquette, à droite l'application (6 pages avec maquette).

Images réduites à 256 couleurs pour le poids du dépôt. Comparaison **visuelle** : les données de test ne sont pas
celles des maquettes (8 agents, missions, incidents), donc `scripts/pixel_close.py` ne peut pas donner une égalité pixel.

## Résultat par page

| Page | Écarts trouvés | Corrigés | Restants |
|---|---|---|---|
| Toutes | Cartes à coins carrés et sans ombre (maquettes : arrondies, ombrées) ; sur téléphone, contenu collé au bord de l'écran. Cause : `--r-card`, `--shadow-card`, `--gutter` jamais définis hors Social Studio | Oui : tokens définis dans `tokens.css` (18 px, ombre `--e-1`, marge 22 px / 12 px sur téléphone) | — |
| 01 Accueil | Dessin (croisement + montagnes) réduit à un coin en haut à droite ; pas de pastilles d'état sur les indicateurs ; « Vue équipe » : pastille verte au lieu de « N agents » à droite ; « Capacité » : pourcentage hors de l'en-tête | Oui : dessin sur le haut de page jusque derrière les indicateurs ; pastilles « Requise », « À traiter », « Opérationnel » (affichées seulement si la donnée le justifie) ; « N agents » et « N % » en pastille | Pastille de tendance « +1 » (pas d'historique : ce serait une nouvelle fonction) ; bloc « Conversations » de la barre latérale (dépend des données) ; texte un peu plus grand que la maquette |
| 02 Applications | Dessin réduit ; libellé sous la valeur (maquette : au-dessus) ; pastilles Gérer / Opérationnels / Disponibles absentes | Oui | Tendance « +1 » (pas d'historique) |
| 03 Connaissances | « Dossier d'équipe (~/team) » cassé sur 3 lignes par la pastille d'état ; dessin réduit | Oui : le nom tient sur une ligne, l'état passe dessous | Collections, Notes, Archives, « Qui lit quoi », « Ajouter et régler » non affichées sans données (comportement existant) |
| 04 Missions | Dessin réduit ; cartes plates ; filtres collés au bord sur téléphone | Oui | Mini-courbes des indicateurs (pas de série historique) ; bouton de réglage des filtres |
| 05 Agents | Dessin réduit ; libellés « Au travail / En pause / En veille » en texte simple (maquette : pastilles colorées) | Oui | Compétences par domaine (aucune compétence dans le compte de test) ; section « Ce que l'équipe peut utiliser » en plus de la maquette |
| 06 Atelier | Dessin réduit ; cartes plates | Oui | Boutons « Partager » / « Enregistrer » de l'en-tête : aucune fonction de partage d'une création n'existe (nouvelle fonctionnalité, hors périmètre) ; aperçu et « Édition rapide » absents sans version (normal) |

Les pages sans maquette normative profitent des tokens corrigés. Décisions, Créations et la création ouverte reçoivent
aussi le dessin pleine largeur.

## Pages sans maquette normative (deuxième passe)

Ces pages ont été comparées aux propositions Claude Design (`docs/product/mockups-claude-design/`), qui reconstruisent les
propositions Higgsfield. Les planches `apres/proposition-<page>.png` montrent la proposition à gauche et l'application
à droite. Ces propositions **n'ont pas été validées** par le propriétaire (leur README : « À valider par le propriétaire
avant tout code »). Je n'ai donc corrigé que les écarts de mise en page par rapport aux six maquettes normatives, et
listé le reste sans le coder.

| Page | Écarts par rapport à la proposition | Corrigé | Non codé (proposition non validée ou donnée) |
|---|---|---|---|
| Créations (liste) | Bouton « Nouvelle création » ; onglets Toutes / Pages / Documents / Visuels au lieu des listes de filtres ; grille de vignettes sur 3 colonnes ; mini-courbes des indicateurs | — | Tout : changement de design ou nouvelle fonction (courbes) |
| Conversations | Pas d'en-tête agent « En ligne · Modèle » ; panneau latéral Activité / Tâches / Bibliothèque déjà présent | — | En-tête agent ; l'alerte « modèle indisponible » vient du compte de test sans modèle |
| Décisions | Onglets de l'Accueil (Synthèse, Décisions…) au-dessus du titre ; cartes de décision avec Autoriser / Refuser ; raccourcis en liste | — | Onglets et mise en page des cartes (aucune décision dans le compte de test) |
| Agenda | Pas de proposition Claude Design ; cohérent avec la DA (en-tête, indicateurs, cartes) | — | — |
| Automatisations | **Titre décalé vers la droite et plus bas que les autres pages** (marge interne de 32 px) ; mini-courbes ; liste « Mes workflows » + aperçu du parcours | Oui : même marge haute et latérale que les pages normatives | Courbes, aperçu du parcours, « Dernières exécutions » |
| Social Studio | **Titre poussé 50 px plus bas que sur les autres pages** (bandeau de 168 px aligné en bas) ; mini-courbes ; panneau « À valider » à côté du calendrier | Oui : titre en haut, même marge que les pages normatives | Courbes ; panneau « À valider » latéral |
| Réglages | Pas de maquette ni de proposition | — | — |

## Thème sombre

Il n'existe aucune maquette sombre : j'ai comparé chaque page en sombre avec la même page en clair
(`sombre/<page>-1320.png` et `-390.png`, toutes les pages). Les compositions, les bandeaux (version sombre du dessin),
les pastilles d'état et les cartes arrondies sont identiques dans les deux thèmes. Le texte reste lisible et rien ne
déborde. Je n'ai trouvé aucun écart propre au thème sombre, donc aucune correction n'était nécessaire. `check:contrast` réussit.

## Limites

- Thème clair : 1320 / 1440 / 390 px ; thème sombre : 1320 / 390 px, comparé au clair faute de maquette sombre.
- Aucune mesure pixel contre les maquettes (données différentes).

## Vérifications exécutées (sur le code de ce lot)

- `npm run typecheck` : réussi (server + web).
- `npm run build` : réussi (web + server).
- `npm run check:palette -w web` : « 163 feuilles de style, 16 couleurs de référence, aucune couleur hors palette ».
- `npm run check:responsive -w web` : « 180 pages × 4 widths: nothing wider than the screen, every end reachable by scrolling ».
- `node --test web/scripts/touch-targets.test.mjs` : 3/3 réussis.
- Tests web des pages touchées (apps-knowledge, destinations, missions-ui, ui-controls, check-contrast, check-palette,
  companion-accent, chat-navigation-reliability, usage-keys-responsive, work-demo-ui, touch-targets, canvix-persistence,
  evaluation-center, settings-recovery, subscription-payments, voice-evaluation-ui) : 91/91 réussis, 0 ignoré.
- `npm run check:size` : 2/2 ; `npm run check:i18n` : 20/20.

Note d'environnement : le Playwright du projet cherche un navigateur absent de ce conteneur ; les contrôles navigateur
ont été lancés avec le Chromium préinstallé (`/opt/pw-browsers/chromium`) via un préchargement local, sans modifier les
scripts. Sans lui, 5 tests échouent et 15 sont ignorés pour « Chromium did not start » — cause d'environnement, pas de code.
La suite complète `npm test -w web` n'a pas été lancée en entier (plus de 10 minutes) : seuls les tests listés ci-dessus.

### Deuxième passe (thème sombre, pages sans maquette) — vérifications

- `npm run typecheck` : 0 erreur ; `npm run build -w web` : réussi ; `npm run check:size` : 2/2.
- `check:palette` : aucune couleur hors palette.
- `check:responsive` : « 180 pages × 4 widths: nothing wider than the screen, every end reachable by scrolling ».
- destinations, native-destinations, touch-targets, check-contrast, check-palette : 27/27 réussis.

## Troisième passe — maquettes Higgsfield + Claude Design, puis code (demande du propriétaire)

Le propriétaire a demandé d'utiliser Higgsfield pour créer les pages manquantes, puis Claude Design pour les mettre
dans l'outil, et de coder le tout.

1. **Higgsfield** : nouvelle maquette `docs/product/mockups-higgsfield/12-reglages.png` (GPT Image 2.6, 1 image ;
   références : maquettes Accueil et Missions du propriétaire + capture de la page actuelle).
2. **Claude Design** (dans Claude, canevas privé « Sklubot — pages sans maquette (V1) ») : Réglages et Agenda
   reconstruits en HTML aux couleurs et polices de Sklubot. Rendus : `docs/product/mockups-claude-design/12-reglages.png`,
   `canvas-12-reglages-09-agenda.png`. Les 5 autres pages avaient déjà leur maquette Higgsfield + Claude Design.
3. **Code** : captures dans `v3/` (1320 clair, 390, 1320 sombre) et planches `v3/proposition-<page>.png`
   (maquette à gauche, application à droite).

| Page | Corrigé selon la maquette | Restant (et pourquoi) |
|---|---|---|
| Réglages | En-tête titre + pastille « Préférences » + sous-titre, recherche à droite ; sections dans une carte (groupes en petites capitales, section active en lavande) ; section ouverte dans une carte ; dessin en haut ; téléphone conservé avec liste déroulante | Barre latérale de l'appli absente : Réglages s'ouvre en plein écran par-dessus l'appli (la changer en page change la navigation) |
| Décisions | Onglets de l'Accueil au-dessus du titre (composant partagé `HomeTabs`) ; raccourcis clavier en liste | Présentation des cartes de décision (avatar à gauche, Autoriser / Refuser empilés) non vérifiable : aucune décision dans le compte de test ; indicateur « traitées cette semaine » (pas de compteur existant) |
| Créations | Bouton « Nouvelle création » relié à `POST /creations` (existant, jamais branché) — testé : création puis ouverture de sa page ; onglets Toutes / Pages / Documents / Visuels ; cartes en vignettes sur 3 colonnes | Filtres détaillés conservés (la proposition n'a que la recherche) |
| Social Studio | Panneau « À valider » à côté du calendrier ; « Valider » ouvre l'onglet de validation (vérification d'empreinte conservée) | — |
| Conversations | Nom de l'agent à gauche de l'en-tête | Statut « En ligne » ; le reste de l'écart vient du compte de test sans modèle |
| Automatisations | Introduction courte ; actions de l'éditeur compactes | La proposition remplace l'éditeur de carte par un aperçu de parcours et une liste « Dernières exécutions » : non fait, l'éditeur réel est conservé |
| Agenda | Déjà conforme (PR #236) ; maquette Claude Design ajoutée | — |
| Toutes | — | Mini-courbes et tendances « +1 » des indicateurs : il faudrait garder un historique des chiffres (nouvelle fonction côté serveur) ; « Partager » dans l'Atelier : aucune fonction de partage d'une création |

### Vérifications de la troisième passe

- `npm run typecheck -w web` : 0 erreur ; `npm run build -w web` : réussi.
- `check:palette` : « 164 feuilles de style, 16 couleurs de référence, aucune couleur hors palette ».
- `check:i18n` : 20/20 ; nouvelles chaînes en fr et en (Réglages : 7 langues).
- Tests web : chat-navigation-reliability, chat-ui, missions-ui, destinations, native-destinations, touch-targets,
  check-contrast, check-palette, apps-knowledge, ui-controls, work-demo-ui, settings-recovery, usage-keys-responsive,
  companion-accent : 89/89 réussis, 0 ignoré.
- Parcours réel « Nouvelle création » (navigateur, 1320 et 390 px) : création enregistrée puis page ouverte.
- `check:responsive` (après la troisième passe) : « 180 pages × 4 widths: nothing wider than the screen, every end reachable by scrolling ».
- `npm run typecheck` (server + web) : 0 erreur ; `npm run build` : réussi ; `check:size` : 2/2.

## Quatrième passe — historique des indicateurs, courbes et tendances

Demande du propriétaire : « ajoute l'historique pour les courbes ».

- **Serveur** (`server/src/kpihistory.ts`, routes `POST/GET /api/kpi-history`) : une valeur par compte, page, indicateur
  et jour (la dernière du jour), lecture des 7 derniers jours, conservation 120 jours, compte connecté uniquement
  (aucun contenu, seulement les nombres déjà affichés). Table créée au premier usage, sans étape de migration (la
  numérotation 52 est réservée à une autre lignée de base, FIN03).
- **Pages** : chaque page enregistre les chiffres qu'elle affiche pour le jour local et trace la courbe des 7 derniers
  jours. Courbes sur Missions, Décisions, Créations, Automatisations, Social Studio et Agenda (là où les maquettes en ont) ;
  tendance « +N / −N » seule sur l'Accueil (Missions actives) et Applications ; rien sur Agents (comme la maquette).
- **Honnêteté** : un jour où la page n'a pas été ouverte reste vide ; une courbe n'apparaît qu'à partir de deux jours
  enregistrés, une tendance qu'avec un jour précédent enregistré. Rien n'est inventé ou reconstruit après coup.
- Captures `v3/courbes-*.png` : jours passés **fictifs** insérés dans la base de test pour montrer le rendu.
- Tests : `server/test/kpi-history.test.ts` 4/4 (enregistrement, trous, isolation entre comptes, valeurs invalides,
  purge, routes) ; `web/scripts/kpi-history.test.mjs` 3/3 (tendance, courbe, jour local) ; tests web des pages 64/64 ;
  typecheck 0 erreur ; palette, i18n 20/20, taille 2/2 réussis.
- Limite : sur un compte réel, les courbes se remplissent à partir d'aujourd'hui, au fil des jours où les pages sont ouvertes.
- `check:responsive` (après la quatrième passe) : « 180 pages × 4 widths: nothing wider than the screen, every end reachable by scrolling ».

## Cinquième passe — jours passés reconstruits à partir des dates enregistrées

Demande du propriétaire : avoir des courbes dès maintenant.

- Reconstruits pour les 6 jours précédents (jamais aujourd'hui, jamais avant la création du compte, jamais par-dessus une
  valeur réellement vue) : **Créations** (nombre de créations, par date de création) et **Missions › Terminées**
  (missions au statut « terminée », par date de fin). Mêmes listes et mêmes droits d'accès que les pages
  (`visibleWorkDates` dans `server/src/missionroutes.ts`), fin de journée à l'heure du navigateur.
- Marqués `rebuilt` dans la base et renvoyés comme tels par `GET /api/kpi-history`.
- **Non reconstruits** (aucun état jour par jour n'existe) : missions en cours, décision requise, arrêtées ; créations
  par statut ; décisions ; publications ; automatisations ; agenda. Ils se remplissent à partir d'aujourd'hui.
- Limite assumée : une mission terminée puis rouverte n'est plus comptée « terminée » les jours passés (on ne connaît
  que son statut actuel).
- Tests : `server/test/kpi-history.test.ts` 5/5 ; tests serveur missions-créations et isolation 31/31.

## Sixième passe — cartes de décision (Décisions)

- Carte selon la maquette Claude Design 08 : agent (avatar + nom) à gauche ; question, « Demandé il y a … » et choix en
  pastilles au milieu ; réponses empilées à droite (Autoriser / Refuser, ou Passer) ; « Ouvrir » vers la discussion.
- Mêmes routes et mêmes règles qu'avant : un brouillon modifiable ou une action irréversible se traite toujours dans la
  discussion ; raccourcis clavier inchangés (listés dans le panneau).
- Corrigé au passage (défaut existant, visible seulement avec beaucoup de décisions) : la rangée de filtres
  Tout / Accords / Questions était écrasée à 6 px de haut quand la liste dépassait l'écran.
- Vérifié dans le navigateur avec 3 décisions de test (données fictives) : répondre « PackPro » retire la carte
  (3 → 2), « Passer » aussi (2 → 1). Captures : `v3/proposition-08-decisions-cartes.png`, `v3/08-decisions-cartes-390.png`.
- Tests : destinations, inbox-keys, native-destinations, touch-targets, contrast, palette 29/29 ; typecheck 0 erreur ;
  i18n 20/20 ; palette sans couleur hors palette.
- `check:responsive` (après la sixième passe) : « 180 pages × 4 widths: nothing wider than the screen, every end reachable by scrolling ».

## Septième passe — état de l'agent dans l'en-tête de Conversations

- La maquette montre « ● En ligne ». L'appli n'a pas de notion d'agent « en ligne » : afficher ce mot en permanence serait
  inventer. À la même place et avec la même pastille, l'en-tête montre l'**état réel** de l'agent, calculé comme sur sa
  fiche (`operationalState`, lib/agentProfile.ts) : Au travail (vert), En attente de toi (orange du jeu de couleurs
  « avertissement »), En erreur (rouge), En veille (gris). « En pause » reste dans la pastille du nom (déjà existante).
- Masqué sous 480 px pour laisser la place au nom. Captures : `v3/07-conversations-etat.png` (clair, sombre, téléphone),
  `v3/proposition-07-conversations.png`.
- Tests : chat-ui, chat-navigation-reliability, touch-targets, contrast, palette, destinations 40/40 ; typecheck 0 erreur ;
  palette sans couleur hors palette ; taille 2/2.

## Huitième passe — Automatisations : aperçu du parcours et dernières exécutions

- **Aperçu du parcours** (au-dessus de la carte de l'éditeur) : les blocs du workflow ouvert lus de gauche à droite à
  partir du déclencheur en suivant les liens, avec leur type (déclencheur, action, validation humaine…), 6 au plus puis « +N ».
- **Dernières exécutions** (colonne de gauche, sous « Mes brouillons ») : les exécutions des workflows du compte (journal
  existant de chaque workflow, `GET /workflow-drafts/:id/runs`), les plus récentes d'abord, avec leur statut et leur heure ;
  un clic ouvre le workflow.
- L'éditeur de carte réel est conservé ; rien n'est exécuté ni inventé pour afficher ces deux blocs.
- Vérifié dans le navigateur : workflow réel créé (déclencheur → traitement des données → rapport), enregistré, exécuté
  (« Réussie »), visible dans les deux blocs après rechargement. Un workflow avec « Validation humaine » ne produit pas
  d'exécution directe (règle existante : il passe par un chantier). Capture : `v3/proposition-10-workflows-apercu.png`.
- Tests : destinations, native-destinations, rich-response-advanced-forms, workflow-observation, touch-targets, contrast,
  palette 35/35 ; typecheck 0 erreur ; palette sans couleur hors palette ; taille 2/2.

## Neuvième passe — « Partager » dans l'Atelier

- Bouton « Partager » à droite du titre d'une création, comme sur la maquette du propriétaire (06-atelier).
- Pas de second système de partage : une création se partage par la **page qu'elle publie**, avec le partage de pages
  existant (`GET/PATCH /api/pages`) — adresse de la page, bouton « Copier l'adresse de la page », « Qui peut l'ouvrir »
  (toute personne avec le lien / moi seulement), lien vers Réglages › Pages partagées pour le reste (liens signés,
  nouvelle adresse).
- Une création sans page publiée : le panneau le dit (seules les pages se partagent par lien pour l'instant ; demander
  à l'agent de la publier, ou récupérer ses fichiers dans Versions). Une page d'un agent partagé avec le compte : seul
  son propriétaire choisit qui peut l'ouvrir.
- Vérifié dans le navigateur (page fictive reliée à la création d'exemple) : adresse affichée, passage à « Moi seulement »
  enregistré côté serveur (`visibility: private`), copie confirmée « Copié » ; téléphone : panneau sous le bouton.
  Captures : `v3/compare-06-atelier-partager.png` (maquette | appli), `v3/06-atelier-partager-390.png`.
- Le bouton « Enregistrer » de la maquette n'est pas ajouté : l'Atelier enregistre déjà chaque modification (« Enregistré »).
- Tests : atelier, destinations, missions-ui, touch-targets, contrast, palette 46/46 ; typecheck 0 erreur ; i18n 20/20 ;
  palette sans couleur hors palette ; taille 2/2.

## Dixième passe — Réglages à côté de la barre latérale

- Sur ordinateur, Réglages s'ouvre à droite de la barre latérale de l'appli (sa position suit la largeur réelle de la
  barre, repliée ou non), comme sur la maquette 12-reglages. Sur téléphone, il reste en plein écran.
- Accessibilité conservée (test `a11y-v1` : rôle « dialog », modale, focus gardé à l'intérieur) : la barre latérale
  visible joue le rôle du fond d'une fenêtre ; un clic dedans ferme Réglages puis fait l'action cliquée ; au clavier,
  Échap ferme Réglages.
- Vérifié dans le navigateur : Réglages commence au bord droit de la barre (262 px à 1320 px de large) ; un clic sur
  « Missions » ferme Réglages et ouvre Missions ; Échap ferme Réglages ; téléphone inchangé. Captures :
  `v3/proposition-12-reglages.png`, `v3/12-reglages-1320.png`, `v3/12-reglages-1320-sombre.png`.
- Tests : a11y-v1, agent-profile, apps-knowledge, destinations, settings-recovery, touch-targets, contrast, palette,
  chat-navigation-reliability 58/58 ; typecheck 0 erreur ; palette ; taille 2/2.
- Avec cette passe, tous les écarts relevés avec les maquettes sont traités.
- `check:responsive` sur le code final (lancé après la dernière modification, commit `aa100d6`) : « 180 pages × 4 widths:
  nothing wider than the screen, every end reachable by scrolling ». Ce résultat couvre les passes six à dix.

## Validation du propriétaire

Les 13 écrans ont été validés visuellement par le propriétaire (« Tout est bon ») sur la page de validation qui montre
les planches maquette | appli du code `aa100d6`. Validation de l'aspect, pas un ordre de fusion ni de déploiement.
