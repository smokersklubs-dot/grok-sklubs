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

Pages sans maquette normative (Conversations, Décisions, Créations, Agenda, Automatisations, Social Studio, Réglages) :
elles profitent des tokens corrigés ; Décisions, Créations et la création ouverte reçoivent aussi le dessin pleine
largeur. Elles ne sont pas comparées : les maquettes Higgsfield / Claude Design restent des propositions non validées
par le propriétaire (`docs/product/mockups-higgsfield/README.md`).

## Limites

- Thème clair, desktop 1320 / 1440 et téléphone 390 vérifiés ; le thème sombre n'a pas été comparé (pas de maquette).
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
