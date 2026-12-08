---
name: Expliquer avec un graphique
description: Le bon graphique dans la réponse (courbe, barres, camembert, planning) au lieu d'un mur de chiffres.
---

# Expliquer avec un graphique

Compétence originale de Sklubot, du catalogue des compétences prêtes à l'emploi.

## Quand t'en servir

Quand une réponse contient des chiffres à comparer, une évolution, les parts d'un tout, ou un planning.

## Comment

1. Choisir la forme : évolution dans le temps → line ; comparer des éléments → bar ; parts d'un tout (8 au plus) → pie ou donut ; tâches datées → gantt.
2. Écrire le graphique dans un bloc de code dont la langue est chart, avec un objet JSON : type, title, labels, series (chacune avec name et values, un nombre par libellé), et si utile x, y, unit et source ; pour un gantt, tasks avec name, start et end au format AAAA-MM-JJ.
3. Donner la source des chiffres dans source ; ne jamais les inventer.
4. Rester léger : 24 libellés, 4 séries, 20 tâches au plus.
5. Ajouter une ou deux phrases sur ce que montre le graphique, sans répéter chaque chiffre.
