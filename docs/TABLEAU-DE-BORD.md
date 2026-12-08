# Tableau de bord tenu par les bots

Les bots peuvent tenir des **cartes** sur ton tableau de bord : un chiffre ou un petit texte qu'on veut voir d'un coup
d'œil (« Ventes du jour : 1 480 € », « 3 devis en attente »). Les cartes apparaissent en haut de **Aujourd'hui**
(section « Tenu par tes bots ») et, en plus petit, dans le **Centre de commandement**. Elles se mettent à jour **en
direct** : quand un bot change une carte, la page ouverte la redessine aussitôt.

À ne pas confondre avec les vues **épinglées** (« Épingler au tableau de bord » sous une vue dessinée dans le chat,
`server/src/dashboardpins.ts`) : là, c'est toi qui épingles ; ici, c'est le bot qui tient sa carte.

## Ce qu'une carte contient

| Champ | Limite | Obligatoire |
|---|---|---|
| titre | 60 caractères | oui |
| valeur principale (chiffre ou texte court, déjà mis en forme : « 1 240 € ») | 60 caractères | oui |
| ligne sous la valeur (par exemple la source et la période) | 160 caractères | non |
| tendance : `up`, `down` ou `flat`, avec un petit libellé (« +12 % vs hier ») | 30 caractères | non |
| petit graphique : `line` ou `bar`, de 2 à 30 nombres, du plus ancien au plus récent | — | non |

La carte montre aussi **le bot qui la tient** et **quand elle a changé**. Au plus **8 cartes par bot** et **24 par
compte**.

## L'outil des bots : `dashboard_card`

- `action: "set"` crée la carte, ou met à jour celle qui a la même **clé** (`key`, par exemple `ventes-du-jour` ; sans
  clé, elle est tirée du titre). Rappeler `set` avec la même clé met à jour : la carte ne se duplique pas.
- `action: "remove"` retire une de ses cartes ; `action: "list"` liste les siennes.

Exemple d'appel :

```json
{ "action": "set", "key": "ventes-du-jour", "title": "Ventes du jour", "value": "1 480 €",
  "note": "Source : boutique, aujourd'hui à 19 h", "trend": { "dir": "up", "label": "+12 % vs hier" },
  "chart": { "kind": "line", "points": [820, 960, 1100, 1480] } }
```

**Garder une carte à jour** : une routine (par exemple chaque soir à 19 h) demande au bot de relever les chiffres et
d'appeler `dashboard_card` avec la même clé. Le bot « Suivi des ventes » du catalogue (`docs/CATALOGUE.md`) arrive avec
cette routine (en pause jusqu'à ce que tu l'allumes) et la compétence « Tenir une carte du tableau de bord ».

## Sécurité

- Un bot n'écrit **que ses propres cartes**, dans **son propre compte** ; un autre compte ne voit ni ne retire rien.
- Chaque champ est vérifié et coupé à sa limite, les caractères de contrôle sont retirés, les nombres doivent être
  finis : sinon l'outil refuse avec une raison que le bot peut corriger.
- L'appli affiche tout **comme du texte** (jamais comme du HTML) ; le petit graphique est notre propre SVG, et les
  lecteurs d'écran lisent sa première et sa dernière valeur.
- Tu peux retirer n'importe quelle carte (croix en haut à droite).

## Où est le code

- Serveur : `server/src/botcards.ts` (table `bot_cards`, vérifications, limites, événement en direct
  `dashboardCards`), `server/src/agent/tools-dashboard.ts` (l'outil), `server/src/botcardtypes.ts` (type partagé),
  routes `GET /api/dashboard/cards` et `DELETE /api/dashboard/cards/:id` dans `server/src/chatplusroutes.ts`.
- Web : `web/src/components/BotCards.tsx` (+ `.css`), `web/src/lib/botcards.ts` (petit magasin rechargé à chaque
  événement), `web/src/lib/sparkline.ts`.
- Tests : `server/test/bot-cards.test.ts`, `web/scripts/bot-cards.test.mjs`.
