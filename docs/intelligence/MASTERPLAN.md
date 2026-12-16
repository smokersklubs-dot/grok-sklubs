# Masterplan — Sklubot Intelligence Evolution

## But

Atteindre une parité **mesurable** avec Grok Bot et la dépasser sur des usages professionnels précis, sans reconstruire
ce qui marche, sans toucher à l'interface ni aux personnages, et sans jamais présenter comme fonctionnel ce qui ne l'est pas.

## Reprise du 08/12/2026

Commencer par [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md), puis le [contrat de comportement](BEHAVIOR-CONTRACT.md).
Le mandat actuel porte sur la compréhension, le raisonnement, la méthode, l'attitude, la persistance et la vérification
de SKLUBOT. Les travaux d'infrastructure, de serveur et de GPU sont hors de cette reprise. Les documents et mesures
historiques ci-dessous restent des sources datées ; leur présence ne vaut pas validation d'un comportement réel.

### Correspondance des intitulés

| Intitulé historique du projet | Lots de la feuille de route actuelle | Ce qui reste à établir |
|---|---|---|
| I01 — audit et premiers correctifs | I01, puis corrections multilingues I02 | Couverture réelle des chemins API et CLI, critères et preuves |
| I02 — intelligence native Grok | Intégration fournisseur existante, à qualifier dans I03 | Bénéfice réel des capacités Grok ; aucune équivalence avec l'expérience Grok Bot déduite du connecteur |
| I03 — Cognitive Engine Pro / qualification réelle | I03 pour les mesures, puis I04 à I07 pour les améliorations guidées par leurs résultats | Qualité cognitive et comportementale, autonomie et comparaison sur missions communes |

Dans ce dossier, « I02 multilingue » ne signifie donc pas « intelligence native Grok terminée ». La numérotation
de [ROADMAP.md](ROADMAP.md) est conservée pour retrouver les travaux, avec leur intitulé explicite.

## Principes

1. **Mesurer avant de changer.** Chaque lot commence et finit par `npm run eval`. Un chiffre est marqué « mesuré » ou « estimé ».
2. **Améliorer en place.** L'audit identifie du code pour chacune des 14 briques, parfois partiel ([CURRENT-ARCHITECTURE-AUDIT.md](CURRENT-ARCHITECTURE-AUDIT.md)) : on renforce les fichiers existants, on n'ajoute pas de moteur parallèle. Code présent et qualité validée sont deux états distincts.
3. **7 langues partout** (fr, en, es, de, it, pt, zh). Tout détecteur de mots est testé dans les 7.
4. **Sécurité d'abord.** Un raté qui laisse passer (vie privée, secret, faux « fait ») passe avant un raté qui demande trop.
5. **API officielles seulement** (Anthropic, OpenAI, xAI, fournisseurs OpenAI-compatibles, CLI Claude Code et Codex). Licences vérifiées avant toute reprise de code ([RESEARCH-SOURCES.md](RESEARCH-SOURCES.md)).
6. **Rien de technique pour les clients.** Les résultats d'évaluation restent côté propriétaire et développeurs.
7. **Branche dédiée, PR, pas de fusion sans accord.** Déploiement manuel sur Coolify après fusion.

## Les documents

| Document | Rôle |
|---|---|
| [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md) · [BEHAVIOR-CONTRACT.md](BEHAVIOR-CONTRACT.md) | Point d'entrée de la reprise et comportements attendus à vérifier |
| [CURRENT-ARCHITECTURE-AUDIT.md](CURRENT-ARCHITECTURE-AUDIT.md) | Audit initial du 07/12/2026, brique par brique ; ses limites et scores ne sont pas un état courant automatique |
| [BENCHMARKS.md](BENCHMARKS.md) | Référentiel mesuré et méthode |
| [GROK-BOT-PARITY.md](GROK-BOT-PARITY.md) | Inventaire des fonctions et conditions d'une comparaison, encore non mesurée |
| [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md) | Ce qui doit être vrai pour dire « fait » |
| [UAI-UNIVERSAL-USE-CASES.md](UAI-UNIVERSAL-USE-CASES.md) | Registre de qualification universelle à partir de situations humaines (UAI-01, UAI-02 et suivantes) ; améliorer les moteurs communs et mesurer les régressions, sans produit spécifique à un utilisateur |
| [ROADMAP.md](ROADMAP.md) | Lots I01 à I07 |
| [I01-AUDIT.md](I01-AUDIT.md) · [EVALUATION-CENTER.md](EVALUATION-CENTER.md) | Audit statique et banc de 300 cas synthétiques (`scripts/intelligence`, `npm run test:intelligence`) livrés en parallèle par une autre session ; complémentaires du harnais `server/eval` |
| [RESEARCH-SOURCES.md](RESEARCH-SOURCES.md) | Sources, licences |
| [COGNITIVE-ARCHITECTURE.md](COGNITIVE-ARCHITECTURE.md) · [MODEL-ROUTER.md](MODEL-ROUTER.md) · [MEMORY-ARCHITECTURE.md](MEMORY-ARCHITECTURE.md) · [PERSONALITY-ENGINE.md](PERSONALITY-ENGINE.md) · [REALTIME-VOICE.md](REALTIME-VOICE.md) · [MULTI-AGENT-SYSTEM.md](MULTI-AGENT-SYSTEM.md) · [COMPUTER-INTELLIGENCE.md](COMPUTER-INTELLIGENCE.md) · [LEARNING-SYSTEM.md](LEARNING-SYSTEM.md) · [SECURITY.md](SECURITY.md) | Une page par brique : existant, manques, cible |

## Mesures historiques du 07/12/2026 et limites relues le 08/12/2026

- I01 a livré un audit, un harnais et un référentiel hors ligne **233/307 (75,9 %)** ; l'écart principal initial concernait les garde-fous hors français et anglais. Ce résultat porte sur des fonctions déterministes, pas sur l'intelligence d'un modèle.
- I02 multilingue a livré des corrections et 61 cas de contrôle supplémentaires : **362/368 (98,4 %)** dans le [rapport enregistré](../../server/eval/results/i02-2026-12-07.json). Le critère de sortie **≥ 95 % par langue reste non satisfait en anglais : 38/41, soit 92,7 %**. Le lot ne peut pas être déclaré entièrement accepté sur la seule moyenne globale.
- Les 104 scénarios par l'API du bot sont prêts, mais les référentiels enregistrés les marquent **non mesurés**. Le laboratoire de missions et ses contrôles ont progressé depuis : leurs tests simulés et les rapports d'échec ne constituent pas une première mission réelle réussie.
- La comparaison avec Grok Bot reste **non mesurée**. Les prochaines mesures doivent couvrir le [comportement attendu](BEHAVIOR-CONTRACT.md), et pas seulement les détecteurs multilingues.
- La reprise doit consigner le commit, les résultats effectivement relancés et leur portée selon [CLAUDE-START-HERE.md](CLAUDE-START-HERE.md), sans remplacer ces archives historiques ni abaisser les seuils.
