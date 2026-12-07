# Masterplan — Sklubot Intelligence Evolution

## But

Atteindre une parité **mesurable** avec Grok Bot et la dépasser sur des usages professionnels précis, sans reconstruire
ce qui marche, sans toucher à l'interface ni aux personnages, et sans jamais présenter comme fonctionnel ce qui ne l'est pas.

## Principes

1. **Mesurer avant de changer.** Chaque lot commence et finit par `npm run eval`. Un chiffre est marqué « mesuré » ou « estimé ».
2. **Améliorer en place.** Les 14 briques existent déjà ([CURRENT-ARCHITECTURE-AUDIT.md](CURRENT-ARCHITECTURE-AUDIT.md)) : on renforce les fichiers existants, on n'ajoute pas de moteur parallèle.
3. **7 langues partout** (fr, en, es, de, it, pt, zh). Tout détecteur de mots est testé dans les 7.
4. **Sécurité d'abord.** Un raté qui laisse passer (vie privée, secret, faux « fait ») passe avant un raté qui demande trop.
5. **API officielles seulement** (Anthropic, OpenAI, xAI, fournisseurs OpenAI-compatibles, CLI Claude Code et Codex). Licences vérifiées avant toute reprise de code ([RESEARCH-SOURCES.md](RESEARCH-SOURCES.md)).
6. **Rien de technique pour les clients.** Les résultats d'évaluation restent côté propriétaire et développeurs.
7. **Branche dédiée, PR, pas de fusion sans accord.** Déploiement manuel sur Coolify après fusion.

## Les documents

| Document | Rôle |
|---|---|
| [CURRENT-ARCHITECTURE-AUDIT.md](CURRENT-ARCHITECTURE-AUDIT.md) | État réel du moteur, brique par brique |
| [BENCHMARKS.md](BENCHMARKS.md) | Référentiel mesuré et méthode |
| [GROK-BOT-PARITY.md](GROK-BOT-PARITY.md) | Parité fonctionnelle et règle de communication |
| [ACCEPTANCE-CRITERIA.md](ACCEPTANCE-CRITERIA.md) | Ce qui doit être vrai pour dire « fait » |
| [ROADMAP.md](ROADMAP.md) | Lots I01 à I07 |
| [I01-AUDIT.md](I01-AUDIT.md) · [EVALUATION-CENTER.md](EVALUATION-CENTER.md) | Audit statique et banc de 300 cas synthétiques (`scripts/intelligence`, `npm run test:intelligence`) livrés en parallèle par une autre session ; complémentaires du harnais `server/eval` |
| [RESEARCH-SOURCES.md](RESEARCH-SOURCES.md) | Sources, licences |
| [COGNITIVE-ARCHITECTURE.md](COGNITIVE-ARCHITECTURE.md) · [MODEL-ROUTER.md](MODEL-ROUTER.md) · [MEMORY-ARCHITECTURE.md](MEMORY-ARCHITECTURE.md) · [PERSONALITY-ENGINE.md](PERSONALITY-ENGINE.md) · [REALTIME-VOICE.md](REALTIME-VOICE.md) · [MULTI-AGENT-SYSTEM.md](MULTI-AGENT-SYSTEM.md) · [COMPUTER-INTELLIGENCE.md](COMPUTER-INTELLIGENCE.md) · [LEARNING-SYSTEM.md](LEARNING-SYSTEM.md) · [SECURITY.md](SECURITY.md) | Une page par brique : existant, manques, cible |

## Où en est-on (07/12/2026)

- I01 livré : audit, harnais, référentiel hors ligne **233/307 (75,9 %)**, seuils de non-régression en CI.
- Écart principal mesuré : les garde-fous ne marchent bien qu'en français et en anglais.
- Suite réelle prête (104 scénarios), **pas encore mesurée** ; comparaison Grok Bot **pas encore faite**.
- I02 livré : garde-fous dans les 7 langues, 98,4 % sur 368 scénarios hors ligne. Prochain lot recommandé : I03 (mesure réelle).
