# Pages « Premium Light X-Field »

Chantier pages (décembre 2026) : les pages existantes redessinées au plus près des maquettes du propriétaire (1586 × 992,
captures de bureau), animées et habitées par les compagnons, et la navigation avec le groupe **Production**. Les données
restent celles des lots A à D ([MISE-EN-OEUVRE.md](MISE-EN-OEUVRE.md)) : rien n'est inventé, un chiffre vient du
serveur ou ne s'affiche pas.

## Ce qui est partagé

| Pièce | Fichier | Rôle |
| --- | --- | --- |
| Fond d'en-tête Higgsfield | `web/src/components/PremiumXField.tsx` (+ `.css`) | `variant="page"` : l'image fixe `web/public/xfield/xfield-{light,dark}-{1200,2400}.webp` en arrière-plan d'un calque absolu (aucun décalage de mise en page, seule la taille et le thème affichés sont téléchargés), puis la boucle Higgsfield de 10 s (`xfield-{light,dark}-loop.{webm,mp4}`) en fondu une fois lancée : muette, en ligne, en pause hors écran ou onglet caché, jamais avec « réduire les animations » ni « Save-Data ». `variant="ambient"` (défaut) garde le dégradé de la PR #130. |
| Page, en-tête, cartes | `web/src/components/XField.tsx`, `web/src/styles/xfield.css` | `XPage` (toute la page défile, l'image derrière), `XHeader` (titre, pastille lavande, chapeau, actions), `XDate`, `XStat` (carte chiffrée, compteur animé, courbe des 7 derniers jours), `XCard` (carte blanche à titre), `XPill`, `XTile`, `X3dIcon` (icônes 3D Higgsfield), `Sparkline`, `Donut`, `XMeter`. |
| Mascottes vivantes | `web/src/components/LiveMascot.tsx`, `web/src/styles/mascot.css` | Le compagnon de l'agent (Character.tsx : boucles animées, réactions au toucher), son humeur selon son vrai état (au travail : balancement ; attend : penché ; erreur : frisson ; pause : désaturé), une bulle avec sa tâche du moment au survol, au focus ou au premier toucher. |
| Mises en page | `web/src/styles/xfield-pages.css` | Accueil, Missions, Agents, Applications, Connaissances, Atelier, Production. |

Couleurs : uniquement les jetons. Les pastels des maquettes sont dans `tokens.css` (`--xf-violet-soft/-ink`,
`--xf-rose-soft`, `--xf-sky-soft/-ink`, clair et sombre) et mesurés par `npm run check:contrast -w web`.
Mouvement : entrée des cartes en cascade, soulèvement au survol ≤ 2 px, barres, anneau et compteurs qui se remplissent,
onglets ; tout s'arrête sous `prefers-reduced-motion`.

## Les pages

- **Accueil** (`HomeView.tsx`, `HomeXField.tsx`) : 4 cartes chiffrées (missions actives et « +n » du jour, décisions,
  incidents, agents en opération / total), décisions (chacune ouvre son message exact), incidents, activité récente,
  « Vue équipe » (mascottes vivantes), « Capacité des agents » (part en opération), « Actions rapides » (vraie fenêtre
  ou vraie page), puis missions en cours et créations récentes, consommation en détail.
- **Missions** (`MissionsView.tsx`, `MissionsXField.tsx`) : 4 cartes avec la courbe des 7 jours, filtres en pastilles,
  recherche, agent, origine, cartes de mission (barre qui se remplit), « Vue d'ensemble » (anneau), « Charge par agent »,
  « Échéances à venir ». « Tâches » et « Tableau » restent à un clic.
- **Agents** (`AgentsView.tsx`, `TeamCards.tsx`) : 5 cartes chiffrées, une carte par agent (grand compagnon vivant,
  état, tâche du moment, « Détails » repliés : consommation et capacités du serveur), « Compétences de l'équipe »
  (capacités disponibles pour au moins un agent, avec leur nombre d'agents).
- **Applications** (`AppsView.tsx`) : 4 cartes chiffrées, applications reliées (compagnons des agents autorisés),
  appareils et canaux, services de création, « À connecter », « Ce que fait l'application » filtré par état.
- **Connaissances** (`KnowledgeView.tsx`) : recherche, mémoires des agents sur les vagues Higgsfield, dernières notes
  de l'agent principal, une carte par type de source (icône 3D), « Qui lit quoi » avec les compagnons.
- **Atelier** (`CreationPage.tsx`, `Atelier.tsx`, `AtelierPreview.tsx`, `AtelierXField.tsx`) : « Partager » (copie le
  lien de la création), « Éditer », « Améliorer » (conversation de l'agent responsable), cadre de navigateur (largeurs
  ordinateur / tablette / téléphone, zoom, plein écran), « Édition rapide » d'une page HTML (titre, sous-titre, texte,
  bouton, écrits dans le brouillon comme l'éditeur de code), « Aperçu & actions ».

## Production

`web/src/lib/production.ts` et `web/src/components/ProductionNav.tsx` : sous les sept destinations, un groupe repliable
« Production » avec l'icône 3D de chaque studio ; les mêmes studios en tuiles dans la feuille « Plus » du téléphone.

| Studio | Ouvre |
| --- | --- |
| Automatisations | `?view=workflows` (Workflow Studio, PR #128) |
| Social Studio | `?view=social` (Social Studio, PR #130) |
| Design Studio | `?view=design` : l’écran `web/src/components/design/DesignStudio.tsx` (son propre morceau, chargé à la demande via `designStudioRoute.ts`) dès qu’il est fusionné ; sinon une page « à venir » honnête (`StudioHub.tsx`) qui renvoie vers la charte de marque et l’atelier |
| Vidéo & Motion | la fenêtre `VideoStudio` existante |
| 3D & Jeu | `?view=studio-3d` : « à venir », renvoie vers les pages WebGL vérifiées des créations et les ordinateurs des agents |
| Developer Studio | `?view=developer` : « à venir », renvoie vers l'atelier (code), les ordinateurs des agents et GitHub |

## Comparer aux maquettes

`node web/scripts/shots-xfield.mjs compare <dossier>` photographie les six pages à 1586 × 992 sur les données d'exemple
de la galerie (`&mock=xfield`, `web/src/dev/xfieldFixtures.ts`) ; un script Python (PIL) les pose à côté des maquettes,
en surimpression à 50 % et calcule un score. `node web/scripts/shots-xfield.mjs pages <dossier>` fait les captures à
1440 clair et sombre, 390 clair et 390 arabe.
