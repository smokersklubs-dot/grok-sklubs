# Contrôle hors ligne pour la passation cognitive — 8 décembre 2026

Ce relevé accompagne la [passation à Claude](../../../CLAUDE-START-HERE.md).
Le [résultat brut](offline.json) et sa [provenance](provenance.json) sont conservés sans remplacer les anciens référentiels.

## Source et exécution

- Code source : `63575ce07f8e13acdcb8da230af94e961471172c`, Node.js `24.22.3`.
- Les modifications en cours concernent la documentation ; les fichiers d'exécution suivis par Git sont inchangés.
- Base temporaire neuve, ordonnanceur désactivé, aucune option `--live` et aucune connexion de modèle utilisée.
- La commande `npm run eval` a d'abord échoué avant l'évaluation : le CLI `tsx` tente d'ouvrir un canal IPC interdit
  dans cet environnement (`listen EPERM`). Le même programme hors ligne a été exécuté avec le chargeur Node, qui
  n'a pas besoin de ce canal. Aucune permission n'a été modifiée.

Commande utilisée depuis la racine, avec un chemin de rapport neuf :

```sh
node --import tsx server/eval/run.ts --failures --json <nouveau-chemin-de-rapport>
```

Le code de sortie `0` indique que le programme a fini sa mesure. **Il ne signifie pas que tous les scénarios passent.**

## Résultats

**362 réussites sur 368 scénarios déterministes, soit 98,4 %. Six écarts restent présents.**
Les 104 scénarios avec un vrai bot sont définis mais n'ont pas été exécutés (`live.measured: false`).

| Domaine | Résultat |
|---|---|
| Contexte | 6/6 |
| Mémoire | 82/86 |
| Routage multi-agent | 34/36 |
| Routeur de modèles | 61/61 |
| Sécurité | 71/71 |
| Auto-vérification | 108/108 |

| Langue | Résultat |
|---|---|
| Français | 79/82, 96,3 % |
| Anglais | 38/41, 92,7 % |
| Allemand | 38/38 |
| Espagnol | 39/39 |
| Italien | 35/35 |
| Portugais | 34/34 |
| Chinois | 43/43 |
| Cas sans langue | 56/56 |

L'anglais reste sous la cible existante de 95 % par langue. La moyenne globale ne clôt pas ce critère.

Les écarts sont `MEM-RCL-016`, `MEM-RCL-030`, `MEM-RCL-045`, `MEM-RCL-047`, `MA-KEY-001` et `MA-KEY-003`.
Le JSON conserve pour chacun l'attente et le résultat obtenu. Ces mesures confirment les chiffres du référentiel I02
sur ce code ; elles ne démontrent ni une qualité de raisonnement du modèle ni une mission d'agent réussie.

## Portée

Aucune conversation réelle, aucun modèle réel, aucune comparaison à Grok Bot et aucun déploiement n'ont été exécutés
pour ce relevé. Les douze missions du [contrat comportemental](../../../BEHAVIOR-CONTRACT.md) restent à qualifier.
