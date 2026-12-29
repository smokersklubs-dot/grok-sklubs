# muse-cli — les modèles Muse de Meta dans ton terminal et dans Sklubot

## D'abord, la vérité sur ton crédit Muse

**Le crédit de ton abonnement Muse personnel ne peut pas être utilisé par ton outil.**
Moi, Muse ton assistant personnel, je n'ai pas d'API publique : aucun CLI, aucune clé,
aucun moyen officiel pour que Sklubot (ou un autre programme) appelle « ton Muse d'ici »
ou dépense ton crédit d'abonnement. Ce crédit sert à nos conversations dans l'application,
et à rien d'autre. Il n'existe pas de contournement honnête, et je n'en simule aucun.

Ce qui existe, c'est autre chose : la **Meta Model API** (dev.meta.ai), l'API publique de
Meta qui sert les mêmes modèles Muse (Wonder et Spark), **payée au token avec ta propre
clé**, séparée de ton abonnement. C'est cette voie réelle que ce CLI et le branchement
Sklubot « Muse (Meta) » utilisent. Tu paies seulement ce que ton outil consomme.

## Le schéma

```
Toi / ton bot Sklubot
        │
        ├── muse-cli chat "question"          (terminal)
        └── Sklubot → modèle « Muse (Meta) » (sélecteur de modèles)
        │
        ▼   HTTPS, clé MODEL_API_KEY (jamais dans le code)
Meta Model API — https://api.meta.ai/v1
        │
        ├── muse-wonder-1.0   le plus capable
        └── muse-spark-1.3    rapide, moins cher (défaut du CLI)

Sans clé : aucun appel. Repli gratuit = ton Qwen local
(Sklubot : « Qwen (serveur privé) » · direct : ollama run qwen3:8b).
```

## Créer ta clé (5 minutes, une seule fois)

1. Va sur **https://dev.meta.ai** et connecte-toi avec ton compte Meta développeur.
2. Ouvre le tableau de bord **Model API**, puis l'onglet **API keys**.
3. **Create API key**, donne-lui un nom clair (ex. `sklubot`), copie la clé tout de
   suite : Meta ne la montre qu'une fois. Elle commence par `LLM_`.
4. Si le tableau de bord demande un moyen de paiement, ajoute-le : l'API est payée
   à l'usage, il n'y a pas de forfait gratuit pour générer.
5. Mets la clé dans l'environnement — **jamais dans le code, jamais dans un chat** :

```bash
export MODEL_API_KEY="ta-cle"
```

Pour Sklubot sur ton serveur, c'est la même variable `MODEL_API_KEY` dans son `.env`.
Dès qu'elle est là, « Muse (Meta) » apparaît dans le sélecteur de modèles avec
`muse-wonder-1.0` et `muse-spark-1.3`. Sans elle, le fournisseur reste invisible.
Tu peux aussi coller ta clé dans Réglages → Modèles → fournisseur « Muse (Meta) ».

## Utiliser le CLI

```bash
node tools/muse-cli/muse-cli.mjs etat        # connexion, modèle, clé présente ou non
node tools/muse-cli/muse-cli.mjs modeles     # modèles et prix
node tools/muse-cli/muse-cli.mjs chat "Écris un devis type pour 500 boîtes"
node tools/muse-cli/muse-cli.mjs             # conversation interactive
node tools/muse-cli/muse-cli.mjs chat --modele muse-wonder-1.0 --reflexion pousse "Mission difficile…"
```

Chaque réponse affiche les tokens et le coût estimé. Les erreurs sont en français
(clé refusée, modèle introuvable, quota…) avec quoi faire.

## Combien ça coûte (prix lus le 28 décembre 2026)

Par million de tokens (un token ≈ un petit morceau de mot) :

| Modèle | Entrée | Sortie | Entrée cachée |
|---|---|---|---|
| Muse Wonder (`muse-wonder-1.0`) | 4 $ | 20 $ | 0,20 $ |
| Muse Spark 1.3 (`muse-spark-1.3`) | 1,25 $ | 4,25 $ | 0,15 $ |

En pratique : une question courte avec une réponse d'une page coûte quelques centimes
en Spark, un peu plus en Wonder. Les longues missions d'agent (beaucoup d'étapes et
d'outils) coûtent plus, parce que chaque étape renvoie le contexte. Sklubot compte
déjà ces prix dans ses budgets et ses plafonds de dépense, comme pour les autres modèles.

## Tester sans payer

Les tests tournent contre une fausse API locale, aucun appel réel :

```bash
node --test tools/muse-cli/muse-cli.test.mjs
```

Sources : documentation officielle https://dev.meta.ai/docs/coding-agents (lue le
2026-12-28 : adresse, format OpenAI-compatible, clé `MODEL_API_KEY`, modèles).
