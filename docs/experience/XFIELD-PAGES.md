# Pages « Premium Light X-Field »

Chantier pages (décembre 2026) : les pages existantes redessinées au plus près des maquettes du propriétaire (1586 × 992,
captures de bureau), animées et habitées par les compagnons. Depuis la fusion avec `main` (PR #286), la logique et les
données de chaque page sont celles de `main` (indicateurs « — » quand rien n'est connu, historique quotidien des
indicateurs, agenda, compétences installées, aperçu des mémoires, atelier en direct) ; X-Field n'en change que la
présentation. Rien n'est inventé : un chiffre vient du serveur ou s'affiche « — ». Les studios de production (groupe
« Production » de la barre latérale, Workflow, Social, Design et Vidéo) sont ceux de `main`, sans habillage X-Field.

## Ce qui est partagé

| Pièce | Fichier | Rôle |
| --- | --- | --- |
| Fond d'en-tête Higgsfield | `web/src/components/PremiumXField.tsx` (+ `.css`) | `variant="page"` : l'image fixe `web/public/xfield/xfield-{light,dark}-{1200,2400}.webp` en arrière-plan d'un calque absolu (aucun décalage de mise en page, seule la taille et le thème affichés sont téléchargés), puis la boucle Higgsfield de 10 s (`xfield-{light,dark}-loop.{webm,mp4}`) en fondu une fois lancée : muette, en ligne, en pause hors écran ou onglet caché, jamais avec « réduire les animations » ni « Save-Data ». `variant="ambient"` (défaut) garde le dégradé de la PR #130. |
| Page, en-tête, cartes | `web/src/components/XField.tsx`, `web/src/styles/xfield.css` | `XPage` (toute la page défile, l'image derrière), `XHeader` (titre, pastille lavande, chapeau, actions), `XDate`, `XStat` (carte chiffrée, compteur animé, courbe des 7 derniers jours), `XCard` (carte blanche à titre), `XPill`, `XTile`, `X3dIcon` (icônes 3D Higgsfield), `Sparkline`, `Donut`, `XMeter`. |
| Mascottes vivantes | `web/src/components/LiveMascot.tsx`, `web/src/styles/mascot.css` | Le compagnon de l'agent (Character.tsx : boucles animées, réactions au toucher), son humeur selon son vrai état (au travail : balancement ; attend : penché ; erreur : frisson ; pause : désaturé), une bulle avec sa tâche du moment au survol, au focus ou au premier toucher. |
| Mises en page | `web/src/styles/xfield-pages.css` | Accueil, Missions, Agents, Applications, Connaissances, Atelier. |

Couleurs : uniquement les jetons. Les pastels des maquettes sont dans `tokens.css` (`--xf-violet-soft/-ink`,
`--xf-rose-soft`, `--xf-sky-soft/-ink`, clair et sombre) et mesurés par `npm run check:contrast -w web`.
Mouvement : entrée des cartes en cascade, soulèvement au survol ≤ 2 px, barres, anneau et compteurs qui se remplissent,
onglets ; tout s'arrête sous `prefers-reduced-motion`.

## Les pages

- **Accueil** (`HomeView.tsx`, `HomeXField.tsx`) : les onglets de l'Accueil (`HomeTabs`, aussi au-dessus de Décisions),
  4 cartes chiffrées (missions actives et leur écart depuis le dernier jour de l'historique `lib/kpiHistory.ts`, avec sa
  courbe ; décisions, incidents, agents en opération / total ; « — » si inconnu), décisions (chacune ouvre son message
  exact), incidents, « Activité récente » (les créations modifiées en dernier, sinon les résultats du jour ; « Tout voir »
  ouvre d'où viennent les lignes),
  « Vue équipe » (mascottes vivantes), « Capacité des agents » (part en opération), « Actions rapides » (comme main :
  nouvelle mission, créer un agent, Connaissances, Design Studio), puis missions en cours, consommation en détail.
- **Missions** (`MissionsView.tsx`, `MissionsXField.tsx`) : 4 cartes avec la courbe des 7 jours, filtres en pastilles,
  recherche, agent, origine, cartes de mission (barre qui se remplit), « Vue d'ensemble » (anneau), « Charge par agent »,
  « Échéances à venir ». « Agenda » (`AgendaView.tsx`) et « Tableau » restent à un clic.
- **Agents** (`AgentsView.tsx`, `TeamCards.tsx`) : 5 cartes chiffrées, une carte par agent (grand compagnon vivant,
  état, tâche du moment, « Détails » repliés : consommation et capacités du serveur), « Compétences de l'équipe »
  (compétences installées pour au moins un agent, `GET /api/skills-library`, avec leur nombre d'agents).
- **Applications** (`AppsView.tsx`) : 4 cartes chiffrées (applications, agents autorisés, canaux actifs, services),
  applications reliées (compagnons des agents autorisés), appareils et canaux, services de création, « À connecter », « Ce que fait l'application » filtré par état.
- **Connaissances** (`KnowledgeView.tsx`) : recherche, mémoires des agents qui ont des notes sur les vagues Higgsfield,
  dernières notes de la mémoire choisie (« Aperçu », l'agent principal d'abord), une carte par type de source (icône 3D), « Qui lit quoi » avec les compagnons.
- **Atelier** (`CreationPage.tsx` ; `Atelier.tsx` et `AtelierPreview.tsx` de `main`) : l'en-tête Higgsfield avec le
  type, l'état et l'agent, « Partager » (`CreationShare.tsx`), puis l'atelier de `main` (cadre de navigateur, largeurs,
  zoom, édition rapide, page en direct pour le propriétaire) habillé en cartes X-Field par `xfield-pages.css`.

## Comparer aux maquettes

`node web/scripts/shots-xfield.mjs compare <dossier>` photographie les six pages à 1586 × 992 sur les données d'exemple
de la galerie (`&mock=xfield`, `web/src/dev/xfieldFixtures.ts`) ; un script Python (PIL) les pose à côté des maquettes,
en surimpression à 50 % et calcule un score. `node web/scripts/shots-xfield.mjs pages <dossier>` fait les captures à
1440 clair et sombre et 390 clair. Les pages vérifiées par `npm run check:responsive -w web` sont listées dans
`web/scripts/check-responsive.mjs` (`section=app&mock=xfield`, `web/src/dev/GalleryApp.tsx`).
