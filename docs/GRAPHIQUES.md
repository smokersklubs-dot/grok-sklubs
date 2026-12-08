# Graphiques dans les réponses

Un bot peut glisser un **graphique** dans sa réponse : une courbe, des barres, un camembert (ou un anneau) ou un
**planning** simple (diagramme de Gantt). Il l'écrit comme des **données**, dans un bloc de code dont la langue est
`chart` ; le chat web le dessine. Ailleurs (appli mobile, Telegram, Slack, e-mail), le bloc reste lisible tel quel.

Pour un tableau de bord qui se tient à jour tout seul, voir plutôt `docs/TABLEAU-DE-BORD.md` (outil `dashboard_card`) ;
pour des vues plus riches dans le chat (chiffres clés, tableau, petit formulaire), l'outil `show_view`.

## Le format

Un seul objet JSON par bloc :

````markdown
```chart
{ "type": "bar", "title": "Ventes de la semaine", "x": "Jour", "y": "Ventes (€)", "unit": "€",
  "labels": ["Lun", "Mar", "Mer", "Jeu", "Ven"],
  "series": [{ "name": "Cette semaine", "values": [820, 960, 900, 1100, 1480] },
             { "name": "Semaine dernière", "values": [700, 880, 950, 990, 1200] }],
  "source": "Boutique, 1er au 5 décembre" }
```
````

| Champ | Pour | Règle |
|---|---|---|
| `type` | tous | `line`, `bar`, `pie`, `donut` ou `gantt` |
| `title` | tous | titre du graphique (120 caractères) |
| `labels` | line, bar, pie, donut | 1 à 24 libellés (pie et donut : 8 parts au plus) |
| `series` | line, bar, pie, donut | 1 à 4 séries `{ "name", "values" }`, **un nombre par libellé** ; pie et donut : une seule série. `values` seul vaut une série sans nom |
| `x`, `y` | line, bar | noms des axes |
| `unit` | line, bar, pie, donut | unité affichée après les nombres (€, %, h…) |
| `source` | tous | d'où viennent les chiffres (affiché sous le graphique) |
| `tasks` | gantt | 1 à 20 tâches `{ "name", "start": "AAAA-MM-JJ", "end": "AAAA-MM-JJ", "done": true }` ; le jour de fin est compris ; 3 ans au plus |

Exemple de planning :

````markdown
```chart
{ "type": "gantt", "title": "Lancement de la boutique",
  "tasks": [{ "name": "Maquette", "start": "2026-12-01", "end": "2026-12-05", "done": true },
            { "name": "Photos produits", "start": "2026-12-03", "end": "2026-12-10" },
            { "name": "Mise en ligne", "start": "2026-12-14", "end": "2026-12-14" }] }
```
````

## Ce que fait le chat

- Le graphique est **notre propre SVG** (aucune bibliothèque ajoutée), aux couleurs des compagnons (`--viz-1` … `--viz-8`
  de `tokens.css`, docs/DESIGN.md « La DA des compagnons ») : bleu nuit, turquoise, violet, orange, émeraude, rose, jaune
  soleil, bleu ciel, en clair comme en sombre.
- **Accessible** : une légende avec le titre, le SVG nommé par une phrase qui le résume, les noms des axes, et les mêmes
  chiffres dans un **tableau** (« Voir les données »), lu aussi par les lecteurs d'écran.
- Tient sur un écran de **390 px** : le dessin se met à l'échelle, la légende passe à la ligne, les libellés trop longs
  sont coupés (le texte entier est dans le tableau).
- **Jamais de plantage** : un bloc invalide (JSON cassé, type inconnu, nombre manquant, date impossible, trop de données)
  s'affiche tel qu'il a été écrit, avec une petite note qui dit pourquoi. Un bloc pas encore fermé (réponse en cours
  d'écriture) reste du texte jusqu'à sa fin. Un exemple de bloc placé **dans un autre bloc de code** n'est pas dessiné.
- Tout le texte (titre, libellés) est affiché comme du texte, jamais comme du HTML.

## Ce que savent les bots

Le format est rappelé dans les consignes fixes de chaque bot (`server/src/agent/conversationrules.ts`, bloc
« Method »). La compétence « Expliquer avec un graphique » du catalogue (`docs/CATALOGUE.md`) détaille quand choisir
quelle forme.

## Où est le code

- `web/src/lib/chartspec.ts` : repérer les blocs dans un message, vérifier le JSON, échelles et parts (pur, sans React).
- `web/src/components/ChatChart.tsx` (+ `.css`) : le dessin, la légende, le tableau, l'affichage d'un bloc refusé.
- `web/src/components/Transcript.tsx` : un message qui contient un bloc `chart` est découpé en Markdown et graphiques.
- Tests : `web/scripts/chat-chart.test.mjs` ; galerie : `?dev=gallery&section=chat` (une réponse avec quatre graphiques).
