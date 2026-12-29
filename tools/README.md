# Les deux CLI de Sklubot

## D'abord, la vérité sur ton crédit Muse

**Le crédit de ton abonnement Muse personnel ne peut pas être utilisé par ton outil.**
Muse, ton assistant personnel, n'a pas d'API publique : aucun CLI, aucune clé,
aucun moyen officiel pour que Sklubot ou un autre programme appelle « ton Muse d'ici »
ou dépense ton crédit d'abonnement. Ce crédit sert à tes conversations dans
l'application Muse, et à rien d'autre. Il n'existe pas de contournement honnête,
et aucun n'est simulé ici.

Ce qui est réel, ce sont les deux voies ci-dessous, séparées de ton abonnement.

## 1. `sklubot` — ton bot dans le terminal ([sklubot-cli/](sklubot-cli/README.md))

Comme Claude Code et Codex, mais branché sur **ton** Sklubot et **tes** cerveaux :
Qwen local gratuit (0 €), ou les modèles API dont tu as les clés (Claude, Grok, GPT,
Meta…). Installation : `sh tools/sklubot-cli/install.sh`, puis `sklubot connexion`
avec une clé de bot `sk_bot_` créée dans l'application (Réglages du bot → Accès API).
Actions locales (lire/écrire un fichier, commande) toujours avec ton oui :
🟢 lecture · 🟠 écriture/commande, on demande · 🔴 destructeur, « oui » en toutes lettres.

## 2. `muse-cli` — les modèles Muse de Meta ([muse-cli/](muse-cli/README.md))

La **Meta Model API** (dev.meta.ai), l'API publique de Meta qui sert les modèles Muse
(Wonder et Spark), **payée au token avec ta propre clé** `MODEL_API_KEY`, complètement
séparée de ton abonnement Muse personnel. Le même branchement existe dans Sklubot
sous le nom « Muse (Meta) » dans le sélecteur de modèles. Sans clé : aucun appel,
repli gratuit = ton Qwen local.

## Tests

```sh
npm run test:cli   # les tests des deux CLI (simulation, aucun appel payant)
```

Aucune clé réelle n'est dans le code : `MODEL_API_KEY` et la clé `sk_bot_` vivent
uniquement dans tes variables d'environnement ou ta configuration locale (0600).
