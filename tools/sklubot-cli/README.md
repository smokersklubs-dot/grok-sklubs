# sklubot-cli — ton bot dans le terminal

## D'abord, la vérité sur ton crédit Muse

**Le crédit de ton abonnement Muse personnel ne peut pas passer dans un CLI.**
Claude Code et Codex peuvent utiliser l'abonnement parce qu'Anthropic et OpenAI
fournissent officiellement ce CLI avec connexion au compte ; Meta ne fournit pas
d'équivalent branché sur ton crédit Muse personnel. Aucun contournement honnête
n'existe, et aucun n'est simulé ici.

À la place : **ton** CLI, branché sur **ton** Sklubot et **tes** cerveaux — Qwen
local gratuit, ou les modèles API dont tu as les clés. Pour les modèles Muse de
Meta payés au token avec ta propre clé, voir [../muse-cli](../muse-cli/README.md).

Comme Claude Code et Codex, mais c'est **ton** CLI, branché sur **ton** Sklubot
et **tes** cerveaux : Qwen local gratuit, ou les modèles API dont tu as les clés.

```
┌────────────┐   clé sk_bot_   ┌────────────┐   cerveau choisi   ┌──────────────────┐
│  Terminal  │ ──────────────► │  Sklubot   │ ─────────────────► │ Qwen local (0 €) │
│  sklubot   │ ◄────────────── │  (ton bot) │ ◄───────────────── │ ou Claude/Grok/… │
└────────────┘    réponses     └────────────┘      réponses      └──────────────────┘
      │
      └─ actions locales (lire/écrire un fichier, commande) : toujours avec ton oui
```

## Installation (sur ton ordinateur, Node 22+)

```sh
sh install.sh        # copie dans ~/.local, crée la commande « sklubot »
sklubot connexion    # adresse de ton Sklubot + clé du bot (invite masquée)
sklubot              # mode interactif, dans le dossier de ton projet
```

La clé se crée dans l'application : **Réglages du bot → Accès API → Nouvelle clé**
(permissions Lire + Écrire, + Tâches si tu veux donner des objectifs).
Elle est révocable à tout moment dans la même page, et stockée chez toi dans
`~/.sklubot-cli/config.json` (mode 0600, toi seul peux le lire) — jamais dans le code.

## Commandes

| Commande | Effet |
|---|---|
| `sklubot` | mode interactif plein terminal |
| `sklubot chat "…"` | une question, une réponse |
| `sklubot reprendre` | reprendre la session de ce dossier |
| `sklubot etat` | connexion, bot, permissions, session |
| `sklubot bots` | tes profils (un par bot) |
| `sklubot tache "…"` | donner un objectif au bot |
| `sklubot messages` | relire la discussion |
| `sklubot pause` / `reprendre-bot` | pause / relance du bot |

Dans le mode interactif : `/aide` `/etat` `/modele` `/reflexion leger|moyen|pousse|maximum`
`/cout` `/bot <nom>` `/projet` `/nouvelle` `/quitter`.

## Travailler dans un projet

- Mets un fichier `SKLUBOT.md` à la racine du projet : c'est la mémoire du projet,
  envoyée au bot au début de chaque session (comme `CLAUDE.md` / `AGENTS.md`).
- Le bot peut demander à lire un fichier, en écrire un, ou lancer une commande.
  **Rien ne s'écrit et aucune commande sensible ne tourne sans ton oui** dans le terminal :
  🟢 vert = lecture, ça passe · 🟠 orange = écriture/commande, on demande ·
  🔴 rouge = destructeur, il faut taper « oui » en toutes lettres.
- Un chemin hors du dossier du projet est toujours refusé.

## Limites honnêtes

- Le cerveau (modèle) se règle dans l'application, pas depuis le terminal :
  une clé d'API de bot ne change aucun réglage, c'est voulu côté Sklubot.
- Pas de vrai streaming mot à mot : l'API attend la réponse entière, le CLI
  affiche le temps d'attente en direct.
- Tokens affichés = estimation locale ; le coût réel est compté dans Sklubot.
