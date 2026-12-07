# Sources et licences

Règle : une idée peut venir de partout ; du **code** ne peut être repris que sous une licence compatible avec la licence
MIT de Sklubot, avec en-tête « Portions adapted from … » dans le fichier et l'avis dans
[`THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md). Une licence non commerciale (PolyForm Noncommercial…) ou non
libre = **idée seulement**, aucun code.

## 1. Documentation officielle des fournisseurs (déjà citée dans le code)

| Fournisseur | Pages | Utilisé pour |
|---|---|---|
| Anthropic | `platform.claude.com/docs/en/api/models/list`, `…/about-claude/pricing` ; SDK `@anthropic-ai/sdk` | Boucle API, prix |
| Claude Code | `code.claude.com/docs/en/cli-reference`, `code.claude.com/docs/en/mcp` | Moteur d'abonnement (`engine.ts`), accès d'équipe MCP |
| OpenAI / Codex | `platform.openai.com/docs/api-reference/chat/create`, `…/embeddings/create`, `…/realtime-server-events`, `developers.openai.com/codex/noninteractive` | Fournisseur compatible, mémoire par le sens, voix temps réel, Codex |
| xAI | `docs.x.ai/developers/rest-api-reference/inference/models`, `docs.x.ai/docs/models` | Fournisseur Grok (`llm/index.ts`) |
| Grok Bot (produit) | `docs.x.ai/grok-bot` (31 pages, inventaire en nos mots : [`docs/cleanroom/04-public-docs.md`](../cleanroom/04-public-docs.md)) | Référence de parité, jamais de code ni de texte |
| MCP | `modelcontextprotocol.io/specification/2025-06-18/…` | Serveurs MCP, annotations d'outils non fiables |
| OpenRouter | `openrouter.ai/docs/api-reference/limits`, guides de routage et modèles gratuits | Modèles gratuits, secours |
| Mistral | `docs.mistral.ai/inference/quickstarts/…` | Embeddings en option |

## 2. Projets open source déjà repris (code, avec avis)

Relevé des en-têtes « Portions adapted from » dans `server/src` (07/12/2026) :

| Projet | Licence | Fichiers |
|---|---|---|
| Fei2411/DS-Bot | Apache-2.0 | 10 (mémoire, invite, boucle, revendications) |
| n8n-io/nod | Apache-2.0 | 4 |
| alibaba/open-code-review | Apache-2.0 | 3 |
| openclaw/openclaw | MIT | 2 |
| mvanhorn/last30days-skill | MIT | 2 |
| Anil-matcha/Open-Generative-AI | MIT | 2 |
| vercel-labs/agent-browser | Apache-2.0 | 1 |
| storytold/craft-anything | MIT ou Apache-2.0 (MIT retenu) | 1 |
| milind-soni/OpenMausBot | Apache-2.0 | 1 |
| affaan-m/ECC, NousResearch/hermes-agent, Nutlope/hallmark | MIT | 1 chacun |
| deepseek-harness (compaction, objectif en tours) | MIT | idées réécrites (`context.ts`, `goals.ts`) |

## 3. Idées seulement (aucun code)

| Projet | Pourquoi |
|---|---|
| noah-agent | PolyForm Noncommercial : idée du reçu « dit mais pas fait », code propre |
| Grok Bot | Produit propriétaire : salle blanche ([`docs/CLEANROOM.md`](../CLEANROOM.md)) |
| anthropics/skills (docx, pdf, pptx, xlsx) | Licence non libre : ne pas reprendre |

## 4. Audits déjà faits

Le dossier [`docs/audits/`](../audits/) contient des dizaines d'audits de projets (mem0, claude-mem, Hermes, OpenMausBot,
agent-browser, DS-Bot…) avec ce qui a été repris ou écarté. I01 ne les refait pas.

## 5. À étudier pour les lots suivants

| Sujet | Piste | Statut licence |
|---|---|---|
| Détecteurs multilingues (I02) | Listes de mots écrites par nous, relues par des locuteurs ; découpage du chinois par bigrammes (aucune dépendance) | Code propre |
| Évaluation réelle (I03) | Méthode des bancs publics d'agents (taux de réussite par tâche, juge déterministe d'abord) | Idées |
| Routeur appris (I04) | Choix par taux de réussite mesuré et prix | Code propre |

Toute nouvelle dépendance : vérifier la licence sur le dépôt d'origine **le jour même**, l'écrire ici et dans `THIRD_PARTY_NOTICES.md`.
