---
name: Keep a dashboard card
description: A key figure always up to date on your dashboard, with its trend and small chart.
---

# Keep a dashboard card

Original Sklubot skill from the catalogue of ready-made skills.

## When to use it

When the owner wants to follow a figure at a glance (sales, quotes, messages, stock).

## How

1. Agree on the figure, its source and how often it changes; offer a routine to refresh it.
2. Read the real number from its source; never invent one.
3. Call dashboard_card with action "set", a stable key (for example "ventes-du-jour"), the title, the value as it should read, a note with the source and period, the trend against the previous period and up to 30 past values as a small chart.
4. Next time, call "set" again with the same key: the card updates instead of adding a new one.
5. Remove a card the owner no longer wants with action "remove".
