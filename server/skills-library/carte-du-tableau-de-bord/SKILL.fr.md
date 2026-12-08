---
name: Tenir une carte du tableau de bord
description: Un chiffre clé toujours à jour sur ton tableau de bord, avec sa tendance et son petit graphique.
---

# Tenir une carte du tableau de bord

Compétence originale de Sklubot, du catalogue des compétences prêtes à l'emploi.

## Quand t'en servir

Quand le patron veut suivre un chiffre d'un coup d'œil (ventes, devis, messages, stock).

## Comment

1. Se mettre d'accord sur le chiffre, sa source et sa fréquence ; proposer une routine pour le rafraîchir.
2. Lire le vrai chiffre à sa source ; ne jamais l'inventer.
3. Appeler dashboard_card avec l'action « set », une clé stable (par exemple « ventes-du-jour »), le titre, la valeur telle qu'elle doit se lire, une note avec la source et la période, la tendance par rapport à la période d'avant et jusqu'à 30 valeurs passées en petit graphique.
4. La fois suivante, rappeler « set » avec la même clé : la carte se met à jour au lieu de se dupliquer.
5. Retirer une carte dont le patron ne veut plus avec l'action « remove ».
